import { createClient } from "@/lib/supabase/server";
import RoleSelect from "./RoleSelect";

const str = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function UsersPage(props: PageProps<"/admin/users">) {
  const q = str((await props.searchParams).q).trim().replace(/[%,()]/g, " ");
  const sb = await createClient(); // RLS: admins may read every profile
  const { data: { user: me } } = await sb.auth.getUser();

  let query = sb.from("profiles").select("id,email,full_name,role,created_at").order("created_at", { ascending: false }).limit(200);
  if (q) query = query.or(`email.ilike.%${q}%,full_name.ilike.%${q}%`);
  const { data: users } = await query;

  return (
    <div>
      <h1 className="font-display text-3xl font-bold">Users</h1>
      <form className="mt-4 flex gap-2">
        <input name="q" defaultValue={q} placeholder="Search name or email" aria-label="Search users"
          className="w-full max-w-sm rounded-lg border border-line bg-card px-3 py-2 text-sm" />
        <button className="rounded-full bg-accent px-5 py-2 text-sm text-white">Search</button>
      </form>

      <div className="mt-4 overflow-x-auto rounded-xl border border-line bg-card">
        <table className="w-full min-w-[560px] text-left text-sm">
          <thead className="border-b border-line font-mono text-[11px] tracking-widest text-muted">
            <tr><th className="px-4 py-3">USER</th><th className="px-4 py-3">JOINED</th><th className="px-4 py-3">ROLE</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {users?.map((u) => (
              <tr key={u.id}>
                <td className="px-4 py-3">{u.full_name || "—"}<div className="text-xs text-muted">{u.email}</div></td>
                <td className="px-4 py-3 text-muted">{new Date(u.created_at).toLocaleDateString("en-GB")}</td>
                <td className="px-4 py-3"><RoleSelect userId={u.id} role={u.role} isSelf={u.id === me?.id} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!users?.length && <p className="p-6 text-center text-sm text-muted">No users found.</p>}
      </div>
    </div>
  );
}
