import assert from "node:assert/strict";
import {
  objectBounds, printArea, insideArea, clampShift, fitFontSize, placeholderBox, PT_TO_MM,
} from "../src/lib/designer.ts";

const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} !~ ${b}`);

// --- bounds -----------------------------------------------------------
let b = objectBounds({ x: 5, y: 5, w: 10, h: 2, rotation: 0 });
assert.deepEqual([b.x, b.y, b.w, b.h], [5, 5, 10, 2]);
b = objectBounds({ x: 5, y: 5, w: 10, h: 2, rotation: 90 }); // rotates about top-left -> spans x 3..5
near(b.x, 3); near(b.y, 5); near(b.w, 2); near(b.h, 10);
b = objectBounds({ x: 0, y: 0, w: 10, h: 10, rotation: 45 });
near(b.w, 10 * Math.SQRT2);

// --- print area -------------------------------------------------------
const a = printArea(50, 50);
assert.deepEqual(a, { x: 3, y: 3, w: 44, h: 44 });
const tiny = printArea(10, 10);
near(tiny.x, 2.5); // margin shrinks so tiny products still have a printable area
assert.ok(tiny.w > 0);

assert.equal(insideArea({ x: 3, y: 3, w: 44, h: 44 }, a), true);
assert.equal(insideArea({ x: 2, y: 3, w: 44, h: 44 }, a), false);
assert.equal(insideArea({ x: 3, y: 3, w: 45, h: 44 }, a), false);

// --- clamp ------------------------------------------------------------
let s = clampShift({ x: -5, y: 10, w: 10, h: 10 }, a);
assert.deepEqual([s.dx, s.dy], [8, 0]);
s = clampShift({ x: 40, y: 40, w: 10, h: 10 }, a);
assert.deepEqual([s.dx, s.dy], [-3, -3]);
s = clampShift({ x: 10, y: 10, w: 5, h: 5 }, a);
assert.deepEqual([s.dx, s.dy], [0, 0]);

// --- shrink-to-fit ----------------------------------------------------
// fake font: every glyph is 0.6em wide
const widthAt = (text: string) => (size: number) => text.length * 0.6 * size;
let r = fitFontSize({ widthAt: widthAt("123"), boxW: 160, boxH: 80, minPt: 24, maxPt: 200 });
assert.equal(r.fits, true);
near(r.size_mm, Math.min(200 * PT_TO_MM, 80)); // short text -> capped by max font / box height
r = fitFontSize({ widthAt: widthAt("1234567890123456"), boxW: 100, boxH: 80, minPt: 8, maxPt: 200 });
assert.equal(r.fits, true);
assert.ok(widthAt("1234567890123456")(r.size_mm) <= 100 + 1e-6);          // actually fits
assert.ok(widthAt("1234567890123456")(r.size_mm * 1.02) > 100);            // and is near the largest that does
r = fitFontSize({ widthAt: widthAt("A VERY LONG RUNNER NAME INDEED"), boxW: 20, boxH: 10, minPt: 8, maxPt: 40 });
assert.equal(r.fits, false);                                                // can't fit even at min -> reported
near(r.size_mm, 8 * PT_TO_MM);

// --- placeholder scaling ----------------------------------------------
const sizing = { default_w_mm: 180, default_h_mm: 140 };
const ph = { key: "n", x: 10, y: 30, w: 160, h: 80, default_text: "1",
  fit: { shrink_to_fit: true, tracking: 0, min_font: 8, max_font: 100 } };
let box = placeholderBox(ph, sizing, "landscape", 180, 140);
assert.deepEqual(box, { x: 10, y: 30, w: 160, h: 80 });                     // default size = unchanged
box = placeholderBox(ph, sizing, "landscape", 360, 280);
assert.deepEqual(box, { x: 20, y: 60, w: 320, h: 160 });                    // scales with size
box = placeholderBox(ph, sizing, "portrait", 140, 180);
near(box.w, 160 * (140 / 140)); near(box.h, 80 * (180 / 180) );             // portrait reference is swapped, so unchanged

console.log("designer: all tests passed");
