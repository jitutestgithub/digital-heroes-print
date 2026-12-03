import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAdmin } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import type { ProductConfig } from "@/lib/pricing";

export const runtime = "nodejs";

const body = z.object({
  is_active: z.boolean().optional(),
  pricing: z.object({
    base_pence: z.number().min(0).max(100000),
    per_cm2_pence: z.number().min(0).max(10000),
    min_order_pence: z.number().int().min(0).max(10000000),
    vat_rate: z.number().min(0).max(0.5),
    discount_tiers: z.array(z.object({ min_qty: z.number().int().min(2), percent: z.number().min(1).max(90) })).max(8),
  }).optional(),
});

/** Edit a product's pricing rules / availability. Sizing and materials stay as seeded. */
export async function PATCH(request: Request, ctx: RouteContext<"/api/admin/products/[id]">) {
  const { id } = await ctx.params;
  if (!(await getAdmin())) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const b = body.safeParse(await request.json().catch(() => null));
  if (!b.success || !/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Invalid values" }, { status: 400 });

  const svc = createServiceClient();
  const { data: product } = await svc.from("products").select("config").eq("id", id).maybeSingle<{ config: ProductConfig }>();
  if (!product) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const update: Record<string, unknown> = {};
  if (b.data.is_active !== undefined) update.is_active = b.data.is_active;
  if (b.data.pricing) {
    const tiers = [...b.data.pricing.discount_tiers].sort((a, c) => a.min_qty - c.min_qty);
    // discounts must grow with quantity, otherwise ordering MORE could cost MORE per unit
    for (let i = 1; i < tiers.length; i++)
      if (tiers[i].percent <= tiers[i - 1].percent || tiers[i].min_qty === tiers[i - 1].min_qty)
        return NextResponse.json({ error: "Each discount tier must have a higher quantity AND a higher percentage." }, { status: 400 });
    update.config = { ...product.config, pricing: { ...b.data.pricing, discount_tiers: tiers } };
  }
  const { error } = await svc.from("products").update(update).eq("id", id);
  if (error) return NextResponse.json({ error: "Could not save" }, { status: 500 });
  // catalogue pages are prerendered: refresh them now so the new price/template shows immediately
  revalidatePath("/", "layout");
  return NextResponse.json({ ok: true });
}
