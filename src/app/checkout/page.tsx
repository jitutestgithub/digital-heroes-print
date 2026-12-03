import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { formatMoney, quote, PricingError, type ProductConfig } from "@/lib/pricing";
import type { DesignConfig } from "@/lib/orders";
import PayButton from "./PayButton";

type DesignRow = {
  id: string; name: string; source: "designer" | "upload"; config: DesignConfig;
  preview_path: string | null; upload_path: string | null;
  products: { name: string; config: ProductConfig } | null;
};

export default async function CheckoutPage(props: PageProps<"/checkout">) {
  const sp = await props.searchParams;
  const designId = Array.isArray(sp.design) ? sp.design[0] : sp.design;
  if (!designId || !/^[0-9a-f-]{36}$/i.test(designId)) redirect("/products");
  const reorderRaw = Array.isArray(sp.reorder) ? sp.reorder[0] : sp.reorder;
  const reorderOf = reorderRaw && /^[0-9a-f-]{36}$/i.test(reorderRaw) ? reorderRaw : undefined;

  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/checkout?design=${designId}`)}`);

  // RLS guarantees this only returns the signed-in customer's own design
  const { data: design } = await sb.from("designs")
    .select("id,name,source,config,preview_path,upload_path,products(name,config)")
    .eq("id", designId).maybeSingle<DesignRow>();
  if (!design || !design.products) notFound();

  const cfg = design.config;
  let q;
  let problem: string | null = null;
  try {
    q = quote(design.products.config, {
      width_mm: cfg.width_mm, height_mm: cfg.height_mm, material: cfg.material, quantity: cfg.quantity,
    });
  } catch (e) {
    problem = e instanceof PricingError ? e.message : "Could not price this design";
  }

  // short-lived signed URL; the bucket itself is private
  let previewUrl: string | null = null;
  if (design.preview_path && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    const { data } = await createServiceClient().storage.from("uploads").createSignedUrl(design.preview_path, 600);
    previewUrl = data?.signedUrl ?? null;
  }

  const material = design.products.config.materials.find((m) => m.key === cfg.material)?.label ?? cfg.material;

  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <p className="font-mono text-xs tracking-widest text-accent">CHECKOUT</p>
      <h1 className="mt-2 font-display text-4xl font-bold">Review & pay</h1>

      <div className="mt-8 grid gap-6 md:grid-cols-[1fr_340px]">
        <section className="rounded-xl border border-line bg-card p-6">
          <h2 className="font-display text-xl font-semibold">{design.products.name}</h2>
          <dl className="mt-3 grid grid-cols-2 gap-y-1 text-sm">
            <dt className="text-muted">Size</dt><dd>{cfg.width_mm} × {cfg.height_mm} mm ({cfg.orientation})</dd>
            <dt className="text-muted">Material</dt><dd>{material}</dd>
            <dt className="text-muted">Quantity</dt><dd>{cfg.quantity.toLocaleString()}</dd>
            <dt className="text-muted">Artwork</dt>
            <dd>{design.source === "designer" ? "Designed in browser" : "Uploaded file"}</dd>
          </dl>
          {previewUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={previewUrl} alt="Your design preview" className="mt-5 max-h-72 rounded-lg border border-line bg-white" />
          ) : design.source === "upload" ? (
            <p className="mt-5 rounded-lg bg-paper2 p-3 text-sm text-muted">
              Our team will prepare a proof from your uploaded file for you to approve before printing.
            </p>
          ) : null}
          <p className="mt-5 text-sm text-muted">
            Nothing is printed until you approve a proof.{" "}
            <Link href="/products" className="text-accent underline">Start over</Link>
          </p>
        </section>

        <aside className="h-fit rounded-xl border border-line bg-ink p-6 text-paper">
          {q ? (
            <>
              <p className="font-mono text-xs tracking-widest text-paper/60">TOTAL · INC. VAT</p>
              <p className="mt-1 font-display text-4xl font-bold">{formatMoney(q.total_pence)}</p>
              <dl className="mt-4 space-y-1 border-t border-paper/20 pt-3 text-sm">
                <div className="flex justify-between"><dt className="text-paper/70">Net</dt><dd>{formatMoney(q.net_pence)}</dd></div>
                <div className="flex justify-between"><dt className="text-paper/70">VAT</dt><dd>{formatMoney(q.vat_pence)}</dd></div>
                {q.discount_percent > 0 && (
                  <div className="flex justify-between"><dt className="text-paper/70">Volume discount</dt><dd>{q.discount_percent}%</dd></div>
                )}
              </dl>
              <PayButton designId={design.id} reorderOf={reorderOf} />
              {reorderOf && (
                <p className="mt-3 rounded-lg bg-paper/10 p-3 text-xs">
                  Reorder: your previously approved artwork is reused — no new proof needed.
                </p>
              )}
              <p className="mt-3 text-xs text-paper/50">Secure payment by Stripe. One-off payment, no subscription.</p>
            </>
          ) : (
            <p className="text-warm" role="alert">{problem}</p>
          )}
        </aside>
      </div>
    </div>
  );
}
