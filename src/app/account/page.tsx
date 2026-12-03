import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient, createServiceClient, getUser } from "@/lib/supabase/server";
import { getProducts, hasSupabase } from "@/lib/catalog";
import Reveal from "@/components/Reveal";
import WorkArt from "@/components/WorkArt";
import { formatMoney } from "@/lib/pricing";
import { PIPELINE, PROOF_LABEL, STATUS_HINT, STATUS_LABEL, STATUS_STYLE, type OrderStatus } from "@/lib/status";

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
  const user = await getUser();
  if (!user) return;
  // RLS: a user can only update their own row, and cannot change `role`
  await sb.from("profiles").update({ full_name: name || null }).eq("id", user.id);
  revalidatePath("/account");
}

export default async function AccountPage() {
  if (!hasSupabase()) redirect("/login");
  const sb = await createClient();
  const user = await getUser();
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

  const needsYou = list.filter((o) => o.status === "proof");
  const stepIndex = (s: OrderStatus) => PIPELINE.indexOf(s);

  /** Six-stage tracker: filled up to the current stage, current stage named underneath. */
  const Stepper = ({ status }: { status: OrderStatus }) => (
    <ol className="mt-4 grid grid-cols-6 gap-1.5" aria-label={`Progress: ${STATUS_LABEL[status]}`}>
      {PIPELINE.map((st, i) => {
        const done = i <= stepIndex(status), now = i === stepIndex(status);
        return (
          <li key={st} className="min-w-0">
            <div className={`h-1.5 rounded-full transition-colors ${done ? "bg-accent" : "bg-line"} ${now ? "ring-2 ring-accent/25" : ""}`} />
            <p className={`mt-1.5 truncate font-mono text-[9px] tracking-wider sm:text-[10px] ${now ? "font-semibold text-accent" : done ? "text-ink/70" : "text-muted/70"} ${now ? "" : "max-sm:hidden"}`}>
              {STATUS_LABEL[st].toUpperCase()}
            </p>
          </li>
        );
      })}
    </ol>
  );

  return (
    <div>
      <div className="relative overflow-hidden border-b border-line">
        <div aria-hidden className="bg-grid pointer-events-none absolute inset-0" />
        <div className="relative mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-8 sm:py-10">
          <div className="flex items-center gap-4">
            <div aria-hidden className="grid h-16 w-16 place-items-center rounded-full bg-accent font-display text-2xl font-bold text-white ring-4 ring-accent/15">{initials}</div>
            <div>
              <p className="font-mono text-xs tracking-widest text-accent">{greeting().toUpperCase()}</p>
              <h1 className="font-display text-3xl font-bold sm:text-4xl">{name}</h1>
              <p className="mt-0.5 text-xs text-muted">
                Member since {profile?.created_at && new Date(profile.created_at).toLocaleDateString("en-GB", { month: "long", year: "numeric" })}
              </p>
            </div>
          </div>
          <Link href="/products" className="rounded-full bg-accent px-6 py-3 font-medium text-white shadow-sm transition hover:-translate-y-0.5 hover:brightness-110">
            Start a new order →
          </Link>
        </div>
      </div>

    <div className="mx-auto max-w-6xl px-4 py-8">
      {needsYou.length > 0 && (
        <Reveal>
          <Link href={`/account/orders/${needsYou[0].id}`}
            className="group mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-ink p-4 text-paper transition hover:-translate-y-0.5 sm:p-5">
            <span className="flex items-center gap-3">
              <span aria-hidden className="relative flex h-3 w-3">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-warm opacity-70" />
                <span className="relative inline-flex h-3 w-3 rounded-full bg-warm" />
              </span>
              <span>
                <span className="block font-medium">
                  {needsYou.length === 1 ? "1 proof is waiting for your approval" : `${needsYou.length} proofs are waiting for your approval`}
                </span>
                <span className="block text-sm text-paper/65">Nothing is printed until you approve it.</span>
              </span>
            </span>
            <span className="rounded-full bg-warm px-4 py-2 text-sm font-medium text-ink transition group-hover:brightness-110">Review now →</span>
          </Link>
        </Reveal>
      )}

      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((t, i) => (
          <li key={t.label}>
            <Reveal delay={i * 0.05} className="h-full">
              <div className={`h-full rounded-2xl border p-4 transition hover:-translate-y-0.5 ${t.hot ? "border-warm bg-warm/10" : "border-line bg-card"}`}>
                <p className="font-mono text-[11px] tracking-widest text-muted">{t.label}</p>
                <p className={`mt-1 font-display text-4xl font-bold ${t.hot ? "text-[#7a4510]" : ""}`}>{t.value}</p>
                <p className="text-xs text-muted">{t.note}</p>
              </div>
            </Reveal>
          </li>
        ))}
      </ul>

      <div className="mt-8 grid gap-6 lg:grid-cols-[320px_1fr]">
        {/* 1. account & profile status */}
        <section className="h-fit rounded-2xl border border-line bg-card p-5 lg:sticky lg:top-6">
          <div className="flex items-center justify-between">
            <h2 className="font-mono text-xs tracking-widest text-muted">PROFILE</h2>
            <span className="rounded-full bg-accent/15 px-2.5 py-0.5 font-mono text-[10px] tracking-widest text-accent capitalize">{profile?.role}</span>
          </div>
          <dl className="mt-3 space-y-1.5 text-sm">
            <div className="flex justify-between"><dt className="text-muted">Email</dt><dd className="truncate pl-3">{profile?.email}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Member since</dt>
              <dd>{profile?.created_at && new Date(profile.created_at).toLocaleDateString("en-GB", { month: "short", year: "numeric" })}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Orders</dt><dd>{list.length}</dd></div>
          </dl>
          <form action={updateProfile} className="mt-4 space-y-2">
            <label className="block text-xs text-muted" htmlFor="full_name">Display name</label>
            <input id="full_name" name="full_name" defaultValue={profile?.full_name ?? ""} maxLength={80}
              className="w-full rounded-lg border border-line bg-paper px-3 py-2 text-sm outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20" />
            <button className="rounded-full border border-line px-4 py-1.5 text-sm transition hover:border-accent hover:text-accent">Save</button>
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

        <div className="space-y-10">
          {/* 4. active proofs & version state */}
          <section>
            <h2 className="font-display text-2xl font-semibold">Active proofs</h2>
            {activeProofs.length === 0 ? (
              <div className="mt-3 flex items-center gap-3 rounded-2xl border border-dashed border-line p-5 text-sm text-muted">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-accent/15 text-accent">✓</span>
                All caught up. Nothing is waiting on you.
              </div>
            ) : (
              <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                {activeProofs.map((o, i) => {
                  const p = latestProof(o);
                  const act = o.status === "proof";
                  return (
                    <li key={o.id}>
                      <Reveal delay={i * 0.05} className="h-full">
                        <Link href={`/account/orders/${o.id}`}
                          className={`group block h-full rounded-2xl border bg-card p-4 transition hover:-translate-y-0.5 hover:shadow-[0_12px_28px_-16px_rgba(18,23,15,0.4)] ${act ? "border-warm" : "border-line"}`}>
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-medium">#{o.order_number} · {o.products?.name}</p>
                            {p && <span className="shrink-0 rounded-md bg-paper2 px-2 py-0.5 font-mono text-[11px]">v{p.version}</span>}
                          </div>
                          <p className="mt-1 text-sm text-muted">{p ? PROOF_LABEL[p.status] : "Proof being prepared"}</p>
                          <p className={`mt-3 inline-block rounded-full px-3 py-1 font-mono text-xs transition ${act ? "bg-warm/25 text-[#7a4510] group-hover:bg-warm/40" : "bg-paper2 text-muted"}`}>
                            {act ? "REVIEW & APPROVE →" : "IN PREPARATION"}
                          </p>
                        </Link>
                      </Reveal>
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
              <div className="mt-3 rounded-2xl border border-dashed border-line p-5">
                <p className="text-sm text-muted">No orders yet. Pick a product to get a price in seconds:</p>
                <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {products.slice(0, 6).map((p) => (
                    <li key={p.slug}>
                      <Link href={`/products/${p.slug}`} className="group block rounded-xl border border-line bg-card p-3 transition hover:-translate-y-0.5 hover:border-accent">
                        <WorkArt slug={p.division_slug} className="tile-art h-14 w-full" />
                        <p className="mt-2 truncate text-sm font-medium">{p.name}</p>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <ul className="mt-3 space-y-3">
                {list.map((o, i) => (
                  <li key={o.id}>
                    <Reveal delay={Math.min(i, 5) * 0.04}>
                      <div className="rounded-2xl border border-line bg-card p-4 transition hover:border-accent/60 hover:shadow-sm">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <Link href={`/account/orders/${o.id}`} className="font-display text-lg font-semibold hover:text-accent">#{o.order_number}</Link>
                              <span className={`rounded-full px-3 py-0.5 text-xs ${STATUS_STYLE[o.status]}`}>{STATUS_LABEL[o.status]}</span>
                            </div>
                            <p className="mt-1 truncate text-sm font-medium">{o.products?.name} × {o.quantity.toLocaleString()}</p>
                            <p className="text-xs text-muted">
                              {new Date(o.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })} · {STATUS_HINT[o.status]}
                            </p>
                          </div>
                          <div className="flex flex-col items-end gap-2">
                            <p className="font-display text-xl font-bold">{formatMoney(o.total_pence)}</p>
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <Link href={`/account/orders/${o.id}`} className="rounded-full border border-line px-3 py-1 transition hover:border-accent hover:text-accent">Details</Link>
                              <a href={`/api/orders/${o.id}/invoice`} className="rounded-full border border-line px-3 py-1 transition hover:border-accent hover:text-accent">Invoice</a>
                              {o.design_id && (
                                <Link href={`/checkout?design=${o.design_id}&reorder=${o.id}`}
                                  className="rounded-full bg-accent px-3 py-1 text-white transition hover:brightness-110">Reorder</Link>
                              )}
                            </div>
                          </div>
                        </div>
                        <Stepper status={o.status} />
                      </div>
                    </Reveal>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* 3. saved designs & their configuration */}
          <section>
            <h2 className="font-display text-2xl font-semibold">Saved designs</h2>
            {!designs?.length ? (
              <div className="mt-3 flex items-center gap-4 rounded-2xl border border-dashed border-line p-5">
                <WorkArt slug="labels-stickers" className="hidden h-16 w-24 shrink-0 sm:block" />
                <p className="text-sm text-muted">Approved artwork is saved here automatically, so a repeat order is one click.</p>
              </div>
            ) : (
              <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {designs.map((d, i) => (
                  <li key={d.id}>
                    <Reveal delay={Math.min(i, 5) * 0.04} className="h-full">
                      <div className="group h-full overflow-hidden rounded-2xl border border-line bg-card transition hover:-translate-y-0.5 hover:border-accent hover:shadow-[0_12px_28px_-16px_rgba(18,23,15,0.4)]">
                        {d.preview_path && thumbs.get(d.preview_path) ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={thumbs.get(d.preview_path)} alt={d.name} className="h-36 w-full bg-white object-contain transition duration-500 group-hover:scale-[1.03]" />
                        ) : (
                          <div className="flex h-36 items-center justify-center bg-paper2 font-mono text-xs text-muted">
                            {d.source === "upload" ? "UPLOADED FILE" : "NO PREVIEW"}
                          </div>
                        )}
                        <div className="p-3 text-sm">
                          <p className="truncate font-medium">{d.products?.name}</p>
                          <div className="mt-2 flex flex-wrap gap-1.5 font-mono text-[11px] text-muted">
                            <span className="rounded-md bg-paper2 px-1.5 py-0.5">{d.config.width_mm}×{d.config.height_mm} mm</span>
                            <span className="rounded-md bg-paper2 px-1.5 py-0.5">{d.config.material}</span>
                            <span className="rounded-md bg-paper2 px-1.5 py-0.5">×{d.config.quantity.toLocaleString()}</span>
                          </div>
                          <Link href={`/checkout?design=${d.id}`}
                            className="mt-3 inline-block rounded-full border border-line px-3 py-1 text-xs transition hover:border-accent hover:bg-accent hover:text-white">
                            Order again →
                          </Link>
                        </div>
                      </div>
                    </Reveal>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
    </div>
  );
}
