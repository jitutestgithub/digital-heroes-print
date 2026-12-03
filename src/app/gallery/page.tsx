import Link from "next/link";
import { getDivisions, getGallery } from "@/lib/catalog";
import Reveal from "@/components/Reveal";
import WorkArt from "@/components/WorkArt";

export const metadata = { title: "Work gallery — Digital Heroes Print" };

export default async function GalleryPage() {
  const [divisions, items] = await Promise.all([getDivisions(), getGallery()]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <p className="font-mono text-xs tracking-widest text-accent">THE WORK</p>
      <h1 className="mt-2 font-display text-4xl font-bold">Gallery</h1>
      <p className="mt-2 max-w-xl text-muted">
        Print work by division. Samples below are rendered by the platform’s own print engine; photos of real jobs can replace them.
      </p>

      {divisions.map((d) => {
        const mine = items.filter((i) => i.division_slug === d.slug);
        return (
          <section key={d.slug} className="mt-10">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="font-display text-2xl font-semibold">{d.name}</h2>
              {!d.is_live && <span className="font-mono text-xs text-muted">COMING SOON</span>}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {mine.length
                ? mine.map((i, n) => (
                    <Reveal key={i.image_url} delay={n * 0.04}>
                      <figure className="overflow-hidden rounded-xl border border-line bg-card">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={i.image_url} alt={i.title} loading="lazy" className="aspect-square w-full object-cover" />
                        <figcaption className="p-2 text-xs text-muted">{i.title}</figcaption>
                      </figure>
                    </Reveal>
                  ))
                : [0, 1].map((n) => (
                    <Reveal key={n} delay={n * 0.06}>
                      <figure className="group overflow-hidden rounded-xl border border-line bg-card">
                        <div className="bg-paper2 p-4">
                          <WorkArt slug={d.slug} className={`tile-art h-32 w-full${n ? " -scale-x-100" : ""}`} />
                        </div>
                        <figcaption className="flex items-center justify-between p-2 text-xs text-muted">
                          <span>Sample artwork</span>
                          {d.is_live && <Link href="/products" className="text-accent underline">Order</Link>}
                        </figcaption>
                      </figure>
                    </Reveal>
                  ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
