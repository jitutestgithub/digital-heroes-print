/**
 * Print engine — server-side rendering of an approved design into production files.
 *
 * PURE (no database, no storage): takes a Scene, returns bytes. That keeps it unit-testable
 * and lets the same code serve single orders and CSV merges.
 *
 * One layout, two renderers:
 *   - PDF (vector, pdf-lib standard fonts) with MediaBox = trim + bleed, TrimBox + BleedBox set
 *   - PNG (raster at the product's DPI, @napi-rs/canvas) with the DPI written into the file
 * Both draw from the SAME coordinates and text metrics, so they agree with each other and with
 * what `/api/designs` validated (it measures with the same pdf-lib fonts).
 */
import { PDFDocument, StandardFonts, degrees, rgb, setCharacterSpacing, type PDFFont } from "pdf-lib";
import { createCanvas, GlobalFonts, loadImage } from "@napi-rs/canvas";
import { readFileSync } from "node:fs";
import path from "node:path";
import { PT_TO_MM, type DesignObject, type FontKey, type TextObj } from "./designer.ts";

export const MM_TO_PT = 72 / 25.4;

export type RenderImage = { kind: "png" | "jpg"; bytes: Uint8Array };

export type Scene = {
  widthMm: number;         // trim size
  heightMm: number;
  bleedMm: number;
  dpi: number;
  background: string;      // #rrggbb, extends through the bleed
  objects: DesignObject[];
  images: Map<string, RenderImage>; // by object id
};

/**
 * Where the baseline sits inside a text box of height = font size (line-height 1).
 * Derived from each font's ascent/descent (Arial/Times New Roman/Courier New metrics,
 * which Helvetica/Times/Courier and the bundled Arimo/Tinos/Cousine all share).
 */
const BASELINE: Record<FontKey, number> = {
  sans: 0.5 + (0.905 - 0.212) / 2,
  serif: 0.5 + (0.891 - 0.216) / 2,
  mono: 0.5 + (0.833 - 0.3) / 2,
};

const STANDARD: Record<FontKey, [StandardFonts, StandardFonts]> = {
  sans: [StandardFonts.Helvetica, StandardFonts.HelveticaBold],
  serif: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold],
  mono: [StandardFonts.Courier, StandardFonts.CourierBold],
};

const hexToRgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

// ---------------------------------------------------------------- measuring
export type Measure = (
  o: Pick<TextObj, "font" | "bold" | "tracking_mm">, text: string, sizeMm: number,
) => number;

/** Text width in mm using the exact PDF fonts. Throws if a character can't be encoded. */
export async function createMeasurer(): Promise<Measure> {
  const doc = await PDFDocument.create();
  const fonts = new Map<string, PDFFont>();
  for (const k of Object.keys(STANDARD) as FontKey[])
    for (const b of [0, 1]) fonts.set(`${k}${b}`, await doc.embedFont(STANDARD[k][b]));
  return (o, text, sizeMm) =>
    fonts.get(`${o.font}${o.bold ? 1 : 0}`)!.widthOfTextAtSize(text, sizeMm / PT_TO_MM) * PT_TO_MM +
    o.tracking_mm * [...text].length;
}

/** Horizontal offset of the text inside its box, per alignment. */
function textLayout(o: TextObj, widthMm: number) {
  const boxW = o.placeholder && o.box_w ? o.box_w : widthMm;
  const dx = o.align === "center" ? (boxW - widthMm) / 2 : o.align === "right" ? boxW - widthMm : 0;
  return { dx, baseline: o.size_mm * BASELINE[o.font] };
}

