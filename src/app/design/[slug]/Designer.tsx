"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type Konva from "konva";
import { formatMoney, quote, type ProductConfig } from "@/lib/pricing";
import {
  FONTS, PT_TO_MM, clampShift, fitFontSize, insideArea, objectBounds, placeholderBox, printArea,
  type DesignObject, type FontKey, type ImageObj, type ShapeObj, type TextObj,
} from "@/lib/designer";
import type { Template } from "@/lib/catalog";

type KonvaT = typeof Konva;
type Sel = { w: number; h: number; m: string; q: number; o: string };
type Props = {
  product: { slug: string; name: string; config: ProductConfig };
  sel: Sel;
  template: Template;
  loggedIn: boolean;
};

const ARTWORK_EXT = ["pdf", "svg", "ai", "png"];
const MAX_FILE = 10 * 1024 * 1024;
const uid = () => Math.random().toString(36).slice(2, 10);

// ---------------------------------------------------------------- text helpers
/** Measure with Konva itself so layout in the editor matches what is rendered. */
function measure(K: KonvaT, o: Pick<TextObj, "text" | "font" | "bold" | "tracking_mm">, sizeMm: number) {
  const t = new K.Text({
    text: o.text || " ", fontSize: sizeMm, fontFamily: FONTS[o.font].css,
    fontStyle: o.bold ? "bold" : "normal", letterSpacing: o.tracking_mm, wrap: "none",
  });
  return t.width();
}

/** Recompute derived geometry (size/width/height) after any text change. */
function relayout(K: KonvaT, o: TextObj): TextObj {
  if (o.placeholder && o.box_w != null && o.box_h != null) {
    const cy = o.y + o.h / 2;
    const { size_mm } = fitFontSize({
      widthAt: (s) => measure(K, o, s), boxW: o.box_w, boxH: o.box_h,
      minPt: o.min_pt ?? 6, maxPt: o.max_pt ?? 200,
    });
    return { ...o, size_mm, h: size_mm, y: cy - size_mm / 2, w: o.box_w };
  }
  return { ...o, w: measure(K, o, o.size_mm), h: o.size_mm };
}

type Nodes = { nodes: Map<string, Konva.Shape>; bg: Konva.Rect };

/** Draws background + objects. Used by the live editor AND the PNG export so they are identical. */
function drawScene(
  K: KonvaT, layer: Konva.Layer,
  o: { objects: DesignObject[]; bg: string; W: number; H: number; bleed: number; imgs: Map<string, HTMLImageElement> },
): Nodes {
  const bg = new K.Rect({
    x: -o.bleed, y: -o.bleed, width: o.W + 2 * o.bleed, height: o.H + 2 * o.bleed, fill: o.bg, name: "bg",
  });
  layer.add(bg);
  const nodes = new Map<string, Konva.Shape>();
  for (const ob of o.objects) {
    let n: Konva.Shape | null = null;
    if (ob.type === "text") {
      n = new K.Text({
        x: ob.x, y: ob.y, rotation: ob.rotation, text: ob.text, fontSize: ob.size_mm,
        fontFamily: FONTS[ob.font].css, fontStyle: ob.bold ? "bold" : "normal", fill: ob.color,
        letterSpacing: ob.tracking_mm, align: ob.align, wrap: "none",
        width: ob.placeholder ? ob.box_w : undefined,
      });
    } else if (ob.type === "shape") {
      const look = {
        fill: ob.fill === "none" ? undefined : ob.fill,
        stroke: ob.stroke_mm > 0 ? ob.stroke : undefined, strokeWidth: ob.stroke_mm,
        rotation: ob.rotation, hitStrokeWidth: Math.max(ob.stroke_mm, 2),
      };
      n = ob.shape === "rect"
        ? new K.Rect({ x: ob.x, y: ob.y, width: ob.w, height: ob.h, ...look })
        // ellipse is centre-based in Konva; the offset keeps x/y as the top-left like every other object
        : new K.Ellipse({
            x: ob.x, y: ob.y, radiusX: ob.w / 2, radiusY: ob.h / 2, offsetX: -ob.w / 2, offsetY: -ob.h / 2, ...look,
          });
    } else {
      const img = o.imgs.get(ob.id);
      if (img) n = new K.Image({ image: img, x: ob.x, y: ob.y, width: ob.w, height: ob.h, rotation: ob.rotation });
    }
    if (n) { layer.add(n); nodes.set(ob.id, n); }
  }
  return { nodes, bg };
}

const boxOf = (n: Konva.Node) => ({
  x: n.x(), y: n.y(), w: n.width() * n.scaleX(), h: n.height() * n.scaleY(), rotation: n.rotation(),
});

