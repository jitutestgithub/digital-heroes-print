import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient, createServiceClient, getUser } from "@/lib/supabase/server";
import { fulfillOrder, type DesignConfig } from "@/lib/orders";
import { fakePaymentsAllowed, getStripe } from "@/lib/stripe";
import { quote, type ProductConfig } from "@/lib/pricing";

/**
 * Landing page after payment. It fulfils the order itself (idempotently), so the
 * customer sees their order immediately even if the webhook is slow or not configured.
 */
export default async function SuccessPage(props: PageProps<"/checkout/success">) {
  const sp = await props.searchParams;
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]) ?? "";

  const sb = await createClient();
  const user = await getUser();
  if (!user) redirect("/login?next=/account");

  let result: { id: string; order_number: number } | null = null;
  let problem: string | null = null;

  try {
    const svc = createServiceClient();
    const stripe = getStripe();

    if (one("session_id") && stripe) {
      const s = await stripe.checkout.sessions.retrieve(one("session_id"));
      // never trust the URL: the session must be paid and belong to THIS user
      if (s.payment_status !== "paid") problem = "Payment has not completed yet.";
      else if (s.metadata?.user_id !== user.id || !s.metadata?.design_id) problem = "This payment does not belong to your account.";
      else result = await fulfillOrder(svc, {
        sessionId: s.id, designId: s.metadata.design_id, userId: user.id,
        amountPence: s.amount_total ?? 0,
        paymentIntent: typeof s.payment_intent === "string" ? s.payment_intent : (s.payment_intent?.id ?? null),
        reorderOf: s.metadata.reorder_of ?? null,
      });
    } else if (one("fake") && fakePaymentsAllowed()) {
      // development only: price is recomputed from the design, the URL amount is ignored
      const designId = one("design");
      const { data: d } = await sb.from("designs").select("config,products(config)").eq("id", designId)
        .maybeSingle<{ config: DesignConfig; products: { config: ProductConfig } | null }>();
      if (!d?.products) problem = "Design not found.";
      else {
        const q = quote(d.products.config, {
          width_mm: d.config.width_mm, height_mm: d.config.height_mm,
          material: d.config.material, quantity: d.config.quantity,
        });
        result = await fulfillOrder(svc, {
          sessionId: one("fake"), designId, userId: user.id, amountPence: q.total_pence, paymentIntent: null,
          reorderOf: one("reorder") || null,
        });
      }
    } else {
      problem = "Missing payment reference.";
    }
  } catch (e) {
    console.error("[checkout/success]", e);
    problem = "We couldn't finish setting up your order. Your payment is safe — contact us and quote this page.";
  }

  const STEPS = ["Your proof is prepared from your design", "You approve it, or ask for changes", "We print and ship"];

  return (
    <div className="mx-auto max-w-xl px-4 py-14 text-center sm:py-20">
      {result ? (
        <>
          <span aria-hidden className="mx-auto grid h-16 w-16 animate-[pageIn_0.5s_ease-out_both] place-items-center rounded-full bg-accent text-3xl text-white ring-8 ring-accent/15">✓</span>
          <p className="mt-6 font-mono text-xs tracking-widest text-accent">PAYMENT RECEIVED</p>
          <h1 className="mt-2 text-balance font-display text-4xl font-bold">Order #{result.order_number} is in.</h1>
          <p className="mt-3 text-muted">Nothing is printed until you approve your proof.</p>

          <ol className="mx-auto mt-8 max-w-sm space-y-3 rounded-2xl border border-line bg-card p-5 text-left text-sm">
            {STEPS.map((s, i) => (
              <li key={s} className="flex items-center gap-3">
                <span aria-hidden className={`grid h-6 w-6 shrink-0 place-items-center rounded-full font-mono text-[11px] ${i === 0 ? "bg-accent text-white" : "border border-line bg-paper2 text-muted"}`}>{i + 1}</span>
                {s}
              </li>
            ))}
          </ol>

          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link href={`/account/orders/${result.id}`} className="rounded-full bg-accent px-6 py-3 font-medium text-white shadow-sm transition hover:-translate-y-0.5 hover:brightness-110">
              View order →
            </Link>
            <Link href="/account" className="rounded-full border border-line bg-card px-6 py-3 font-medium transition hover:border-accent hover:text-accent">
              Back to account
            </Link>
          </div>
        </>
      ) : (
        <>
          <span aria-hidden className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-warm/20 text-2xl text-[#7a4510]">!</span>
          <h1 className="mt-5 font-display text-3xl font-bold">Something went wrong</h1>
          <p className="mt-3 text-muted" role="alert">{problem}</p>
          <Link href="/account" className="mt-6 inline-block rounded-full border border-line bg-card px-6 py-3 transition hover:border-accent hover:text-accent">Back to account</Link>
        </>
      )}
    </div>
  );
}