// ---------------------------------------------------------------- PDF
/** Draw one scene as a page of `doc`. */
async function drawPdfPage(doc: PDFDocument, fonts: Map<string, PDFFont>, s: Scene, measure: Measure) {
  const k = MM_TO_PT;
  const totalW = s.widthMm + 2 * s.bleedMm, totalH = s.heightMm + 2 * s.bleedMm;
  const page = doc.addPage([totalW * k, totalH * k]);
  page.setTrimBox(s.bleedMm * k, s.bleedMm * k, s.widthMm * k, s.heightMm * k);
  page.setBleedBox(0, 0, totalW * k, totalH * k);

  page.drawRectangle({ x: 0, y: 0, width: totalW * k, height: totalH * k, color: hexToRgb(s.background) });

  // design space (trim origin, y down, mm) -> PDF space (media origin, y up, pt)
  const toPdf = (x: number, y: number) => ({ x: (s.bleedMm + x) * k, y: (totalH - s.bleedMm - y) * k });
  // object-local point -> design space (rotation clockwise about the object's top-left)
  const place = (o: { x: number; y: number; rotation: number }, lx: number, ly: number) => {
    const r = (o.rotation * Math.PI) / 180, c = Math.cos(r), sn = Math.sin(r);
    return toPdf(o.x + lx * c - ly * sn, o.y + lx * sn + ly * c);
  };

  for (const o of s.objects) {
    if (o.type === "text") {
      if (!o.text) continue;
      const font = fonts.get(`${o.font}${o.bold ? 1 : 0}`)!;
      const { dx, baseline } = textLayout(o, measure(o, o.text, o.size_mm));
      const p = place(o, dx, baseline);
      if (o.tracking_mm) page.pushOperators(setCharacterSpacing(o.tracking_mm * k));
      page.drawText(o.text, {
        x: p.x, y: p.y, size: o.size_mm * k, font, color: hexToRgb(o.color),
        rotate: degrees(-o.rotation), // design rotation is clockwise; PDF's is counter-clockwise
      });
      if (o.tracking_mm) page.pushOperators(setCharacterSpacing(0));
    } else if (o.type === "shape") {
      const hasFill = o.fill !== "none", hasLine = o.stroke_mm > 0;
      if (!hasFill && !hasLine) continue;
      const common = {
        ...(hasFill ? { color: hexToRgb(o.fill) } : {}),
        ...(hasLine ? { borderColor: hexToRgb(o.stroke), borderWidth: o.stroke_mm * k } : {}),
        rotate: degrees(-o.rotation),
      };
      if (o.shape === "rect") {
        const bl = place(o, 0, o.h); // rectangles are anchored at their bottom-left corner
        page.drawRectangle({ x: bl.x, y: bl.y, width: o.w * k, height: o.h * k, ...common });
      } else {
        const c = place(o, o.w / 2, o.h / 2);
        page.drawEllipse({ x: c.x, y: c.y, xScale: (o.w / 2) * k, yScale: (o.h / 2) * k, ...common });
      }
    } else {
      const img = s.images.get(o.id);
      if (!img) throw new Error(`Image ${o.name} is missing from the scene`);
      const embedded = img.kind === "png" ? await doc.embedPng(img.bytes) : await doc.embedJpg(img.bytes);
      const bl = place(o, 0, o.h); // PDF images are anchored at their bottom-left corner
      page.drawImage(embedded, {
        x: bl.x, y: bl.y, width: o.w * k, height: o.h * k, rotate: degrees(-o.rotation),
      });
    }
  }
}

async function pdfFonts(doc: PDFDocument) {
  const fonts = new Map<string, PDFFont>();
  for (const key of Object.keys(STANDARD) as FontKey[])
    for (const b of [0, 1]) fonts.set(`${key}${b}`, await doc.embedFont(STANDARD[key][b]));
  return fonts;
}

/** One PDF containing one page per scene. */
export async function renderPdf(scenes: Scene[], measure: Measure, title = "Print file"): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setProducer("Digital Heroes print engine");
  const fonts = await pdfFonts(doc);
  for (const s of scenes) await drawPdfPage(doc, fonts, s, measure);
  return doc.save();
}

// ---------------------------------------------------------------- PNG
const FONT_FILES: Record<string, string> = {
  "dh-sans": "arimo-latin-400-normal.woff", "dh-sans-b": "arimo-latin-700-normal.woff",
  "dh-serif": "tinos-latin-400-normal.woff", "dh-serif-b": "tinos-latin-700-normal.woff",
  "dh-mono": "cousine-latin-400-normal.woff", "dh-mono-b": "cousine-latin-700-normal.woff",
};
let fontsReady = false;
function ensureFonts() {
  if (fontsReady) return;
  const dir = path.join(process.cwd(), "assets", "fonts"); // traced into the serverless bundle (next.config)
  for (const [family, file] of Object.entries(FONT_FILES)) GlobalFonts.register(readFileSync(path.join(dir, file)), family);
  fontsReady = true;
}

