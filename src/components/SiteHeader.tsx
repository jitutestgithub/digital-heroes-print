import Link from "next/link";
import { hasSupabase } from "@/lib/catalog";
import { createClient } from "@/lib/supabase/server";

/** Server component: the right-hand button reflects the session (Sign in / Dashboard / Account). */
export default async function SiteHeader() {
  let signedIn = false, isAdmin = false;
  if (hasSupabase()) {
    try {
      const sb = await createClient();
      const { data: { user } } = await sb.auth.getUser();
      if (user) {
        signedIn = true;
        const { data } = await sb.from("profiles").select("role").eq("id", user.id).maybeSingle();
        isAdmin = data?.role === "admin";
      }
    } catch { /* header must never break a page */ }
  }
  const cta = "rounded-full bg-accent px-4 py-2 text-sm font-medium text-white transition hover:brightness-110 sm:order-last";

  return (
    <header className="border-b border-line">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
        <Link href="/" className="font-display text-xl font-bold tracking-tight">
          digital<span className="text-accent">.</span>print
        </Link>
        {signedIn
          ? <Link href={isAdmin ? "/admin" : "/account"} className={cta}>{isAdmin ? "Dashboard" : "My account"}</Link>
          : <Link href="/login" className={cta}>Sign in</Link>}
        {/* on phones the links drop to their own row instead of overflowing */}
        <nav className="flex w-full items-center gap-5 text-sm sm:w-auto sm:flex-1 sm:justify-end sm:pr-4">
          <Link href="/products" className="py-1 hover:text-accent">Products</Link>
          <Link href="/gallery" className="py-1 hover:text-accent">Gallery</Link>
          {signedIn && <Link href="/account" className="py-1 hover:text-accent">Account</Link>}
        </nav>
      </div>
    </header>
  );
}
