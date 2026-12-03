import type { PlaceholderDef } from "./designer.ts";

export type TemplateInput = { bleed_mm: number; dpi: number; placeholders: PlaceholderDef[] };

/**
 * Pure validation for admin template edits (shared by the API route and unit tests).
 * Placeholders are authored at the product's DEFAULT size (DECISIONS 7e), in either orientation,
 * so each must sit inside the default print area (or its rotated twin). Returns human-readable
 * problems; an empty list means valid.
 */
export function validateTemplate(t: TemplateInput, sizing: { default_w_mm: number; default_h_mm: number }): string[] {
  const errs: string[] = [];
  if (!(t.bleed_mm >= 0 && t.bleed_mm <= 10)) errs.push("Bleed must be between 0 and 10 mm.");
  if (!Number.isInteger(t.dpi) || t.dpi < 72 || t.dpi > 1200) errs.push("DPI must be a whole number from 72 to 1200.");
  if (t.placeholders.length > 12) errs.push("At most 12 placeholders per template.");

  const W = sizing.default_w_mm, H = sizing.default_h_mm;
  const seen = new Set<string>();
  for (const p of t.placeholders) {
    const name = p.key || "(no key)";
    if (!/^[a-z][a-z0-9_]{0,31}$/.test(p.key))
      errs.push(`${name}: key must be lowercase letters, digits or _ (it is matched to CSV column headers).`);
    if (seen.has(p.key)) errs.push(`${name}: duplicate key.`);
    seen.add(p.key);

    if (!(p.w > 0 && p.h > 0 && p.x >= 0 && p.y >= 0)) {
      errs.push(`${name}: position and size must be positive.`);
    } else {
      const right = p.x + p.w, bottom = p.y + p.h, eps = 1e-6;
      const fitsAsIs = right <= W + eps && bottom <= H + eps;
      const fitsRotated = right <= H + eps && bottom <= W + eps;
      if (!fitsAsIs && !fitsRotated) errs.push(`${name}: sticks out of the ${W}×${H} mm print area.`);
    }
    if (!(p.fit.min_font > 0 && p.fit.max_font >= p.fit.min_font)) errs.push(`${name}: max font must be at least the min font.`);
    if (p.fit.max_font > 1000) errs.push(`${name}: max font is unreasonably large.`);
    if (!(p.fit.tracking >= -5 && p.fit.tracking <= 50)) errs.push(`${name}: tracking must be between -5 and 50.`);
    if (p.default_text.length > 200) errs.push(`${name}: default text is too long.`);
  }
  return errs;
}
