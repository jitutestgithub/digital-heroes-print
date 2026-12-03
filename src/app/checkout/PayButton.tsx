"use client";

import { useState } from "react";

export default function PayButton({ designId, reorderOf }: { designId: string; reorderOf?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pay() {
    setBusy(true); setError(null);
    try {
      const res = await fetch("/api/checkout", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ design_id: designId, reorder_of: reorderOf }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.url) throw new Error(json.error ?? "Could not start payment");
      window.location.href = json.url;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
      setBusy(false);
    }
  }

  return (
    <>
      <button onClick={pay} disabled={busy}
        className="mt-5 w-full rounded-full bg-accent px-5 py-3.5 text-base font-medium text-white shadow-sm transition hover:-translate-y-0.5 hover:brightness-110 disabled:opacity-50 disabled:hover:translate-y-0">
        {busy ? "Redirecting…" : "Pay now →"}
      </button>
      {error && <p className="mt-3 text-sm text-warm" role="alert">{error}</p>}
    </>
  );
}
