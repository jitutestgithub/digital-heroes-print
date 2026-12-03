import { notFound } from "next/navigation";
import { getProduct } from "@/lib/catalog";
import Configurator from "./Configurator";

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
