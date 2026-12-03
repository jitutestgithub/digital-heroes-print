import { NextResponse } from "next/server";
import { PDFDocument, StandardFonts, type PDFFont } from "pdf-lib";
import { z } from "zod";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { getProduct, getTemplate } from "@/lib/catalog";
import { sniff } from "@/lib/sniff";
import { PricingError, validateSelection } from "@/lib/pricing";
import {
  FONTS, PT_TO_MM, insideArea, objectBounds, placeholderBox, printArea,
  type DesignObject, type TextObj,
} from "@/lib/designer";

export const runtime = "nodejs";

const MAX_FILE = 10 * 1024 * 1024; // 10 MB per file
const MAX_OBJECTS = 40;
const MAX_IMAGES = 12;

const num = z.number().min(-10000).max(10000);
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

const baseObj = { id: z.string().min(1).max(40), x: num, y: num, w: num, h: num, rotation: num };
const textObj = z.object({
  ...baseObj,
  type: z.literal("text"),
  text: z.string().max(120),
  font: z.enum(["sans", "serif", "mono"]),
  bold: z.boolean(),
  color: hex,
  size_mm: z.number().min(1).max(300),
  tracking_mm: z.number().min(-5).max(20),
  align: z.enum(["left", "center", "right"]),
  placeholder: z.string().max(40).optional(),
});
const imageObj = z.object({ ...baseObj, type: z.literal("image"), name: z.string().max(120) });
const shapeObj = z.object({
  ...baseObj,
  type: z.literal("shape"),
  shape: z.enum(["rect", "ellipse"]),
  fill: z.union([hex, z.literal("none")]),
  stroke: hex,
  stroke_mm: z.number().min(0).max(20),
});

const payloadSchema = z.object({
  product_slug: z.string().min(1).max(80),
  source: z.enum(["designer", "upload"]),
  selection: z.object({
    width_mm: z.number(), height_mm: z.number(),
    material: z.string().max(60), quantity: z.number(), orientation: z.string().max(20),
  }),
  background: hex.optional(),
  objects: z.array(z.discriminatedUnion("type", [textObj, imageObj, shapeObj])).max(MAX_OBJECTS).optional(),
});

class Bad extends Error {}
const bad = (m: string) => new Bad(m);

const ext = (name: string) => name.split(".").pop()?.toLowerCase() ?? "";

async function readFile(f: FormDataEntryValue | null, label: string): Promise<{ file: File; buf: Uint8Array }> {
  if (!(f instanceof File) || f.size === 0) throw bad(`${label} is missing`);
  if (f.size > MAX_FILE) throw bad(`${label} is larger than 10 MB`);
  return { file: f, buf: new Uint8Array(await f.arrayBuffer()) };
}

/** Server-side text measurement using the exact PDF fonts the print engine will embed. */
async function loadFonts() {
  const doc = await PDFDocument.create();
  const get = (key: keyof typeof FONTS, bold: boolean): Promise<PDFFont> => {
    const map = {
      sans: [StandardFonts.Helvetica, StandardFonts.HelveticaBold],
      serif: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold],
      mono: [StandardFonts.Courier, StandardFonts.CourierBold],
    }[key];
    return doc.embedFont(map[bold ? 1 : 0]);
  };
  return get;
}

