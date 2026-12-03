"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { PlaceholderDef } from "@/lib/designer";

type FitPatch = Partial<PlaceholderDef["fit"]>;

/** Edit a product's template: bleed, DPI and the per-placeholder fitting rules (PRD §4, §7). */
export default function TemplateForm({ id, name, bleed, dpi, placeholders }: {
  id: string; name: string; bleed: number; dpi: number; placeholders: PlaceholderDef[];
}) {
  const router = useRouter();
  const [rows, setRows] = useState<PlaceholderDef[]>(placeholders);
  const [b, setB] = useState(String(bleed));
  const [d, setD] = useState(String(dpi));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const set = (i: number, patch: Partial<Omit<PlaceholderDef, "fit">>) =>
    setRows((r) => r.map((p, n) => (n === i ? { ...p, ...patch } : p)));
  const setFit = (i: number, patch: FitPatch) =>
    setRows((r) => r.map((p, n) => (n === i ? { ...p, fit: { ...p.fit, ...patch } } : p)));

  async function save() {
    setBusy(true); setMsg(null);
    const res = await fetch(`/api/admin/templates/${id}`, {
      method: "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify({ bleed_mm: Number(b), dpi: Number(d), placeholders: rows }),
    });
    const json = await res.json().catch(() => ({}));
    setMsg({ ok: res.ok, text: res.ok ? "Template saved. New orders use it immediately." : json.error ?? "Could not save" });
    if (res.ok) router.refresh();
    setBusy(false);
  }

  const cell = "w-full rounded-md border border-line bg-paper px-2 py-1 text-xs";
  const num = (value: number, onChange: (x: number) => void, label: string) => (
    <input className={cell} type="number" step="any" value={value} aria-label={label}
      onChange={(e) => onChange(Number(e.target.value))} />
  );

  return (
    <details className="rounded-xl border border-line bg-card p-5">
      <summary className="cursor-pointer font-display text-lg font-semibold">Template · {name}</summary>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:w-80">
        <label className="text-xs text-muted">Bleed (mm)
          <input type="number" step="0.5" min="0" max="10" value={b} onChange={(e) => setB(e.target.value)} className={cell} />
        </label>
        <label className="text-xs text-muted">Resolution (DPI)
          <input type="number" step="1" min="72" max="1200" value={d} onChange={(e) => setD(e.target.value)} className={cell} />
        </label>
      </div>

      <p className="mt-5 font-mono text-[11px] tracking-widest text-muted">PLACEHOLDERS · positions in mm at the default size</p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[820px] text-left text-xs">
          <thead className="text-muted">
            <tr>
              {["Key (CSV column)", "X", "Y", "W", "H", "Default text", "Shrink", "Tracking", "Min pt", "Max pt", ""].map((h) => (
                <th key={h} scope="col" className="px-1 pb-1 font-normal">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((p, i) => (
              <tr key={i}>
                <td className="p-1"><input className={cell} value={p.key} aria-label="Key" onChange={(e) => set(i, { key: e.target.value.toLowerCase() })} /></td>
                <td className="p-1">{num(p.x, (x) => set(i, { x }), "X")}</td>
                <td className="p-1">{num(p.y, (y) => set(i, { y }), "Y")}</td>
                <td className="p-1">{num(p.w, (w) => set(i, { w }), "Width")}</td>
                <td className="p-1">{num(p.h, (h) => set(i, { h }), "Height")}</td>
                <td className="p-1"><input className={cell} value={p.default_text} aria-label="Default text" onChange={(e) => set(i, { default_text: e.target.value })} /></td>
                <td className="p-1 text-center"><input type="checkbox" checked={p.fit.shrink_to_fit} aria-label="Shrink to fit" onChange={(e) => setFit(i, { shrink_to_fit: e.target.checked })} /></td>
                <td className="p-1">{num(p.fit.tracking, (tracking) => setFit(i, { tracking }), "Tracking")}</td>
                <td className="p-1">{num(p.fit.min_font, (min_font) => setFit(i, { min_font }), "Min font")}</td>
                <td className="p-1">{num(p.fit.max_font, (max_font) => setFit(i, { max_font }), "Max font")}</td>
                <td className="p-1"><button type="button" className="text-red-700 underline" onClick={() => setRows((r) => r.filter((_, n) => n !== i))}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" className="rounded-full border border-line px-4 py-1.5 text-sm hover:border-accent"
          onClick={() => setRows((r) => [...r, { key: `field${r.length + 1}`, x: 5, y: 5, w: 40, h: 15, default_text: "Text", fit: { shrink_to_fit: true, tracking: 0, min_font: 6, max_font: 48 } }])}>
          + Add placeholder
        </button>
        <button type="button" disabled={busy} onClick={save} className="rounded-full bg-accent px-5 py-2 text-sm text-white hover:brightness-110 disabled:opacity-50">
          Save template
        </button>
        {msg && <span role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-accent" : "text-red-700"}`}>{msg.text}</span>}
      </div>
    </details>
  );
}
