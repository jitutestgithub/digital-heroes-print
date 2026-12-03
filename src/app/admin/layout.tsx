import Link from "next/link";
import { redirect } from "next/navigation";
import { getAdmin } from "@/lib/auth";
import { hasSupabase } from "@/lib/catalog";

export const dynamic = "force-dynamic";
export const metadata = { title: "Production dashboard — Digital Heroes Print", robots: { index: false } };

/**
 * Route-level guard. This is a convenience (clean redirect), NOT the security boundary:
 * every admin API re-checks the role server-side and RLS limits what a non-admin can read.
 */
export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  if (!hasSupabase()) redirect("/login?next=/admin");
  if (!(await getAdmin())) redirect("/account");

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-mono text-xs tracking-widest text-accent">ADMIN</p>
          <h1 className="font-display text-3xl font-bold">Production dashboard</h1>
        </div>
        <nav className="flex gap-2 text-sm" aria-label="Admin sections">
          {[["/admin", "Jobs"], ["/admin/reports", "Reports"], ["/admin/users", "Users"]].map(([href, label]) => (
            <Link key={href} href={href} className="rounded-full border border-line bg-card px-4 py-2 hover:border-accent">{label}</Link>
          ))}
        </nav>
      </div>
      <div className="mt-6">{children}</div>
    </div>
  );
}
