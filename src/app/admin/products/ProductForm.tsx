"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { ProductConfig } from "@/lib/pricing";

export default function ProductForm({ id, name, active, pricing }: {
  id: string; name: string; active: boolean; pricing: ProductConfig["pricing"];
}) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const tiersText = pricing.discount_tiers.map((t) => `${t.min_qty}:${t.percent}`).join(", ");

  async function patch(body: unknown, okText: string) {
    setBusy(true); setMsg(null);
    const res = await fetch(`/api/admin/products/${id}`, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    setMsg({ ok: res.ok, text: res.ok ? okText : json.error ?? "Could not save" });
    if (res.ok) router.refresh();
    setBusy(false);
  }

  function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const tiers = String(f.get("tiers") ?? "").split(",").map((s) => s.trim()).filter(Boolean).map((s) => {
      const [q, p] = s.split(":").map(Number);
      return { min_qty: q, percent: p };
    });
    if (tiers.some((t) => !Number.isFinite(t.min_qty) || !Number.isFinite(t.percent)))
      return setMsg({ ok: false, text: 'Tiers look like "100:10, 500:20" (quantity:percent).' });
    patch({
      pricing: {
        base_pence: Number(f.get("base")), per_cm2_pence: Number(f.get("area")),
        min_order_pence: Math.round(Number(f.get("min"))), vat_rate: Number(f.get("vat")) / 100, discount_tiers: tiers,
      },
    }, "Pricing saved — the storefront calculator uses it immediately.");
  }

  const field = "mt-1 w-full rounded-lg border border-line bg-paper px-3 py-2 text-sm";
  return (
    <form onSubmit={save} className="rounded-xl border border-line bg-card p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-semibold">{name}</h2>
        <button type="button" disabled={busy} onClick={() => patch({ is_active: !active }, active ? "Hidden from the storefront" : "Visible again")}
          className={`rounded-full px-3 py-1 text-xs ${active ? "bg-accent/15 text-accent" : "bg-paper2 text-muted"}`}>
          {active ? "Active · click to hide" : "Hidden · click to show"}
        </button>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <label className="text-xs text-muted">Base per unit (p)<input name="base" type="number" step="0.01" min="0" defaultValue={pricing.base_pence} className={field} /></label>
        <label className="text-xs text-muted">Per cm² (p)<input name="area" type="number" step="0.01" min="0" defaultValue={pricing.per_cm2_pence} className={field} /></label>
        <label className="text-xs text-muted">Min order (p)<input name="min" type="number" step="1" min="0" defaultValue={pricing.min_order_pence} className={field} /></label>
        <label className="text-xs text-muted">VAT (%)<input name="vat" type="number" step="0.5" min="0" max="50" defaultValue={pricing.vat_rate * 100} className={field} /></label>
      </div>
      <label className="mt-3 block text-xs text-muted">Volume discounts (quantity:percent)
        <input name="tiers" defaultValue={tiersText} className={field} />
      </label>
      <div className="mt-4 flex items-center gap-3">
        <button disabled={busy} className="rounded-full bg-accent px-5 py-2 text-sm text-white hover:brightness-110 disabled:opacity-50">Save pricing</button>
        {msg && <span role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-accent" : "text-red-700"}`}>{msg.text}</span>}
      </div>
    </form>
  );
}
