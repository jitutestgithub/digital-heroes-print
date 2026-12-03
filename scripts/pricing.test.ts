import assert from "node:assert/strict";
import { quote, PricingError, type ProductConfig } from "../src/lib/pricing.ts";

const cfg: ProductConfig = {
  sizing: { min_w_mm: 10, max_w_mm: 500, min_h_mm: 10, max_h_mm: 500, default_w_mm: 50, default_h_mm: 50 },
  materials: [{ key: "gloss-vinyl", label: "Gloss", multiplier: 1 }],
  orientations: ["portrait"],
  qty: { min: 1, max: 100000 },
  pricing: { base_pence: 12, per_cm2_pence: 0.8, min_order_pence: 500, vat_rate: 0.2,
    discount_tiers: [{ min_qty: 100, percent: 10 }, { min_qty: 500, percent: 20 }] },
};
const s = { width_mm: 50, height_mm: 50, material: "gloss-vinyl" };

// 50x50mm = 25cm2 -> 12 + 25*0.8 = 32p/unit
assert.equal(quote(cfg, { ...s, quantity: 99 }).total_pence, 3168);          // no discount
assert.equal(quote(cfg, { ...s, quantity: 99 }).discount_percent, 0);
assert.equal(quote(cfg, { ...s, quantity: 100 }).discount_percent, 10);      // floor is inclusive
assert.equal(quote(cfg, { ...s, quantity: 100 }).total_pence, 2880);         // 3200 * 0.9
assert.equal(quote(cfg, { ...s, quantity: 500 }).discount_percent, 20);
assert.equal(quote(cfg, { ...s, quantity: 1 }).total_pence, 500);            // min order
assert.equal(quote(cfg, { ...s, quantity: 1 }).min_order_applied, true);
const q = quote(cfg, { ...s, quantity: 100 });
assert.equal(q.net_pence + q.vat_pence, q.total_pence);                       // VAT adds up
assert.equal(quote(cfg, { ...s, quantity: 99 }).next_tier?.min_qty, 100);
assert.throws(() => quote(cfg, { ...s, quantity: 0 }), PricingError);
assert.throws(() => quote(cfg, { ...s, width_mm: 9999, quantity: 5 }), PricingError);
assert.throws(() => quote(cfg, { ...s, material: "gold", quantity: 5 }), PricingError);
assert.throws(() => quote(cfg, { ...s, quantity: 1.5 }), PricingError);
console.log("pricing: all tests passed");
