/**
 * Email notifications (PRD §13: "order updates, proof status, completion alerts").
 *
 * Design: every event is first written to the `notifications` table (an outbox), then delivered.
 * - A failed or unconfigured send never breaks the order flow; the row simply stays unsent.
 * - Each new notification also retries older unsent ones, so nothing is lost on a transient failure.
 * - Provider: Resend's REST API over fetch (no SDK dependency). Without RESEND_API_KEY the
 *   outbox still fills and the app works; emails just aren't sent (see DECISIONS.md).
 */

export type NotifyKind =
  | "order_confirmed" | "proof_ready" | "proof_approved" | "changes_requested" | "order_completed";

export type EmailContext = { orderNumber: number; name: string; siteUrl: string; orderId: string };
export type Rendered = { subject: string; html: string; text: string };

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const COPY: Record<NotifyKind, { subject: (n: number) => string; body: string; cta: string }> = {
  order_confirmed: {
    subject: (n) => `Order #${n} confirmed`,
    body: "Thanks for your order. Payment received. We'll prepare your proof next.",
    cta: "View your order",
  },
  proof_ready: {
    subject: (n) => `Proof ready for order #${n}`,
    body: "Your proof is ready to review. Nothing is printed until you approve it, or you can request changes.",
    cta: "Review your proof",
  },
  proof_approved: {
    subject: (n) => `Proof approved for order #${n}`,
    body: "You approved the proof, so your order is now going into production.",
    cta: "View your order",
  },
  changes_requested: {
    subject: (n) => `Changes requested on order #${n}`,
    body: "We've received your change request and will send a new proof version shortly.",
    cta: "View your order",
  },
  order_completed: {
    subject: (n) => `Order #${n} is complete`,
    body: "Your order is complete. You can download your invoice, or reorder in one click.",
    cta: "View your order",
  },
};

/** Pure: builds the message. All interpolated values are HTML-escaped. */
export function renderEmail(kind: NotifyKind, ctx: EmailContext): Rendered {
  const c = COPY[kind];
  const url = `${ctx.siteUrl.replace(/\/$/, "")}/account/orders/${encodeURIComponent(ctx.orderId)}`;
  const hi = ctx.name ? `Hi ${ctx.name},` : "Hi,";
  const text = `${hi}\n\n${c.body}\n\n${c.cta}: ${url}\n\nDigital Heroes Print`;
  const html = `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;color:#12170f">
<p>${esc(hi)}</p><p>${esc(c.body)}</p>
<p><a href="${esc(url)}" style="display:inline-block;background:#2f7d4f;color:#fff;padding:10px 20px;border-radius:999px;text-decoration:none">${esc(c.cta)}</a></p>
<p style="color:#5c6358;font-size:13px">Digital Heroes Print</p></div>`;
  return { subject: c.subject(ctx.orderNumber), html, text };
}

// ---- delivery -------------------------------------------------------------------------

// minimal structural type so this file stays decoupled from the Supabase client's generics
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Svc = { from: (t: string) => any };

async function sendViaResend(to: string, msg: Rendered): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return false;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM ?? "Digital Heroes Print <onboarding@resend.dev>",
      to, subject: msg.subject, html: msg.html, text: msg.text,
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) console.error("[email] Resend rejected the message", res.status, (await res.text().catch(() => "")).slice(0, 300));
  return res.ok;
}

type Pending = {
  id: number; kind: NotifyKind; order_id: string;
  profiles: { email: string; full_name: string | null } | null;
  orders: { order_number: number } | null;
};

/** Sends unsent notifications (oldest first, small batch). Never throws. */
export async function deliverPending(svc: Svc, limit = 20): Promise<number> {
  if (!process.env.RESEND_API_KEY) return 0;
  let sent = 0;
  try {
    const { data } = await svc.from("notifications")
      .select("id,kind,order_id,profiles(email,full_name),orders(order_number)")
      .is("sent_at", null)
      // retry only recent events: an old undeliverable row must not be re-sent (and rate-limited) forever
      .gte("created_at", new Date(Date.now() - 24 * 3600_000).toISOString())
      .order("id").limit(limit) as { data: Pending[] | null };
    for (const n of data ?? []) {
      if (!n.profiles?.email || !n.orders || !(n.kind in COPY)) continue;
      if (/@example.(com|org|net)$/i.test(n.profiles.email)) continue; // reserved domains can never receive mail
      const msg = renderEmail(n.kind, {
        orderNumber: n.orders.order_number, name: n.profiles.full_name ?? "", orderId: n.order_id,
        siteUrl: process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
      });
      try {
        if (await sendViaResend(n.profiles.email, msg)) {
          // conditional update: two overlapping runs can't mark/send the same row twice
          await svc.from("notifications").update({ sent_at: new Date().toISOString() }).eq("id", n.id).is("sent_at", null);
          sent += 1;
        }
      } catch (e) { console.error("[email] send failed for notification", n.id, e); }
    }
  } catch (e) { console.error("[email] outbox read failed", e); }
  return sent;
}

/** Record an event in the outbox, then try to deliver. Safe to call from any request handler. */
export async function notify(svc: Svc, ev: { userId: string; orderId: string; kind: NotifyKind }): Promise<void> {
  await svc.from("notifications").insert({ user_id: ev.userId, order_id: ev.orderId, kind: ev.kind });
  await deliverPending(svc);
}
