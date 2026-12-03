import { NextResponse, after } from "next/server";
import { notify } from "@/lib/email";
import { z } from "zod";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { generatePrintFiles } from "@/lib/printfiles";

export const runtime = "nodejs";
export const maxDuration = 60; // after() work (print-file generation) shares this budget

const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve") }),
  z.object({ action: z.literal("changes"), note: z.string().trim().min(3).max(1000) }),
]);

type ProofRow = {
  id: string; order_id: string; version: number; status: string;
  orders: {
    id: string; user_id: string; status: string; design_id: string | null; order_number: number;
    csv_path: string | null; products: { supports_csv_merge: boolean } | null;
  } | null;
};

/**
 * Customer approves a proof or asks for changes.
 *
 * Rules enforced here (server side, not in the UI):
 *  - caller must own the order
 *  - only the LATEST version can be decided, and only while it is `pending`
 *  - state changes are conditional updates, so double-clicks / races can't approve twice
 * Approving is what unlocks print files (DB trigger `print_gate` checks for an approved proof).
 */
export async function POST(request: Request, ctx: RouteContext<"/api/proofs/[id]/decision">) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in" }, { status: 401 });

  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Please add a short note describing the changes you need." }, { status: 400 });
  }
  const input = parsed.data;

  const svc = createServiceClient();
  const { data: proof } = await svc.from("proofs")
    .select("id,order_id,version,status,orders(id,user_id,status,design_id,order_number,csv_path,products(supports_csv_merge))")
    .eq("id", id).maybeSingle<ProofRow>();
  // 404 (not 403) for other people's proofs: don't reveal they exist
  if (!proof?.orders || proof.orders.user_id !== user.id) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const order = proof.orders;

  const { data: latest } = await svc.from("proofs").select("version").eq("order_id", order.id)
    .order("version", { ascending: false }).limit(1).single();
  if (latest?.version !== proof.version)
    return NextResponse.json({ error: "A newer proof exists — please review the latest version." }, { status: 409 });
  if (proof.status !== "pending" || order.status !== "proof")
    return NextResponse.json({ error: "This proof has already been decided." }, { status: 409 });

  // Variable-data products can't be produced without the customer's list: ask for it before approving.
  if (input.action === "approve" && order.products?.supports_csv_merge && !order.csv_path)
    return NextResponse.json({ error: "Upload your CSV (runner list) before approving the proof." }, { status: 409 });

  const newProofStatus = input.action === "approve" ? "approved" : "changes_requested";
  // conditional update = atomic claim; only one concurrent request can win
  const { data: claimed } = await svc.from("proofs").update({ status: newProofStatus })
    .eq("id", proof.id).eq("status", "pending").select("id");
  if (!claimed?.length) return NextResponse.json({ error: "This proof has already been decided." }, { status: 409 });

  const nextStatus = input.action === "approve" ? "production" : "artwork";
  await svc.from("proof_events").insert({
    proof_id: proof.id, order_id: order.id, actor_id: user.id,
    action: input.action === "approve" ? "approved" : "changes_requested",
    note: input.action === "changes" ? input.note : null,
  });
  await svc.from("orders").update({ status: nextStatus }).eq("id", order.id).eq("status", "proof");
  await svc.from("order_status_history").insert({
    order_id: order.id, from_status: "proof", to_status: nextStatus, changed_by: user.id,
  });

  if (input.action === "approve" && order.design_id) {
    // approved artwork becomes a "saved design" for reorders (PRD §6/§9)
    await svc.from("designs").update({ is_saved: true }).eq("id", order.design_id);
  }
  await notify(svc, {
    userId: user.id, orderId: order.id,
    kind: input.action === "approve" ? "proof_approved" : "changes_requested",
  });

  if (input.action === "approve") {
    // Render the production files after the response is sent. A failure here is not fatal:
    // admins can regenerate from the dashboard, and the DB gate keeps the order consistent.
    after(async () => {
      try { await generatePrintFiles(svc, order.id); }
      catch (e) { console.error("[print-files] auto-generation failed for order", order.order_number, e); }
    });
  }

  return NextResponse.json({ ok: true, status: nextStatus });
}