export async function POST(request: Request) {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in" }, { status: 401 });
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY)
    return NextResponse.json({ error: "Server storage is not configured" }, { status: 500 });

  try {
    const form = await request.formData();
    const raw = form.get("payload");
    if (typeof raw !== "string") throw bad("Missing payload");
    let parsed: z.infer<typeof payloadSchema>;
    try {
      parsed = payloadSchema.parse(JSON.parse(raw));
    } catch {
      throw bad("Malformed design data");
    }

    const product = await getProduct(parsed.product_slug);
    if (!product) throw bad("Unknown product");
    const sel = parsed.selection;
    try {
      validateSelection(product.config, { ...sel });
    } catch (e) {
      throw bad(e instanceof PricingError ? e.message : "Invalid options");
    }
    if (!product.config.orientations.includes(sel.orientation as "portrait" | "landscape"))
      throw bad("Unknown orientation");

    const template = await getTemplate(product);
    const area = printArea(sel.width_mm, sel.height_mm);
    const designId = crypto.randomUUID();
    const base = `designs/${user.id}/${designId}`;
    const sbAdmin = createServiceClient();
    const upload = async (path: string, buf: Uint8Array, contentType: string) => {
      const { error } = await sbAdmin.storage.from("uploads").upload(path, buf, { contentType, upsert: false });
      if (error) throw new Error(`Storage error: ${error.message}`);
    };

    let canvas: { objects: DesignObject[]; background: string } | null = null;
    let uploadPath: string | null = null;
    let previewPath: string | null = null;

    if (parsed.source === "upload") {
      // ---------- finished artwork: PDF / SVG / AI / PNG ----------
      const { file, buf } = await readFile(form.get("artwork"), "Artwork file");
      const e = ext(file.name);
      const types: Record<string, { kind: "png" | "pdf" | "svg" | "ai"; mime: string }> = {
        png: { kind: "png", mime: "image/png" }, pdf: { kind: "pdf", mime: "application/pdf" },
        svg: { kind: "svg", mime: "image/svg+xml" }, ai: { kind: "ai", mime: "application/postscript" },
      };
      const t = types[e];
      if (!t) throw bad("Artwork must be PDF, SVG, AI or PNG");
      if (!sniff(buf, t.kind)) throw bad(`File content does not look like a valid .${e}`);
      uploadPath = `${base}/artwork.${e}`;
      await upload(uploadPath, buf, t.mime); // content-type forced from our map, not the client
    } else {
      // ---------- in-browser designer: re-validate EVERYTHING server-side ----------
      const objects = (parsed.objects ?? []) as DesignObject[];
      const getFont = await loadFonts();
      const images = objects.filter((o) => o.type === "image");
      if (images.length > MAX_IMAGES) throw bad(`At most ${MAX_IMAGES} images`);

      const clean: DesignObject[] = [];
      for (const [i, o] of objects.entries()) {
        const label = `Object ${i + 1}`;
        if (o.type === "text") {
          const t: TextObj = { ...o };
          let pdfFont: PDFFont;
          try {
            pdfFont = await getFont(t.font, t.bold);
            // authoritative measurement: replaces whatever width the client claimed
            const widthMm = pdfFont.widthOfTextAtSize(t.text, t.size_mm / PT_TO_MM) * PT_TO_MM +
              t.tracking_mm * [...t.text].length;
            t.w = widthMm;
          } catch {
            throw bad(`${label}: text contains characters the print fonts can't render`);
          }
          t.h = t.size_mm;
          if (t.placeholder) {
            const ph = template.placeholders.find((p) => p.key === t.placeholder);
            if (!ph) throw bad(`${label}: unknown placeholder`);
            const box = placeholderBox(ph, product.config.sizing, sel.orientation, sel.width_mm, sel.height_mm);
            // fitting rules come from the TEMPLATE, never from the client
            if (t.size_mm < ph.fit.min_font * PT_TO_MM - 0.01 || t.size_mm > ph.fit.max_font * PT_TO_MM + 0.01)
              throw bad(`${label}: font size outside the allowed ${ph.fit.min_font}–${ph.fit.max_font}pt range`);
            if (t.w > box.w + 0.05) throw bad(`${label}: text does not fit its area — shorten it`);
            t.box_w = box.w; t.box_h = box.h;
            t.min_pt = ph.fit.min_font; t.max_pt = ph.fit.max_font;
            t.w = box.w; // aligned within the box
          }
          if (!insideArea(objectBounds(t), area))
            throw bad(`${label} is outside the printable area`);
          clean.push(t);
        } else if (o.type === "shape") {
          if (o.w <= 0 || o.h <= 0) throw bad(`${label}: invalid size`);
          if (!insideArea(objectBounds(o), area)) throw bad(`${label} is outside the printable area`);
          clean.push({ ...o });
        } else {
          if (o.w <= 0 || o.h <= 0) throw bad(`${label}: invalid size`);
          if (!insideArea(objectBounds(o), area)) throw bad(`${label} is outside the printable area`);
          const { buf, file } = await readFile(form.get(`img_${o.id}`), `Image "${o.name}"`);
          const kind = sniff(buf, "png") ? "png" : sniff(buf, "jpg") ? "jpg" : null;
          if (!kind) throw bad(`Image "${o.name}" must be a PNG or JPG`);
          const path = `${base}/img-${clean.length}.${kind}`;
          await upload(path, buf, kind === "png" ? "image/png" : "image/jpeg");
          void file;
          clean.push({ ...o, src: undefined, path });
        }
      }

      const { buf: previewBuf } = await readFile(form.get("preview"), "Preview");
      if (!sniff(previewBuf, "png")) throw bad("Preview must be a PNG");
      previewPath = `${base}/preview.png`;
      await upload(previewPath, previewBuf, "image/png");
      canvas = { objects: clean, background: parsed.background ?? "#ffffff" };
    }

    // Insert as the USER so RLS (user_id = auth.uid()) is the final authority.
    const { error } = await sb.from("designs").insert({
      id: designId,
      user_id: user.id,
      product_id: product.id,
      name: `${product.name} · ${new Date().toISOString().slice(0, 10)}`,
      source: parsed.source,
      canvas,
      config: sel,
      upload_path: uploadPath,
      preview_path: previewPath,
    });
    if (error) throw new Error(error.message);

    return NextResponse.json({ id: designId });
  } catch (e) {
    if (e instanceof Bad) return NextResponse.json({ error: e.message }, { status: 400 });
    console.error("[api/designs]", e);
    return NextResponse.json({ error: "Could not save design" }, { status: 500 });
  }
}
