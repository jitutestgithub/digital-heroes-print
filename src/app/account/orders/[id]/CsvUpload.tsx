"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { sampleCsv } from "@/lib/csvmerge";

type Issue = { row: number; message: string };

/** Variable-data upload for products like race numbers: one artwork per CSV row. */
export default function CsvUpload({ orderId, keys, hasCsv }: { orderId: string; keys: string[]; hasCsv: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [done, setDone] = useState<{ rows: number; matched: string[]; missing: string[] } | null>(null);

  async function upload(file: File) {
    setBusy(true); setError(null); setIssues([]); setDone(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(`/api/orders/${orderId}/csv`, { method: "POST", body: fd });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error ?? "Upload failed");
        setIssues(json.issues ?? []);
        return;
      }
      setDone(json);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  const sampleHref = `data:text/csv;charset=utf-8,${encodeURIComponent(sampleCsv(keys))}`;

  return (
    <div className="mt-4 rounded-xl border border-line bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-lg font-semibold">Runner list (CSV)</h3>
        <span className={`rounded-full px-3 py-1 text-xs ${hasCsv || done ? "bg-accent/15 text-accent" : "bg-warm/25"}`}>
          {hasCsv || done ? "Uploaded" : "Required before approval"}
        </span>
      </div>
      <p className="mt-2 text-sm text-muted">
        One row per runner. Columns: <code className="font-mono">{keys.join(", ")}</code>. Each row becomes its own
        print-ready file. Long names shrink to fit automatically.{" "}
        <a href={sampleHref} download="sample.csv" className="text-accent underline">Download a sample</a>
      </p>
      <input type="file" accept=".csv,text/csv" disabled={busy} className="mt-3 block text-sm"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ""; }} />
      {busy && <p className="mt-2 text-sm text-muted">Checking every row…</p>}
      {done && (
        <p className="mt-3 text-sm text-accent" role="status">
          {done.rows} rows accepted. Filled: {done.matched.join(", ")}.
          {done.missing.length > 0 && ` Not in the CSV (design text kept): ${done.missing.join(", ")}.`}
        </p>
      )}
      {error && (
        <div className="mt-3 text-sm" role="alert">
          <p className="text-red-700">{error}</p>
          {issues.length > 0 && (
            <ul className="mt-2 max-h-40 list-disc space-y-0.5 overflow-auto pl-5 text-muted">
              {issues.map((i, n) => <li key={n}>{i.row ? `Line ${i.row}: ` : ""}{i.message}</li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