// ---------------------------------------------------------------- component
export default function Designer({ product, sel, template, loggedIn }: Props) {
  const router = useRouter();
  const { w: W, h: H } = sel;
  const bleed = template.bleed_mm;
  const area = useMemo(() => printArea(W, H), [W, H]);
  const draftKey = `dh-draft:${product.slug}:${W}x${H}:${sel.o}`;

  const [K, setK] = useState<KonvaT | null>(null);
  const [objects, setObjects] = useState<DesignObject[]>([]);
  const [bg, setBg] = useState("#ffffff");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState(false);
  const [tab, setTab] = useState<"designer" | "upload">("designer");
  const [artwork, setArtwork] = useState<File | null>(null);
  const [scale, setScale] = useState(4);
  const [ready, setReady] = useState(false);
  const [imgTick, setImgTick] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const wrapRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage | null>(null);
  const layerRef = useRef<Konva.Layer | null>(null);
  const imgs = useRef(new Map<string, HTMLImageElement>());

  const price = useMemo(() => {
    try {
      return quote(product.config, { width_mm: W, height_mm: H, material: sel.m, quantity: sel.q });
    } catch { return null; }
  }, [product.config, W, H, sel.m, sel.q]);

  // Konva touches `window`, so load it only in the browser.
  useEffect(() => {
    let alive = true;
    import("konva").then((m) => alive && setK(() => m.default));
    return () => { alive = false; };
  }, []);

  // -------- initial content: saved draft (survives login redirect) or template placeholders
  useEffect(() => {
    if (!K || ready) return;
    let init: DesignObject[] | null = null;
    try {
      const raw = localStorage.getItem(draftKey);
      if (raw) {
        const d = JSON.parse(raw);
        if (Array.isArray(d.objects)) {
          init = d.objects;
          // localStorage is browser-only, so restoring a draft must happen after mount
          // eslint-disable-next-line react-hooks/set-state-in-effect
          if (typeof d.bg === "string") setBg(d.bg);
        }
      }
    } catch { /* storage unavailable — start fresh */ }
    if (!init) {
      init = template.placeholders.map((ph): TextObj => {
        const box = placeholderBox(ph, product.config.sizing, sel.o, W, H);
        const base: TextObj = {
          id: uid(), type: "text", text: ph.default_text, font: "sans", bold: true, color: "#000000",
          size_mm: 5, tracking_mm: ph.fit.tracking * PT_TO_MM, align: "center", rotation: 0,
          x: box.x, y: box.y + box.h / 2, w: box.w, h: 5,
          placeholder: ph.key, box_w: box.w, box_h: box.h, min_pt: ph.fit.min_font, max_pt: ph.fit.max_font,
        };
        return relayout(K, base);
      });
    }
    setObjects(init);
    setReady(true);
  }, [K, ready, draftKey, template, product.config.sizing, sel.o, W, H]);

  // -------- persist draft
  useEffect(() => {
    if (!ready) return;
    try { localStorage.setItem(draftKey, JSON.stringify({ objects, bg })); } catch { /* quota */ }
  }, [objects, bg, ready, draftKey]);

  // -------- (re)load images that came from a draft
  useEffect(() => {
    for (const o of objects) {
      if (o.type === "image" && o.src && !imgs.current.has(o.id)) {
        const im = new Image();
        im.onload = () => { imgs.current.set(o.id, im); setImgTick((t) => t + 1); };
        im.src = o.src;
      }
    }
  }, [objects]);

  // -------- stage lifecycle + responsive scale
  useEffect(() => {
    if (!K || !hostRef.current || !wrapRef.current) return;
    const stage = new K.Stage({ container: hostRef.current, width: 10, height: 10 });
    const layer = new K.Layer();
    stage.add(layer);
    stageRef.current = stage; layerRef.current = layer;

    const fit = () => {
      if (!wrapRef.current) return; // observer can fire after unmount
      const cw = wrapRef.current.clientWidth - 24;
      const totalW = W + 2 * bleed, totalH = H + 2 * bleed;
      setScale(Math.max(0.5, Math.min(cw / totalW, 520 / totalH)));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(wrapRef.current);
    return () => { ro.disconnect(); stage.destroy(); stageRef.current = null; layerRef.current = null; };
  }, [K, W, H, bleed]);

  // -------- render
  const patch = useCallback((id: string, fn: (o: DesignObject) => DesignObject) => {
    setObjects((prev) => prev.map((o) => (o.id === id ? fn(o) : o)));
  }, []);

  useEffect(() => {
    const stage = stageRef.current, layer = layerRef.current;
    if (!K || !stage || !layer) return;
    stage.size({ width: (W + 2 * bleed) * scale, height: (H + 2 * bleed) * scale });
    stage.scale({ x: scale, y: scale });
    layer.destroyChildren();
    layer.position({ x: bleed, y: bleed }); // objects live in trim coordinates

    const { nodes, bg: bgRect } = drawScene(K, layer, { objects, bg, W, H, bleed, imgs: imgs.current });

    if (previewMode) {
      // trimmed view: mask the bleed so the customer sees the finished piece
      const paper = "#e9e3d6";
      const m = (x: number, y: number, w: number, h: number) =>
        layer.add(new K.Rect({ x, y, width: w, height: h, fill: paper, listening: false }));
      m(-bleed, -bleed, W + 2 * bleed, bleed); m(-bleed, H, W + 2 * bleed, bleed);
      m(-bleed, 0, bleed, H); m(W, 0, bleed, H);
    } else {
      const line = (r: { x: number; y: number; w: number; h: number }, stroke: string, dash?: number[]) =>
        layer.add(new K.Rect({
          x: r.x, y: r.y, width: r.w, height: r.h, stroke, strokeWidth: 1, strokeScaleEnabled: false,
          dash, listening: false,
        }));
      line({ x: -bleed, y: -bleed, w: W + 2 * bleed, h: H + 2 * bleed }, "#d04a3a", [4, 3]); // bleed
      line({ x: 0, y: 0, w: W, h: H }, "#12170f");                                            // trim
      line(area, "#2f7d4f", [3, 3]);                                                          // printable area

      nodes.forEach((node, id) => {
        node.draggable(true);
        node.on("click tap", () => setSelectedId(id));
        const guides: Konva.Line[] = [];
        const clearGuides = () => { while (guides.length) guides.pop()!.destroy(); };
        node.on("dragmove", () => {
          clearGuides();
          const sh = clampShift(objectBounds(boxOf(node)), area);
          if (sh.dx || sh.dy) node.position({ x: node.x() + sh.dx, y: node.y() + sh.dy });
          // snap the object's centre to the printable area's centre, and show a guide
          const b = objectBounds(boxOf(node));
          const cx = area.x + area.w / 2, cy = area.y + area.h / 2, snap = 1.2;
          const guide = (pts: number[]) => {
            const ln = new K.Line({ points: pts, stroke: "#d04a3a", strokeWidth: 1, strokeScaleEnabled: false, dash: [4, 3], listening: false });
            layer.add(ln); guides.push(ln);
          };
          if (Math.abs(b.x + b.w / 2 - cx) < snap) { node.x(node.x() + cx - (b.x + b.w / 2)); guide([cx, area.y, cx, area.y + area.h]); }
          if (Math.abs(b.y + b.h / 2 - cy) < snap) { node.y(node.y() + cy - (b.y + b.h / 2)); guide([area.x, cy, area.x + area.w, cy]); }
        });
        node.on("dragend", () => {
          clearGuides();
          patch(id, (o) => ({ ...o, x: node.x(), y: node.y() }));
        });
        node.on("transformend", () => {
          const sx = node.scaleX(), sy = node.scaleY();
          const x = node.x(), y = node.y(), rotation = node.rotation();
          node.scale({ x: 1, y: 1 });
          patch(id, (o) => {
            if (o.type === "image" || o.type === "shape") return { ...o, x, y, rotation, w: o.w * sx, h: o.h * sy };
            if (o.placeholder) return { ...o, x, y, rotation };
            const size = Math.min(300 * PT_TO_MM, Math.max(1.5 * PT_TO_MM, o.size_mm * sx));
            return relayout(K, { ...o, x, y, rotation, size_mm: size, tracking_mm: o.tracking_mm * sx });
          });
        });
      });

      const current = selectedId ? nodes.get(selectedId) : null;
      const obj = objects.find((o) => o.id === selectedId);
      if (current && obj) {
        const tr = new K.Transformer({
          nodes: [current], keepRatio: obj.type !== "shape", flipEnabled: false,
          rotationSnaps: [0, 45, 90, 135, 180, 225, 270, 315],
          enabledAnchors: obj.type === "text" && obj.placeholder
            ? [] : obj.type === "shape"
              ? ["top-left", "top-center", "top-right", "middle-left", "middle-right", "bottom-left", "bottom-center", "bottom-right"]
              : ["top-left", "top-right", "bottom-left", "bottom-right"],
          borderStroke: "#2f7d4f", anchorStroke: "#2f7d4f", anchorSize: 9,
          // The print-area lock: refuse any resize/rotate that would leave the printable area.
          boundBoxFunc: (oldBox, newBox) => {
            if (Math.abs(newBox.width) < 8 || Math.abs(newBox.height) < 8) return oldBox;
            const r = objectBounds({
              x: newBox.x / scale - bleed, y: newBox.y / scale - bleed,
              w: newBox.width / scale, h: newBox.height / scale,
              rotation: (newBox.rotation * 180) / Math.PI, // Konva boxes use radians
            });
            return insideArea(r, area) ? newBox : oldBox;
          },
        });
        layer.add(tr);
      }
      bgRect.on("click tap", () => setSelectedId(null));
    }
    layer.batchDraw();
  }, [K, objects, bg, selectedId, previewMode, scale, imgTick, W, H, bleed, area, patch]);

  // -------- actions
  const selected = objects.find((o) => o.id === selectedId) ?? null;

  function addText() {
    if (!K) return;
    const base: TextObj = {
      id: uid(), type: "text", text: "Your text", font: "sans", bold: false, color: "#000000",
      size_mm: 5, tracking_mm: 0, align: "left", rotation: 0, x: area.x, y: area.y, w: 10, h: 5,
    };
    // pick a size that fits the printable area, then centre it
    const { size_mm } = fitFontSize({
      widthAt: (s) => measure(K, base, s), boxW: area.w * 0.8, boxH: area.h, minPt: 4, maxPt: 24,
    });
    const o = relayout(K, { ...base, size_mm });
    o.x = area.x + (area.w - o.w) / 2; o.y = area.y + (area.h - o.h) / 2;
    setObjects((p) => [...p, o]); setSelectedId(o.id);
  }

  function updateText(id: string, change: Partial<TextObj>) {
    if (!K) return;
    patch(id, (o) => {
      if (o.type !== "text") return o;
      const next = relayout(K, { ...o, ...change });
      // keep free text inside the printable area after size/font changes
      const sh = clampShift(objectBounds(next), area);
      return { ...next, x: next.x + sh.dx, y: next.y + sh.dy };
    });
  }

  function addImage(file: File) {
    setError(null);
    const e = file.name.split(".").pop()?.toLowerCase();
    if (!["png", "jpg", "jpeg"].includes(e ?? "")) return setError("Images in the designer must be PNG or JPG. Use “Upload artwork” for PDF/SVG/AI.");
    if (file.size > 5 * 1024 * 1024) return setError("Image is larger than 5 MB");
    const fr = new FileReader();
    fr.onload = () => {
      const src = String(fr.result);
      const im = new Image();
      im.onload = () => {
        const id = uid();
        const ratio = im.naturalWidth / im.naturalHeight || 1;
        let w = area.w * 0.6, h = w / ratio;
        if (h > area.h * 0.8) { h = area.h * 0.8; w = h * ratio; }
        imgs.current.set(id, im);
        const o: ImageObj = {
          id, type: "image", name: file.name, src, rotation: 0, w, h,
          x: area.x + (area.w - w) / 2, y: area.y + (area.h - h) / 2,
        };
        setObjects((p) => [...p, o]); setSelectedId(id);
      };
      im.onerror = () => setError("Could not read that image");
      im.src = src;
    };
    fr.readAsDataURL(file);
  }

  function remove(id: string) {
    setObjects((p) => p.filter((o) => o.id !== id));
    imgs.current.delete(id);
    setSelectedId(null);
  }

  function addShape(shape: ShapeObj["shape"]) {
    const w = area.w * 0.4, h = shape === "rect" ? area.h * 0.3 : Math.min(area.w * 0.4, area.h * 0.4);
    const o: ShapeObj = {
      id: uid(), type: "shape", shape, fill: "#2f7d4f", stroke: "#12170f", stroke_mm: 0, rotation: 0, w, h,
      x: area.x + (area.w - w) / 2, y: area.y + (area.h - h) / 2,
    };
    setObjects((p) => [...p, o]); setSelectedId(o.id);
  }

  function duplicate(id: string) {
    const src = objects.find((o) => o.id === id);
    if (!src || (src.type === "text" && src.placeholder)) return;
    const copy: DesignObject = { ...src, id: uid() };
    if (copy.type === "image") { const im = imgs.current.get(id); if (im) imgs.current.set(copy.id, im); }
    // nudge, then pull back inside the printable area
    copy.x += 3; copy.y += 3;
    const sh = clampShift(objectBounds(copy), area);
    copy.x += sh.dx; copy.y += sh.dy;
    setObjects((p) => [...p, copy]); setSelectedId(copy.id);
  }

  function reorder(id: string, to: "front" | "back") {
    setObjects((p) => {
      const o = p.find((x) => x.id === id);
      if (!o) return p;
      const rest = p.filter((x) => x.id !== id);
      return to === "front" ? [...rest, o] : [o, ...rest];
    });
  }

  /** Centre an object on the printable area, along one axis. */
  function centre(id: string, axis: "x" | "y") {
    patch(id, (o) => {
      const b = objectBounds(o);
      return axis === "x"
        ? { ...o, x: o.x + (area.x + area.w / 2 - (b.x + b.w / 2)) }
        : { ...o, y: o.y + (area.y + area.h / 2 - (b.y + b.h / 2)) };
    });
  }

  /** Rotate by 90 degrees about the object's centre, then keep it inside the printable area. */
  function rotate90(id: string) {
    patch(id, (o) => {
      const r0 = (o.rotation * Math.PI) / 180;
      const cx = o.x + (o.w / 2) * Math.cos(r0) - (o.h / 2) * Math.sin(r0);
      const cy = o.y + (o.w / 2) * Math.sin(r0) + (o.h / 2) * Math.cos(r0);
      const rotation = (o.rotation + 90) % 360, r = (rotation * Math.PI) / 180;
      const next = {
        ...o, rotation,
        x: cx - (o.w / 2) * Math.cos(r) + (o.h / 2) * Math.sin(r),
        y: cy - (o.w / 2) * Math.sin(r) - (o.h / 2) * Math.cos(r),
      };
      const sh = clampShift(objectBounds(next), area);
      return { ...next, x: next.x + sh.dx, y: next.y + sh.dy };
    });
  }

  // -------- undo / redo (snapshots of the object list)
  const past = useRef<DesignObject[][]>([]);
  const future = useRef<DesignObject[][]>([]);
  const last = useRef<DesignObject[] | null>(null);
  const restoring = useRef(false);
  const [hist, setHist] = useState({ undo: 0, redo: 0 }); // history lives in refs; this mirrors its sizes for the buttons
  const syncHist = () => setHist({ undo: past.current.length, redo: future.current.length });
  useEffect(() => {
    if (!ready) return;
    if (restoring.current) { restoring.current = false; last.current = objects; return; }
    if (last.current && last.current !== objects) {
      past.current = [...past.current.slice(-49), last.current];
      future.current = [];
      syncHist();
    }
    last.current = objects;
  }, [objects, ready]);

  function undo() {
    const prev = past.current.pop();
    if (!prev) return;
    future.current.push(objects);
    restoring.current = true;
    setObjects(prev); syncHist();
    if (selectedId && !prev.some((o) => o.id === selectedId)) setSelectedId(null);
  }
  function redo() {
    const next = future.current.pop();
    if (!next) return;
    past.current.push(objects);
    restoring.current = true;
    setObjects(next); syncHist();
    if (selectedId && !next.some((o) => o.id === selectedId)) setSelectedId(null);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); return; }
      if (mod && e.key.toLowerCase() === "d" && selectedId) { e.preventDefault(); duplicate(selectedId); return; }
      const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (dir && selectedId && tab === "designer" && !previewMode) {
        e.preventDefault();
        const step = e.shiftKey ? 2 : 0.5; // mm
        patch(selectedId, (o) => {
          const next = { ...o, x: o.x + dir[0] * step, y: o.y + dir[1] * step };
          const sh = clampShift(objectBounds(next), area);
          return { ...next, x: next.x + sh.dx, y: next.y + sh.dy };
        });
        return;
      }
      if ((e.key === "Delete" || e.key === "Backspace") && selectedId) {
        const o = objects.find((x) => x.id === selectedId);
        if (o && !(o.type === "text" && o.placeholder)) remove(selectedId);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, objects]);

  /** Clean trim-area PNG (no guides) — becomes the proof preview. */
  async function exportPreview(): Promise<Blob> {
    const pxPerMm = Math.min(8, 1000 / Math.max(W, H));
    const host = document.createElement("div");
    const stage = new K!.Stage({ container: host, width: W * pxPerMm, height: H * pxPerMm });
    stage.scale({ x: pxPerMm, y: pxPerMm });
    const layer = new K!.Layer();
    stage.add(layer);
    drawScene(K!, layer, { objects, bg, W, H, bleed, imgs: imgs.current });
    layer.draw();
    const dataUrl = stage.toDataURL({ pixelRatio: 1 });
    stage.destroy();
    return (await fetch(dataUrl)).blob();
  }

  async function save() {
    setError(null);
    if (!loggedIn) {
      // draft is already in localStorage; come back here after login
      router.push(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
      return;
    }
    if (tab === "upload" && !artwork) return setError("Choose an artwork file first");
    setSaving(true);
    try {
      const fd = new FormData();
      const selection = { width_mm: W, height_mm: H, material: sel.m, quantity: sel.q, orientation: sel.o };
      if (tab === "upload") {
        fd.append("artwork", artwork!);
        fd.append("payload", JSON.stringify({ product_slug: product.slug, source: "upload", selection }));
      } else {
        for (const o of objects) {
          if (o.type === "image" && o.src) fd.append(`img_${o.id}`, await (await fetch(o.src)).blob(), o.name);
        }
        fd.append("preview", await exportPreview(), "preview.png");
        fd.append("payload", JSON.stringify({
          product_slug: product.slug, source: "designer", selection, background: bg,
          objects: objects.map((o) => (o.type === "image" ? { ...o, src: undefined } : o)),
        }));
      }
      const res = await fetch("/api/designs", { method: "POST", body: fd });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Could not save design");
      try { localStorage.removeItem(draftKey); } catch { /* ignore */ }
      router.push(`/checkout?design=${json.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setSaving(false);
    }
  }

  function pickArtwork(f: File | null) {
    setError(null);
    if (!f) return setArtwork(null);
    const e = f.name.split(".").pop()?.toLowerCase() ?? "";
    if (!ARTWORK_EXT.includes(e)) return setError("Artwork must be PDF, SVG, AI or PNG");
    if (f.size > MAX_FILE) return setError("File is larger than 10 MB");
    setArtwork(f);
  }

  // ---------------------------------------------------------------- UI
  const materialLabel = product.config.materials.find((m) => m.key === sel.m)?.label;
  const specs = [`${W}×${H} mm`, sel.o, materialLabel, `${sel.q.toLocaleString()} units`].filter(Boolean) as string[];
  const [dragOver, setDragOver] = useState(false);

  return (
    <div>
      <div className="relative overflow-hidden border-b border-line">
        <div aria-hidden className="bg-grid pointer-events-none absolute inset-0" />
        <div className="relative mx-auto max-w-6xl px-4 py-6 sm:py-8">
          <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[10px] tracking-widest sm:text-[11px]" aria-label="Order steps">
            {["CONFIGURE", "DESIGN", "REVIEW & PAY", "PROOF"].map((s, i) => (
              <li key={s} aria-current={i === 1 ? "step" : undefined} className="flex items-center gap-2">
                <span className={i === 0 ? "text-accent" : i === 1 ? "rounded-full bg-accent px-2.5 py-0.5 text-white" : "text-muted"}>
                  {i === 0 ? "✓ " : `${i + 1} · `}{s}
                </span>
                {i < 3 && <span aria-hidden className="text-line">—</span>}
              </li>
            ))}
          </ol>
          <h1 className="mt-3 font-display text-3xl font-bold sm:text-4xl">{product.name}</h1>
          <ul className="mt-3 flex flex-wrap gap-1.5 font-mono text-[11px]">
            {specs.map((s) => <li key={s} className="rounded-md border border-line bg-card px-2 py-0.5">{s}</li>)}
          </ul>
        </div>
      </div>

      <div className="mx-auto max-w-6xl px-4 py-6">
        <div role="tablist" className="inline-flex gap-1 rounded-full bg-paper2 p-1">
          {(["designer", "upload"] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
              className={`rounded-full px-4 py-2 text-sm font-medium transition ${tab === t ? "bg-card shadow-sm" : "text-muted hover:text-ink"}`}>
              {t === "designer" ? "Design in browser" : "Upload finished artwork"}
            </button>
          ))}
        </div>

        <div className="mt-5 grid gap-6 lg:grid-cols-[1fr_340px]">
          {/* ---- canvas / upload ---- */}
          <section className="min-w-0">
            {tab === "designer" ? (
              <>
                <div className="mb-3 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-card p-2">
                  <Btn onClick={addText}><span aria-hidden className="mr-1 font-serif font-bold">T</span>Text</Btn>
                  <Btn onClick={() => addShape("rect")}><span aria-hidden className="mr-1">■</span>Rectangle</Btn>
                  <Btn onClick={() => addShape("ellipse")}><span aria-hidden className="mr-1">●</span>Circle</Btn>
                  <label className="cursor-pointer rounded-full border border-line bg-card px-4 py-2 text-sm transition hover:border-accent hover:text-accent">
                    <span aria-hidden className="mr-1">▣</span>Image
                    <input type="file" accept="image/png,image/jpeg" className="sr-only"
                      onChange={(e) => { const f = e.target.files?.[0]; if (f) addImage(f); e.target.value = ""; }} />
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 rounded-full border border-line bg-card px-3 py-1.5 text-sm transition hover:border-accent">
                    Background
                    <input type="color" value={bg} onChange={(e) => setBg(e.target.value)} aria-label="Background colour"
                      className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent" />
                  </label>
                  <span aria-hidden className="mx-1 hidden h-6 w-px bg-line sm:block" />
                  <button type="button" onClick={undo} disabled={!hist.undo} title="Undo (Ctrl+Z)" aria-label="Undo"
                    className="rounded-full border border-line bg-card px-3.5 py-2 text-sm transition hover:border-accent hover:text-accent disabled:opacity-40 disabled:hover:border-line disabled:hover:text-ink">↶</button>
                  <button type="button" onClick={redo} disabled={!hist.redo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo"
                    className="rounded-full border border-line bg-card px-3.5 py-2 text-sm transition hover:border-accent hover:text-accent disabled:opacity-40 disabled:hover:border-line disabled:hover:text-ink">↷</button>
                  <span aria-hidden className="mx-1 hidden h-6 w-px bg-line sm:block" />
                  <Btn onClick={() => { setPreviewMode((p) => !p); setSelectedId(null); }} active={previewMode}>
                    {previewMode ? "← Back to editing" : "Proof preview"}
                  </Btn>
                </div>
                <div ref={wrapRef}
                  className="overflow-hidden rounded-2xl border border-line bg-paper2 p-4 sm:p-6"
                  style={{ backgroundImage: "radial-gradient(color-mix(in srgb, var(--line) 80%, transparent) 1px, transparent 1px)", backgroundSize: "18px 18px" }}>
                  <div ref={hostRef} className="mx-auto w-fit shadow-[0_18px_40px_-18px_rgba(18,23,15,0.55)]" />
                </div>
                <ul className="mt-3 flex flex-wrap gap-2 font-mono text-[11px] text-muted">
                  <li className="flex items-center rounded-full border border-line bg-card px-2.5 py-1"><i className="mr-1.5 inline-block h-0.5 w-4 bg-[#d04a3a]" />bleed {bleed} mm</li>
                  <li className="flex items-center rounded-full border border-line bg-card px-2.5 py-1"><i className="mr-1.5 inline-block h-0.5 w-4 bg-ink" />trim</li>
                  <li className="flex items-center rounded-full border border-line bg-card px-2.5 py-1"><i className="mr-1.5 inline-block h-0.5 w-4 bg-accent" />printable area, artwork is locked inside</li>
                </ul>
              </>
            ) : (
              <label
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => { e.preventDefault(); setDragOver(false); pickArtwork(e.dataTransfer.files?.[0] ?? null); }}
                className={`block cursor-pointer rounded-2xl border-2 border-dashed p-8 text-center transition sm:p-12 ${dragOver ? "border-accent bg-accent/5" : "border-line bg-card hover:border-accent"}`}>
                <span aria-hidden className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-accent/10 text-2xl text-accent">↑</span>
                <h2 className="mt-4 font-display text-xl font-semibold">Already have print-ready artwork?</h2>
                <p className="mx-auto mt-1 max-w-md text-sm text-muted">
                  Drop a PDF, SVG, AI or PNG here (up to 10 MB), or click to choose. Size it to {W + 2 * bleed}×{H + 2 * bleed} mm including {bleed} mm bleed.
                </p>
                <input type="file" accept=".pdf,.svg,.ai,.png" className="sr-only"
                  onChange={(e) => pickArtwork(e.target.files?.[0] ?? null)} />
                {artwork
                  ? <p className="mx-auto mt-5 inline-flex items-center gap-2 rounded-full bg-accent/10 px-4 py-2 text-sm text-accent"><span aria-hidden>✓</span>{artwork.name} · {(artwork.size / 1024).toFixed(0)} KB</p>
                  : <span className="mt-5 inline-block rounded-full border border-line px-4 py-2 text-sm">Choose a file</span>}
              </label>
            )}
          </section>

          {/* ---- side panel ---- */}
          <aside className="space-y-4 lg:sticky lg:top-6 lg:h-fit">
            {tab === "designer" && (
              <div className="rounded-2xl border border-line bg-card p-4">
                <p className="font-mono text-xs tracking-widest text-muted">
                  {selected ? (selected.type === "text" ? "EDIT TEXT" : selected.type === "shape" ? "EDIT SHAPE" : "EDIT IMAGE") : "SELECTION"}
                </p>
                {!selected && (
                  <div className="mt-3 flex items-center gap-3 rounded-xl border border-dashed border-line p-3 text-sm text-muted">
                    <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-paper2">☝</span>
                    Click an item on the canvas to edit it, or add text, images and shapes from the toolbar. Shortcuts: Ctrl+Z undo, Ctrl+D duplicate, arrow keys nudge, Delete remove.
                  </div>
                )}
                {selected?.type === "text" && (
                  <TextPanel o={selected} onChange={(c) => updateText(selected.id, c)} onDelete={() => remove(selected.id)} />
                )}
                {selected?.type === "shape" && (
                  <ShapePanel o={selected} onChange={(c) => patch(selected.id, (o) => ({ ...o, ...c }) as DesignObject)} />
                )}
                {selected?.type === "image" && (
                  <div className="mt-2 space-y-3 text-sm">
                    <p className="truncate font-medium">{selected.name}</p>
                    <p className="text-muted">Drag to move. Drag the corners to resize, the handle above to rotate.</p>
                    <button onClick={() => remove(selected.id)} className="text-red-700 underline">Delete image</button>
                  </div>
                )}
                {selected?.type === "shape" && (
                  <button onClick={() => remove(selected.id)} className="mt-3 text-sm text-red-700 underline">Delete shape</button>
                )}
                {selected && (
                  <div className="mt-4 border-t border-line pt-3">
                    <p className="mb-2 font-mono text-[10px] tracking-widest text-muted">ARRANGE</p>
                    <div className="flex flex-wrap gap-1.5 text-xs">
                      {!(selected.type === "text" && selected.placeholder) && <Chip onClick={() => duplicate(selected.id)}>Duplicate</Chip>}
                      <Chip onClick={() => reorder(selected.id, "front")}>To front</Chip>
                      <Chip onClick={() => reorder(selected.id, "back")}>To back</Chip>
                      <Chip onClick={() => centre(selected.id, "x")}>Centre ↔</Chip>
                      <Chip onClick={() => centre(selected.id, "y")}>Centre ↕</Chip>
                      <Chip onClick={() => rotate90(selected.id)}>Rotate 90°</Chip>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="rounded-2xl border border-line bg-ink p-5 text-paper">
              <p className="font-mono text-xs tracking-widest text-paper/60">ORDER TOTAL · INC. VAT</p>
              <p className="mt-1 font-display text-4xl font-bold">{price ? formatMoney(price.total_pence) : "—"}</p>
              {price && (
                <dl className="mt-3 space-y-1 border-t border-paper/15 pt-3 text-sm">
                  <div className="flex justify-between"><dt className="text-paper/65">Per unit</dt><dd>{formatMoney(price.unit_price_pence)}</dd></div>
                  {price.discount_percent > 0 && (
                    <div className="flex justify-between"><dt className="text-paper/65">Volume discount</dt><dd className="text-warm">−{price.discount_percent}%</dd></div>
                  )}
                </dl>
              )}
              {error && <p className="mt-3 rounded-lg bg-warm/15 px-3 py-2 text-sm text-warm" role="alert">{error}</p>}
              <button onClick={save} disabled={saving || (tab === "designer" && !ready)}
                className="mt-4 w-full rounded-full bg-accent px-5 py-3 font-medium text-white shadow-sm transition hover:-translate-y-0.5 hover:brightness-110 disabled:opacity-50 disabled:hover:translate-y-0">
                {saving ? "Saving…" : loggedIn ? "Save & continue →" : "Sign in to continue →"}
              </button>
              {!loggedIn && <p className="mt-2 text-xs text-paper/60">Your design is kept while you sign in.</p>}
              <p className="mt-3 font-mono text-[10px] tracking-widest text-paper/45">NOTHING PRINTS UNTIL YOU APPROVE A PROOF</p>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- bits
function Btn({ onClick, children, active }: { onClick: () => void; children: React.ReactNode; active?: boolean }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={`rounded-full border px-4 py-2 text-sm transition ${active ? "border-accent bg-accent text-white" : "border-line bg-card hover:border-accent hover:text-accent"}`}>
      {children}
    </button>
  );
}

const SWATCHES = ["#000000", "#ffffff", "#c0392b", "#e67e22", "#f1c40f", "#2f7d4f", "#2980b9", "#8e44ad", "#7f8c8d", "#12170f"];

/** One-click colour presets; the native colour input stays for anything else. */
function Swatches({ value, onPick }: { value: string; onPick: (c: string) => void }) {
  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label="Colour presets">
      {SWATCHES.map((c) => (
        <button key={c} type="button" onClick={() => onPick(c)} aria-label={`Colour ${c}`} title={c}
          className={`h-5 w-5 rounded-full border transition hover:scale-110 ${value.toLowerCase() === c ? "border-accent ring-2 ring-accent/40" : "border-line"}`}
          style={{ background: c }} />
      ))}
    </div>
  );
}

function Chip({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick}
      className="rounded-full border border-line bg-paper px-3 py-1.5 transition hover:border-accent hover:text-accent">
      {children}
    </button>
  );
}

function ShapePanel({ o, onChange }: { o: ShapeObj; onChange: (c: Partial<ShapeObj>) => void }) {
  const hasFill = o.fill !== "none";
  return (
    <div className="mt-2 space-y-3 text-sm">
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="mb-1 block text-xs text-muted">Fill</span>
          <input type="color" value={hasFill ? o.fill : "#ffffff"} disabled={!hasFill}
            onChange={(e) => onChange({ fill: e.target.value })}
            className="h-10 w-full cursor-pointer rounded-lg border border-line bg-paper disabled:opacity-40" />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs text-muted">Outline colour</span>
          <input type="color" value={o.stroke} onChange={(e) => onChange({ stroke: e.target.value })}
            className="h-10 w-full cursor-pointer rounded-lg border border-line bg-paper" />
        </label>
      </div>
      {hasFill && <Swatches value={o.fill} onPick={(c) => onChange({ fill: c })} />}
      <label className="flex items-center gap-2 text-xs text-muted">
        <input type="checkbox" checked={!hasFill}
          onChange={(e) => onChange({ fill: e.target.checked ? "none" : "#2f7d4f", stroke_mm: e.target.checked && o.stroke_mm === 0 ? 0.6 : o.stroke_mm })}
          className="accent-[#2f7d4f]" />
        No fill (outline only)
      </label>
      <label className="block">
        <span className="mb-1 flex justify-between text-xs text-muted"><span>Outline width</span><span className="font-mono">{o.stroke_mm.toFixed(1)} mm</span></span>
        <input type="range" min={0} max={3} step={0.1} value={o.stroke_mm}
          onChange={(e) => onChange({ stroke_mm: Number(e.target.value) })} className="w-full accent-[#2f7d4f]" />
      </label>
      <p className="text-xs text-muted">Drag the handles to resize. Shapes stay inside the printable area.</p>
    </div>
  );
}

function TextPanel({ o, onChange, onDelete }: {
  o: TextObj; onChange: (c: Partial<TextObj>) => void; onDelete: () => void;
}) {
  const pt = Math.round((o.size_mm / PT_TO_MM) * 10) / 10;
  const field = "w-full rounded-lg border border-line bg-paper px-3 py-2 outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20";
  return (
    <div className="mt-2 space-y-3 text-sm">
      {o.placeholder && (
        <p className="rounded-lg bg-accent/10 p-2 text-xs text-accent">
          Auto-fit “{o.placeholder}”: shrinks between {o.min_pt}–{o.max_pt}pt to stay inside its area.
        </p>
      )}
      <label className="block">
        <span className="mb-1 block text-xs text-muted">Text</span>
        <input value={o.text} maxLength={o.placeholder ? 40 : 120} onChange={(e) => onChange({ text: e.target.value })} className={field} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="mb-1 block text-xs text-muted">Font</span>
          <select value={o.font} onChange={(e) => onChange({ font: e.target.value as FontKey })} className={`${field} px-2`}>
            {(Object.keys(FONTS) as FontKey[]).map((k) => <option key={k} value={k}>{FONTS[k].label}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs text-muted">Colour</span>
          <input type="color" value={o.color} onChange={(e) => onChange({ color: e.target.value })}
            className="h-10 w-full cursor-pointer rounded-lg border border-line bg-paper" />
        </label>
      </div>
      <div className="-mt-1">
        <Swatches value={o.color} onPick={(c) => onChange({ color: c })} />
      </div>
      {!o.placeholder && (
        <label className="block">
          <span className="mb-1 flex justify-between text-xs text-muted"><span>Size</span><span className="font-mono">{pt} pt</span></span>
          <input type="range" min={4} max={120} step={0.5} value={pt}
            onChange={(e) => onChange({ size_mm: Number(e.target.value) * PT_TO_MM })} className="w-full accent-[#2f7d4f]" />
        </label>
      )}
      <div className="flex items-center gap-2">
        <Btn active={o.bold} onClick={() => onChange({ bold: !o.bold })}><b>B</b></Btn>
        {(["left", "center", "right"] as const).map((a) => (
          <Btn key={a} active={o.align === a} onClick={() => onChange({ align: a })}>{a[0].toUpperCase()}</Btn>
        ))}
      </div>
      {!o.placeholder && <button onClick={onDelete} className="text-red-700 underline">Delete text</button>}
    </div>
  );
}
