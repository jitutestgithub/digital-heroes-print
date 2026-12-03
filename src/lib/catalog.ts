import { createPublicClient } from "@/lib/supabase/server";
import type { ProductConfig } from "@/lib/pricing";
import type { PlaceholderDef } from "@/lib/designer";

export type Division = { slug: string; name: string; tagline: string | null; is_live: boolean };
export type Product = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  supports_csv_merge: boolean;
  config: ProductConfig;
  division_slug: string;
};

export const hasSupabase = () =>
  Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);

/**
 * Local fallback mirrors supabase/seed.sql so the storefront renders before a
 * Supabase project is connected (and in previews). With env set, the database
 * is the single source of truth and this is never used.
 */
const FALLBACK_DIVISIONS: Division[] = [
  { slug: "labels-stickers", name: "Labels & Stickers", tagline: "Any size, cut to order", is_live: true },
  { slug: "race-numbers", name: "Race & Event Numbers", tagline: "Bulk bibs from one CSV", is_live: true },
  { slug: "mtb-boards", name: "MTB Boards", tagline: "Trail-tough number boards", is_live: true },
  { slug: "stamps", name: "Stamps", tagline: "Crisp custom stamps", is_live: true },
  { slug: "trophies", name: "Trophies", tagline: "Engraved recognition", is_live: true },
  { slug: "laser-cut", name: "Laser-cut Work", tagline: "Precision, any material", is_live: true },
];

