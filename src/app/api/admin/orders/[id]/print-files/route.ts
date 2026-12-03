import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { generatePrintFiles, PrintError } from "@/lib/printfiles";

export const runtime = "nodejs";
export const maxDuration = 60; // CSV merges render up to 1,000 PDFs

const isId = (s: string) => /^[0-9a-f-]{36}$/i.test(s);

/** List an order's production files with short-lived download links (admin only). */
export async function GET(_req: Request, ctx: RouteContext<"/api/admin/orders/[id]/print-files">) {
  const { id } = await ctx.params;
  if (!isId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!(await getAdmin())) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const svc = createServiceClient();
  const { data: files } = await svc.from("order_files").select("file_name,kind,storage_path,created_at")
    .eq("order_id", id).in("kind", ["print_pdf", "print_png", "csv_row"]).order("created_at");
  const out = [];
  for (const f of files ?? []) {
    const { data } = await svc.storage.from("print").createSignedUrl(f.storage_path, 300, { download: f.file_name });
    out.push({ name: f.file_name, kind: f.kind, url: data?.signedUrl ?? null });
  }
  return NextResponse.json({ files: out });
}

/** (Re)generate production files. Body: { force?: boolean } */
export async function POST(request: Request, ctx: RouteContext<"/api/admin/orders/[id]/print-files">) {
  const { id } = await ctx.params;
  if (!isId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!(await getAdmin())) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await request.json().catch(() => ({}));
  try {
    const files = await generatePrintFiles(createServiceClient(), id, { force: body?.force === true });
    return NextResponse.json({ files: files.map((f) => ({ name: f.name, kind: f.kind })) });
  } catch (e) {
    if (e instanceof PrintError) {
      const status = e.code === "LOCKED" ? 409 : 422;
      return NextResponse.json({ error: e.message, code: e.code, issues: e.issues.slice(0, 50) }, { status });
    }
    console.error("[print-files]", e);
    return NextResponse.json({ error: "Could not generate print files" }, { status: 500 });
  }
}
