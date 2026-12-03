import type { SupabaseClient } from "@supabase/supabase-js";
import { zipSync } from "fflate";
import type { DesignObject } from "./designer.ts";
import { createMeasurer, renderPdf, renderPng, type RenderImage, type Scene } from "./printengine.ts";
import { parseCsv, planMerge, slug, type RowIssue } from "./csvmerge.ts";

/** Expected, user-explainable failures (vs. unexpected bugs, which stay plain Errors). */
export class PrintError extends Error {
  code: "LOCKED" | "UPLOAD" | "CSV" | "ASSET";
  issues: RowIssue[];
  constructor(message: string, code: "LOCKED" | "UPLOAD" | "CSV" | "ASSET", issues: RowIssue[] = []) {
    super(message);
    this.code = code;
    this.issues = issues;
  }
}

export type PrintFile = { name: string; kind: "print_pdf" | "print_png" | "csv_row"; path: string };

const PRINT_KINDS = ["print_pdf", "print_png", "csv_row"];
const BUCKET = "print";

/**
 * File naming convention from the PRD: OrderID_ProductType_Date_Output
 *   e.g.  1042_race-number_20260314_merged.pdf
 * Everything for an order lives in its own directory:  orders/1042/…
 */
export const outputName = (orderNumber: number, productType: string, isoDate: string, output: string, ext: string) =>
  `${orderNumber}_${slug(productType)}_${isoDate.slice(0, 10).replace(/-/g, "")}_${output}.${ext}`;

type OrderRow = {
  id: string; order_number: number; created_at: string; csv_path: string | null;
  config: { width_mm: number; height_mm: number };
  product_id: string;
  products: { slug: string; supports_csv_merge: boolean } | null;
  designs: { source: string } | null;
};

/**
 * Generates (or returns existing) production files for an order. Service-role only.
 *
 * The approval gate is checked here for a clear error message AND enforced again by the
 * `print_gate` database trigger when the order_files rows are inserted, so no code path
 * can register print files for an unapproved order.
 */