const FALLBACK_PRODUCTS: Product[] = [
  {
    id: "local-sticker",
    slug: "custom-sticker",
    name: "Custom Sticker",
    description: "Die-cut stickers in any size. Pick material and quantity — price updates instantly.",
    supports_csv_merge: false,
    division_slug: "labels-stickers",
    config: {
      sizing: { min_w_mm: 10, max_w_mm: 500, min_h_mm: 10, max_h_mm: 500, default_w_mm: 50, default_h_mm: 50 },
      materials: [
        { key: "gloss-vinyl", label: "Gloss vinyl", multiplier: 1.0 },
        { key: "matt-vinyl", label: "Matt vinyl", multiplier: 1.1 },
        { key: "holographic", label: "Holographic", multiplier: 1.6 },
      ],
      orientations: ["portrait", "landscape"],
      qty: { min: 1, max: 100000 },
      pricing: {
        base_pence: 12, per_cm2_pence: 0.8, min_order_pence: 500, vat_rate: 0.2,
        discount_tiers: [{ min_qty: 100, percent: 10 }, { min_qty: 500, percent: 20 }, { min_qty: 1000, percent: 30 }],
      },
    },
  },
  {
    id: "local-bib",
    slug: "race-number",
    name: "Race Number Bib",
    description: "Event bibs with per-runner names and numbers merged from a CSV.",
    supports_csv_merge: true,
    division_slug: "race-numbers",
    config: {
      sizing: { min_w_mm: 100, max_w_mm: 300, min_h_mm: 80, max_h_mm: 250, default_w_mm: 180, default_h_mm: 140 },
      materials: [
        { key: "tyvek", label: "Tyvek (tear-proof)", multiplier: 1.0 },
        { key: "paper", label: "Coated paper", multiplier: 0.7 },
      ],
      orientations: ["landscape", "portrait"],
      qty: { min: 10, max: 50000 },
      pricing: {
        base_pence: 20, per_cm2_pence: 0.25, min_order_pence: 1500, vat_rate: 0.2,
        discount_tiers: [{ min_qty: 100, percent: 10 }, { min_qty: 500, percent: 18 }, { min_qty: 2000, percent: 25 }],
      },
    },
  },
  {
    id: "local-mtb", slug: "mtb-board", name: "MTB Number Board",
    description: "Weatherproof trail number boards. Add a CSV for rider names and numbers.",
    supports_csv_merge: true, division_slug: "mtb-boards",
    config: {
      sizing: { min_w_mm: 120, max_w_mm: 300, min_h_mm: 100, max_h_mm: 250, default_w_mm: 200, default_h_mm: 160 },
      materials: [
        { key: "corriflute", label: "Corriflute 3mm", multiplier: 1 },
        { key: "aluminium", label: "Aluminium composite", multiplier: 1.9 },
        { key: "pvc", label: "Rigid PVC", multiplier: 1.4 },
      ],
      orientations: ["landscape", "portrait"],
      qty: { min: 1, max: 5000 },
      pricing: {
        base_pence: 150, per_cm2_pence: 0.35, min_order_pence: 1200, vat_rate: 0.2,
        discount_tiers: [{ min_qty: 25, percent: 8 }, { min_qty: 100, percent: 15 }, { min_qty: 500, percent: 25 }],
      },
    },
  },
  {
    id: "local-stamp", slug: "custom-stamp", name: "Custom Stamp",
    description: "Crisp self-inking stamps in any size, from a signature block to a full address.",
    supports_csv_merge: false, division_slug: "stamps",
    config: {
      sizing: { min_w_mm: 15, max_w_mm: 100, min_h_mm: 10, max_h_mm: 70, default_w_mm: 47, default_h_mm: 18 },
      materials: [
        { key: "self-inking", label: "Self-inking", multiplier: 1 },
        { key: "pre-inked", label: "Pre-inked (long life)", multiplier: 1.35 },
        { key: "wood-handle", label: "Wooden handle", multiplier: 0.8 },
      ],
      orientations: ["landscape", "portrait"],
      qty: { min: 1, max: 1000 },
      pricing: {
        base_pence: 600, per_cm2_pence: 2.2, min_order_pence: 800, vat_rate: 0.2,
        discount_tiers: [{ min_qty: 10, percent: 10 }, { min_qty: 50, percent: 18 }, { min_qty: 200, percent: 28 }],
      },
    },
  },
  {
    id: "local-trophy", slug: "engraved-trophy", name: "Engraved Trophy Plaque",
    description: "Engraved plaques and awards. Choose the material, add your wording.",
    supports_csv_merge: false, division_slug: "trophies",
    config: {
      sizing: { min_w_mm: 60, max_w_mm: 300, min_h_mm: 40, max_h_mm: 250, default_w_mm: 150, default_h_mm: 100 },
      materials: [
        { key: "acrylic", label: "Clear acrylic", multiplier: 1 },
        { key: "brass", label: "Brushed brass", multiplier: 1.8 },
        { key: "walnut", label: "Walnut wood", multiplier: 1.5 },
      ],
      orientations: ["landscape", "portrait"],
      qty: { min: 1, max: 500 },
      pricing: {
        base_pence: 900, per_cm2_pence: 1.1, min_order_pence: 1500, vat_rate: 0.2,
        discount_tiers: [{ min_qty: 10, percent: 8 }, { min_qty: 50, percent: 16 }, { min_qty: 150, percent: 24 }],
      },
    },
  },
  {
    id: "local-laser", slug: "laser-cut-sign", name: "Laser-cut Shape",
    description: "Precision laser-cut signs, tags and shapes in your choice of material.",
    supports_csv_merge: false, division_slug: "laser-cut",
    config: {
      sizing: { min_w_mm: 20, max_w_mm: 600, min_h_mm: 20, max_h_mm: 600, default_w_mm: 100, default_h_mm: 100 },
      materials: [
        { key: "acrylic", label: "Coloured acrylic 3mm", multiplier: 1 },
        { key: "birch", label: "Birch plywood 3mm", multiplier: 0.9 },
        { key: "mdf", label: "MDF 3mm", multiplier: 0.7 },
      ],
      orientations: ["landscape", "portrait"],
      qty: { min: 1, max: 5000 },
      pricing: {
        base_pence: 250, per_cm2_pence: 0.9, min_order_pence: 1000, vat_rate: 0.2,
        discount_tiers: [{ min_qty: 25, percent: 8 }, { min_qty: 100, percent: 15 }, { min_qty: 500, percent: 25 }],
      },
    },
  },
];

export async function getDivisions(): Promise<Division[]> {
  if (!hasSupabase()) return FALLBACK_DIVISIONS;
  const sb = createPublicClient();
  const { data, error } = await sb
    .from("divisions")
    .select("slug,name,tagline,is_live")
    .order("sort_order");
  if (error || !data?.length) return FALLBACK_DIVISIONS;
  return data;
}

type ProductRow = Omit<Product, "division_slug"> & { divisions: { slug: string } | null };

export async function getProducts(): Promise<Product[]> {
  if (!hasSupabase()) return FALLBACK_PRODUCTS;
  const sb = createPublicClient();
  const { data, error } = await sb
    .from("products")
    .select("id,slug,name,description,supports_csv_merge,config,divisions(slug)")
    .eq("is_active", true)
    .returns<ProductRow[]>();
  if (error || !data?.length) return FALLBACK_PRODUCTS;
  return data.map(({ divisions, ...p }) => ({ ...p, division_slug: divisions?.slug ?? "" }));
}

/** Resolves by product slug OR division slug, so tiles can link by division. */
export async function getProduct(slug: string): Promise<Product | null> {
  const all = await getProducts();
  return all.find((p) => p.slug === slug) ?? all.find((p) => p.division_slug === slug) ?? null;
}

