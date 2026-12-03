import { NextResponse } from "next/server";
import { notify } from "@/lib/email";
import { z } from "zod";
import { getAdmin } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { PIPELINE, canAdminTransition, type OrderStatus } from "@/lib/status";

export const runtime = "nodejs";

const body = z.object({ to: z.enum(PIPELINE) });

/**
 * Advance an order through the pipeline. Allowed moves come from ADMIN_TRANSITIONS:
 * staff can never jump to `production` (only the customer's approval does that) and can't
 * mark `proof` without uploading one.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/admin/orders/[id]/status">) {
  const { id } = await ctx.params;
  const admin = await getAdmin();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid status" }, { status: 400 });
  const to: OrderStatus = parsed.data.to;

  const svc = createServiceClient();
  const { data: order } = await svc.from("orders").select("id,user_id,status").eq("id", id).maybeSingle();
  if (!order) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const from = order.status as OrderStatus;

  if (!canAdminTransition(from, to))
    return NextResponse.json({ error: `Can't move an order from ${from} to ${to} by hand.` }, { status: 409 });

  // conditional update on the current status: two admins clicking at once can't both win
  const { data: moved } = await svc.from("orders").update({ status: to }).eq("id", id).eq("status", from).select("id");
  if (!moved?.length) return NextResponse.json({ error: "The order changed — refresh and try again." }, { status: 409 });

  await svc.from("order_status_history").insert({ order_id: id, from_status: from, to_status: to, changed_by: admin.id });
  if (to === "completed")
    await notify(svc, { userId: order.user_id, orderId: id, kind: "order_completed" });

  return NextResponse.json({ ok: true, status: to });
}

/** Archive / restore. Only finished work can be archived (PRD §11.06: retained for repeat and event orders). */
export async function PATCH(request: Request, ctx: RouteContext<"/api/admin/orders/[id]/status">) {
  const { id } = await ctx.params;
  if (!(await getAdmin())) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const parsed = z.object({ archived: z.boolean() }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  const svc = createServiceClient();
  const { data: order } = await svc.from("orders").select("status").eq("id", id).maybeSingle();
  if (!order) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (parsed.data.archived && order.status !== "completed")
    return NextResponse.json({ error: "Only completed orders can be archived." }, { status: 409 });

  await svc.from("orders").update({ archived: parsed.data.archived }).eq("id", id);
  return NextResponse.json({ ok: true });
}
