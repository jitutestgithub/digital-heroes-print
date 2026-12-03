import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { formatMoney } from "@/lib/pricing";
import {
  FLAG_STYLE, PIPELINE, STATUS_LABEL, STATUS_STYLE, productionFlag, type OrderStatus,
} from "@/lib/status";

const PAGE = 25;

type Row = {
  id: string; order_number: number; status: OrderStatus; quantity: number; total_pence: number;
  created_at: string; archived: boolean; csv_path: string | null;
  products: { name: string; supports_csv_merge: boolean } | null;
  profiles: { full_name: string | null; email: string } | null;
  designs: { source: string } | null;
  proofs: { status: string }[];
  order_files: { kind: string }[];
};

/** PostgREST `or()` and ILIKE treat , ( ) % _ specially; strip them from user search text. */
const cleanSearch = (s: string) => s.replace(/[,()%_\\]/g, " ").trim().slice(0, 60);

export default async function AdminJobs(props: PageProps<"/admin">) {
  const sp = await props.searchParams;
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]) ?? "";
  const q = cleanSearch(one("q"));
  const status = PIPELINE.find((s) => s === one("status"));
  const division = /^[a-z0-9-]{1,40}$/.test(one("division")) ? one("division") : "";
  const from = /^\d{4}-\d{2}-\d{2}$/.test(one("from")) ? one("from") : "";
  const to = /^\d{4}-\d{2}-\d{2}$/.test(one("to")) ? one("to") : "";
  const archived = one("archived") === "1";
  const page = Math.max(1, parseInt(one("page")) || 1);

  const sb = await createClient(); // admin RLS policies grant read access to everything below

  // resolve customer-search and division filters into id lists first (keeps the main query simple)
  let userIds: string[] | null = null;
  if (q && !/^\d+$/.test(q)) {
    const { data } = await sb.from("profiles").select("id").or(`email.ilike.%${q}%,full_name.ilike.%${q}%`).limit(200);
    userIds = (data ?? []).map((p) => p.id);
  }
  let productIds: string[] | null = null;
  if (division) {
    const { data } = await sb.from("products").select("id,divisions!inner(slug)").eq("divisions.slug", division);
    productIds = (data ?? []).map((p) => p.id);
  }

  let query = sb.from("orders")
    .select("id,order_number,status,quantity,total_pence,created_at,archived,csv_path,products(name,supports_csv_merge),profiles(full_name,email),designs(source),proofs(status),order_files(kind)", { count: "exact" })
    .eq("archived", archived)
    .order("created_at", { ascending: false })
    .range((page - 1) * PAGE, page * PAGE - 1);
  if (status) query = query.eq("status", status);
  if (from) query = query.gte("created_at", from);
  if (to) query = query.lte("created_at", `${to}T23:59:59Z`);
  if (q && /^\d+$/.test(q)) query = query.eq("order_number", Number(q));
  if (userIds) query = userIds.length ? query.in("user_id", userIds) : query.eq("id", "00000000-0000-0000-0000-000000000000");
  if (productIds) query = productIds.length ? query.in("product_id", productIds) : query.eq("id", "00000000-0000-0000-0000-000000000000");

  const [{ data: rows, count }, { data: divisions }, ...counts] = await Promise.all([
    query.returns<Row[]>(),
    sb.from("divisions").select("slug,name").order("sort_order"),
    ...PIPELINE.map((s) => sb.from("orders").select("id", { count: "exact", head: true }).eq("status", s).eq("archived", false)),
  ]);
  const byStatus = Object.fromEntries(PIPELINE.map((s, i) => [s, counts[i].count ?? 0])) as Record<OrderStatus, number>;
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE));

  const qs = (over: Record<string, string>) => {
    const p = new URLSearchParams({ q, status: status ?? "", division, from, to, archived: archived ? "1" : "", page: String(page), ...over });
    for (const [k, v] of [...p]) if (!v) p.delete(k);
    return `/admin?${p}`;
  };

  return (
    <div>
      {/* pipeline counts double as quick filters */}
      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {PIPELINE.map((s) => (
          <li key={s}>
            <Link href={qs({ status: status === s ? "" : s, page: "1" })}
              className={`block rounded-xl border p-3 transition hover:border-accent ${status === s ? "border-accent bg-accent/10" : "border-line bg-card"}`}>
              <p className="font-display text-2xl font-bold">{byStatus[s]}</p>
              <p className="font-mono text-[11px] text-muted">{STATUS_LABEL[s].toUpperCase()}</p>
            </Link>
          </li>
        ))}
      </ul>

      {/* search — a plain GET form, works without JS */}
      <form className="mt-5 grid gap-3 rounded-xl border border-line bg-card p-4 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr_1fr_auto]">
        <label className="block text-xs text-muted">Order # or customer
          <input name="q" defaultValue={q} placeholder="1042 or asha@…" className="mt-1 w-full rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink outline-none focus:border-accent" />
        </label>
        <label className="block text-xs text-muted">Status
          <select name="status" defaultValue={status ?? ""} className="mt-1 w-full rounded-lg border border-line bg-paper px-2 py-2 text-sm text-ink">
            <option value="">All</option>
            {PIPELINE.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
        </label>
        <label className="block text-xs text-muted">Product type
          <select name="division" defaultValue={division} className="mt-1 w-full rounded-lg border border-line bg-paper px-2 py-2 text-sm text-ink">
            <option value="">All</option>
            {(divisions ?? []).map((d) => <option key={d.slug} value={d.slug}>{d.name}</option>)}
          </select>
        </label>
        <label className="block text-xs text-muted">From
          <input type="date" name="from" defaultValue={from} className="mt-1 w-full rounded-lg border border-line bg-paper px-2 py-2 text-sm text-ink" />
        </label>
        <label className="block text-xs text-muted">To
          <input type="date" name="to" defaultValue={to} className="mt-1 w-full rounded-lg border border-line bg-paper px-2 py-2 text-sm text-ink" />
        </label>
        <div className="flex items-end gap-2">
          <label className="flex items-center gap-1 pb-2 text-xs text-muted">
            <input type="checkbox" name="archived" value="1" defaultChecked={archived} /> Archive
          </label>
          <button className="rounded-full bg-accent px-5 py-2 text-sm font-medium text-white hover:brightness-110">Search</button>
        </div>
      </form>

      <p className="mt-4 font-mono text-xs text-muted">
        {count ?? 0} {archived ? "ARCHIVED " : ""}JOB{count === 1 ? "" : "S"}
        {(q || status || division || from || to) && <> · <Link href="/admin" className="text-accent underline">clear filters</Link></>}
      </p>

      <div className="mt-2 overflow-x-auto rounded-xl border border-line bg-card">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="border-b border-line font-mono text-[11px] text-muted">
            <tr>
              {["ORDER", "CUSTOMER", "PRODUCT", "QTY", "TOTAL", "DATE", "STATUS", "FILES"].map((h) => (
                <th key={h} scope="col" className="px-3 py-3 font-normal">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {(rows ?? []).map((o) => {
              const flag = productionFlag({
                hasApprovedProof: o.proofs.some((p) => p.status === "approved"),
                hasPrintFiles: o.order_files.some((f) => ["print_pdf", "print_png", "csv_row"].includes(f.kind)),
                needsCsv: !!o.products?.supports_csv_merge && !o.csv_path,
                isUpload: o.designs?.source === "upload",
              });
              return (
                <tr key={o.id} className="hover:bg-paper2/50">
                  <td className="px-3 py-3 font-medium"><Link href={`/admin/orders/${o.id}`} className="text-accent hover:underline">#{o.order_number}</Link></td>
                  <td className="max-w-[200px] truncate px-3 py-3">{o.profiles?.full_name || o.profiles?.email}</td>
                  <td className="px-3 py-3">{o.products?.name}</td>
                  <td className="px-3 py-3">{o.quantity.toLocaleString()}</td>
                  <td className="px-3 py-3">{formatMoney(o.total_pence)}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-muted">{new Date(o.created_at).toLocaleDateString("en-GB")}</td>
                  <td className="px-3 py-3"><span className={`rounded-full px-3 py-1 text-xs ${STATUS_STYLE[o.status]}`}>{STATUS_LABEL[o.status]}</span></td>
                  <td className="px-3 py-3"><span className={`whitespace-nowrap rounded-full px-3 py-1 text-xs ${FLAG_STYLE[flag.tone]}`}>{flag.label}</span></td>
                </tr>
              );
            })}
            {!rows?.length && (
              <tr><td colSpan={8} className="px-3 py-10 text-center text-muted">No jobs match.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {pages > 1 && (
        <nav className="mt-4 flex items-center justify-between text-sm" aria-label="Pagination">
          {page > 1 ? <Link href={qs({ page: String(page - 1) })} className="underline">← Newer</Link> : <span />}
          <span className="font-mono text-xs text-muted">PAGE {page} / {pages}</span>
          {page < pages ? <Link href={qs({ page: String(page + 1) })} className="underline">Older →</Link> : <span />}
        </nav>
      )}
    </div>
  );
}
