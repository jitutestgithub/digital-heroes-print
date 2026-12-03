import assert from "node:assert/strict";
import { unzipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import { generatePrintFiles, outputName, PrintError } from "../src/lib/printfiles.ts";
import { PT_TO_MM, type TextObj } from "../src/lib/designer.ts";

// ---- minimal in-memory stand-in for the Supabase service client -------------------
type Db = {
  order: Record<string, unknown>;
  proofs: Record<string, unknown>[];
  files: Record<string, unknown>[];
  storage: Map<string, Uint8Array>;
  uploads: string[];
};

function fakeSvc(db: Db) {
  const table = (name: string) => {
    let rows: unknown[] = [];
    let isInsert = false, isDelete = false, payload: unknown;
    const b: Record<string, unknown> = {};
    const result = () => {
      if (isInsert) {
        db.files.push(...((Array.isArray(payload) ? payload : [payload]) as Record<string, unknown>[]));
        return { data: null, error: null };
      }
      if (isDelete) { db.files.length = 0; return { data: null, error: null }; }
      return { data: rows, error: null };
    };
    const chain = () => b;
    for (const m of ["eq", "in", "order", "limit"]) b[m] = chain;
    b.select = () => {
      if (name === "orders") rows = [db.order];
      if (name === "proofs") rows = db.proofs;
      if (name === "templates") rows = [{ bleed_mm: 3, dpi: 150 }];
      if (name === "order_files") rows = db.files;
      return b;
    };
    b.insert = (p: unknown) => { isInsert = true; payload = p; return b; };
    b.delete = () => { isDelete = true; return b; };
    b.single = async () => ({ data: (rows as unknown[])[0] ?? null, error: null });
    b.maybeSingle = b.single;
    b.then = (res: (v: unknown) => unknown) => Promise.resolve(result()).then(res);
    return b;
  };
  return {
    from: table,
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, bytes: Uint8Array) => {
          db.storage.set(`${bucket}/${path}`, bytes);
          db.uploads.push(`${bucket}/${path}`);
          return { error: null };
        },
        download: async (path: string) => {
          const bytes = db.storage.get(`uploads/${path}`);
          return bytes
            ? { data: new Blob([bytes as BlobPart]), error: null }
            : { data: null, error: { message: "missing" } };
        },
      }),
    },
  } as never;
}

const ph = (key: string, text: string, y: number, h: number, minPt: number, maxPt: number): TextObj => ({
  id: key, type: "text", text, font: "sans", bold: true, color: "#000000",
  size_mm: Math.min(h, maxPt * PT_TO_MM), tracking_mm: 0, align: "center", rotation: 0,
  x: 10, y, w: 160, h: Math.min(h, maxPt * PT_TO_MM),
  placeholder: key, box_w: 160, box_h: h, min_pt: minPt, max_pt: maxPt,
});
const canvas = { background: "#ffffff", objects: [ph("name", "NAME", 15, 20, 8, 40), ph("number", "0", 40, 80, 24, 200)] };

const baseOrder = (csv: boolean) => ({
  id: "o1", order_number: 1042, created_at: "2026-03-14T09:00:00Z", csv_path: null, product_id: "p1",
  config: { width_mm: 180, height_mm: 140 },
  products: { slug: csv ? "race-number" : "custom-sticker", supports_csv_merge: csv },
  designs: { source: "designer" },
});
const mk = (csv: boolean, approved = true): Db => ({
  order: baseOrder(csv), proofs: approved ? [{ id: "pr1", canvas }] : [],
  files: [], storage: new Map(), uploads: [],
});
const isPrintErr = (code: string) => (e: unknown) => e instanceof PrintError && e.code === code;

// ---- naming convention (PRD: OrderID_ProductType_Date_Output) ------------------------
assert.equal(outputName(1042, "race-number", "2026-03-14T09:00:00Z", "merged", "pdf"), "1042_race-number_20260314_merged.pdf");

// ---- approval gate: nothing is produced for an unapproved order ---------------------
let db = mk(false, false);
await assert.rejects(generatePrintFiles(fakeSvc(db), "o1"), isPrintErr("LOCKED"));
assert.equal(db.uploads.length, 0, "no files written when locked");
assert.equal(db.files.length, 0);

// ---- uploaded artwork: nothing to render ---------------------------------------------
db = mk(false);
(db.order.designs as { source: string }).source = "upload";
await assert.rejects(generatePrintFiles(fakeSvc(db), "o1"), isPrintErr("UPLOAD"));

