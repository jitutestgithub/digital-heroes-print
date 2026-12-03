import { createClient } from "@/lib/supabase/server";
import { formatMoney } from "@/lib/pricing";
import { summarise, type ReportRow } from "@/lib/reports";
import { PIPELINE, STATUS_LABEL } from "@/lib/status";

type Raw = {
  status: string; total_pence: number; vat_pence: number; quantity: number; created_at: string; paid_at: string | null;
  products: { divisions: { name: string } | null } | null;
};

export default async function ReportsPage() {
  const sb = await createClient(); // RLS: admin policy
  const { data } = await sb.from("orders")
    .select("status,total_pence,vat_pence,quantity,created_at,paid_at,products(divisions(name))")
    .order("created_at", { ascending: false }).limit(5000).returns<Raw[]>();

  const rows: ReportRow[] = (data ?? []).map((r) => ({
    status: r.status, total_pence: r.total_pence, vat_pence: r.vat_pence, quantity: r.quantity,
    created_at: r.created_at, paid: !!r.paid_at, division: r.products?.divisions?.name ?? "Other",
  }));
  const s = summarise(rows);
  const maxOrders = Math.max(1, ...s.byDivision.map((d) => d.orders));

  const tiles = [
    { label: "ORDERS", value: s.orders.toLocaleString(), note: `${s.last30.orders} in the last 30 days` },
    { label: "REVENUE · INC. VAT", value: formatMoney(s.revenue), note: `${formatMoney(s.net)} net of VAT` },
    { label: "AVERAGE ORDER", value: formatMoney(s.avgOrder), note: "paid orders only" },
    { label: "LAST 30 DAYS", value: formatMoney(s.last30.revenue), note: "inc. VAT" },
  ];

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-bold">Reports</h1>
        <a href="/api/admin/export" className="rounded-full border border-line bg-card px-4 py-2 text-sm hover:border-accent">
          Export orders for accounting (CSV)
        </a>
      </div>

      {/* headline numbers: plain stat tiles, no chart needed for a single figure */}
      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-xl border border-line bg-card p-4">
            <p className="font-mono text-[11px] tracking-widest text-muted">{t.label}</p>
            <p className="mt-1 font-display text-2xl font-bold sm:text-3xl">{t.value}</p>
            <p className="mt-1 text-xs text-muted">{t.note}</p>
          </div>
        ))}
      </div>

      <section className="mt-10">
        <h2 className="font-display text-xl font-semibold">Orders by pipeline stage</h2>
        <ol className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
          {PIPELINE.map((st) => (
            <li key={st} className="rounded-lg border border-line bg-card px-3 py-3 text-center">
              <p className="font-display text-xl font-bold">{s.byStatus[st] ?? 0}</p>
              <p className="font-mono text-[10px] tracking-wider text-muted">{STATUS_LABEL[st].toUpperCase()}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* single series, one hue: bars carry their own value labels, so no legend or axis is needed */}
      <section className="mt-10">
        <h2 className="font-display text-xl font-semibold">Orders by product family</h2>
        {s.byDivision.length === 0 ? (
          <p className="mt-3 rounded-xl border border-dashed border-line p-6 text-sm text-muted">No paid orders yet.</p>
        ) : (
          <>
            <ul className="mt-4 space-y-3" aria-label="Orders per product family">
              {s.byDivision.map((d) => (
                <li key={d.name} title={`${d.name}: ${d.orders} orders, ${d.units.toLocaleString()} units, ${formatMoney(d.revenue)}`}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span>{d.name}</span>
                    <span className="font-mono text-xs text-muted">{d.orders} orders · {d.units.toLocaleString()} units</span>
                  </div>
                  <div className="mt-1 h-2.5 w-full rounded-full bg-paper2">
                    <div className="h-full rounded-r-[4px] rounded-l-full bg-accent transition-all" style={{ width: `${(d.orders / maxOrders) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
            <details className="mt-4 text-sm">
              <summary className="cursor-pointer text-muted hover:text-accent">View as table</summary>
              <table className="mt-2 w-full text-left">
                <thead className="font-mono text-[11px] tracking-widest text-muted">
                  <tr><th className="py-2">FAMILY</th><th>ORDERS</th><th>UNITS</th><th className="text-right">REVENUE</th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {s.byDivision.map((d) => (
                    <tr key={d.name}><td className="py-2">{d.name}</td><td>{d.orders}</td><td>{d.units.toLocaleString()}</td><td className="text-right">{formatMoney(d.revenue)}</td></tr>
                  ))}
                </tbody>
              </table>
            </details>
          </>
        )}
      </section>
      {rows.length >= 5000 && <p className="mt-6 text-xs text-muted">Showing the most recent 5,000 orders.</p>}
    </div>
  );
}
