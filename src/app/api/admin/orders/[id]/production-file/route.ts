import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { sniff } from "@/lib/sniff";
import { outputName } from "@/lib/printfiles";

export const runtime = "nodejs";

const MAX = 4 * 1024 * 1024;

/**
 * Manual production file. Used when the engine can't render the order itself:
 * customer-supplied artwork, or a staff-prepared revision with no editable design data.
 * Still behind the approval gate (explicit check here + the `print_gate` DB trigger).
 */
export async function POST(request: Request, ctx: RouteContext<"/api/admin/orders/[id]/production-file">) {
  const { id } = await ctx.params;
  if (!(await getAdmin())) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const svc = createServiceClient();
  const { data: order } = await svc.from("orders").select("id,order_number,created_at,products(slug)")
    .eq("id", id).maybeSingle<{ id: string; order_number: number; created_at: string; products: { slug: string } | null }>();
  if (!order?.products) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { data: approved } = await svc.from("proofs").select("id").eq("order_id", id).eq("status", "approved").limit(1);
  if (!approved?.length) return NextResponse.json({ error: "Locked until the customer approves a proof." }, { status: 409 });

  const file = (await request.formData().catch(() => null))?.get("file");
  if (!(file instanceof File) || !file.size) return NextResponse.json({ error: "Choose a PDF" }, { status: 400 });
  if (file.size > MAX) return NextResponse.json({ error: "PDF must be under 4 MB here" }, { status: 400 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!sniff(bytes, "pdf")) return NextResponse.json({ error: "That isn't a valid PDF" }, { status: 400 });

  const name = outputName(order.order_number, order.products.slug, order.created_at, "print", "pdf");
  const path = `orders/${order.order_number}/${name}`;
  const up = await svc.storage.from("print").upload(path, bytes, { contentType: "application/pdf", upsert: true });
  if (up.error) return NextResponse.json({ error: "Could not store the file" }, { status: 500 });

  await svc.from("order_files").delete().eq("order_id", id).eq("storage_path", path);
  const { error } = await svc.from("order_files").insert({ order_id: id, kind: "print_pdf", storage_path: path, file_name: name });
  if (error) return NextResponse.json({ error: error.message }, { status: 409 });
  return NextResponse.json({ ok: true, name });
}
