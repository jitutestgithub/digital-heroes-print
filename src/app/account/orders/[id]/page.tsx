import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient, createServiceClient, getUser } from "@/lib/supabase/server";
import { formatMoney, type ProductConfig } from "@/lib/pricing";
import { PIPELINE, PROOF_LABEL, STATUS_HINT, STATUS_LABEL, STATUS_STYLE, type OrderStatus } from "@/lib/status";
import ProofActions from "./ProofActions";
import CsvUpload from "./CsvUpload";
import { placeholderKeys } from "@/lib/csvmerge";
import type { DesignObject } from "@/lib/designer";

type Order = {
  id: string; order_number: number; status: OrderStatus; quantity: number; total_pence: number;
  vat_pence: number; created_at: string; design_id: string | null; reorder_of: string | null; csv_path: string | null;
  config: { width_mm: number; height_mm: number; material: string; orientation: string };
  products: { name: string; config: ProductConfig; supports_csv_merge: boolean } | null;
  designs: { canvas: { objects: DesignObject[] } | null } | null;
};
type Proof = { id: string; version: number; status: string; preview_path: string; created_at: string };
type ProofEvent = { id: number; proof_id: string; actor_id: string; action: string; note: string | null; created_at: string };

const fmt = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

export default async function OrderPage(props: PageProps<"/account/orders/[id]">) {
  const { id } = await props.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const sb = await createClient();
  const user = await getUser();
  if (!user) redirect(`/login?next=/account/orders/${id}`);

  // RLS scopes every query below to the signed-in customer's own data
  const { data: order } = await sb.from("orders")
    .select("id,order_number,status,quantity,total_pence,vat_pence,created_at,design_id,reorder_of,csv_path,config,products(name,config,supports_csv_merge),designs(canvas)")
    .eq("id", id).maybeSingle<Order>();
  if (!order || !order.products) notFound();

  const [{ data: proofs }, { data: events }] = await Promise.all([
    sb.from("proofs").select("id,version,status,preview_path,created_at").eq("order_id", id)
      .order("version", { ascending: false }).returns<Proof[]>(),
    sb.from("proof_events").select("id,proof_id,actor_id,action,note,created_at").eq("order_id", id)
      .order("created_at", { ascending: true }).returns<ProofEvent[]>(),
  ]);

  // proof previews live in a private bucket: hand out short-lived signed URLs
  const urls = new Map<string, string>();
  if (proofs?.length && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    const { data } = await createServiceClient().storage.from("proofs")
      .createSignedUrls(proofs.map((p) => p.preview_path), 900);
    data?.forEach((d) => d.path && d.signedUrl && urls.set(d.path, d.signedUrl));
  }

  const csvKeys = placeholderKeys(order.designs?.canvas?.objects ?? []);
  const showCsv = order.products.supports_csv_merge && csvKeys.length > 0 &&
    ["order", "artwork", "proof", "production"].includes(order.status);
  const latest = proofs?.[0];
  const awaitingMe = latest?.status === "pending" && order.status === "proof";
  const stepIdx = PIPELINE.indexOf(order.status);
  const material = order.products.config.materials.find((m) => m.key === order.config.material)?.label ?? order.config.material;

  const proofChip: Record<string, string> = {
    pending: "bg-warm/25 text-[#7a4510]",
    approved: "bg-accent text-white",
    changes_requested: "bg-paper2 text-ink",
    superseded: "bg-paper2 text-muted",
  };
  const specs = [
    `${order.config.width_mm}×${order.config.height_mm} mm`, material,
    `${order.quantity.toLocaleString()} units`,
    order.config.orientation.charAt(0).toUpperCase() + order.config.orientation.slice(1),
  ].filter(Boolean);
  const approvedAt = events?.find((e) => e.action === "approved")?.created_at;

  return (
    <div>
      <div className="relative overflow-hidden border-b border-line">
        <div aria-hidden className="bg-grid pointer-events-none absolute inset-0" />
        <div className="relative mx-auto max-w-5xl px-4 py-8 sm:py-10">
          <Link href="/account" className="text-sm text-muted transition hover:text-accent">← All orders</Link>
          <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-0">
              <p className="font-mono text-xs tracking-widest text-accent">ORDER #{order.order_number}</p>
              <h1 className="mt-1 font-display text-3xl font-bold sm:text-4xl">{order.products.name}</h1>
              <ul className="mt-3 flex flex-wrap gap-1.5 font-mono text-[11px]">
                {specs.map((s) => <li key={s} className="rounded-md border border-line bg-card px-2 py-0.5">{s}</li>)}
              </ul>
            </div>
            <div className="text-right">
              <p className="font-display text-3xl font-bold">{formatMoney(order.total_pence)}</p>
              <p className="font-mono text-[10px] tracking-widest text-muted">INC. VAT · {fmt(order.created_at).toUpperCase()}</p>
              <div className="mt-3 flex flex-wrap justify-end gap-2">
                <a href={`/api/orders/${order.id}/invoice`} className="rounded-full border border-line bg-card px-4 py-2 text-sm transition hover:border-accent hover:text-accent">
                  Invoice (PDF)
                </a>
                {order.design_id && (
                  <Link href={`/checkout?design=${order.design_id}&reorder=${order.id}`}
                    className="rounded-full bg-accent px-4 py-2 text-sm text-white transition hover:brightness-110">
                    Reorder
                  </Link>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-5xl px-4 py-8">
        {awaitingMe && (
          <a href="#proof" className="group mb-8 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-ink p-4 text-paper transition hover:-translate-y-0.5 sm:p-5">
            <span className="flex items-center gap-3">
              <span aria-hidden className="relative flex h-3 w-3">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-warm opacity-70" />
                <span className="relative inline-flex h-3 w-3 rounded-full bg-warm" />
              </span>
              <span>
                <span className="block font-medium">Your turn: proof v{latest!.version} is ready</span>
                <span className="block text-sm text-paper/65">Check it carefully, then approve or ask for changes.</span>
              </span>
            </span>
            <span className="rounded-full bg-warm px-4 py-2 text-sm font-medium text-ink transition group-hover:brightness-110">Review proof ↓</span>
          </a>
        )}

        {/* pipeline: connected steps, filled up to the current stage */}
        <ol className="grid grid-cols-6" aria-label="Order progress">
          {PIPELINE.map((s, i) => {
            const done = i < stepIdx, now = i === stepIdx;
            return (
              <li key={s} aria-current={now ? "step" : undefined} className="relative flex flex-col items-center text-center">
                {i < PIPELINE.length - 1 && (
                  <span aria-hidden className={`absolute left-1/2 top-4 h-0.5 w-full ${done ? "bg-accent" : "bg-line"}`} />
                )}
                <span className={`relative z-10 grid h-8 w-8 place-items-center rounded-full font-mono text-xs transition ${
                  now ? "bg-accent text-white ring-4 ring-accent/20" : done ? "bg-accent text-white" : "border border-line bg-card text-muted"}`}>
                  {done ? "✓" : i + 1}
                </span>
                <span className={`mt-2 px-0.5 font-mono text-[9px] leading-tight tracking-wide sm:text-[11px] ${now ? "font-semibold text-accent" : done ? "text-ink/70" : "text-muted"}`}>
                  {STATUS_LABEL[s].toUpperCase()}
                </span>
              </li>
            );
          })}
        </ol>
        <p className={`mt-5 rounded-xl px-4 py-3 text-sm ${STATUS_STYLE[order.status]}`}>{STATUS_HINT[order.status]}</p>

        {/* proofs */}
        <section id="proof" className="mt-10 scroll-mt-6">
          <h2 className="font-display text-2xl font-semibold">Proofs</h2>
          {!latest && (
            <div className="mt-3 flex items-center gap-3 rounded-2xl border border-dashed border-line p-6 text-sm text-muted">
              <span className="grid h-9 w-9 place-items-center rounded-full bg-paper2">⏳</span>
              Your proof isn’t ready yet. We’ll email you as soon as it is.
            </div>
          )}

          {latest && (
            <div className="mt-4 grid gap-5 lg:grid-cols-[1.5fr_1fr]">
              <div className="rounded-2xl border border-line bg-paper2 p-4 sm:p-6">
                {urls.get(latest.preview_path) ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={urls.get(latest.preview_path)} alt={`Proof version ${latest.version}`}
                    className="mx-auto max-h-[28rem] w-auto max-w-full rounded-lg bg-white shadow-[0_18px_40px_-18px_rgba(18,23,15,0.5)]" />
                ) : <p className="py-16 text-center text-sm text-muted">Preview unavailable.</p>}
              </div>

              <div className="h-fit rounded-2xl border border-line bg-card p-5">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-display text-2xl font-bold">Version {latest.version}</p>
                  <span className={`rounded-full px-3 py-1 text-xs ${proofChip[latest.status] ?? "bg-paper2"}`}>{PROOF_LABEL[latest.status]}</span>
                </div>
                <p className="mt-0.5 font-mono text-[11px] text-muted">{fmt(latest.created_at)}</p>

                {awaitingMe ? (
                  <>
                    <ul className="mt-4 space-y-2 text-sm">
                      {["Spelling of every name and word", "Numbers, dates and contact details", "Position and size inside the print area"].map((t) => (
                        <li key={t} className="flex gap-2"><span aria-hidden className="mt-0.5 text-accent">✓</span>{t}</li>
                      ))}
                    </ul>
                    <p className="mt-3 text-xs text-muted">What you approve is exactly what gets printed.</p>
                    <ProofActions proofId={latest.id} version={latest.version} />
                  </>
                ) : latest.status === "approved" ? (
                  <p className="mt-4 text-sm text-muted">
                    <span className="mr-1 text-accent">✓</span>
                    Approved{approvedAt ? ` on ${fmt(approvedAt)}` : ""}. Your files are cleared for production.
                  </p>
                ) : (
                  <p className="mt-4 text-sm text-muted">We’re working on your request. We’ll email you when the next version is ready.</p>
                )}
              </div>
            </div>
          )}

          {showCsv && <CsvUpload orderId={order.id} keys={csvKeys} hasCsv={!!order.csv_path} />}

          {proofs && proofs.length > 1 && (
            <div className="mt-6">
              <h3 className="font-mono text-xs tracking-widest text-muted">EARLIER VERSIONS</h3>
              <ul className="mt-2 flex flex-wrap gap-3">
                {proofs.slice(1).map((p) => (
                  <li key={p.id} className="w-36 overflow-hidden rounded-xl border border-line bg-card text-xs transition hover:-translate-y-0.5 hover:border-accent">
                    {urls.get(p.preview_path) && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={urls.get(p.preview_path)} alt={`Proof version ${p.version}`} className="h-24 w-full bg-white object-contain" />
                    )}
                    <p className="p-2"><span className="font-mono font-semibold">v{p.version}</span> · {PROOF_LABEL[p.status]}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        {/* approval log */}
        {!!events?.length && (
          <section className="mt-10">
            <h2 className="font-display text-2xl font-semibold">Approval log</h2>
            <ol className="mt-4 ml-2 space-y-5 border-l border-line pl-6 text-sm">
              {events.map((e) => {
                const v = proofs?.find((p) => p.id === e.proof_id)?.version;
                const mine = e.actor_id === user.id;
                const verb = { submitted: "submitted", approved: "approved", changes_requested: "requested changes on" }[e.action] ?? e.action;
                return (
                  <li key={e.id} className="relative">
                    <span aria-hidden className={`absolute -left-[31px] top-1 h-3 w-3 rounded-full border-2 border-paper ${e.action === "approved" ? "bg-accent" : e.action === "changes_requested" ? "bg-warm" : "bg-muted"}`} />
                    <p><span className="font-medium">{mine ? "You" : "Print team"}</span> {verb} <span className="rounded bg-paper2 px-1.5 py-0.5 font-mono text-xs">v{v}</span></p>
                    <p className="font-mono text-[11px] text-muted">{fmt(e.created_at)}</p>
                    {e.note && <p className="mt-1.5 rounded-lg bg-card px-3 py-2 text-muted">“{e.note}”</p>}
                  </li>
                );
              })}
            </ol>
          </section>
        )}
      </div>
    </div>
  );
}
