"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** Approve / request-changes controls. All rules are enforced by the API, this is just the UI. */
export default function ProofActions({ proofId, version }: { proofId: string; version: number }) {
  const router = useRouter();
  const [mode, setMode] = useState<"idle" | "changes">("idle");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decide(payload: { action: "approve" } | { action: "changes"; note: string }) {
    setBusy(true); setError(null);
    try {
      const res = await fetch(`/api/proofs/${proofId}/decision`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Could not save your decision");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 space-y-3">
      {mode === "idle" ? (
        <div className="flex flex-col gap-2.5">
          <button
            disabled={busy}
            onClick={() => {
              if (window.confirm(`Approve proof v${version}? Once approved it goes to production and can’t be changed.`))
                decide({ action: "approve" });
            }}
            className="w-full rounded-full bg-accent px-6 py-3 font-medium text-white shadow-sm transition hover:-translate-y-0.5 hover:brightness-110 disabled:opacity-50"
          >
            {busy ? "Saving…" : `Approve v${version}`}
          </button>
          <button disabled={busy} onClick={() => setMode("changes")}
            className="w-full rounded-full border border-line bg-card px-6 py-3 transition hover:border-accent hover:text-accent">
            Request changes
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <label className="block text-sm">
            <span className="mb-1 block text-muted">What should we change?</span>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={4} maxLength={1000}
              className="w-full rounded-lg border border-line bg-paper px-3 py-2 outline-none focus:border-accent" />
          </label>
          <div className="flex gap-3">
            <button disabled={busy || note.trim().length < 3}
              onClick={() => decide({ action: "changes", note: note.trim() })}
              className="rounded-full bg-ink px-6 py-3 text-white disabled:opacity-50">
              {busy ? "Sending…" : "Send change request"}
            </button>
            <button disabled={busy} onClick={() => setMode("idle")} className="text-sm underline">Cancel</button>
          </div>
        </div>
      )}
      {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
    </div>
  );
}
