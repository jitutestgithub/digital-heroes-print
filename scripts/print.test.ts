import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import { readFileSync } from "node:fs";
import { createMeasurer, renderPdf, renderPng, pngSize, MM_TO_PT, type Scene } from "../src/lib/printengine.ts";
import { parseCsv, planMerge, sampleCsv, slug, MAX_CSV_ROWS } from "../src/lib/csvmerge.ts";
import { PT_TO_MM, objectBounds, printArea, insideArea, type DesignObject, type TextObj } from "../src/lib/designer.ts";

const OUT = process.argv[2]; // optional dir to dump files for eyeballing
const measure = await createMeasurer();

// ---- a realistic bib: two placeholders + a free text + a rotated text ----------
const name: TextObj = {
  id: "n", type: "text", text: "RUNNER NAME", font: "sans", bold: true, color: "#111111", size_mm: 12 * PT_TO_MM,
  tracking_mm: 1 * PT_TO_MM, align: "center", rotation: 0, x: 10, y: 10 + (20 - 12 * PT_TO_MM) / 2,
  w: 160, h: 12 * PT_TO_MM, placeholder: "name", box_w: 160, box_h: 20, min_pt: 8, max_pt: 40,
};
const number: TextObj = {
  id: "d", type: "text", text: "123", font: "sans", bold: true, color: "#c0392b", size_mm: 70,
  tracking_mm: 2 * PT_TO_MM, align: "center", rotation: 0, x: 10, y: 35, w: 160, h: 70,
  placeholder: "number", box_w: 160, box_h: 80, min_pt: 24, max_pt: 200,
};
const note: TextObj = {
  id: "f", type: "text", text: "Spring 10K", font: "serif", bold: false, color: "#000000", size_mm: 8,
  tracking_mm: 0, align: "left", rotation: 90, x: 172, y: 40, w: 30, h: 8,
};
const objects: DesignObject[] = [name, number, note];
const scene: Scene = {
  widthMm: 180, heightMm: 140, bleedMm: 3, dpi: 300, background: "#ffffff", objects, images: new Map(),
};

// ---- PDF -----------------------------------------------------------------------
const pdf = await renderPdf([scene], measure);
assert.equal(new TextDecoder().decode(pdf.slice(0, 5)), "%PDF-");
const doc = await PDFDocument.load(pdf);
assert.equal(doc.getPageCount(), 1);
const pg = doc.getPage(0);
const k = MM_TO_PT;
assert.ok(Math.abs(pg.getWidth() - 186 * k) < 0.01 && Math.abs(pg.getHeight() - 146 * k) < 0.01, "media = trim + bleed");
const trim = pg.getTrimBox();
assert.ok(Math.abs(trim.x - 3 * k) < 0.01 && Math.abs(trim.width - 180 * k) < 0.01, "TrimBox set to trim size");
const bleed = pg.getBleedBox();
assert.ok(Math.abs(bleed.width - 186 * k) < 0.01, "BleedBox set");

