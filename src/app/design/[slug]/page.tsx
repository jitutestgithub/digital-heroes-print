import { notFound, redirect } from "next/navigation";
import { getProduct, getTemplate, hasSupabase } from "@/lib/catalog";
import { PricingError, validateSelection } from "@/lib/pricing";
import { createClient } from "@/lib/supabase/server";
import Designer from "./Designer";

export default async function DesignPage(props: PageProps<"/design/[slug]">) {
  const { slug } = await props.params;
  const sp = await props.searchParams;
  const product = await getProduct(slug);
  if (!product) notFound();

  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]) ?? "";
  const sel = {
    w: Number(one("w")), h: Number(one("h")), m: one("m"), q: Number(one("q")),
    o: product.config.orientations.includes(one("o") as "portrait" | "landscape")
      ? one("o") : product.config.orientations[0],
  };

  // Never trust the URL: invalid selections bounce back to the configurator.
  try {
    validateSelection(product.config, {
      width_mm: sel.w, height_mm: sel.h, material: sel.m, quantity: sel.q,
    });
  } catch (e) {
    if (e instanceof PricingError) redirect(`/products/${product.slug}`);
    throw e;
  }

  const template = await getTemplate(product);
  let loggedIn = false;
  if (hasSupabase()) {
    const sb = await createClient();
    loggedIn = Boolean((await sb.auth.getUser()).data.user);
  }

  return (
    <Designer
      product={{ slug: product.slug, name: product.name, config: product.config }}
      sel={sel}
      template={template}
      loggedIn={loggedIn}
    />
  );
}
