"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

const RUNNERS = [
  { name: "ASHA RAO", n: "7" },
  { name: "BEN CARTER", n: "247" },
  { name: "CHLOE NGUYEN-HARTLEY", n: "1032" },
  { name: "D. OKAFOR", n: "58" },
];

/**
 * Hero demo of the platform's signature feature: a CSV row becomes a bib and the text
 * shrinks to fit its box. Sizes below use the same idea as the real fitFontSize().
 */
export default function HeroPreview() {
  const reduce = useReducedMotion();
  const [i, setI] = useState(0);

  useEffect(() => {
    if (reduce) return;
    const t = setInterval(() => setI((x) => (x + 1) % RUNNERS.length), 2400);
    return () => clearInterval(t);
  }, [reduce]);

  const r = RUNNERS[i];
  const numSize = Math.min(120, 250 / (r.n.length * 0.64));
  const nameSize = Math.min(20, 250 / (r.name.length * 0.7));

  return (
    <div className="relative mx-auto w-full max-w-md">
      <svg viewBox="0 0 360 260" className="w-full drop-shadow-xl" role="img"
        aria-label="A race bib whose text re-fits as the runner changes">
        {/* bleed / trim / safe guides, like the real designer */}
        <rect x="14" y="14" width="332" height="232" rx="4" fill="#fff" />
        <rect x="14" y="14" width="332" height="232" rx="4" fill="none" stroke="#d04a3a" strokeWidth="1.2" strokeDasharray="5 4" />
        <rect x="24" y="24" width="312" height="212" fill="none" stroke="var(--ink)" strokeWidth="1.2" />
        <rect x="38" y="38" width="284" height="184" fill="none" stroke="var(--accent)" strokeWidth="1.2" strokeDasharray="4 4" />
        {[[50, 50], [310, 50], [50, 210], [310, 210]].map(([x, y]) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r="4" fill="var(--ink)" opacity=".25" />
        ))}

        <AnimatePresence mode="wait">
          <motion.g key={i}
            initial={reduce ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.28 }}>
            <text x="180" y="82" textAnchor="middle" fontSize={nameSize} fontWeight={700} letterSpacing="2"
              fill="var(--ink)" style={{ fontFamily: "var(--font-head), sans-serif" }}>{r.name}</text>
            <text x="180" y={178} textAnchor="middle" fontSize={numSize} fontWeight={800}
              fill="var(--accent)" style={{ fontFamily: "var(--font-head), sans-serif" }}>{r.n}</text>
          </motion.g>
        </AnimatePresence>
      </svg>

      <div className="absolute -bottom-4 left-4 rounded-full border border-line bg-card px-4 py-2 font-mono text-[11px] shadow-md">
        ROW {i + 1} OF 4 · <span className="text-accent">AUTO-FIT</span>
      </div>
      <div className="absolute -right-2 -top-3 rotate-3 rounded-xl bg-ink px-4 py-2 text-paper shadow-lg">
        <p className="font-mono text-[10px] tracking-widest text-paper/60">250 BIBS · INC. VAT</p>
        <p className="font-display text-xl font-bold">£72.00</p>
      </div>
    </div>
  );
}
