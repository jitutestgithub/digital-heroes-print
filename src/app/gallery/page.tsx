import Link from "next/link";
import { getDivisions, getGallery, getProducts } from "@/lib/catalog";
import GalleryExplorer from "@/components/GalleryExplorer";
import Reveal from "@/components/Reveal";

// public catalogue page: prerendered and refreshed in the background at most once a minute
export const revalidate = 60;

export const metadata = { title: "Work gallery — Digital Heroes Print" };

export default async function GalleryPage() {
  const [divisions, items, products] = await Promise.all([getDivisions(), getGallery(), getProducts()]);
  // first product of each division, so a gallery card can lead straight to ordering it
  const productFor: Record<string, string> = {};
  for (const p of products) productFor[p.division_slug] ??= p.slug;

  const stats = [
    { v: String(divisions.length), l: "DIVISIONS" },
    { v: String(items.length || divisions.length * 2), l: "SAMPLES" },
    { v: "0", l: "SUBSCRIPTIONS" },
  ];

  return (
    <div>
      <div className="relative overflow-hidden">
        <div aria-hidden className="bg-grid pointer-events-none absolute inset-0" />
        <section className="relative mx-auto max-w-6xl px-4 pb-8 pt-12 sm:pt-16">
          <p className="font-mono text-xs tracking-widest text-accent">THE WORK</p>
          <h1 className="mt-3 max-w-3xl text-balance font-display text-4xl font-bold leading-[1.05] sm:text-5xl">
            Made on this platform, <span className="text-accent">print-ready</span> from the first click.
          </h1>
          <p className="mt-4 max-w-xl text-muted">
            Every sample here was drawn by our own print engine, the same one that builds production files. Tap any piece to
            take a closer look, then make your own.
          </p>
          <dl className="mt-6 flex flex-wrap gap-3">
            {stats.map((s) => (
              <div key={s.l} className="rounded-xl border border-line bg-card px-4 py-2.5">
                <dt className="font-mono text-[10px] tracking-widest text-muted">{s.l}</dt>
                <dd className="font-display text-2xl font-bold">{s.v}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>

      <div className="mx-auto max-w-6xl px-4 pb-16">
        <GalleryExplorer divisions={divisions} items={items} productFor={productFor} />

        <Reveal className="mt-14">
          <div className="grid items-center gap-6 rounded-2xl bg-ink p-6 text-paper sm:p-10 lg:grid-cols-[1.4fr_1fr]">
            <div>
              <p className="font-mono text-xs tracking-widest text-warm">YOUR TURN</p>
              <h2 className="mt-2 text-balance font-display text-3xl font-bold">Got a job in mind?</h2>
              <p className="mt-2 max-w-md text-sm text-paper/70">
                Pick a product, design it inside the print lines and see the price update live. Nothing is printed until you approve a proof.
              </p>
            </div>
            <div className="flex flex-wrap gap-3 lg:justify-end">
              <Link href="/products" className="rounded-full bg-accent px-6 py-3 font-medium text-white transition hover:brightness-110">Start designing</Link>
              <Link href="/" className="rounded-full border border-paper/30 px-6 py-3 font-medium transition hover:border-paper">How it works</Link>
            </div>
          </div>
        </Reveal>
      </div>
    </div>
  );
}
