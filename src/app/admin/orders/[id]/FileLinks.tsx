"use client";

import { useEffect, useState } from "react";

/**
 * Loads short-lived (5 min) signed download links for production files on demand, so a link
 * is never sitting in the page HTML or cache. Re-fetches when the file count changes.
 */
export default function FileLinks({ orderId, count }: { orderId: string; count: number }) {
  const [files, setFiles] = useState<{ name: string; kind: string; url: string | null }[] | null>(null);

  useEffect(() => {
    if (!count) return;
    let alive = true;
    fetch(`/api/admin/orders/${orderId}/print-files`)
      .then((r) => r.json())
      .then((j) => alive && setFiles(j.files ?? []))
      .catch(() => alive && setFiles([]));
    return () => { alive = false; };
  }, [orderId, count]);

  if (!count) return <p className="text-sm text-muted">No production files yet.</p>;
  if (!files) return <p className="text-sm text-muted">Loading links…</p>;
  return (
    <ul className="divide-y divide-line rounded-lg border border-line bg-card text-sm">
      {files.map((f) => (
        <li key={f.name} className="flex items-center justify-between gap-3 px-3 py-2">
          <span className="min-w-0 truncate font-mono text-xs">{f.name}</span>
          {f.url
            ? <a href={f.url} className="shrink-0 rounded-full bg-accent px-3 py-1 text-xs text-white hover:brightness-110">Download</a>
            : <span className="text-xs text-red-700">unavailable</span>}
        </li>
      ))}
    </ul>
  );
}
