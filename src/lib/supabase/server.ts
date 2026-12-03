import { createServerClient } from "@supabase/ssr";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { cache } from "react";

/** Per-request client acting AS the signed-in user (RLS applies). */
export async function createClient() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (list) => {
          try {
            list.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {
            // called from a Server Component — safe to ignore, proxy refreshes the session
          }
        },
      },
    },
  );
}

/**
 * Anonymous, cookie-free client for PUBLIC catalogue reads (divisions, products, templates, gallery).
 * It never touches cookies()/headers(), so pages that only use it can be statically generated and
 * served from the CDN. RLS still applies: anon can only read what the public policies allow.
 */
export function createPublicClient() {
  return createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

/**
 * The verified signed-in user, looked up ONCE per request (React cache). The header, the page and
 * guards all call this, so a page costs one Supabase auth round trip instead of three.
 * getUser() (not getSession) so the JWT is verified by the auth server.
 */
export const getUser = cache(async () => {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  return user;
});

/**
 * Service-role client — BYPASSES RLS. Server-only: payment webhook,
 * print-file generation, admin-trusted writes. Never import in client code.
 */
export function createServiceClient() {
  return createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } },
  );
}
