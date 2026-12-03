import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient, createServiceClient, getUser } from "@/lib/supabase/server";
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
  const user = await getUser();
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
  const specs = [
    `${cfg.width_mm}×${cfg.height_mm} mm`, cfg.orientation, material, `${cfg.quantity.toLocaleString()} units`,
    design.source === "designer" ? "Designed in browser" : "Uploaded file",
  ];
  // Stripe test keys only: tell reviewers which card to use. Never shown with a live key.
  const testMode = process.env.STRIPE_SECRET_KEY?.trim().startsWith("sk_test_") ?? false;
  const NEXT = [
    { t: "Pay securely", d: "One-off payment through Stripe. No subscription." },
    { t: "We prepare your proof", d: "Print files are generated from your design, with bleed." },
    { t: "You approve it", d: "Check the proof, approve or ask for changes." },
    { t: "We print and ship", d: "Production starts only after your approval." },
  ];

  return (
    <div>
      <div className="relative overflow-hidden border-b border-line">
        <div aria-hidden className="bg-grid pointer-events-none absolute inset-0" />
        <div className="relative mx-auto max-w-5xl px-4 py-6 sm:py-8">
          <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[10px] tracking-widest sm:text-[11px]" aria-label="Order steps">
            {["CONFIGURE", "DESIGN", "REVIEW & PAY", "PROOF"].map((s, i) => (
              <li key={s} aria-current={i === 2 ? "step" : undefined} className="flex items-center gap-2">
                <span className={i < 2 ? "text-accent" : i === 2 ? "rounded-full bg-accent px-2.5 py-0.5 text-white" : "text-muted"}>
                  {i < 2 ? "✓ " : `${i + 1} · `}{s}
                </span>
                {i < 3 && <span aria-hidden className="text-line">—</span>}
              </li>
            ))}
          </ol>
          <h1 className="mt-3 font-display text-3xl font-bold sm:text-4xl">Review & pay</h1>
        </div>
      </div>

      <div className="mx-auto grid max-w-5xl gap-6 px-4 py-8 md:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <section className="overflow-hidden rounded-2xl border border-line bg-card">
            <div className="p-5 sm:p-6">
              <p className="font-mono text-xs tracking-widest text-muted">YOUR ORDER</p>
              <h2 className="mt-1 font-display text-2xl font-semibold">{design.products.name}</h2>
              <ul className="mt-3 flex flex-wrap gap-1.5 font-mono text-[11px]">
                {specs.map((s) => <li key={s} className="rounded-md bg-paper2 px-2 py-0.5">{s}</li>)}
              </ul>
            </div>
            {previewUrl ? (
              <div className="min-h-[16rem] border-t border-line bg-paper2 p-5 sm:p-6">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={previewUrl} alt="Your design preview"
                  className="mx-auto max-h-72 w-auto max-w-full rounded-lg bg-white shadow-[0_18px_40px_-18px_rgba(18,23,15,0.5)]" />
              </div>
            ) : design.source === "upload" ? (
              <p className="border-t border-line bg-paper2 p-5 text-sm text-muted">
                Our team will prepare a proof from your uploaded file for you to approve before printing.
              </p>
            ) : null}
            <p className="border-t border-line p-4 text-sm text-muted sm:px-6">
              Nothing is printed until you approve a proof.{" "}
              <Link href="/products" className="text-accent underline">Start over</Link>
            </p>
          </section>

          <section className="rounded-2xl border border-line bg-card p-5 sm:p-6">
            <h2 className="font-mono text-xs tracking-widest text-muted">WHAT HAPPENS NEXT</h2>
            <ol className="mt-4 space-y-4">
              {NEXT.map((n, i) => (
                <li key={n.t} className="flex gap-3">
                  <span aria-hidden className={`grid h-7 w-7 shrink-0 place-items-center rounded-full font-mono text-xs ${i === 0 ? "bg-accent text-white" : "border border-line bg-paper2 text-muted"}`}>{i + 1}</span>
                  <span><span className="block text-sm font-medium">{n.t}</span><span className="block text-sm text-muted">{n.d}</span></span>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="h-fit space-y-3 md:sticky md:top-6">
          <div className="rounded-2xl border border-line bg-ink p-6 text-paper">
            {q ? (
              <>
                <p className="font-mono text-xs tracking-widest text-paper/60">TOTAL · INC. VAT</p>
                <p className="mt-1 font-display text-5xl font-bold">{formatMoney(q.total_pence)}</p>
                <dl className="mt-4 space-y-1.5 border-t border-paper/20 pt-3 text-sm">
                  <div className="flex justify-between"><dt className="text-paper/70">Net</dt><dd>{formatMoney(q.net_pence)}</dd></div>
                  <div className="flex justify-between"><dt className="text-paper/70">VAT (20%)</dt><dd>{formatMoney(q.vat_pence)}</dd></div>
                  {q.discount_percent > 0 && (
                    <div className="flex justify-between"><dt className="text-paper/70">Volume discount</dt><dd className="text-warm">−{q.discount_percent}%</dd></div>
                  )}
                </dl>
                <PayButton designId={design.id} reorderOf={reorderOf} />
                {reorderOf && (
                  <p className="mt-3 rounded-lg bg-paper/10 p-3 text-xs">
                    Reorder: your previously approved artwork is reused. No new proof needed.
                  </p>
                )}
                <ul className="mt-4 space-y-1 font-mono text-[10px] tracking-widest text-paper/50">
                  <li>🔒 SECURE PAYMENT BY STRIPE</li>
                  <li>✓ ONE-OFF PAYMENT, NO SUBSCRIPTION</li>
                </ul>
              </>
            ) : (
              <p className="text-warm" role="alert">{problem}</p>
            )}
          </div>
          {testMode && q && (
            <div className="rounded-xl border border-dashed border-warm bg-warm/10 p-4 text-sm">
              <p className="font-mono text-[10px] tracking-widest text-[#7a4510]">TEST MODE · NO REAL MONEY</p>
              <p className="mt-1 text-[#5c3a10]">Use card <b className="font-mono">4242 4242 4242 4242</b>, any future expiry, any CVC.</p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
