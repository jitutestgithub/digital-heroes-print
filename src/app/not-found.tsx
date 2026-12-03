import Link from "next/link";

export const metadata = { title: "Page not found — Digital Heroes Print" };

export default function NotFound() {
  return (
    <div className="mx-auto max-w-xl px-4 py-24 text-center">
      <p className="font-mono text-xs tracking-widest text-accent">ERROR 404</p>
      <h1 className="mt-3 text-balance font-display text-4xl font-bold">That page is off the print run.</h1>
      <p className="mt-3 text-muted">The link may be old, or the page may have moved. Nothing has been lost.</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link href="/" className="rounded-full bg-accent px-6 py-3 font-medium text-white transition hover:brightness-110">Back to home</Link>
        <Link href="/products" className="rounded-full border border-line bg-card px-6 py-3 font-medium transition hover:border-accent">Browse products</Link>
      </div>
    </div>
  );
}
