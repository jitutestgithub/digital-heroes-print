import assert from "node:assert/strict";
import { validateTemplate } from "../src/lib/templates.ts";

const sizing = { default_w_mm: 180, default_h_mm: 140 };
const ph = (over = {}) => ({
  key: "name", x: 10, y: 10, w: 160, h: 20, default_text: "X",
  fit: { shrink_to_fit: true, tracking: 1, min_font: 8, max_font: 40 }, ...over,
});
const ok = { bleed_mm: 3, dpi: 300, placeholders: [ph(), ph({ key: "number", y: 30, h: 80 })] };

assert.deepEqual(validateTemplate(ok, sizing), [], "the seeded bib template is valid");
assert.match(validateTemplate({ ...ok, bleed_mm: 50 }, sizing)[0], /Bleed/);
assert.match(validateTemplate({ ...ok, dpi: 10 }, sizing)[0], /DPI/);
assert.match(validateTemplate({ ...ok, placeholders: [ph({ key: "Bad Key" })] }, sizing)[0], /key/);
assert.match(validateTemplate({ ...ok, placeholders: [ph(), ph()] }, sizing).join(" "), /duplicate/);
assert.match(validateTemplate({ ...ok, placeholders: [ph({ w: 400 })] }, sizing).join(" "), /print area/);
assert.match(validateTemplate({ ...ok, placeholders: [ph({ x: -1 })] }, sizing).join(" "), /positive/);
assert.match(
  validateTemplate({ ...ok, placeholders: [ph({ fit: { shrink_to_fit: true, tracking: 0, min_font: 40, max_font: 8 } })] }, sizing).join(" "),
  /max font/,
);
assert.equal(validateTemplate({ ...ok, placeholders: [] }, sizing).length, 0, "no placeholders is allowed");

// placeholders authored for the rotated orientation of a non-square product are still accepted
assert.deepEqual(validateTemplate({ ...ok, placeholders: [ph({ x: 0, y: 0, w: 140, h: 180 })] }, sizing), []);

console.log("templates: all tests passed");
