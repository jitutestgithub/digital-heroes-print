/**
 * Pricing engine — PURE functions, no I/O, so it runs identically in the
 * browser (live calculator) and on the server (checkout re-computes the price;
 * the client-supplied price is never trusted).
 *
 * All money is integer pence. Totals are VAT-INCLUSIVE (PRD §5).
 */

export type DiscountTier = { min_qty: number; percent: number };

export type ProductConfig = {
  sizing: {
    min_w_mm: number; max_w_mm: number;
    min_h_mm: number; max_h_mm: number;
    default_w_mm: number; default_h_mm: number;
  };
  materials: { key: string; label: string; multiplier: number }[];
  orientations: ("portrait" | "landscape")[];
  qty: { min: number; max: number };
  pricing: {
    base_pence: number;        // flat per-unit cost
    per_cm2_pence: number;     // area-driven cost per unit
    min_order_pence: number;   // floor for the whole order
    discount_tiers: DiscountTier[];
    vat_rate: number;          // e.g. 0.2
  };
};

export type Selection = {
  width_mm: number;
  height_mm: number;
  material: string;
  quantity: number;
};

export type Quote = {
  unit_price_pence: number;     // after discount, VAT-inclusive, rounded for display
  discount_percent: number;
  total_pence: number;          // VAT-inclusive line total
  vat_pence: number;            // VAT portion contained in total
  net_pence: number;            // total - vat
  min_order_applied: boolean;
  next_tier: DiscountTier | null; // nudge: "order N more to save X%"
};

export class PricingError extends Error {}

/** Highest tier whose floor the quantity reaches; 0% if none. */
export function discountFor(qty: number, tiers: DiscountTier[]): number {
  return tiers
    .filter((t) => qty >= t.min_qty)
    .reduce((best, t) => Math.max(best, t.percent), 0);
}

export function validateSelection(cfg: ProductConfig, s: Selection): void {
  const { sizing, qty } = cfg;
  if (!Number.isFinite(s.width_mm) || !Number.isFinite(s.height_mm) || !Number.isFinite(s.quantity))
    throw new PricingError("Invalid numbers");
  if (s.width_mm < sizing.min_w_mm || s.width_mm > sizing.max_w_mm)
    throw new PricingError(`Width must be ${sizing.min_w_mm}–${sizing.max_w_mm} mm`);
  if (s.height_mm < sizing.min_h_mm || s.height_mm > sizing.max_h_mm)
    throw new PricingError(`Height must be ${sizing.min_h_mm}–${sizing.max_h_mm} mm`);
  if (!Number.isInteger(s.quantity) || s.quantity < qty.min || s.quantity > qty.max)
    throw new PricingError(`Quantity must be a whole number ${qty.min}–${qty.max}`);
  if (!cfg.materials.some((m) => m.key === s.material))
    throw new PricingError("Unknown material");
}

export function quote(cfg: ProductConfig, s: Selection): Quote {
  validateSelection(cfg, s);
  const material = cfg.materials.find((m) => m.key === s.material)!;
  const p = cfg.pricing;

  const areaCm2 = (s.width_mm * s.height_mm) / 100;
  // unit price before discount (still fractional pence — rounded ONCE at the end)
  const unitRaw = (p.base_pence + areaCm2 * p.per_cm2_pence) * material.multiplier;

  const discount = discountFor(s.quantity, p.discount_tiers);
  const lineRaw = unitRaw * s.quantity * (1 - discount / 100);

  let total = Math.round(lineRaw);
  const minApplied = total < p.min_order_pence;
  if (minApplied) total = p.min_order_pence;

  const net = Math.round(total / (1 + p.vat_rate));
  const next =
    [...p.discount_tiers]
      .sort((a, b) => a.min_qty - b.min_qty)
      .find((t) => t.min_qty > s.quantity) ?? null;

  return {
    unit_price_pence: Math.round(total / s.quantity),
    discount_percent: discount,
    total_pence: total,
    vat_pence: total - net,
    net_pence: net,
    min_order_applied: minApplied,
    next_tier: next,
  };
}

export const formatMoney = (pence: number, currency = "GBP") =>
  new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(pence / 100);