export async function generatePrintFiles(
  svc: SupabaseClient, orderId: string, opts: { force?: boolean } = {},
): Promise<PrintFile[]> {
  const { data: order, error } = await svc.from("orders")
    .select("id,order_number,created_at,csv_path,config,product_id,products(slug,supports_csv_merge),designs(source)")
    .eq("id", orderId).single<OrderRow>();
  if (error || !order?.products) throw new Error("Order not found");

  const { data: proof } = await svc.from("proofs").select("id,canvas")
    .eq("order_id", orderId).eq("status", "approved")
    .order("version", { ascending: false }).limit(1).maybeSingle();
  if (!proof) throw new PrintError("Print files are locked until a proof is approved.", "LOCKED");

  if (order.designs?.source === "upload")
    throw new PrintError(
      "The customer supplied finished artwork. Use the original upload as the production file — there is nothing to render.",
      "UPLOAD",
    );

  const existing = await svc.from("order_files").select("file_name,kind,storage_path")
    .eq("order_id", orderId).in("kind", PRINT_KINDS);
  if (existing.data?.length && !opts.force)
    return existing.data.map((f) => ({ name: f.file_name, kind: f.kind, path: f.storage_path }));

  // print spec (bleed + resolution) comes from the product's template
  const { data: tpl } = await svc.from("templates").select("bleed_mm,dpi")
    .eq("product_id", order.product_id).limit(1).maybeSingle();
  const canvas = proof.canvas as { objects: DesignObject[]; background?: string } | null;
  if (!canvas?.objects) throw new PrintError(
      "This approved proof was prepared by staff and has no editable design data, so the engine can't render it. Upload the production PDF manually.",
      "ASSET",
    );

  // images used by the design
  const images = new Map<string, RenderImage>();
  for (const o of canvas.objects) {
    if (o.type !== "image") continue;
    if (!o.path) throw new PrintError(`Image "${o.name}" was never stored.`, "ASSET");
    const dl = await svc.storage.from("uploads").download(o.path);
    if (dl.error || !dl.data) throw new PrintError(`Could not read image "${o.name}".`, "ASSET");
    images.set(o.id, { kind: o.path.endsWith(".png") ? "png" : "jpg", bytes: new Uint8Array(await dl.data.arrayBuffer()) });
  }

  const base: Scene = {
    widthMm: order.config.width_mm, heightMm: order.config.height_mm,
    bleedMm: Number(tpl?.bleed_mm ?? 3), dpi: tpl?.dpi ?? 300,
    background: canvas.background ?? "#ffffff", objects: canvas.objects, images,
  };
  const measure = await createMeasurer();
  const name = (output: string, ext: string) => outputName(order.order_number, order.products!.slug, order.created_at, output, ext);
  const out: { name: string; bytes: Uint8Array; mime: string; kind: PrintFile["kind"] }[] = [];

  if (!order.products.supports_csv_merge) {
    out.push({ name: name("print", "pdf"), bytes: await renderPdf([base], measure, name("print", "pdf")), mime: "application/pdf", kind: "print_pdf" });
    out.push({ name: name("print", "png"), bytes: await renderPng(base, measure), mime: "image/png", kind: "print_png" });
  } else {
    // ---------- variable data: one artwork per CSV row ----------
    if (!order.csv_path) throw new PrintError("This product needs the customer's CSV (runner list) before files can be generated.", "CSV");
    const dl = await svc.storage.from("uploads").download(order.csv_path);
    if (dl.error || !dl.data) throw new PrintError("Could not read the uploaded CSV.", "CSV");
    const plan = planMerge(canvas.objects, parseCsv(await dl.data.text()), measure);
    if (plan.issues.length)
      throw new PrintError(`The CSV has ${plan.issues.length} problem(s); nothing was generated.`, "CSV", plan.issues);

    const zipEntries: Record<string, [Uint8Array, { level: 0 }]> = {};
    const manifest = ["row,line,label,file"];
    const scenes: Scene[] = [];
    for (const [i, r] of plan.rows.entries()) {
      const scene = { ...base, objects: r.objects };
      scenes.push(scene);
      const file = name(`row${String(i + 1).padStart(4, "0")}-${slug(r.label)}`, "pdf");
      zipEntries[file] = [await renderPdf([scene], measure, file), { level: 0 }];
      manifest.push(`${i + 1},${r.rowNo},"${r.label.replace(/"/g, '""')}",${file}`);
    }
    out.push({ name: name("rows", "zip"), bytes: zipSync(zipEntries), mime: "application/zip", kind: "csv_row" });
    out.push({ name: name("merged", "pdf"), bytes: await renderPdf(scenes, measure, name("merged", "pdf")), mime: "application/pdf", kind: "print_pdf" });
    out.push({ name: name("manifest", "csv"), bytes: new TextEncoder().encode(manifest.join("\n") + "\n"), mime: "text/csv", kind: "csv_row" });
    out.push({ name: name("sample", "png"), bytes: await renderPng(scenes[0], measure), mime: "image/png", kind: "print_png" });
  }

  // store, then register. On regenerate, replace the previous registrations.
  if (opts.force) await svc.from("order_files").delete().eq("order_id", orderId).in("kind", PRINT_KINDS);
  const files: PrintFile[] = [];
  for (const f of out) {
    const path = `orders/${order.order_number}/${f.name}`;
    const up = await svc.storage.from(BUCKET).upload(path, f.bytes, { contentType: f.mime, upsert: true });
    if (up.error) throw new Error(`Upload failed for ${f.name}: ${up.error.message}`);
    files.push({ name: f.name, kind: f.kind, path });
  }
  const { error: insErr } = await svc.from("order_files").insert(
    files.map((f) => ({ order_id: orderId, kind: f.kind, storage_path: f.path, file_name: f.name })),
  );
  if (insErr) throw new Error(`Could not register files: ${insErr.message}`); // e.g. print_gate trigger
  return files;
}
