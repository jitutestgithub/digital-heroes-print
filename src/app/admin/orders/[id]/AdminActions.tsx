"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Issue = { row: number; message: string };
type Props = {
  orderId: string;
  next: { to: "order" | "artwork" | "completed"; label: string } | null;
  canArchive: boolean; archived: boolean;
  canProof: boolean;
  approved: boolean; hasFiles: boolean; isUpload: boolean;
};

/** Staff controls. The API re-checks every rule; the UI just hides what can't be done. */
export default function AdminActions(p: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; issues?: Issue[] } | null>(null);

  async function call(key: string, url: string, init: RequestInit, okText: string) {
    setBusy(key); setMsg(null);
    try {
      const res = await fetch(url, init);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) setMsg({ ok: false, text: json.error ?? "Failed", issues: json.issues });
      else { setMsg({ ok: true, text: okText }); router.refresh(); }
    } finally { setBusy(null); }
  }
  const json = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const upload = (file: File): RequestInit => { const fd = new FormData(); fd.append("file", file); return { method: "POST", body: fd }; };

  const btn = "rounded-full px-5 py-2 text-sm transition disabled:opacity-50";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        {p.next && (
          <button disabled={!!busy} className={`${btn} bg-accent text-white hover:brightness-110`}
            onClick={() => call("status", `/api/admin/orders/${p.orderId}/status`, json({ to: p.next!.to }), "Status updated")}>
            {busy === "status" ? "Updating…" : p.next.label}
          </button>
        )}
        {p.canArchive && (
          <button disabled={!!busy} className={`${btn} border border-line hover:border-accent`}
            onClick={() => call("archive", `/api/admin/orders/${p.orderId}/status`,
              { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ archived: !p.archived }) },
              p.archived ? "Restored from archive" : "Archived")}>
            {p.archived ? "Restore from archive" : "Archive"}
          </button>
        )}
      </div>

      {p.canProof && (
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Upload a proof (PNG/JPG) — creates the next version</span>
          <input type="file" accept="image/png,image/jpeg" disabled={!!busy} className="text-sm"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) call("proof", `/api/admin/orders/${p.orderId}/proofs`, upload(f), "Proof uploaded and sent to the customer"); e.target.value = ""; }} />
        </label>
      )}

      <div className="rounded-xl border border-line bg-paper p-4">
        <p className="text-sm font-medium">Production files</p>
        {!p.approved ? (
          <p className="mt-1 text-sm text-muted">Locked until the customer approves a proof.</p>
        ) : (
          <div className="mt-2 space-y-3">
            {!p.isUpload && (
              <button disabled={!!busy} className={`${btn} bg-ink text-paper hover:brightness-125`}
                onClick={() => call("gen", `/api/admin/orders/${p.orderId}/print-files`, json({ force: p.hasFiles }),
                  p.hasFiles ? "Files regenerated" : "Files generated")}>
                {busy === "gen" ? "Rendering…" : p.hasFiles ? "Regenerate print files" : "Generate print files"}
              </button>
            )}
            <label className="block text-sm">
              <span className="mb-1 block text-muted">
                {p.isUpload ? "Customer supplied artwork — upload the production-ready PDF" : "Or upload a production PDF manually"}
              </span>
              <input type="file" accept="application/pdf,.pdf" disabled={!!busy} className="text-sm"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) call("prod", `/api/admin/orders/${p.orderId}/production-file`, upload(f), "Production file saved"); e.target.value = ""; }} />
            </label>
          </div>
        )}
      </div>

      {msg && (
        <div role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-accent" : "text-red-700"}`}>
          <p>{msg.text}</p>
          {!!msg.issues?.length && (
            <ul className="mt-1 max-h-40 list-disc overflow-auto pl-5 text-muted">
              {msg.issues.map((i, n) => <li key={n}>{i.row ? `Line ${i.row}: ` : ""}{i.message}</li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
