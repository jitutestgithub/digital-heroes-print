"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { formatMoney, quote, PricingError, type ProductConfig } from "@/lib/pricing";
import AnimatedMoney from "@/components/AnimatedMoney";

/** Live configurator. Same quote() the server uses at checkout — no drift. */
export default function Configurator({ slug, config }: { slug: string; config: ProductConfig }) {
  const { sizing, materials, qty, orientations } = config;
  const [w, setW] = useState(sizing.default_w_mm);
  const [h, setH] = useState(sizing.default_h_mm);
  const [material, setMaterial] = useState(materials[0].key);
  const [quantity, setQuantity] = useState(Math.max(qty.min, 50));
  const [orientation, setOrientation] = useState<string>(orientations[0]);

  const result = useMemo(() => {
    try {
      return { q: quote(config, { width_mm: w, height_mm: h, material, quantity }), error: null };
    } catch (e) {
      return { q: null, error: e instanceof PricingError ? e.message : "Check your inputs" };
    }
  }, [config, w, h, material, quantity]);

  // Orientation is a parameter, not a SKU: portrait = taller than wide.
  function setOrient(o: string) {
    setOrientation(o);
    const long = Math.max(w, h), short = Math.min(w, h);
    if (o === "portrait") { setW(short); setH(long); } else { setW(long); setH(short); }
  }

  const q = result.q;
  const params = new URLSearchParams({
    w: String(w), h: String(h), m: material, q: String(quantity), o: orientation,
  });

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_380px]">
      <div className="space-y-6 rounded-xl border border-line bg-card p-6">
        <div className="grid grid-cols-2 gap-4">
          <NumberField label="Width (mm)" value={w} min={sizing.min_w_mm} max={sizing.max_w_mm} onChange={setW} />
          <NumberField label="Height (mm)" value={h} min={sizing.min_h_mm} max={sizing.max_h_mm} onChange={setH} />
        </div>

        <fieldset>
          <legend className="mb-2 font-mono text-xs tracking-widest text-muted">ORIENTATION</legend>
          <div className="flex gap-2">
            {orientations.map((o) => (
              <Chip key={o} active={orientation === o} onClick={() => setOrient(o)}>{o}</Chip>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="mb-2 font-mono text-xs tracking-widest text-muted">MATERIAL</legend>
          <div className="flex flex-wrap gap-2">
            {materials.map((m) => (
              <Chip key={m.key} active={material === m.key} onClick={() => setMaterial(m.key)}>{m.label}</Chip>
            ))}
          </div>
        </fieldset>

        <NumberField label="Quantity" value={quantity} min={qty.min} max={qty.max} onChange={setQuantity} />

        <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs text-muted">
          {config.pricing.discount_tiers.map((t) => (
            <span key={t.min_qty} className={quantity >= t.min_qty ? "text-accent" : ""}>
              {t.min_qty}+ → {t.percent}% off
            </span>
          ))}
        </div>
      </div>

      {/* Price panel: aria-live so screen readers hear the update */}
      <aside className="h-fit rounded-xl border border-line bg-ink p-6 text-paper lg:sticky lg:top-6" aria-live="polite">
        <p className="font-mono text-xs tracking-widest text-paper/60">YOUR PRICE · INC. VAT</p>
        {q ? (
          <>
            <p className="mt-2 font-display text-5xl font-bold transition-all"><AnimatedMoney pence={q.total_pence} /></p>
            <p className="mt-1 text-sm text-paper/70">
              {formatMoney(q.unit_price_pence)} each · {quantity.toLocaleString()} units
            </p>
            <dl className="mt-5 space-y-1 border-t border-paper/20 pt-4 text-sm">
              <Row k="Net" v={formatMoney(q.net_pence)} />
              <Row k={`VAT (${config.pricing.vat_rate * 100}%)`} v={formatMoney(q.vat_pence)} />
              {q.discount_percent > 0 && <Row k="Volume discount" v={`${q.discount_percent}% applied`} accent />}
            </dl>
            {q.min_order_applied && (
              <p className="mt-3 text-xs text-warm">Minimum order value applied.</p>
            )}
            {q.next_tier && (
              <p className="mt-3 rounded-lg bg-paper/10 p-3 text-xs">
                Order {q.next_tier.min_qty - quantity} more to save {q.next_tier.percent}%.
              </p>
            )}
            <Link
              href={`/design/${slug}?${params}`}
              className="mt-6 block rounded-full bg-accent px-5 py-3 text-center font-medium text-white transition hover:brightness-110"
            >
              Design it →
            </Link>
          </>
        ) : (
          <p className="mt-3 text-warm" role="alert">{result.error}</p>
        )}
      </aside>
    </div>
  );
}

function NumberField(p: { label: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <label className="block">
      <span className="mb-1 block font-mono text-xs tracking-widest text-muted">{p.label.toUpperCase()}</span>
      <input
        type="number"
        inputMode="numeric"
        value={Number.isFinite(p.value) ? p.value : ""}
        min={p.min}
        max={p.max}
        onChange={(e) => p.onChange(e.target.value === "" ? NaN : Number(e.target.value))}
        className="w-full rounded-lg border border-line bg-paper px-3 py-2 text-lg outline-none focus:border-accent"
      />
      <span className="mt-1 block text-xs text-muted">{p.min}–{p.max}</span>
    </label>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-full border px-4 py-2 text-sm capitalize transition ${
        active ? "border-accent bg-accent text-white" : "border-line bg-paper hover:border-accent"
      }`}
    >
      {children}
    </button>
  );
}

function Row({ k, v, accent }: { k: string; v: string; accent?: boolean }) {
  return (
    <div className="flex justify-between">
      <dt className="text-paper/70">{k}</dt>
      <dd className={accent ? "text-accent brightness-150" : ""}>{v}</dd>
    </div>
  );
}
