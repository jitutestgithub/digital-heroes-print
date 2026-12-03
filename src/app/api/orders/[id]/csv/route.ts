import { NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { createMeasurer } from "@/lib/printengine";
import { MAX_CSV_BYTES, parseCsv, planMerge } from "@/lib/csvmerge";
import type { DesignObject } from "@/lib/designer";

export const runtime = "nodejs";

/**
 * Customer uploads the variable-data CSV (e.g. runner names + numbers) for their order.
 * The file is validated against the order's design BEFORE it is accepted, so mistakes are
 * caught now (with line numbers) instead of at print time.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/orders/[id]/csv">) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in" }, { status: 401 });

  // RLS: only the customer's own order is visible
  const { data: order } = await sb.from("orders")
    .select("id,order_number,status,design_id,products(supports_csv_merge),designs(canvas)")
    .eq("id", id).maybeSingle<{
      id: string; order_number: number; status: string; design_id: string | null;
      products: { supports_csv_merge: boolean } | null;
      designs: { canvas: { objects: DesignObject[] } | null } | null;
    }>();
  if (!order) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!order.products?.supports_csv_merge)
    return NextResponse.json({ error: "This product doesn't use a CSV" }, { status: 400 });
  if (order.status === "completed" || order.status === "quote")
    return NextResponse.json({ error: "This order can't accept a CSV any more" }, { status: 409 });
  if (order.status === "production") {
    // reorders land in production with an already-approved proof, so the list may still be missing —
    // but once production files exist they must not change underneath the print team.
    const { count } = await createServiceClient().from("order_files").select("id", { count: "exact", head: true })
      .eq("order_id", order.id).in("kind", ["print_pdf", "print_png", "csv_row"]);
    if (count) return NextResponse.json({ error: "Production files were already generated — contact us to change the list" }, { status: 409 });
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || file.size === 0) return NextResponse.json({ error: "Choose a CSV file" }, { status: 400 });
  if (file.size > MAX_CSV_BYTES) return NextResponse.json({ error: "CSV is larger than 1 MB" }, { status: 400 });
  if (!/\.csv$/i.test(file.name)) return NextResponse.json({ error: "File must be a .csv" }, { status: 400 });

  const text = await file.text();
  if (text.includes("\u0000")) return NextResponse.json({ error: "That doesn't look like a text CSV" }, { status: 400 });

  const objects = order.designs?.canvas?.objects ?? [];
  const plan = planMerge(objects, parseCsv(text), await createMeasurer());
  if (plan.issues.length) {
    return NextResponse.json({
      error: `${plan.issues.length} problem${plan.issues.length > 1 ? "s" : ""} found — fix them and upload again.`,
      issues: plan.issues.slice(0, 20),
    }, { status: 400 });
  }

  const path = `orders/${order.order_number}/runners.csv`;
  const svc = createServiceClient();
  const up = await svc.storage.from("uploads").upload(path, new TextEncoder().encode(text), { contentType: "text/csv", upsert: true });
  if (up.error) return NextResponse.json({ error: "Could not store the CSV" }, { status: 500 });
  await svc.from("orders").update({ csv_path: path }).eq("id", order.id);

  return NextResponse.json({ rows: plan.rows.length, matched: plan.matched, unmatched: plan.unmatched, missing: plan.missing });
}
