import { notFound } from "next/navigation";
import { getProduct, getProducts } from "@/lib/catalog";
import Configurator from "./Configurator";

// public catalogue page: prerendered and refreshed in the background at most once a minute
export const revalidate = 60;

// prerender every product, addressable by its own slug or its division slug (tiles link by division)
export async function generateStaticParams() {
  const all = await getProducts();
  return [...new Set(all.flatMap((p) => [p.slug, p.division_slug]).filter(Boolean))].map((slug) => ({ slug }));
}

export default async function ProductPage(props: PageProps<"/products/[slug]">) {
  const { slug } = await props.params;
  const product = await getProduct(slug);
  if (!product) notFound();

  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <p className="font-mono text-xs tracking-widest text-accent">CONFIGURE</p>
      <h1 className="mt-2 font-display text-4xl font-bold">{product.name}</h1>
      <p className="mt-2 mb-8 max-w-xl text-muted">{product.description}</p>
      <Configurator slug={product.slug} config={product.config} />
    </div>
  );
}
