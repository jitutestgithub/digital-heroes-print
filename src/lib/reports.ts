import { PIPELINE, type OrderStatus } from "./status.ts";

export type ReportOrder = {
  status: OrderStatus; total_pence: number; vat_pence: number; quantity: number;
  paid_at: string | null; division: string;
};

export type Summary = {
  orders: number;
  paidOrders: number;
  revenue_pence: number;         // VAT-inclusive, paid orders only
  vat_pence: number;
  net_pence: number;
  units: number;
  avg_order_pence: number;
  byStatus: Record<OrderStatus, number>;
  byDivision: { division: string; orders: number; units: number; revenue_pence: number }[];
};

/** Totals for the reports page. Revenue counts PAID orders only (quotes/unpaid never inflate it). */
export function summarize(orders: ReportOrder[]): Summary {
  const byStatus = Object.fromEntries(PIPELINE.map((s) => [s, 0])) as Record<OrderStatus, number>;
  const divs = new Map<string, { orders: number; units: number; revenue_pence: number }>();
  let revenue = 0, vat = 0, units = 0, paid = 0;

  for (const o of orders) {
    byStatus[o.status] += 1;
    const d = divs.get(o.division) ?? { orders: 0, units: 0, revenue_pence: 0 };
    d.orders += 1; d.units += o.quantity;
    if (o.paid_at) {
      paid += 1; revenue += o.total_pence; vat += o.vat_pence; units += o.quantity;
      d.revenue_pence += o.total_pence;
    }
    divs.set(o.division, d);
  }
  return {
    orders: orders.length, paidOrders: paid,
    revenue_pence: revenue, vat_pence: vat, net_pence: revenue - vat, units,
    avg_order_pence: paid ? Math.round(revenue / paid) : 0,
    byStatus,
    byDivision: [...divs.entries()].map(([division, v]) => ({ division, ...v }))
      .sort((a, b) => b.revenue_pence - a.revenue_pence),
  };
}

/** Spreadsheet-safe CSV cell: quotes, and neutralises =,+,-,@ (CSV/formula injection). */
export function csvCell(v: string | number): string {
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s) && typeof v === "string") s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export type ExportRow = {
  order_number: number; customer_name: string; customer_email: string; created_at: string;
  product_name: string; description: string; quantity: number;
  total_pence: number; vat_pence: number; vat_rate: number; currency: string;
};

/**
 * Orders as a Xero "sales invoice" import CSV (PRD §5 "Xero-ready data shape").
 * UnitAmount is NET (excl. VAT); TaxType is the Xero UK 20% VAT-on-income label.
 */
export function toXeroCsv(rows: ExportRow[]): string {
  const head = ["*ContactName", "EmailAddress", "*InvoiceNumber", "Reference", "*InvoiceDate", "*DueDate",
    "Description", "*Quantity", "*UnitAmount", "*AccountCode", "*TaxType", "Currency"];
  const lines = [head.join(",")];
  for (const r of rows) {
    const net = r.total_pence - r.vat_pence;
    const date = r.created_at.slice(0, 10);
    lines.push([
      r.customer_name || r.customer_email, r.customer_email, `INV-${r.order_number}`, `Order ${r.order_number}`,
      date, date, `${r.product_name} — ${r.description}`, r.quantity,
      (net / r.quantity / 100).toFixed(4), "200",
      r.vat_rate > 0 ? `${Math.round(r.vat_rate * 100)}% (VAT on Income)` : "No VAT", r.currency,
    ].map((c) => csvCell(c)).join(","));
  }
  return lines.join("\r\n") + "\r\n";
}

// ---- Reports page summary ------------------------------------------------------------
export type ReportRow = {
  status: string; total_pence: number; vat_pence: number; quantity: number;
  created_at: string; paid: boolean; division: string;
};

/** Paid orders only: unpaid quotes never count towards orders, revenue or throughput. */
export function summarise(rows: ReportRow[], now: Date = new Date()) {
  const since = now.getTime() - 30 * 86_400_000;
  const paid = rows.filter((r) => r.paid);
  const byStatus: Record<string, number> = {};
  const divs = new Map<string, { name: string; orders: number; units: number; revenue: number }>();
  let revenue = 0, vat = 0;
  const last30 = { orders: 0, revenue: 0 };
  for (const r of paid) {
    revenue += r.total_pence; vat += r.vat_pence;
    byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
    const d = divs.get(r.division) ?? { name: r.division, orders: 0, units: 0, revenue: 0 };
    d.orders += 1; d.units += r.quantity; d.revenue += r.total_pence;
    divs.set(r.division, d);
    if (new Date(r.created_at).getTime() >= since) { last30.orders += 1; last30.revenue += r.total_pence; }
  }
  return {
    orders: paid.length, revenue, net: revenue - vat,
    avgOrder: paid.length ? Math.round(revenue / paid.length) : 0,
    last30, byStatus,
    byDivision: [...divs.values()].sort((a, b) => b.revenue - a.revenue),
  };
}
