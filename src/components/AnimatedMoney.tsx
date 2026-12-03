"use client";

import { useEffect } from "react";
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "framer-motion";
import { formatMoney } from "@/lib/pricing";

/** Price that glides to its new value instead of jumping. */
export default function AnimatedMoney({ pence }: { pence: number }) {
  const reduce = useReducedMotion();
  const mv = useMotionValue(pence);
  const text = useTransform(mv, (v) => formatMoney(Math.round(v)));

  useEffect(() => {
    const controls = animate(mv, pence, { duration: reduce ? 0 : 0.45, ease: "easeOut" });
    return () => controls.stop();
  }, [pence, reduce, mv]);

  return <motion.span>{text}</motion.span>;
}
