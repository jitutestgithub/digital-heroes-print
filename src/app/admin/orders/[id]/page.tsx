import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { formatMoney, type ProductConfig } from "@/lib/pricing";
import { PIPELINE, PROOF_LABEL, STATUS_LABEL, STATUS_STYLE, type OrderStatus } from "@/lib/status";
import AdminActions from "./AdminActions";
import FileLinks from "./FileLinks";

type Order = {
  id: string; order_number: number; status: OrderStatus; quantity: number; total_pence: number; vat_pence: number;
  created_at: string; paid_at: string | null; archived: boolean; csv_path: string | null; reorder_of: string | null;
  config: { width_mm: number; height_mm: number; material: string; orientation: string };
  profiles: { full_name: string | null; email: string } | null;
  products: { name: string; config: ProductConfig; supports_csv_merge: boolean } | null;
  designs: { source: "designer" | "upload"; upload_path: string | null } | null;
};
type Proof = { id: string; version: number; status: string; preview_path: string; created_at: string };
type Event = { id: number; proof_id: string; actor_id: string; action: string; note: string | null; created_at: string };

const fmt = (iso: string) => new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
// manual forward moves staff may make (artwork->proof via proof upload; proof->production via customer approval)
const NEXT: Partial<Record<OrderStatus, { to: "order" | "artwork" | "completed"; label: string }>> = {
  quote: { to: "order", label: "Confirm order →" },
  order: { to: "artwork", label: "Start artwork →" },
  production: { to: "completed", label: "Mark completed ✓" },
};

