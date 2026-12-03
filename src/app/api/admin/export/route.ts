import { getAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const money = (p: number) => (p / 100).toFixed(2);

/**
 * Accounting export (PRD §5 "Xero-ready data shape"): one row per paid order, columns follow
 * Xero's sales-invoice import template. Amounts are VAT-inclusive; import with "Tax inclusive".
 * No API call is made — this is the hand-off format until the full integration is switched on.
 */
export async function GET() {
  if (!(await getAdmin())) return new Response("Forbidden", { status: 403 });
  const sb = await createClient(); // RLS: admin sees all orders

  const { data } = await sb.from("orders")
    .select("order_number,created_at,quantity,total_pence,vat_pence,currency,products(name),profiles(full_name,email)")
    .not("paid_at", "is", null).order("created_at", { ascending: false }).limit(5000)
    .returns<{
      order_number: number; created_at: string; quantity: number; total_pence: number; vat_pence: number; currency: string;
      products: { name: string } | null; profiles: { full_name: string | null; email: string } | null;
    }[]>();

  const header = ["*ContactName", "EmailAddress", "*InvoiceNumber", "Reference", "*InvoiceDate", "*DueDate", "Description",
    "*Quantity", "*UnitAmount", "*AccountCode", "*TaxType", "TaxAmount", "Currency"];
  const lines = [header.join(",")];
  for (const o of data ?? []) {
    const date = o.created_at.slice(0, 10);
    lines.push([
      q(o.profiles?.full_name || o.profiles?.email), q(o.profiles?.email), q(`INV-${o.order_number}`), q(`Order ${o.order_number}`),
      date, date, q(o.products?.name), o.quantity, money(o.total_pence / o.quantity), 200,
      q("20% (VAT on Income)"), money(o.vat_pence), o.currency,
    ].join(","));
  }
  return new Response(lines.join("\r\n") + "\r\n", {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="orders-${new Date().toISOString().slice(0, 10)}.csv"`,
      "cache-control": "private, no-store",
    },
  });
}
