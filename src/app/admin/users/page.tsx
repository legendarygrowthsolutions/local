import { requireAdminPage } from "@/lib/guards";
import { getSessionUser } from "@/lib/session";
import { adminUsers } from "@/services/admin";
import { AdminPage, Pager, filterSelect } from "@/components/admin/page-bits";
import { FilterBar } from "@/components/admin/filter-bar";
import { Select } from "@/components/ui/select";
import { EmptyState } from "@/components/ui/states";
import { cn } from "@/lib/utils";
import { RoleToggle } from "@/components/admin/role-toggle";
import { formatDate, fromISO } from "@/lib/time";
import { NO_SHOW_LIMIT } from "@/contracts";

export const metadata = { title: "Users" };

type Params = { q?: string; role?: string; city?: string; page?: string };

export default async function UsersPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireAdminPage();
  const sp = await searchParams;
  const role = sp.role === "admin" || sp.role === "user" ? sp.role : undefined;
  const [data, me] = await Promise.all([
    adminUsers({
      q: sp.q,
      role,
      cityId: sp.city || undefined,
      page: Number(sp.page),
    }),
    getSessionUser(),
  ]);
  const users = data.items;
  const filtered = !!(sp.q || role || sp.city);
  const href = (n: number) => {
    const q = new URLSearchParams();
    if (sp.q) q.set("q", sp.q);
    if (role) q.set("role", role);
    if (sp.city) q.set("city", sp.city);
    if (n > 1) q.set("page", String(n));
    return `/admin/users?${q}`;
  };
  return (
    <AdminPage title="Users" sub="Everyone who has logged in. Host access comes from host teams; superadmin access is granted here.">
      <FilterBar action="/admin/users" q={sp.q} placeholder="Name or phone" filtered={filtered}>
        <Select name="city" defaultValue={sp.city ?? ""} className={filterSelect} aria-label="City">
          <option value="">All cities</option>
          {data.cities.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        <Select name="role" defaultValue={role ?? ""} className={filterSelect} aria-label="Role">
          <option value="">Everyone</option>
          <option value="admin">Superadmins</option>
          <option value="user">Not superadmins</option>
        </Select>
      </FilterBar>
      {users.length === 0 && <EmptyState title="No users match" body="Try a different search or fewer filters." />}
      <div className={cn("overflow-x-auto rounded-[20px] border border-line bg-surface", users.length === 0 && "hidden")}>
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th className="px-4 py-3 font-semibold">User</th>
              <th className="px-3 py-3 font-semibold">City</th>
              <th className="px-3 py-3 font-semibold">Bookings</th>
              <th className="px-3 py-3 font-semibold">No-shows</th>
              <th className="px-3 py-3 font-semibold">Host teams</th>
              <th className="px-3 py-3 font-semibold">Joined</th>
              <th className="px-4 py-3 font-semibold">Superadmin</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-b border-line last:border-0">
                <td className="px-4 py-3">
                  <p className="font-semibold">{u.name ?? "Profile not set up"}</p>
                  <p className="text-xs text-muted">+91 {u.phone}</p>
                </td>
                <td className="px-3 py-3">{u.city}</td>
                <td className="px-3 py-3 tabular-nums">{u.bookings}</td>
                <td className="px-3 py-3 tabular-nums">
                  {u.noShows}
                  {u.noShows >= NO_SHOW_LIMIT && <span className="ml-1.5 rounded bg-danger-tint px-1 text-[11px] font-semibold text-danger">No cash</span>}
                </td>
                <td className="px-3 py-3 text-ink-2">{u.hostRoles.join(", ") || "None"}</td>
                <td className="px-3 py-3 text-muted">{formatDate(fromISO(u.createdAt).ymd, true)}</td>
                <td className="px-4 py-3">
                  <RoleToggle id={u.id} admin={u.role === "admin"} self={u.id === me?.id} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager page={data.page} pages={data.pages} total={data.total} size={50} href={href} />
    </AdminPage>
  );
}
