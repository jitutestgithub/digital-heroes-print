import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getStripe, fakePaymentsAllowed, siteUrl } from "@/lib/stripe";
import { quote, validateSelection, PricingError, type ProductConfig } from "@/lib/pricing";
import type { DesignConfig } from "@/lib/orders";

export const runtime = "nodejs";

/**
 * Creates a Stripe Checkout session for a saved design.
 * The amount is computed HERE from the stored selection + current product pricing.
 * Nothing price-related is accepted from the browser.
 */
export async function POST(request: Request) {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in" }, { status: 401 });

  const body = await request.json().catch(() => null);
  const designId = typeof body?.design_id === "string" ? body.design_id : "";
  if (!/^[0-9a-f-]{36}$/i.test(designId)) return NextResponse.json({ error: "Invalid design" }, { status: 400 });

  // Optional reorder: the order must be the caller's own (RLS); fulfilment re-verifies it.
  let reorderOf = "";
  if (typeof body?.reorder_of === "string" && /^[0-9a-f-]{36}$/i.test(body.reorder_of)) {
    const { data: prev } = await sb.from("orders").select("id").eq("id", body.reorder_of).maybeSingle();
    if (prev) reorderOf = prev.id;
  }

  // RLS: only the owner's designs are visible here
  const { data: design } = await sb.from("designs")
    .select("id,name,config,products(name,config)").eq("id", designId).maybeSingle<{
      id: string; name: string; config: DesignConfig; products: { name: string; config: ProductConfig } | null;
    }>();
  if (!design || !design.products) return NextResponse.json({ error: "Design not found" }, { status: 404 });

  const cfg = design.config;
  let q;
  try {
    const sel = { width_mm: cfg.width_mm, height_mm: cfg.height_mm, material: cfg.material, quantity: cfg.quantity };
    validateSelection(design.products.config, sel);
    q = quote(design.products.config, sel);
  } catch (e) {
    return NextResponse.json({ error: e instanceof PricingError ? e.message : "Invalid options" }, { status: 400 });
  }

  const base = siteUrl(request);
  const stripe = getStripe();

  if (!stripe) {
    if (!fakePaymentsAllowed())
      return NextResponse.json({ error: "Payments are not configured" }, { status: 503 });
    // local development only: skip Stripe, go straight to the success page
    const fake = `fake_${crypto.randomUUID()}`;
    return NextResponse.json({
      url: `${base}/checkout/success?fake=${fake}&design=${design.id}${reorderOf ? `&reorder=${reorderOf}` : ""}`,
    });
  }

  let session;
  try {
  session = await stripe.checkout.sessions.create({
    mode: "payment", // one-off payment — no subscriptions (PRD §5)
    customer_email: user.email ?? undefined,
    client_reference_id: user.id,
    line_items: [{
      quantity: 1,
      price_data: {
        currency: "gbp",
        unit_amount: q.total_pence, // VAT-inclusive total, integer pence
        product_data: {
          name: `${design.products.name} × ${cfg.quantity.toLocaleString()}`,
          description: `${cfg.width_mm}×${cfg.height_mm} mm, ${cfg.material}${q.discount_percent ? `, ${q.discount_percent}% volume discount` : ""}`,
        },
      },
    }],
    metadata: { design_id: design.id, user_id: user.id, ...(reorderOf ? { reorder_of: reorderOf } : {}) },
    success_url: `${base}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}/checkout?design=${design.id}`,
  });

  } catch (e) {
    // Stripe errors carry a masked, safe message (e.g. "Invalid API Key provided: sk_test_***abc")
    console.error("stripe checkout failed", e);
    const msg = e instanceof Error ? e.message : "unknown";
    return NextResponse.json({ error: `Payment provider error: ${msg}` }, { status: 502 });
  }

  return NextResponse.json({ url: session.url });
}
