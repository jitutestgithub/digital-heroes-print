"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Auth = { state: "loading" } | { state: "out" } | { state: "in"; admin: boolean };

const cta = "rounded-full bg-accent px-4 py-2 text-sm font-medium text-white transition hover:brightness-110 sm:order-last";

/**
 * The header's right-hand button, resolved in the browser so the layout itself stays static
 * (no cookies() on the server means public pages can be cached at the CDN edge).
 * This is display only; every protected page and API still verifies the user server-side.
 */
export default function HeaderAuth() {
  const [auth, setAuth] = useState<Auth>(() =>
    process.env.NEXT_PUBLIC_SUPABASE_URL ? { state: "loading" } : { state: "out" });

  useEffect(() => {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL) return;
    const sb = createClient();
    // fires once immediately with the stored session (read locally), then on every sign-in/out
    const { data: sub } = sb.auth.onAuthStateChange((_event, session) => {
      if (!session) { setAuth({ state: "out" }); return; }
      setAuth({ state: "in", admin: false });
      // not awaited inside the callback: supabase-js can deadlock on nested calls here
      setTimeout(() => {
        sb.from("profiles").select("role").eq("id", session.user.id).maybeSingle()
          .then(({ data }) => { if (data?.role === "admin") setAuth({ state: "in", admin: true }); });
      }, 0);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  if (auth.state === "loading") return <span aria-hidden className="h-9 w-28 animate-pulse rounded-full bg-paper2 sm:order-last" />;
  if (auth.state === "out") return <Link href="/login" className={cta}>Sign in</Link>;
  return auth.admin
    ? <Link href="/admin" className={cta}>Dashboard</Link>
    : <Link href="/account" className={cta}>My account</Link>;
}
