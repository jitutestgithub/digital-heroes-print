import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { buildInvoicePdf } from "@/lib/invoice";
import type { ProductConfig } from "@/lib/pricing";

export const runtime = "nodejs";

export async function GET(_req: Request, ctx: RouteContext<"/api/orders/[id]/invoice">) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in" }, { status: 401 });

  // RLS: customers only see their own orders; admins see all
  const { data: o } = await sb.from("orders")
    .select("order_number,created_at,quantity,unit_price_pence,discount_percent,total_pence,vat_pence,currency,paid_at,config,products(name,config),profiles(full_name,email)")
    .eq("id", id)
    .maybeSingle<{
      order_number: number; created_at: string; quantity: number; unit_price_pence: number;
      discount_percent: number; total_pence: number; vat_pence: number; currency: string; paid_at: string | null;
      config: { width_mm: number; height_mm: number; material: string };
      products: { name: string; config: ProductConfig } | null;
      profiles: { full_name: string | null; email: string } | null;
    }>();
  if (!o || !o.products) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const material = o.products.config.materials.find((m) => m.key === o.config.material)?.label ?? o.config.material;
  const pdf = await buildInvoicePdf({
    order_number: o.order_number, created_at: o.created_at,
    customer_name: o.profiles?.full_name ?? "", customer_email: o.profiles?.email ?? user.email ?? "",
    product_name: o.products.name,
    description: `${o.config.width_mm} x ${o.config.height_mm} mm, ${material}`,
    quantity: o.quantity, unit_price_pence: o.unit_price_pence, discount_percent: Number(o.discount_percent),
    total_pence: o.total_pence, vat_pence: o.vat_pence, vat_rate: o.products.config.pricing.vat_rate,
    currency: o.currency, paid: Boolean(o.paid_at),
  });

  return new Response(Buffer.from(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="invoice-${o.order_number}.pdf"`,
      "cache-control": "private, no-store",
    },
  });
}