// ---------------------------------------------------------------------------
// Templates (print spec + placeholder fitting rules)
// ---------------------------------------------------------------------------
export type Template = {
  name: string;
  bleed_mm: number;
  dpi: number;
  placeholders: PlaceholderDef[];
};

// mirrors supabase/seed.sql
const FALLBACK_TEMPLATES: Record<string, Template> = {
  "custom-sticker": {
    name: "Blank sticker", bleed_mm: 2, dpi: 300,
    placeholders: [{
      key: "headline", x: 5, y: 15, w: 40, h: 20, default_text: "Your text",
      fit: { shrink_to_fit: true, tracking: 0, min_font: 6, max_font: 72 },
    }],
  },
  "race-number": {
    name: "Standard bib", bleed_mm: 3, dpi: 300,
    placeholders: [
      { key: "name", x: 10, y: 10, w: 160, h: 20, default_text: "RUNNER NAME",
        fit: { shrink_to_fit: true, tracking: 1, min_font: 8, max_font: 40 } },
      { key: "number", x: 10, y: 30, w: 160, h: 80, default_text: "123",
        fit: { shrink_to_fit: true, tracking: 2, min_font: 24, max_font: 200 } },
    ],
  },
  "mtb-board": {
    name: "MTB board", bleed_mm: 3, dpi: 300,
    placeholders: [
      { key: "name", x: 10, y: 10, w: 180, h: 24, default_text: "RIDER NAME",
        fit: { shrink_to_fit: true, tracking: 1, min_font: 8, max_font: 40 } },
      { key: "number", x: 10, y: 34, w: 180, h: 110, default_text: "42",
        fit: { shrink_to_fit: true, tracking: 2, min_font: 24, max_font: 220 } },
    ],
  },
  "custom-stamp": {
    name: "Stamp face", bleed_mm: 1, dpi: 300,
    placeholders: [
      { key: "line1", x: 1, y: 1, w: 45, h: 8, default_text: "YOUR NAME",
        fit: { shrink_to_fit: true, tracking: 1, min_font: 4, max_font: 24 } },
      { key: "line2", x: 1, y: 9, w: 45, h: 7, default_text: "Company Ltd",
        fit: { shrink_to_fit: true, tracking: 0, min_font: 3, max_font: 18 } },
    ],
  },
  "engraved-trophy": {
    name: "Engraved plaque", bleed_mm: 2, dpi: 300,
    placeholders: [
      { key: "title", x: 8, y: 10, w: 134, h: 25, default_text: "CHAMPION",
        fit: { shrink_to_fit: true, tracking: 2, min_font: 8, max_font: 60 } },
      { key: "winner", x: 8, y: 40, w: 134, h: 30, default_text: "Winner Name",
        fit: { shrink_to_fit: true, tracking: 1, min_font: 6, max_font: 40 } },
      { key: "year", x: 8, y: 76, w: 134, h: 14, default_text: "2026",
        fit: { shrink_to_fit: true, tracking: 1, min_font: 6, max_font: 24 } },
    ],
  },
  "laser-cut-sign": {
    name: "Laser-cut shape", bleed_mm: 1, dpi: 300,
    placeholders: [
      { key: "label", x: 5, y: 35, w: 90, h: 30, default_text: "Your text",
        fit: { shrink_to_fit: true, tracking: 1, min_font: 6, max_font: 60 } },
    ],
  },
};

export async function getTemplate(product: Product): Promise<Template> {
  const fallback = FALLBACK_TEMPLATES[product.slug] ??
    { name: "Blank", bleed_mm: 3, dpi: 300, placeholders: [] };
  if (!hasSupabase()) return fallback;
  const sb = createPublicClient();
  const { data } = await sb
    .from("templates")
    .select("name,bleed_mm,dpi,placeholders")
    .eq("product_id", product.id)
    .eq("is_active", true)
    .limit(1)
    .maybeSingle();
  return data ? { ...data, bleed_mm: Number(data.bleed_mm) } : fallback;
}

// ---------------------------------------------------------------------------
// Work gallery (PRD §12: "gallery of real work organised by product family")
// ---------------------------------------------------------------------------
export type GalleryItem = { title: string; image_url: string; division_slug: string };

export async function getGallery(): Promise<GalleryItem[]> {
  if (!hasSupabase()) return [];
  const sb = createPublicClient();
  const { data } = await sb
    .from("gallery_items")
    .select("title,image_url,divisions(slug)")
    .order("sort_order")
    .returns<{ title: string; image_url: string; divisions: { slug: string } | null }[]>();
  return (data ?? []).map((g) => ({ title: g.title, image_url: g.image_url, division_slug: g.divisions?.slug ?? "" }));
}