export default async function AdminOrder(props: PageProps<"/admin/orders/[id]">) {
  const { id } = await props.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const sb = await createClient(); // RLS admin policies; the layout already verified the role
  const { data: order } = await sb.from("orders")
    .select("id,order_number,status,quantity,total_pence,vat_pence,created_at,paid_at,archived,csv_path,reorder_of,config,profiles(full_name,email),products(name,config,supports_csv_merge),designs(source,upload_path)")
    .eq("id", id).maybeSingle<Order>();
  if (!order || !order.products) notFound();

  const [{ data: proofs }, { data: events }, { data: history }, { data: files }] = await Promise.all([
    sb.from("proofs").select("id,version,status,preview_path,created_at").eq("order_id", id).order("version", { ascending: false }).returns<Proof[]>(),
    sb.from("proof_events").select("id,proof_id,actor_id,action,note,created_at").eq("order_id", id).order("created_at").returns<Event[]>(),
    sb.from("order_status_history").select("to_status,created_at").eq("order_id", id).order("created_at"),
    sb.from("order_files").select("kind").eq("order_id", id).in("kind", ["print_pdf", "print_png", "csv_row"]),
  ]);

  const svc = createServiceClient();
  const proofUrls = new Map<string, string>();
  if (proofs?.length) {
    const { data } = await svc.storage.from("proofs").createSignedUrls(proofs.map((p) => p.preview_path), 600);
    data?.forEach((d) => d.path && d.signedUrl && proofUrls.set(d.path, d.signedUrl));
  }
  const sign = async (path: string | null | undefined) =>
    path ? (await svc.storage.from("uploads").createSignedUrl(path, 600)).data?.signedUrl ?? null : null;
  const [uploadUrl, csvUrl] = await Promise.all([sign(order.designs?.upload_path), sign(order.csv_path)]);

  const approved = !!proofs?.some((p) => p.status === "approved");
  const stepIdx = PIPELINE.indexOf(order.status);
  const material = order.products.config.materials.find((m) => m.key === order.config.material)?.label ?? order.config.material;
  const isUpload = order.designs?.source === "upload";

  return (
    <div>
      <Link href="/admin" className="text-sm text-muted hover:text-accent">← All jobs</Link>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold">Order #{order.order_number}</h1>
          <p className="mt-1 text-sm text-muted">
            {order.products.name} × {order.quantity.toLocaleString()} · {order.config.width_mm}×{order.config.height_mm} mm ·
            {" "}{material} · {formatMoney(order.total_pence)} inc. VAT · placed {fmt(order.created_at)}
          </p>
          <p className="mt-1 text-sm">{order.profiles?.full_name || "—"} · <a className="text-accent underline" href={`mailto:${order.profiles?.email}`}>{order.profiles?.email}</a></p>
        </div>
        <span className={`rounded-full px-4 py-1.5 text-sm ${STATUS_STYLE[order.status]}`}>{STATUS_LABEL[order.status]}</span>
      </div>

      <ol className="mt-6 grid grid-cols-3 gap-2 sm:grid-cols-6" aria-label="Pipeline">
        {PIPELINE.map((s, i) => (
          <li key={s} aria-current={i === stepIdx ? "step" : undefined}
            className={`rounded-lg px-2 py-2 text-center font-mono text-[11px] ${i === stepIdx ? STATUS_STYLE[s] + " ring-1 ring-accent" : i < stepIdx ? "bg-accent/10 text-accent" : "bg-paper2 text-muted"}`}>
            {STATUS_LABEL[s]}
          </li>
        ))}
      </ol>

      <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_380px]">
        <div className="space-y-8">
          <section>
            <h2 className="font-display text-xl font-semibold">Proofs</h2>
            {!proofs?.length ? <p className="mt-2 text-sm text-muted">No proof yet.</p> : (
              <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                {proofs.map((p) => (
                  <li key={p.id} className="rounded-xl border border-line bg-card p-3 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="font-medium">v{p.version}</span>
                      <span className="rounded-full bg-paper2 px-2 py-0.5 text-xs">{PROOF_LABEL[p.status]}</span>
                    </div>
                    {proofUrls.get(p.preview_path) && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={proofUrls.get(p.preview_path)} alt={`Proof v${p.version}`} className="mt-2 h-40 w-full rounded border border-line bg-white object-contain" />
                    )}
                    <p className="mt-1 text-xs text-muted">{fmt(p.created_at)}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {!!events?.length && (
            <section>
              <h2 className="font-display text-xl font-semibold">Approval log</h2>
              <ul className="mt-3 divide-y divide-line rounded-xl border border-line bg-card text-sm">
                {events.map((e) => (
                  <li key={e.id} className="px-4 py-2">
                    <span className="font-mono">v{proofs?.find((p) => p.id === e.proof_id)?.version}</span> {e.action.replace("_", " ")}
                    <span className="text-muted"> · {fmt(e.created_at)}</span>
                    {e.note && <p className="mt-0.5 text-muted">“{e.note}”</p>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section>
            <h2 className="font-display text-xl font-semibold">History</h2>
            <ol className="mt-3 space-y-1 text-sm">
              {history?.map((h, i) => (
                <li key={i} className="text-muted"><span className="text-ink">{STATUS_LABEL[h.to_status as OrderStatus]}</span> · {fmt(h.created_at)}</li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="space-y-5">
          <section className="rounded-xl border border-line bg-card p-5">
            <h2 className="font-display text-lg font-semibold">Actions</h2>
            <div className="mt-3">
              <AdminActions
                orderId={order.id}
                next={NEXT[order.status] ?? null}
                canArchive={order.status === "completed" || order.archived}
                archived={order.archived}
                canProof={order.status === "artwork" || order.status === "proof"}
                approved={approved} hasFiles={!!files?.length} isUpload={isUpload}
              />
            </div>
          </section>

          <section className="rounded-xl border border-line bg-card p-5">
            <h2 className="font-display text-lg font-semibold">Download</h2>
            <div className="mt-3 space-y-4 text-sm">
              <div>
                <p className="mb-2 font-mono text-[11px] tracking-widest text-muted">PRODUCTION FILES</p>
                {approved ? <FileLinks orderId={order.id} count={files?.length ?? 0} />
                  : <p className="text-muted">Locked until a proof is approved.</p>}
              </div>
              {uploadUrl && <p><a className="text-accent underline" href={uploadUrl}>Customer’s uploaded artwork</a></p>}
              {order.products.supports_csv_merge && (
                <p>{csvUrl ? <a className="text-accent underline" href={csvUrl}>Customer’s runner list (CSV)</a>
                  : <span className="text-muted">No CSV uploaded yet.</span>}</p>
              )}
              <p><a className="underline" href={`/api/orders/${order.id}/invoice`}>Invoice (PDF)</a></p>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
