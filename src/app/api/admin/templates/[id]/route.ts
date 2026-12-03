import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAdmin } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { validateTemplate } from "@/lib/templates";
import type { ProductConfig } from "@/lib/pricing";

export const runtime = "nodejs";

const num = z.number().finite();
const body = z.object({
  bleed_mm: num,
  dpi: z.number().int(),
  placeholders: z.array(z.object({
    key: z.string().max(32), x: num, y: num, w: num, h: num, default_text: z.string().max(200),
    fit: z.object({ shrink_to_fit: z.boolean(), tracking: num, min_font: num, max_font: num }),
  })).max(12),
});

/**
 * Edit a template's print spec (bleed, DPI) and placeholder fitting rules (PRD §4 / §7).
 * New orders pick it up straight away; proofs and print files already made are never changed.
 */
export async function PATCH(request: Request, ctx: RouteContext<"/api/admin/templates/[id]">) {
  const { id } = await ctx.params;
  if (!(await getAdmin())) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const b = body.safeParse(await request.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "Invalid values" }, { status: 400 });

  const svc = createServiceClient();
  const { data: tpl } = await svc.from("templates").select("id,products(config)").eq("id", id)
    .maybeSingle<{ id: string; products: { config: ProductConfig } | null }>();
  if (!tpl?.products) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const problems = validateTemplate(b.data, tpl.products.config.sizing);
  if (problems.length) return NextResponse.json({ error: problems.join(" ") }, { status: 400 });

  const { error } = await svc.from("templates").update(b.data).eq("id", id);
  if (error) return NextResponse.json({ error: "Could not save" }, { status: 500 });
  // catalogue pages are prerendered: refresh them now so the new price/template shows immediately
  revalidatePath("/", "layout");
  return NextResponse.json({ ok: true });
}
