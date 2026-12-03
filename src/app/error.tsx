"use client";

import Link from "next/link";
import { useEffect } from "react";

/** Route-level error boundary: a failed page shows this instead of a blank screen. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <div className="mx-auto max-w-xl px-4 py-24 text-center" role="alert">
      <p className="font-mono text-xs tracking-widest text-accent">SOMETHING WENT WRONG</p>
      <h1 className="mt-3 text-balance font-display text-4xl font-bold">We hit a snag loading this page.</h1>
      <p className="mt-3 text-muted">Your work is safe. Try again, and if it keeps happening, head back home.</p>
      {error.digest && <p className="mt-2 font-mono text-[11px] text-muted">Reference: {error.digest}</p>}
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <button onClick={reset} className="rounded-full bg-accent px-6 py-3 font-medium text-white transition hover:brightness-110">Try again</button>
        <Link href="/" className="rounded-full border border-line bg-card px-6 py-3 font-medium transition hover:border-accent">Back to home</Link>
      </div>
    </div>
  );
}
