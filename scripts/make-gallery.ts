/**
 * Renders the sample "work" images in public/gallery/ using the platform's OWN print engine, so
 * the gallery shows genuine engine output (not stock art) and nothing external is needed.
 * Re-run with:  node --experimental-strip-types scripts/make-gallery.ts
 * These are samples, not photos of customer jobs; admins can replace them with real photos.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { createMeasurer, renderPng, type Scene } from "../src/lib/printengine.ts";
import type { DesignObject, TextObj } from "../src/lib/designer.ts";

const measure = await createMeasurer();
const OUT = new URL("../public/gallery/", import.meta.url);
mkdirSync(OUT, { recursive: true });

type T = Partial<TextObj> & { text: string; x: number; y: number; w: number; size_mm: number; color: string };
let n = 0;
// The engine places free (non-placeholder) text at its x, so centre it here against its real measured width.
const text = (t: T): TextObj => {
  const o: TextObj = { id: `t${n++}`, type: "text", font: "sans", bold: true, tracking_mm: 0, align: "center", rotation: 0, h: t.size_mm * 1.2, ...t };
  if (o.align === "center") o.x = t.x + (t.w - measure(o, o.text, o.size_mm)) / 2;
  return o;
};

type Job = { file: string; stage: string; w: number; h: number; bg: string; objects: DesignObject[] };
const jobs: Job[] = [
  { file: "labels-stickers-1", stage: "#e4efe6", w: 70, h: 45, bg: "#2f7d4f", objects: [
    text({ text: "FRESH BAKED", x: 0, y: 8, w: 70, size_mm: 8, color: "#ffffff" }),
    text({ text: "small batch · since 2019", x: 0, y: 26, w: 70, size_mm: 4, color: "#e4efe6", bold: false })] },
  { file: "labels-stickers-2", stage: "#f3e4d0", w: 60, h: 60, bg: "#c9803a", objects: [
    text({ text: "HELLO", x: 0, y: 14, w: 60, size_mm: 13, color: "#12170f" }),
    text({ text: "my name is", x: 0, y: 36, w: 60, size_mm: 5, color: "#12170f", bold: false })] },
  { file: "race-numbers-1", stage: "#e9e4d6", w: 180, h: 140, bg: "#ffffff", objects: [
    text({ text: "ASHA RAO", x: 10, y: 12, w: 160, size_mm: 11, color: "#12170f", tracking_mm: 1 }),
    text({ text: "247", x: 10, y: 34, w: 160, size_mm: 78, color: "#2f7d4f" })] },
  { file: "race-numbers-2", stage: "#dfe6ee", w: 180, h: 140, bg: "#12170f", objects: [
    text({ text: "SPRING 10K", x: 10, y: 12, w: 160, size_mm: 11, color: "#c9803a", tracking_mm: 1 }),
    text({ text: "1042", x: 10, y: 34, w: 160, size_mm: 70, color: "#ffffff" })] },
  { file: "mtb-boards-1", stage: "#e6e9df", w: 200, h: 160, bg: "#c9803a", objects: [
    text({ text: "RIDER NAME", x: 10, y: 12, w: 180, size_mm: 13, color: "#12170f", tracking_mm: 1 }),
    text({ text: "42", x: 10, y: 38, w: 180, size_mm: 92, color: "#12170f" })] },
  { file: "mtb-boards-2", stage: "#dde8e3", w: 200, h: 160, bg: "#2f7d4f", objects: [
    text({ text: "ENDURO CUP", x: 10, y: 12, w: 180, size_mm: 13, color: "#ffffff", tracking_mm: 1 }),
    text({ text: "7", x: 10, y: 38, w: 180, size_mm: 92, color: "#ffffff" })] },
  { file: "stamps-1", stage: "#efe7dc", w: 47, h: 18, bg: "#faf7f1", objects: [
    text({ text: "APPROVED", x: 1, y: 3, w: 45, size_mm: 6.5, color: "#b3261e", tracking_mm: 0.4 }),
    text({ text: "Digital Heroes Print", x: 1, y: 11, w: 45, size_mm: 3, color: "#b3261e", bold: false })] },
  { file: "stamps-2", stage: "#e3e8ef", w: 47, h: 18, bg: "#faf7f1", objects: [
    text({ text: "A. Rao", x: 1, y: 2, w: 45, size_mm: 6, color: "#1f3a8a", font: "serif" }),
    text({ text: "Studio · London", x: 1, y: 11, w: 45, size_mm: 3, color: "#1f3a8a", bold: false })] },
  { file: "trophies-1", stage: "#ece6d8", w: 150, h: 100, bg: "#12170f", objects: [
    text({ text: "CHAMPION", x: 8, y: 10, w: 134, size_mm: 17, color: "#d9a441", tracking_mm: 1.5 }),
    text({ text: "Winner Name", x: 8, y: 40, w: 134, size_mm: 13, color: "#f4f0e8", font: "serif", bold: false }),
    text({ text: "2026", x: 8, y: 70, w: 134, size_mm: 8, color: "#d9a441" })] },
  { file: "trophies-2", stage: "#e2e8e6", w: 150, h: 100, bg: "#6b4a2b", objects: [
    text({ text: "PLAYER OF THE YEAR", x: 8, y: 14, w: 134, size_mm: 10, color: "#f4e3c2", tracking_mm: 1 }),
    text({ text: "J. Singh", x: 8, y: 42, w: 134, size_mm: 16, color: "#ffffff", font: "serif", bold: false })] },
  { file: "laser-cut-1", stage: "#eee5d5", w: 100, h: 100, bg: "#d9b98a", objects: [
    text({ text: "WELCOME", x: 4, y: 36, w: 92, size_mm: 13, color: "#3b2a17", tracking_mm: 1 })] },
  { file: "laser-cut-2", stage: "#dfe9ee", w: 120, h: 70, bg: "#2f7d4f", objects: [
    text({ text: "OPEN", x: 4, y: 12, w: 112, size_mm: 30, color: "#ffffff" }),
    text({ text: "Mon–Sat · 9 to 5", x: 4, y: 48, w: 112, size_mm: 7, color: "#e4efe6", bold: false })] },
];

for (const j of jobs) {
  const scene: Scene = { widthMm: j.w, heightMm: j.h, bleedMm: 0, dpi: 200, background: j.bg, objects: j.objects, images: new Map() };
  const art = await loadImage(Buffer.from(await renderPng(scene, measure)));

  // product shot: the real print file, centred on a soft tinted stage with a drop shadow
  const S = 640, c = createCanvas(S, S), g = c.getContext("2d");
  g.fillStyle = j.stage; g.fillRect(0, 0, S, S);
  const k = Math.min((S * 0.74) / art.width, (S * 0.74) / art.height);
  const w = art.width * k, h = art.height * k;
  g.shadowColor = "rgba(18,23,15,0.28)"; g.shadowBlur = 28; g.shadowOffsetY = 14;
  g.drawImage(art, (S - w) / 2, (S - h) / 2, w, h);
  writeFileSync(new URL(`${j.file}.png`, OUT), c.toBuffer("image/png"));
  console.log("wrote", j.file, `${Math.round(w)}x${Math.round(h)}`);
}