/** CRC-32 for PNG chunks. */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
const crc32 = (buf: Uint8Array) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

/** Writes a pHYs chunk so print software knows the real resolution. */
export function setPngDpi(png: Uint8Array, dpi: number): Uint8Array {
  const ppm = Math.round(dpi / 0.0254);
  const data = new Uint8Array(9);
  const dv = new DataView(data.buffer);
  dv.setUint32(0, ppm); dv.setUint32(4, ppm); data[8] = 1; // unit = metre
  const typeAndData = new Uint8Array(4 + 9);
  typeAndData.set([0x70, 0x48, 0x59, 0x73]); // "pHYs"
  typeAndData.set(data, 4);
  const chunk = new Uint8Array(4 + typeAndData.length + 4);
  const cdv = new DataView(chunk.buffer);
  cdv.setUint32(0, 9);
  chunk.set(typeAndData, 4);
  cdv.setUint32(4 + typeAndData.length, crc32(typeAndData));
  const insertAt = 8 + 25; // 8-byte signature + IHDR chunk (4+4+13+4)
  const out = new Uint8Array(png.length + chunk.length);
  out.set(png.subarray(0, insertAt)); out.set(chunk, insertAt); out.set(png.subarray(insertAt), insertAt + chunk.length);
  return out;
}

export function pngSize(s: Scene) {
  const pxPerMm = s.dpi / 25.4;
  return {
    width: Math.round((s.widthMm + 2 * s.bleedMm) * pxPerMm),
    height: Math.round((s.heightMm + 2 * s.bleedMm) * pxPerMm),
  };
}

export async function renderPng(s: Scene, measure: Measure): Promise<Uint8Array> {
  ensureFonts();
  const pxPerMm = s.dpi / 25.4;
  const { width, height } = pngSize(s);
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.scale(pxPerMm, pxPerMm);            // from here on, 1 unit = 1 mm
  ctx.translate(s.bleedMm, s.bleedMm);    // origin = trim corner, like the editor
  ctx.fillStyle = s.background;
  ctx.fillRect(-s.bleedMm, -s.bleedMm, s.widthMm + 2 * s.bleedMm, s.heightMm + 2 * s.bleedMm);

  for (const o of s.objects) {
    ctx.save();
    ctx.translate(o.x, o.y);
    ctx.rotate((o.rotation * Math.PI) / 180);
    if (o.type === "text") {
      if (o.text) {
        const { dx, baseline } = textLayout(o, measure(o, o.text, o.size_mm));
        ctx.font = `${o.size_mm}px "dh-${o.font}${o.bold ? "-b" : ""}"`;
        ctx.fillStyle = o.color;
        ctx.textBaseline = "alphabetic";
        ctx.textAlign = "left";
        ctx.letterSpacing = `${o.tracking_mm}px`;
        ctx.fillText(o.text, dx, baseline);
      }
    } else if (o.type === "shape") {
      ctx.beginPath();
      if (o.shape === "rect") ctx.rect(0, 0, o.w, o.h);
      else ctx.ellipse(o.w / 2, o.h / 2, o.w / 2, o.h / 2, 0, 0, Math.PI * 2);
      if (o.fill !== "none") { ctx.fillStyle = o.fill; ctx.fill(); }
      if (o.stroke_mm > 0) { ctx.strokeStyle = o.stroke; ctx.lineWidth = o.stroke_mm; ctx.stroke(); }
    } else {
      const img = s.images.get(o.id);
      if (!img) throw new Error(`Image ${o.name} is missing from the scene`);
      ctx.drawImage(await loadImage(Buffer.from(img.bytes)), 0, 0, o.w, o.h);
    }
    ctx.restore();
  }
  return setPngDpi(canvas.toBuffer("image/png"), s.dpi);
}