// ---- PNG -----------------------------------------------------------------------
const png = await renderPng(scene, measure);
assert.deepEqual(Array.from(png.slice(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
const dv = new DataView(png.buffer, png.byteOffset);
const { width, height } = pngSize(scene);
assert.equal(dv.getUint32(16), width); assert.equal(dv.getUint32(20), height);
assert.equal(width, Math.round(186 * 300 / 25.4));                              // 2197 px @300dpi
// pHYs chunk right after IHDR, declaring ~300 dpi
assert.equal(String.fromCharCode(...png.slice(37, 41)), "pHYs");
assert.equal(dv.getUint32(41), Math.round(300 / 0.0254));
const phys = Math.round(dv.getUint32(41) * 0.0254);
assert.ok(Math.abs(phys - 300) <= 1, `dpi ${phys}`);
// the file must still decode after we spliced a chunk in
const { loadImage } = await import("@napi-rs/canvas");
const decoded = await loadImage(Buffer.from(png));
assert.equal(decoded.width, width);

// ---- editor/server metric agreement ---------------------------------------------
// The browser editor, the server validator (pdf-lib) and the PNG renderer (bundled fonts)
// must measure text the same, or "what you approve" != "what is printed".
for (const [fam, file, key, bold] of [
  ["dh-sans-b", "arimo-latin-700-normal.woff", "sans", true],
  ["dh-sans", "arimo-latin-400-normal.woff", "sans", false],
  ["dh-serif", "tinos-latin-400-normal.woff", "serif", false],
  ["dh-mono-b", "cousine-latin-700-normal.woff", "mono", true],
] as const) {
  GlobalFonts.register(readFileSync(`assets/fonts/${file}`), `t-${fam}`);
  const ctx = createCanvas(10, 10).getContext("2d");
  for (const text of ["RUNNER NAME", "1234567890", "Spring 10K", "Wide WWW iii"]) {
    ctx.font = `100px "t-${fam}"`;
    const canvasMm = ctx.measureText(text).width;
    const pdfMm = measure({ font: key, bold, tracking_mm: 0 }, text, 100);
    const diff = Math.abs(canvasMm - pdfMm) / pdfMm;
    assert.ok(diff < 0.012, `${fam} "${text}" canvas ${canvasMm.toFixed(1)} vs pdf ${pdfMm.toFixed(1)} (${(diff * 100).toFixed(2)}%)`);
  }
}

// ---- CSV parse -------------------------------------------------------------------
let csv = parseCsv("﻿Name,Number\r\nAsha Rao,101\r\n\"Ben, Jr\",102\r\n\r\n");
assert.deepEqual(csv.headers, ["name", "number"]);                              // BOM stripped, headers normalised
assert.equal(csv.rows.length, 2);                                               // blank line ignored
assert.equal(csv.rows[1].name, "Ben, Jr");                                      // quoted comma

// ---- CSV merge plan ---------------------------------------------------------------
csv = parseCsv(sampleCsv(["name", "number"]) + "Eleanor Rigby-Featherstonehaugh,99999999999\n");
let plan = planMerge(objects, csv, measure);
assert.deepEqual(plan.matched.sort(), ["name", "number"]);
assert.equal(plan.rows.length, 4);
assert.equal(plan.rows[0].rowNo, 2);                                            // spreadsheet line numbers
const r0num = plan.rows[0].objects.find((o) => o.type === "text" && o.placeholder === "number") as TextObj;
assert.equal(r0num.text, "101");
const longRow = plan.rows[3].objects.find((o) => o.type === "text" && o.placeholder === "number") as TextObj;
assert.ok(longRow.size_mm < r0num.size_mm, "long value shrinks");
assert.ok(measure(longRow, longRow.text, longRow.size_mm) <= 160 + 1e-6, "and fits the box");
assert.equal(plan.issues.length, 0);
// every merged row stays inside the printable area
const area = printArea(180, 140);
for (const r of plan.rows) for (const o of r.objects.filter((x) => x.type === "text" && (x as TextObj).placeholder))
  assert.ok(insideArea(objectBounds({ ...o, w: (o as TextObj).box_w ?? o.w }), area), `row ${r.rowNo} inside area`);

// problems are reported with line numbers, not skipped
csv = parseCsv("name,number\nOK,1\nA VERY VERY VERY LONG LONG NAME THAT CANNOT POSSIBLY FIT IN THE BOX,2\nEmoji 😀,3\n");
plan = planMerge(objects, csv, measure);
assert.ok(plan.issues.some((i) => i.row === 3), "long value reported on line 3");
assert.ok(plan.issues.some((i) => i.row === 4 && /characters/.test(i.message)), "unencodable char reported on line 4");
assert.equal(plan.rows.length, 3, "all rows still planned so the report is complete");

plan = planMerge(objects, parseCsv("foo,bar\n1,2\n"), measure);
assert.ok(plan.issues[0].message.includes("Expected column"), "no matching column is an error");
plan = planMerge(objects, parseCsv("number\n1\n2\n"), measure);
assert.deepEqual(plan.missing, ["name"]);                                       // missing column keeps design text
assert.equal(plan.issues.length, 0);
const many = "number\n" + Array.from({ length: MAX_CSV_ROWS + 1 }, (_, i) => i).join("\n");
assert.ok(planMerge(objects, parseCsv(many), measure).issues[0].message.includes("Too many rows"));
assert.equal(slug("Asha Rao / ../x"), "Asha_Rao_x");                            // path-safe

// ---- merged PDF: one page per row ------------------------------------------------
plan = planMerge(objects, parseCsv(sampleCsv(["name", "number"])), measure);
const merged = await renderPdf(plan.rows.map((r) => ({ ...scene, objects: r.objects })), measure);
assert.equal((await PDFDocument.load(merged)).getPageCount(), 3);

// ---- shapes: filled rectangle + outlined ellipse, rotated, in both PDF and PNG ------------------
{
  const shapes: DesignObject[] = [
    { id: "r", type: "shape", shape: "rect", fill: "#ff0000", stroke: "#000000", stroke_mm: 0, rotation: 0, x: 10, y: 10, w: 40, h: 20 },
    { id: "e", type: "shape", shape: "ellipse", fill: "none", stroke: "#0000ff", stroke_mm: 2, rotation: 30, x: 60, y: 20, w: 50, h: 30 },
  ];
  const sc: Scene = { widthMm: 120, heightMm: 80, bleedMm: 3, dpi: 150, background: "#ffffff", objects: shapes, images: new Map() };
  const sp = await renderPdf([sc], measure);
  assert.equal((await PDFDocument.load(sp)).getPageCount(), 1);
  const img = await loadImage(Buffer.from(await renderPng(sc, measure)));
  const cv = createCanvas(img.width, img.height); const cx = cv.getContext("2d"); cx.drawImage(img, 0, 0);
  const px = (mmX: number, mmY: number) => Array.from(cx.getImageData(Math.round((mmX + 3) * 150 / 25.4), Math.round((mmY + 3) * 150 / 25.4), 1, 1).data);
  assert.deepEqual(px(30, 20).slice(0, 3), [255, 0, 0], "rectangle is filled red");
  assert.deepEqual(px(100, 70).slice(0, 3), [255, 255, 255], "empty area stays background");
  assert.deepEqual(px(74.15, 45.49).slice(0, 3), [255, 255, 255], "ellipse with no fill is hollow in the middle");
}

if (OUT) {
  writeFileSync(`${OUT}/bib.pdf`, pdf);
  writeFileSync(`${OUT}/bib.png`, png);
  writeFileSync(`${OUT}/merged.pdf`, merged);
}
console.log("print engine: all tests passed");