// ---- standard product: PDF + PNG in the order directory ------------------------------
db = mk(false);
let files = await generatePrintFiles(fakeSvc(db), "o1");
assert.deepEqual(files.map((f) => f.name).sort(), [
  "1042_custom-sticker_20260314_print.pdf", "1042_custom-sticker_20260314_print.png",
]);
assert.ok(files.every((f) => f.path.startsWith("orders/1042/")), "grouped in an order-based directory");
assert.deepEqual(db.files.map((f) => f.kind).sort(), ["print_pdf", "print_png"]);
const pdf = db.storage.get("print/orders/1042/1042_custom-sticker_20260314_print.pdf")!;
assert.equal((await PDFDocument.load(pdf)).getPageCount(), 1);

// idempotent: a second call returns the existing files without regenerating
const before = db.uploads.length;
files = await generatePrintFiles(fakeSvc(db), "o1");
assert.equal(db.uploads.length, before, "no re-upload without force");
assert.equal(files.length, 2);

// ---- CSV product ----------------------------------------------------------------------
db = mk(true);
await assert.rejects(generatePrintFiles(fakeSvc(db), "o1"), isPrintErr("CSV"), "csv required");

db = mk(true);
db.order.csv_path = "orders/1042/runners.csv";
db.storage.set("uploads/orders/1042/runners.csv", new TextEncoder().encode(
  "name,number\nAsha Rao,101\nTHIS NAME IS FAR TOO LONG TO EVER FIT IN THE BOX AT ALL OK,102\n"));
await assert.rejects(generatePrintFiles(fakeSvc(db), "o1"),
  (e) => e instanceof PrintError && e.code === "CSV" && e.issues.some((i) => i.row === 3));
assert.equal(db.uploads.length, 0, "nothing generated when the CSV has problems");

db = mk(true);
db.order.csv_path = "orders/1042/runners.csv";
db.storage.set("uploads/orders/1042/runners.csv",
  new TextEncoder().encode("name,number\nAsha Rao,101\nBen Carter,102\nChloe Nguyen,103\n"));
files = await generatePrintFiles(fakeSvc(db), "o1");
assert.deepEqual(files.map((f) => f.name).sort(), [
  "1042_race-number_20260314_manifest.csv", "1042_race-number_20260314_merged.pdf",
  "1042_race-number_20260314_rows.zip", "1042_race-number_20260314_sample.png",
]);

const zip = unzipSync(db.storage.get("print/orders/1042/1042_race-number_20260314_rows.zip")!);
assert.deepEqual(Object.keys(zip).sort(), [
  "1042_race-number_20260314_row0001-Asha_Rao.pdf",
  "1042_race-number_20260314_row0002-Ben_Carter.pdf",
  "1042_race-number_20260314_row0003-Chloe_Nguyen.pdf",
], "one artwork file per row");
for (const bytes of Object.values(zip)) assert.equal((await PDFDocument.load(bytes)).getPageCount(), 1);

const merged = await PDFDocument.load(db.storage.get("print/orders/1042/1042_race-number_20260314_merged.pdf")!);
assert.equal(merged.getPageCount(), 3);
// bleed comes from the template: 180 mm trim + 3 mm bleed each side = 186 mm
assert.ok(Math.abs(merged.getPage(0).getWidth() - (186 * 72) / 25.4) < 0.01);

const manifest = new TextDecoder().decode(db.storage.get("print/orders/1042/1042_race-number_20260314_manifest.csv")!);
assert.ok(manifest.includes('2,3,"Ben Carter"'), manifest);

// template DPI (150 in this fake) reaches the PNG: 186 mm -> 1098 px
const png = db.storage.get("print/orders/1042/1042_race-number_20260314_sample.png")!;
assert.equal(new DataView(png.buffer, png.byteOffset).getUint32(16), Math.round((186 * 150) / 25.4));
assert.deepEqual(db.files.map((f) => f.kind).sort(), ["csv_row", "csv_row", "print_pdf", "print_png"]);

// ---- force regenerate replaces registrations (no duplicates) -------------------------
await generatePrintFiles(fakeSvc(db), "o1", { force: true });
assert.equal(db.files.length, 4, "registrations replaced, not duplicated");

console.log("print files orchestration: all tests passed");
