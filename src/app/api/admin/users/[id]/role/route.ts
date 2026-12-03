import { NextResponse } from "next/server";
import { z } from "zod";
import { getAdmin } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

/**
 * Promote / demote a user. Guard rails:
 *  - you can't change your own role (no accidental self-lockout)
 *  - the last remaining admin can't be demoted
 * Role lives only in `profiles` and is never taken from client-supplied data.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/admin/users/[id]/role">) {
  const { id } = await ctx.params;
  const admin = await getAdmin();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (id === admin.id) return NextResponse.json({ error: "You can't change your own role." }, { status: 409 });

  const parsed = z.object({ role: z.enum(["customer", "admin"]) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid role" }, { status: 400 });

  const svc = createServiceClient();
  const { data: target } = await svc.from("profiles").select("id,role").eq("id", id).maybeSingle();
  if (!target) return NextResponse.json({ error: "Not found" }, { status: 404 });

  if (target.role === "admin" && parsed.data.role === "customer") {
    const { count } = await svc.from("profiles").select("id", { count: "exact", head: true }).eq("role", "admin");
    if ((count ?? 0) <= 1) return NextResponse.json({ error: "There must be at least one admin." }, { status: 409 });
  }

  await svc.from("profiles").update({ role: parsed.data.role }).eq("id", id);
  return NextResponse.json({ ok: true });
}
