import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { getProducts, hasSupabase } from "@/lib/catalog";
import Reveal from "@/components/Reveal";
import WorkArt from "@/components/WorkArt";
import { formatMoney } from "@/lib/pricing";
import { PIPELINE, PROOF_LABEL, STATUS_LABEL, STATUS_STYLE, type OrderStatus } from "@/lib/status";

export const dynamic = "force-dynamic"; // always per-user; never prerender a redirect

const greeting = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; };

type OrderRow = {
  id: string; order_number: number; status: OrderStatus; total_pence: number; quantity: number;
  created_at: string; design_id: string | null; products: { name: string } | null;
  proofs: { version: number; status: string }[];
};
type DesignRow = {
  id: string; name: string; preview_path: string | null; upload_path: string | null; source: string;
  config: { width_mm: number; height_mm: number; material: string; quantity: number };
  products: { name: string } | null;
};

async function updateProfile(formData: FormData) {
  "use server";
  const name = String(formData.get("full_name") ?? "").trim().slice(0, 80);
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return;
  // RLS: a user can only update their own row, and cannot change `role`
  await sb.from("profiles").update({ full_name: name || null }).eq("id", user.id);
  revalidatePath("/account");
}

export default async function AccountPage() {
  if (!hasSupabase()) redirect("/login");
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser(); // getUser() verifies the JWT with Supabase
  if (!user) redirect("/login?next=/account");

  const [products, { data: profile }, { data: orders }, { data: designs }] = await Promise.all([
    getProducts(),
    sb.from("profiles").select("full_name,email,role,created_at").eq("id", user.id).single(),
    sb.from("orders")
      .select("id,order_number,status,total_pence,quantity,created_at,design_id,products(name),proofs(version,status)")
      .order("created_at", { ascending: false }).limit(50).returns<OrderRow[]>(),
    sb.from("designs")
      .select("id,name,preview_path,upload_path,source,config,products(name)")
      .eq("is_saved", true).order("created_at", { ascending: false }).limit(24).returns<DesignRow[]>(),
  ]);

  // thumbnails for saved designs (private bucket → short-lived signed URLs)
  const thumbs = new Map<string, string>();
  const paths = (designs ?? []).map((d) => d.preview_path).filter((p): p is string => !!p);
  if (paths.length && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    const { data } = await createServiceClient().storage.from("uploads").createSignedUrls(paths, 900);
    data?.forEach((d) => d.path && d.signedUrl && thumbs.set(d.path, d.signedUrl));
  }

  const list = orders ?? [];
  // an order is "active" for the proof module when its newest proof still needs an action
  const activeProofs = list.filter((o) => o.status === "proof" || o.status === "artwork");
  const latestProof = (o: OrderRow) => [...o.proofs].sort((a, b) => b.version - a.version)[0];
  const name = profile?.full_name || profile?.email?.split("@")[0] || "there";
  const initials = name.split(/[s._-]+/).filter(Boolean).slice(0, 2).map((w: string) => w[0]!.toUpperCase()).join("") || "?";
  const stats = [
    { label: "ORDERS", value: String(list.length), note: "all time" },
    { label: "NEEDS YOU", value: String(list.filter((o) => o.status === "proof").length), note: "proofs to approve", hot: list.some((o) => o.status === "proof") },
    { label: "IN PRODUCTION", value: String(list.filter((o) => o.status === "production").length), note: "being made now" },
    { label: "SAVED DESIGNS", value: String(designs?.length ?? 0), note: "ready to reorder" },
  ];

  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div aria-hidden className="grid h-14 w-14 place-items-center rounded-full bg-accent font-display text-xl font-bold text-white">{initials}</div>
          <div>
            <p className="font-mono text-xs tracking-widest text-accent">{greeting().toUpperCase()}</p>
            <h1 className="font-display text-3xl font-bold sm:text-4xl">{name}</h1>
          </div>
        </div>
        <Link href="/products" className="rounded-full bg-accent px-6 py-3 font-medium text-white transition hover:-translate-y-0.5 hover:brightness-110">
          Start a new order
        </Link>
      </div>

      <ul className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((t, i) => (
          <li key={t.label}>
            <Reveal delay={i * 0.05} className="h-full">
              <div className={`h-full rounded-xl border p-4 ${t.hot ? "border-warm bg-warm/10" : "border-line bg-card"}`}>
                <p className="font-mono text-[11px] tracking-widest text-muted">{t.label}</p>
                <p className="mt-1 font-display text-3xl font-bold">{t.value}</p>
                <p className="text-xs text-muted">{t.note}</p>
              </div>
            </Reveal>
          </li>
        ))}
      </ul>

      <div className="mt-8 grid gap-6 lg:grid-cols-[320px_1fr]">
        {/* 1. account & profile status */}
        <section className="h-fit rounded-xl border border-line bg-card p-5">
          <h2 className="font-mono text-xs tracking-widest text-muted">PROFILE</h2>
          <dl className="mt-3 space-y-1 text-sm">
            <div className="flex justify-between"><dt className="text-muted">Email</dt><dd className="truncate pl-3">{profile?.email}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Role</dt><dd className="capitalize">{profile?.role}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Member since</dt>
              <dd>{profile?.created_at && new Date(profile.created_at).toLocaleDateString("en-GB", { month: "short", year: "numeric" })}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Orders</dt><dd>{list.length}</dd></div>
          </dl>
          <form action={updateProfile} className="mt-4 space-y-2">
            <label className="block text-xs text-muted" htmlFor="full_name">Display name</label>
            <input id="full_name" name="full_name" defaultValue={profile?.full_name ?? ""} maxLength={80}
              className="w-full rounded-lg border border-line bg-paper px-3 py-2 text-sm outline-none focus:border-accent" />
            <button className="rounded-full border border-line px-4 py-1.5 text-sm hover:border-accent">Save</button>
          </form>
          <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
            <Link href="/products" className="rounded-full bg-accent px-4 py-2 text-sm text-white hover:brightness-110">New order</Link>
            {profile?.role === "admin" && (
              <Link href="/admin" className="rounded-full border border-line px-4 py-2 text-sm hover:border-accent">Production dashboard</Link>
            )}
            <form action="/auth/signout" method="post">
              <button className="rounded-full border border-line px-4 py-2 text-sm hover:border-accent">Sign out</button>
            </form>
          </div>
        </section>

        <div className="space-y-8">
          {/* 4. active proofs & version state */}
          <section>
            <h2 className="font-display text-2xl font-semibold">Active proofs</h2>
            {activeProofs.length === 0 ? (
              <p className="mt-3 rounded-xl border border-dashed border-line p-5 text-sm text-muted">
                <span className="mr-2 text-accent">✓</span>All caught up. Nothing is waiting on you.
              </p>
            ) : (
              <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                {activeProofs.map((o) => {
                  const p = latestProof(o);
                  return (
                    <li key={o.id}>
                      <Link href={`/account/orders/${o.id}`}
                        className={`block rounded-xl border bg-card p-4 transition hover:-translate-y-0.5 hover:border-accent ${o.status === "proof" ? "border-warm" : "border-line"}`}>
                        <p className="font-medium">#{o.order_number} · {o.products?.name}</p>
                        <p className="mt-1 text-sm text-muted">
                          {p ? `Version ${p.version} · ${PROOF_LABEL[p.status]}` : "Proof being prepared"}
                        </p>
                        {o.status === "proof" && <p className="mt-2 font-mono text-xs text-accent">REVIEW & APPROVE →</p>}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* 2 + 5 + 6. order history, reorder, invoices */}
          <section>
            <h2 className="font-display text-2xl font-semibold">Order history</h2>
            {list.length === 0 ? (
              <div className="mt-3 rounded-xl border border-dashed border-line p-5">
                <p className="text-sm text-muted">No orders yet. Pick a product to get a price in seconds:</p>
                <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {products.slice(0, 6).map((p) => (
                    <li key={p.slug}>
                      <Link href={`/products/${p.slug}`} className="group block rounded-lg border border-line bg-card p-3 transition hover:-translate-y-0.5 hover:border-accent">
                        <WorkArt slug={p.division_slug} className="tile-art h-14 w-full" />
                        <p className="mt-2 truncate text-sm font-medium">{p.name}</p>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <ul className="mt-3 divide-y divide-line rounded-xl border border-line bg-card">
                {list.map((o) => (
                  <li key={o.id} className="px-4 py-3 text-sm">
                   <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <Link href={`/account/orders/${o.id}`} className="font-medium hover:text-accent">#{o.order_number}</Link>
                    <span className="min-w-0 flex-1 truncate">{o.products?.name} × {o.quantity.toLocaleString()}</span>
                    <span className="text-muted">{new Date(o.created_at).toLocaleDateString("en-GB")}</span>
                    <span>{formatMoney(o.total_pence)}</span>
                    <span className={`rounded-full px-3 py-1 text-xs ${STATUS_STYLE[o.status]}`}>{STATUS_LABEL[o.status]}</span>
                    <a href={`/api/orders/${o.id}/invoice`} className="text-xs underline hover:text-accent">Invoice</a>
                    {o.design_id && (
                      <Link href={`/checkout?design=${o.design_id}&reorder=${o.id}`}
                        className="rounded-full border border-line px-3 py-1 text-xs hover:border-accent">Reorder</Link>
                    )}
                   </div>
                   {/* where the job is in the six-stage pipeline */}
                   <ol className="mt-3 flex gap-1" aria-label={`Progress: ${STATUS_LABEL[o.status]}`}>
                     {PIPELINE.map((st, i) => (
                       <li key={st} title={STATUS_LABEL[st]}
                         className={`h-1.5 flex-1 rounded-full ${i <= PIPELINE.indexOf(o.status) ? "bg-accent" : "bg-line"}`} />
                     ))}
                   </ol>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* 3. saved designs & their configuration */}
          <section>
            <h2 className="font-display text-2xl font-semibold">Saved designs</h2>
            {!designs?.length ? (
              <p className="mt-3 rounded-xl border border-dashed border-line p-5 text-sm text-muted">
                Approved artwork is saved here automatically, so a repeat order is one click.
              </p>
            ) : (
              <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {designs.map((d) => (
                  <li key={d.id} className="overflow-hidden rounded-xl border border-line bg-card">
                    {d.preview_path && thumbs.get(d.preview_path) ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={thumbs.get(d.preview_path)} alt={d.name} className="h-32 w-full bg-white object-contain" />
                    ) : (
                      <div className="flex h-32 items-center justify-center bg-paper2 font-mono text-xs text-muted">
                        {d.source === "upload" ? "UPLOADED FILE" : "NO PREVIEW"}
                      </div>
                    )}
                    <div className="p-3 text-sm">
                      <p className="truncate font-medium">{d.products?.name}</p>
                      <p className="mt-0.5 font-mono text-[11px] text-muted">
                        {d.config.width_mm}×{d.config.height_mm} mm · {d.config.material} · {d.config.quantity.toLocaleString()}
                      </p>
                      <Link href={`/checkout?design=${d.id}`} className="mt-2 inline-block text-xs text-accent underline">
                        Order again
                      </Link>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
