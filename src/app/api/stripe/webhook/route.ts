import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { getStripe } from "@/lib/stripe";
import { createServiceClient } from "@/lib/supabase/server";
import { fulfillOrder } from "@/lib/orders";

export const runtime = "nodejs";

/**
 * Stripe → us. The signature is verified against the RAW body, so a forged request
 * can never create an order. Fulfilment is idempotent (see fulfillOrder).
 */
export async function POST(request: Request) {
  const stripe = getStripe();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!stripe || !secret) return NextResponse.json({ error: "Not configured" }, { status: 503 });

  const sig = request.headers.get("stripe-signature");
  if (!sig) return NextResponse.json({ error: "Missing signature" }, { status: 400 });

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(await request.text(), sig, secret);
  } catch {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  if (event.type === "checkout.session.completed") {
    const s = event.data.object as Stripe.Checkout.Session;
    if (s.payment_status === "paid" && s.metadata?.design_id && s.metadata?.user_id) {
      try {
        await fulfillOrder(createServiceClient(), {
          sessionId: s.id,
          designId: s.metadata.design_id,
          userId: s.metadata.user_id,
          amountPence: s.amount_total ?? 0,
          paymentIntent: typeof s.payment_intent === "string" ? s.payment_intent : (s.payment_intent?.id ?? null),
          reorderOf: s.metadata.reorder_of ?? null,
        });
      } catch (e) {
        console.error("[stripe webhook] fulfil failed", e);
        return NextResponse.json({ error: "Fulfilment failed" }, { status: 500 }); // Stripe will retry
      }
    }
  }
  return NextResponse.json({ received: true });
}
