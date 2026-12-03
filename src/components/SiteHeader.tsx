import Link from "next/link";
import HeaderAuth from "@/components/HeaderAuth";

/** Static shell (no cookies, so pages stay cacheable); the session-aware button is <HeaderAuth/>. */
export default function SiteHeader() {
  return (
    <header className="border-b border-line">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
        <Link href="/" className="font-display text-xl font-bold tracking-tight">
          digital<span className="text-accent">.</span>print
        </Link>
        <HeaderAuth />
        {/* on phones the links drop to their own row instead of overflowing */}
        <nav className="flex w-full items-center gap-5 text-sm sm:w-auto sm:flex-1 sm:justify-end sm:pr-4">
          <Link href="/products" className="py-1 hover:text-accent">Products</Link>
          <Link href="/gallery" className="py-1 hover:text-accent">Gallery</Link>
        </nav>
      </div>
    </header>
  );
}
