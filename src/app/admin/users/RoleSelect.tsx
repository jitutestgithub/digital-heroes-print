"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function RoleSelect({ userId, role, isSelf }: { userId: string; role: string; isSelf: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function change(next: string) {
    if (!window.confirm(`Change this user to "${next}"?`)) return;
    setBusy(true); setError(null);
    const res = await fetch(`/api/admin/users/${userId}/role`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ role: next }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) setError(json.error ?? "Failed"); else router.refresh();
    setBusy(false);
  }

  return (
    <div>
      <select value={role} disabled={busy || isSelf} onChange={(e) => change(e.target.value)} aria-label="Role"
        className="rounded-lg border border-line bg-paper px-2 py-1 text-sm disabled:opacity-60">
        <option value="customer">customer</option>
        <option value="admin">admin</option>
      </select>
      {isSelf && <span className="ml-2 text-xs text-muted">(you)</span>}
      {error && <p className="mt-1 text-xs text-red-700" role="alert">{error}</p>}
    </div>
  );
}
