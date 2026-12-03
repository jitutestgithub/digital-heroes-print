import Link from "next/link";
import { getDivisions, getProducts } from "@/lib/catalog";
import { formatMoney, quote } from "@/lib/pricing";
import Reveal from "@/components/Reveal";
import WorkArt from "@/components/WorkArt";

// public catalogue page: prerendered and refreshed in the background at most once a minute
export const revalidate = 60;

export default async function ProductsPage() {
  const [divisions, products] = await Promise.all([getDivisions(), getProducts()]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <h1 className="font-display text-4xl font-bold">Products</h1>
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {divisions.map((d, i) => {
          const p = products.find((x) => x.division_slug === d.slug);
          // "From" price = smallest allowed size/qty, shown as a hook on the tile
          const from = p
            ? quote(p.config, {
                width_mm: p.config.sizing.default_w_mm,
                height_mm: p.config.sizing.default_h_mm,
                material: p.config.materials[0].key,
                quantity: Math.max(p.config.qty.min, 100),
              }).unit_price_pence
            : null;
          const live = d.is_live && p;
          return (
            <Reveal key={d.slug} delay={i * 0.05}>
            <Link
              href={live ? `/products/${p.slug}` : "#"}
              aria-disabled={!live}
              className={`group block rounded-xl border border-line bg-card p-4 transition ${
                live ? "hover:-translate-y-1 hover:border-accent hover:shadow-lg" : "pointer-events-none"
              }`}
            >
              <div className="rounded-lg bg-paper2 p-3">
                <WorkArt slug={d.slug} className="tile-art mx-auto h-24 w-full" />
              </div>
              <h2 className="mt-4 font-display text-xl font-semibold">{d.name}</h2>
              <p className="mt-1 text-sm text-muted">{d.tagline}</p>
              <p className="mt-4 font-mono text-xs text-accent">
                {live && from !== null ? `FROM ${formatMoney(from)} EACH @100` : "COMING SOON"}
              </p>
            </Link>
            </Reveal>
          );
        })}
      </div>
    </div>
  );
}
