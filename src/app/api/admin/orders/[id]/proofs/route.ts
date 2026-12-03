import { NextResponse } from "next/server";
import { notify } from "@/lib/email";
import { getAdmin } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { imageKind } from "@/lib/sniff";

export const runtime = "nodejs";

const MAX = 4 * 1024 * 1024; // stays under typical serverless request-body limits

/**
 * Staff upload a proof (v1 for uploaded-artwork orders, v2+ for revisions).
 * Older open proofs are marked `superseded`, so exactly one proof is ever actionable.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/admin/orders/[id]/proofs">) {
  const { id } = await ctx.params;
  const admin = await getAdmin();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const svc = createServiceClient();
  const { data: order } = await svc.from("orders").select("id,order_number,status,user_id").eq("id", id).maybeSingle();
  if (!order) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!["artwork", "proof"].includes(order.status))
    return NextResponse.json({ error: `A proof can't be added while the order is "${order.status}".` }, { status: 409 });

  const file = (await request.formData().catch(() => null))?.get("file");
  if (!(file instanceof File) || !file.size) return NextResponse.json({ error: "Choose a proof image" }, { status: 400 });
  if (file.size > MAX) return NextResponse.json({ error: "Proof image must be under 4 MB" }, { status: 400 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = imageKind(bytes);
  if (!kind) return NextResponse.json({ error: "Proof must be a PNG or JPG image" }, { status: 400 });

  const { data: latest } = await svc.from("proofs").select("version").eq("order_id", id)
    .order("version", { ascending: false }).limit(1).maybeSingle();
  const version = (latest?.version ?? 0) + 1;
  const path = `orders/${order.order_number}/proof_v${version}.${kind}`;

  const up = await svc.storage.from("proofs").upload(path, bytes, { contentType: kind === "png" ? "image/png" : "image/jpeg", upsert: true });
  if (up.error) return NextResponse.json({ error: "Could not store the proof" }, { status: 500 });

  await svc.from("proofs").update({ status: "superseded" }).eq("order_id", id).in("status", ["pending", "changes_requested"]);
  const { data: proof, error } = await svc.from("proofs")
    .insert({ order_id: id, version, preview_path: path, status: "pending", canvas: null }).select("id").single();
  if (error || !proof) return NextResponse.json({ error: "Version conflict — refresh and retry." }, { status: 409 });

  await svc.from("proof_events").insert({ proof_id: proof.id, order_id: id, actor_id: admin.id, action: "submitted" });
  await svc.from("order_files").insert({ order_id: id, kind: "proof_preview", storage_path: path, file_name: `proof_v${version}.${kind}` });

  if (order.status !== "proof") {
    await svc.from("orders").update({ status: "proof" }).eq("id", id);
    await svc.from("order_status_history").insert({ order_id: id, from_status: order.status, to_status: "proof", changed_by: admin.id });
  }
  await notify(svc, { userId: order.user_id, orderId: id, kind: "proof_ready" });
  return NextResponse.json({ ok: true, version });
}
