/**
 * Shared designer geometry + fitting rules.
 *
 * Imported by BOTH the browser editor and the server (design validation now,
 * print-file / CSV merge later) so "what you see" and "what is printed/accepted"
 * cannot drift. All units are millimetres; origin is the TRIM top-left corner.
 * Rotation is degrees clockwise around an object's top-left (Konva convention).
 */

export const SAFE_MM = 3;                 // inset from trim edge; nothing printable beyond it
export const PT_TO_MM = 25.4 / 72;

/**
 * Only fonts that map 1:1 onto PDF standard fonts, so the server can measure
 * and embed exactly what the customer saw (Arial≡Helvetica, Times New Roman≡Times,
 * Courier New≡Courier have identical metrics). Trade-off documented in DECISIONS.md.
 */
export const FONTS = {
  sans: { label: "Sans (Helvetica)", css: "Helvetica, Arial, sans-serif", pdf: "Helvetica" },
  serif: { label: "Serif (Times)", css: "'Times New Roman', Times, serif", pdf: "TimesRoman" },
  mono: { label: "Mono (Courier)", css: "'Courier New', Courier, monospace", pdf: "Courier" },
} as const;
export type FontKey = keyof typeof FONTS;

export type Rect = { x: number; y: number; w: number; h: number };
export type Box = Rect & { rotation: number };

type Base = { id: string } & Box;

export type TextObj = Base & {
  type: "text";
  text: string;
  font: FontKey;
  bold: boolean;
  color: string;          // #rrggbb
  size_mm: number;        // font size
  tracking_mm: number;    // extra letter spacing
  align: "left" | "center" | "right";
  // template placeholder (auto-fit) fields
  placeholder?: string;   // template placeholder key
  box_w?: number;         // fitting box
  box_h?: number;
  min_pt?: number;
  max_pt?: number;
};

export type ImageObj = Base & {
  type: "image";
  name: string;
  src?: string;           // data URL in the browser only; replaced by a storage path server-side
  path?: string;
};

/** Simple vector shape. Drawn identically by the editor, the PDF and the PNG engines. */
export type ShapeObj = Base & {
  type: "shape";
  shape: "rect" | "ellipse";
  fill: string;           // #rrggbb, or "none"
  stroke: string;         // #rrggbb
  stroke_mm: number;      // 0 = no outline
};

export type DesignObject = TextObj | ImageObj | ShapeObj;

export type PlaceholderDef = {
  key: string; x: number; y: number; w: number; h: number; default_text: string;
  fit: { shrink_to_fit: boolean; tracking: number; min_font: number; max_font: number };
};

/** Axis-aligned bounding rectangle of a (possibly rotated) box. */
export function objectBounds(b: Box): Rect {
  const r = (b.rotation * Math.PI) / 180;
  const c = Math.cos(r), s = Math.sin(r);
  const xs: number[] = [], ys: number[] = [];
  for (const [px, py] of [[0, 0], [b.w, 0], [b.w, b.h], [0, b.h]]) {
    xs.push(b.x + px * c - py * s);
    ys.push(b.y + px * s + py * c);
  }
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/** The only region customers can place artwork in: trim inset by the safe margin. */
export function printArea(w: number, h: number, safe = SAFE_MM): Rect {
  const m = Math.min(safe, Math.min(w, h) / 4); // tiny products get a proportionally smaller margin
  return { x: m, y: m, w: w - 2 * m, h: h - 2 * m };
}

export function insideArea(r: Rect, a: Rect, eps = 0.05): boolean {
  return r.x >= a.x - eps && r.y >= a.y - eps &&
    r.x + r.w <= a.x + a.w + eps && r.y + r.h <= a.y + a.h + eps;
}

/** Translation that pulls `r` back inside `a` (min edge wins if r is larger than a). */
export function clampShift(r: Rect, a: Rect): { dx: number; dy: number } {
  let dx = 0, dy = 0;
  if (r.x + r.w > a.x + a.w) dx = a.x + a.w - (r.x + r.w);
  if (r.x + dx < a.x) dx = a.x - r.x;
  if (r.y + r.h > a.y + a.h) dy = a.y + a.h - (r.y + r.h);
  if (r.y + dy < a.y) dy = a.y - r.y;
  return { dx, dy };
}

/**
 * Shrink-to-fit: the largest font size (mm) in [minPt, maxPt] whose text fits the box.
 * `widthAt` is injected so the browser (Konva) and server (pdf-lib) share this logic.
 * If even the minimum doesn't fit, returns the minimum with fits=false — callers must
 * surface that, never silently overflow.
 */
export function fitFontSize(o: {
  widthAt: (sizeMm: number) => number;
  boxW: number; boxH: number; minPt: number; maxPt: number;
}): { size_mm: number; fits: boolean } {
  const lo0 = o.minPt * PT_TO_MM;
  const hi0 = Math.min(o.maxPt * PT_TO_MM, o.boxH); // single line, line-height 1
  const ok = (s: number) => o.widthAt(s) <= o.boxW + 1e-6 && s <= o.boxH + 1e-6;
  if (hi0 >= lo0 && ok(hi0)) return { size_mm: hi0, fits: true };
  if (!ok(lo0)) return { size_mm: lo0, fits: false };
  let lo = lo0, hi = Math.max(hi0, lo0);
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) lo = mid; else hi = mid;
  }
  return { size_mm: lo, fits: true };
}

/**
 * Templates are authored against the product's DEFAULT size. When the customer picks
 * another size/orientation, placeholder boxes scale proportionally to it.
 */
export function placeholderBox(
  ph: PlaceholderDef,
  sizing: { default_w_mm: number; default_h_mm: number },
  orientation: string,
  w: number, h: number,
): Rect {
  const long = Math.max(sizing.default_w_mm, sizing.default_h_mm);
  const short = Math.min(sizing.default_w_mm, sizing.default_h_mm);
  const refW = orientation === "portrait" ? short : long;
  const refH = orientation === "portrait" ? long : short;
  const sx = w / refW, sy = h / refH;
  return { x: ph.x * sx, y: ph.y * sy, w: ph.w * sx, h: ph.h * sy };
}
