"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import WorkArt from "@/components/WorkArt";

type Division = { slug: string; name: string; tagline: string | null; is_live: boolean };
type Item = { title: string; image_url: string; division_slug: string };
/** One card in the grid: a real image, or vector sample artwork when a division has none yet. */
type Card = { key: string; title: string; division: Division; image: string | null; n: number };

/**
 * Filterable work gallery with a keyboard-friendly lightbox.
 * Filtering is client-side over data the server already sent, so it feels instant.
 */
export default function GalleryExplorer({
  divisions, items, productFor,
}: { divisions: Division[]; items: Item[]; productFor: Record<string, string> }) {
  const [active, setActive] = useState<string>("all");
  const [open, setOpen] = useState<number | null>(null);
  const reduce = useReducedMotion();
  // the viewer is portalled to <body>: an animated ancestor (page fade-in) would otherwise offset `fixed`
  const mounted = useSyncExternalStore(() => () => {}, () => true, () => false);

  const cards = useMemo<Card[]>(() => {
    const out: Card[] = [];
    for (const d of divisions) {
      const mine = items.filter((i) => i.division_slug === d.slug);
      if (mine.length) mine.forEach((i, n) => out.push({ key: i.image_url, title: i.title, division: d, image: i.image_url, n }));
      else [0, 1].forEach((n) => out.push({ key: `${d.slug}-${n}`, title: "Sample artwork", division: d, image: null, n }));
    }
    return out;
  }, [divisions, items]);

  const shown = useMemo(() => cards.filter((c) => active === "all" || c.division.slug === active), [cards, active]);
  const countFor = (slug: string) => cards.filter((c) => c.division.slug === slug).length;

  const step = useCallback((dir: 1 | -1) =>
    setOpen((i) => (i === null ? i : (i + dir + shown.length) % shown.length)), [shown.length]);

  // keyboard: Esc closes, arrows move; page scroll locked while the viewer is open
  useEffect(() => {
    if (open === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
      if (e.key === "ArrowRight") step(1);
      if (e.key === "ArrowLeft") step(-1);
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [open, step]);

  const current = open !== null ? shown[open] : null;
  const chip = (on: boolean) =>
    `shrink-0 rounded-full border px-4 py-2 text-sm font-medium transition ${on
      ? "border-accent bg-accent text-white shadow-sm"
      : "border-line bg-card text-ink hover:border-accent hover:text-accent"}`;

  return (
    <>
      {/* sticky filter bar: scrolls sideways on phones instead of wrapping */}
      <div className="sticky top-0 z-20 -mx-4 border-y border-line bg-paper/90 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-6xl gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none]" role="tablist" aria-label="Filter by division">
          <button role="tab" aria-selected={active === "all"} onClick={() => { setActive("all"); setOpen(null); }} className={chip(active === "all")}>
            All work <span className="ml-1 font-mono text-[11px] opacity-70">{cards.length}</span>
          </button>
          {divisions.map((d) => (
            <button key={d.slug} role="tab" aria-selected={active === d.slug}
              onClick={() => { setActive(d.slug); setOpen(null); }} className={chip(active === d.slug)}>
              {d.name} <span className="ml-1 font-mono text-[11px] opacity-70">{countFor(d.slug)}</span>
            </button>
          ))}
        </div>
      </div>

      <motion.ul layout={!reduce} className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
        <AnimatePresence mode="popLayout">
          {shown.map((c, i) => (
            <motion.li
              key={c.key} layout={!reduce}
              initial={reduce ? false : { opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={reduce ? undefined : { opacity: 0, scale: 0.94 }}
              transition={{ duration: 0.28, delay: Math.min(i, 8) * 0.03 }}
            >
              <button
                onClick={() => setOpen(i)}
                className="group block w-full overflow-hidden rounded-2xl border border-line bg-card text-left transition duration-300 hover:-translate-y-1 hover:border-accent hover:shadow-[0_14px_30px_-14px_rgba(18,23,15,0.35)]"
                aria-label={`Open ${c.title}`}
              >
                <div className="relative aspect-square overflow-hidden bg-paper2">
                  {c.image
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={c.image} alt={c.title} loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
                    : <div className="grid h-full place-items-center p-5"><WorkArt slug={c.division.slug} className={`tile-art h-full w-full${c.n ? " -scale-x-100" : ""}`} /></div>}
                  <span className="absolute right-2 top-2 rounded-full bg-ink/80 px-2.5 py-1 font-mono text-[10px] tracking-widest text-paper opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100">VIEW</span>
                </div>
                <div className="p-3">
                  <p className="font-mono text-[10px] tracking-widest text-accent">{c.division.name.toUpperCase()}</p>
                  <p className="mt-1 truncate text-sm font-medium">{c.title}</p>
                </div>
              </button>
            </motion.li>
          ))}
        </AnimatePresence>
      </motion.ul>

      {mounted && createPortal(
      <AnimatePresence>
        {current && (
          <motion.div
            className="fixed inset-0 z-50 grid place-items-center bg-ink/80 p-4 backdrop-blur-sm"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            onClick={() => setOpen(null)} role="dialog" aria-modal="true" aria-label={current.title}
          >
            <motion.div
              className="relative max-h-[94vh] w-full max-w-lg overflow-y-auto rounded-3xl bg-card shadow-2xl"
              initial={reduce ? false : { y: 24, scale: 0.97 }} animate={{ y: 0, scale: 1 }} exit={reduce ? undefined : { y: 12, scale: 0.98 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="aspect-square max-h-[62vh] w-full bg-paper2">
                {current.image
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={current.image} alt={current.title} className="h-full w-full object-contain" />
                  : <div className="grid h-full place-items-center p-8"><WorkArt slug={current.division.slug} className="h-full w-full" /></div>}
              </div>
              <div className="flex items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="font-mono text-[10px] tracking-widest text-accent">{current.division.name.toUpperCase()}</p>
                  <p className="truncate font-display text-lg font-semibold">{current.title}</p>
                </div>
                {current.division.is_live && productFor[current.division.slug] && (
                  <Link href={`/products/${productFor[current.division.slug]}`}
                    className="shrink-0 rounded-full bg-accent px-4 py-2 text-sm font-medium text-white transition hover:brightness-110">
                    Make yours →
                  </Link>
                )}
              </div>
              <button onClick={() => setOpen(null)} aria-label="Close"
                className="absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-full bg-ink/70 text-paper transition hover:bg-ink">✕</button>
              {shown.length > 1 && (
                <>
                  <button onClick={() => step(-1)} aria-label="Previous"
                    className="absolute left-3 top-[calc(50%-3rem)] grid h-10 w-10 place-items-center rounded-full bg-paper/90 text-ink shadow transition hover:bg-paper">←</button>
                  <button onClick={() => step(1)} aria-label="Next"
                    className="absolute right-3 top-[calc(50%-3rem)] grid h-10 w-10 place-items-center rounded-full bg-paper/90 text-ink shadow transition hover:bg-paper">→</button>
                </>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>,
      document.body)}
    </>
  );
}
