import { createClient } from "@/lib/supabase/server";

/**
 * Server-side admin check for route handlers / server actions.
 * Role comes from the `profiles` table (service-managed), never from client-supplied data.
 */
export async function getAdmin() {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return null;
  const { data } = await sb.from("profiles").select("role").eq("id", user.id).single();
  return data?.role === "admin" ? user : null;
}
