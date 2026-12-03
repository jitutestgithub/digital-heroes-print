import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient, createServiceClient } from "@/lib/supabase/server";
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
  const { data: { user } } = await sb.auth.getUser();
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

  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <Link href="/account" className="text-sm text-muted hover:text-accent">← All orders</Link>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-xs tracking-widest text-accent">ORDER #{order.order_number}</p>
          <h1 className="mt-1 font-display text-3xl font-bold">{order.products.name}</h1>
          <p className="mt-1 text-sm text-muted">
            {order.config.width_mm}×{order.config.height_mm} mm · {material} · {order.quantity.toLocaleString()} units · {formatMoney(order.total_pence)} inc. VAT
          </p>
        </div>
        <div className="flex gap-2">
          <a href={`/api/orders/${order.id}/invoice`} className="rounded-full border border-line bg-card px-4 py-2 text-sm hover:border-accent">
            Invoice (PDF)
          </a>
          {order.design_id && (
            <Link href={`/checkout?design=${order.design_id}&reorder=${order.id}`}
              className="rounded-full bg-accent px-4 py-2 text-sm text-white hover:brightness-110">
              Reorder
            </Link>
          )}
        </div>
      </div>

      {/* pipeline */}
      <ol className="mt-8 grid grid-cols-3 gap-2 sm:grid-cols-6" aria-label="Order progress">
        {PIPELINE.map((s, i) => (
          <li key={s} aria-current={i === stepIdx ? "step" : undefined}
            className={`rounded-lg px-2 py-2 text-center font-mono text-[11px] ${
              i === stepIdx ? STATUS_STYLE[s] + " ring-1 ring-accent" : i < stepIdx ? "bg-accent/10 text-accent" : "bg-paper2 text-muted"
            }`}>
            {STATUS_LABEL[s]}
          </li>
        ))}
      </ol>
      <p className="mt-3 text-sm text-muted">{STATUS_HINT[order.status]}</p>

      {/* proofs */}
      <section className="mt-10">
        <h2 className="font-display text-2xl font-semibold">Proofs</h2>
        {!latest && <p className="mt-3 rounded-xl border border-dashed border-line p-6 text-sm text-muted">
          Your proof isn’t ready yet. We’ll email you as soon as it is.
        </p>}

        {latest && (
          <div className="mt-4 rounded-xl border border-line bg-card p-5">
            <div className="flex items-center justify-between">
              <p className="font-display text-lg font-semibold">Version {latest.version}</p>
              <span className="rounded-full bg-paper2 px-3 py-1 text-xs">{PROOF_LABEL[latest.status]}</span>
            </div>
            {urls.get(latest.preview_path) ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={urls.get(latest.preview_path)} alt={`Proof version ${latest.version}`}
                className="mt-4 max-h-96 rounded-lg border border-line bg-white" />
            ) : <p className="mt-4 text-sm text-muted">Preview unavailable.</p>}
            <p className="mt-3 text-xs text-muted">
              What you approve is what gets printed. Check spelling, numbers and positions carefully.
            </p>
            {awaitingMe && <ProofActions proofId={latest.id} version={latest.version} />}
          </div>
        )}

        {showCsv && <CsvUpload orderId={order.id} keys={csvKeys} hasCsv={!!order.csv_path} />}

        {proofs && proofs.length > 1 && (
          <div className="mt-4">
            <h3 className="font-mono text-xs tracking-widest text-muted">EARLIER VERSIONS</h3>
            <ul className="mt-2 flex flex-wrap gap-3">
              {proofs.slice(1).map((p) => (
                <li key={p.id} className="w-32 text-xs">
                  {urls.get(p.preview_path) && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={urls.get(p.preview_path)} alt={`Proof version ${p.version}`}
                      className="h-24 w-full rounded border border-line bg-white object-contain" />
                  )}
                  <p className="mt-1">v{p.version} · {PROOF_LABEL[p.status]}</p>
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
          <ul className="mt-3 divide-y divide-line rounded-xl border border-line bg-card text-sm">
            {events.map((e) => {
              const v = proofs?.find((p) => p.id === e.proof_id)?.version;
              const who = e.actor_id === user.id ? "You" : "Print team";
              const verb = { submitted: "submitted", approved: "approved", changes_requested: "requested changes on" }[e.action] ?? e.action;
              return (
                <li key={e.id} className="px-4 py-3">
                  <span className="font-medium">{who}</span> {verb} <span className="font-mono">v{v}</span>
                  <span className="text-muted"> · {fmt(e.created_at)}</span>
                  {e.note && <p className="mt-1 text-muted">“{e.note}”</p>}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
