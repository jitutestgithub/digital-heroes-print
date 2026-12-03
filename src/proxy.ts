import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Next.js 16 "proxy" (formerly middleware).
 * 1) refreshes the Supabase session cookie, 2) optimistic route guard.
 * This is NOT the security boundary — RLS and server-side role checks are.
 */
export async function proxy(request: NextRequest) {
  // Before Supabase is configured (fresh clone / preview) the public site still renders.
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return NextResponse.next();
  }
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list) => {
          list.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  // getClaims() verifies the JWT locally (and refreshes an expired session) instead of a network call per request.
  // This is only the optimistic guard; pages/APIs still verify with getUser() and RLS.
  const { data } = await supabase.auth.getClaims();
  const user = data?.claims?.sub ? data.claims : null;
  const path = request.nextUrl.pathname;
  const needsAuth = path.startsWith("/account") || path.startsWith("/admin") || path.startsWith("/checkout");

  if (needsAuth && !user) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", path);
    return NextResponse.redirect(url);
  }
  return response;
}

// Public pages (home, products, gallery, login) are deliberately NOT matched: they are static and
// served from the CDN. Only guarded areas and server routes need the session refresh / route guard.
export const config = {
  matcher: ["/account/:path*", "/admin/:path*", "/checkout/:path*", "/design/:path*", "/api/:path*", "/auth/:path*"],
};
