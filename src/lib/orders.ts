import type { SupabaseClient } from "@supabase/supabase-js";
import { notify } from "@/lib/email";
import { quote, type ProductConfig } from "@/lib/pricing";

export type DesignConfig = {
  width_mm: number; height_mm: number; material: string; quantity: number; orientation: string;
};

export type FulfillInput = {
  sessionId: string;            // Stripe checkout session id (or fake_… in dev)
  designId: string;
  userId: string;
  amountPence: number;          // what was actually paid
  paymentIntent: string | null;
  reorderOf?: string | null;    // id of the order being re-placed (validated server-side)
};

/**
 * Turns a PAID checkout into an order. Idempotent: stripe_session_id is UNIQUE, so the
 * webhook, the success page and Stripe retries can all call this safely — exactly one
 * order is ever created per payment.
 *
 * `svc` must be the service-role client (trusted server code; bypasses RLS).
 */
export async function fulfillOrder(svc: SupabaseClient, input: FulfillInput) {
  // 1) already fulfilled?
  const existing = await svc.from("orders").select("id,order_number")
    .eq("stripe_session_id", input.sessionId).maybeSingle();
  if (existing.data) return { ...existing.data, created: false };

  // 2) load design and verify it belongs to the payer (metadata alone is not trusted)
  const { data: design, error: dErr } = await svc.from("designs").select("*").eq("id", input.designId).single();
  if (dErr || !design) throw new Error("Design not found");
  if (design.user_id !== input.userId) throw new Error("Design does not belong to payer");

  const { data: product, error: pErr } = await svc.from("products")
    .select("id,name,slug,config").eq("id", design.product_id).single();
  if (pErr || !product) throw new Error("Product not found");

  const cfg = design.config as DesignConfig;
  const productCfg = product.config as ProductConfig;
  const q = quote(productCfg, {
    width_mm: cfg.width_mm, height_mm: cfg.height_mm, material: cfg.material, quantity: cfg.quantity,
  });

  // The PAID amount is authoritative. If it differs from today's quote the catalogue
  // changed mid-checkout: keep what the customer paid and log it for the admin.
  if (input.amountPence !== q.total_pence)
    console.warn(`[orders] paid ${input.amountPence} != quote ${q.total_pence} for session ${input.sessionId}`);
  const total = input.amountPence;
  const net = Math.round(total / (1 + productCfg.pricing.vat_rate));

  // REORDER: if the customer is re-placing one of THEIR OWN earlier orders that had an approved
  // proof, reuse that approved artwork — no second approval, straight to production.
  let prior: { orderId: string; orderNumber: number; proofPath: string } | null = null;
  let reorderOf: string | null = null;
  if (input.reorderOf) {
    const { data: po } = await svc.from("orders").select("id,order_number,user_id").eq("id", input.reorderOf).maybeSingle();
    if (po && po.user_id === input.userId) {
      reorderOf = po.id;
      const { data: pp } = await svc.from("proofs").select("preview_path").eq("order_id", po.id)
        .eq("status", "approved").order("version", { ascending: false }).limit(1).maybeSingle();
      if (pp) prior = { orderId: po.id, orderNumber: po.order_number, proofPath: pp.preview_path };
    }
  }

  // A designer file has a preview => straight to proof. Uploaded artwork needs staff to prepare a proof.
  const hasPreview = design.source === "designer" && design.preview_path;
  const status = prior ? "production" : hasPreview ? "proof" : "artwork";

  const { data: order, error: oErr } = await svc.from("orders").insert({
    user_id: input.userId,
    product_id: product.id,
    design_id: design.id,
    status,
    config: { width_mm: cfg.width_mm, height_mm: cfg.height_mm, material: cfg.material, orientation: cfg.orientation },
    quantity: cfg.quantity,
    unit_price_pence: Math.round(total / cfg.quantity),
    discount_percent: q.discount_percent,
    total_pence: total,
    vat_pence: total - net,
    stripe_session_id: input.sessionId,
    stripe_payment_intent: input.paymentIntent,
    paid_at: new Date().toISOString(),
    reorder_of: reorderOf,
  }).select("id,order_number").single();

  if (oErr) {
    // lost a race with another fulfilment of the same session → return the winner
    if (oErr.code === "23505") {
      const winner = await svc.from("orders").select("id,order_number")
        .eq("stripe_session_id", input.sessionId).single();
      if (winner.data) return { ...winner.data, created: false };
    }
    throw new Error(`Order insert failed: ${oErr.message}`);
  }

  await svc.from("order_status_history").insert({ order_id: order.id, from_status: null, to_status: status });

  // 3) proof v1
  if (prior) {
    // copy the previously approved proof file and record it as approved, with an audit trail
    const dl = await svc.storage.from("proofs").download(prior.proofPath);
    if (dl.error || !dl.data) throw new Error("Could not read previous approved proof");
    const ext = prior.proofPath.split(".").pop() ?? "png";
    const proofPath = `orders/${order.order_number}/proof_v1.${ext}`;
    const up = await svc.storage.from("proofs").upload(proofPath, dl.data, { contentType: dl.data.type || "image/png", upsert: true });
    if (up.error) throw new Error(`Proof upload failed: ${up.error.message}`);
    const { data: proof, error: prErr } = await svc.from("proofs").insert({
      order_id: order.id, version: 1, preview_path: proofPath, canvas: design.canvas, status: "approved",
    }).select("id").single();
    if (prErr || !proof) throw new Error("Could not create proof");
    await svc.from("proof_events").insert([
      { proof_id: proof.id, order_id: order.id, actor_id: input.userId, action: "submitted" },
      { proof_id: proof.id, order_id: order.id, actor_id: input.userId, action: "approved",
        note: `Reorder: artwork already approved on order #${prior.orderNumber}` },
    ]);
    await svc.from("order_files").insert({
      order_id: order.id, kind: "proof_preview", storage_path: proofPath, file_name: `proof_v1.${ext}`,
    });
  } else if (hasPreview) {
    const dl = await svc.storage.from("uploads").download(design.preview_path);
    if (dl.error || !dl.data) throw new Error("Could not read design preview");
    const proofPath = `orders/${order.order_number}/proof_v1.png`;
    const up = await svc.storage.from("proofs").upload(proofPath, dl.data, { contentType: "image/png", upsert: true });
    if (up.error) throw new Error(`Proof upload failed: ${up.error.message}`);

    const { data: proof, error: prErr } = await svc.from("proofs").insert({
      order_id: order.id, version: 1, preview_path: proofPath, canvas: design.canvas, status: "pending",
    }).select("id").single();
    if (prErr || !proof) throw new Error("Could not create proof");

    await svc.from("proof_events").insert({
      proof_id: proof.id, order_id: order.id, actor_id: input.userId, action: "submitted",
    });
    await svc.from("order_files").insert({
      order_id: order.id, kind: "proof_preview", storage_path: proofPath, file_name: "proof_v1.png",
    });
  } else if (design.upload_path) {
    await svc.from("order_files").insert({
      order_id: order.id, kind: "upload", storage_path: design.upload_path,
      file_name: String(design.upload_path).split("/").pop(),
    });
  }

  await notify(svc, { userId: input.userId, orderId: order.id, kind: "order_confirmed" });
  return { ...order, created: true };
}
