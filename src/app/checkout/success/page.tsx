import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient, createServiceClient } from "@/lib/supabase/server";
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
  const { data: { user } } = await sb.auth.getUser();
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

  return (
    <div className="mx-auto max-w-xl px-4 py-16 text-center">
      {result ? (
        <>
          <p className="font-mono text-xs tracking-widest text-accent">PAYMENT RECEIVED</p>
          <h1 className="mt-3 font-display text-4xl font-bold">Order #{result.order_number} is in.</h1>
          <p className="mt-3 text-muted">
            Next: approve your proof. Nothing is printed until you do.
          </p>
          <Link href={`/account/orders/${result.id}`} className="mt-8 inline-block rounded-full bg-accent px-6 py-3 font-medium text-white hover:brightness-110">
            View order →
          </Link>
        </>
      ) : (
        <>
          <h1 className="font-display text-3xl font-bold">Something went wrong</h1>
          <p className="mt-3 text-muted" role="alert">{problem}</p>
          <Link href="/account" className="mt-6 inline-block underline">Back to account</Link>
        </>
      )}
    </div>
  );
}
