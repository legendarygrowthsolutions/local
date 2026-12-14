"use client";

import { Select } from "@/components/ui/select";
import { AnimatePresence, m } from "motion/react";
import { useState } from "react";
import { Building2, Pencil, Plus, ShieldCheck, Ticket, Trash2, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { HOST_PERMISSION_INFO, HOST_PERMISSIONS, MANAGER_PERMISSIONS, PhoneSchema, ROLE_PRESETS, type HostMember, type HostPermission, type TeamRole } from "@/contracts";
import type { TeamTarget } from "@/services/host";
import { useDeleteRole, useInvite, useRemoveMember, useSaveRole, useTeam, useUpdateMember, type Team } from "@/lib/api/host-hooks";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { maskPhone } from "./bits";
import { cn } from "@/lib/utils";

const GROUPS = ["Money", "Listings & events", "Bookings", "Account"] as const;
const permLabels = (ps: HostPermission[]) => HOST_PERMISSIONS.filter((p) => ps.includes(p)).map((p) => HOST_PERMISSION_INFO[p].label);

/** Tick the permissions a role gives, grouped, each with what it covers. */
function PermissionPicker({ value, onChange }: { value: HostPermission[]; onChange: (v: HostPermission[]) => void }) {
  const toggle = (p: HostPermission) => onChange(value.includes(p) ? value.filter((x) => x !== p) : [...value, p]);
  return (
    <div className="flex flex-col gap-4">
      {GROUPS.map((g) => (
        <fieldset key={g} className="flex flex-col gap-1">
          <legend className="mb-1 text-xs font-semibold text-muted">{g}</legend>
          {HOST_PERMISSIONS.filter((p) => HOST_PERMISSION_INFO[p].group === g).map((p) => (
            <label key={p} className="flex cursor-pointer items-start gap-3 rounded-xl px-2 py-2 hover:bg-field/50">
              <input type="checkbox" checked={value.includes(p)} onChange={() => toggle(p)} className="mt-0.5 size-4 shrink-0 accent-brand" />
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{HOST_PERMISSION_INFO[p].label}</span>
                <span className="block text-xs text-muted">{HOST_PERMISSION_INFO[p].hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
      ))}
    </div>
  );
}

/** "Manager (built-in)" plus the owner's roles. */
function RoleSelect({ roles, value, onChange, id }: { roles: TeamRole[]; value: string | null; onChange: (v: string | null) => void; id?: string }) {
  return (
    <Select id={id} value={value ?? ""} onChange={(val) => onChange(val || null)} className="h-12 w-full rounded-xl border border-line-strong bg-surface px-3 text-sm font-medium outline-none focus:border-brand">
      <option value="">Manager (built-in)</option>
      {roles.map((r) => (
        <option key={r.id} value={r.id}>
          {r.name}
        </option>
      ))}
    </Select>
  );
}

const roleName = (member: HostMember, roles: TeamRole[]) => (member.role === "owner" ? "Owner" : (roles.find((r) => r.id === member.roleId)?.name ?? "Manager"));

function scopeLabel(member: HostMember, targets: TeamTarget[]) {
  if (member.role === "owner" || member.scope === null) return "All venues & events";
  const names = member.scope.map((id) => targets.find((t) => t.id === id)?.title).filter(Boolean) as string[];
  if (names.length === 0) return "No access yet";
  if (names.length <= 2) return names.join(", ");
  return `${names[0]}, ${names[1]} +${names.length - 2}`;
}

/** Pick which of the host's venues and events a manager can run. `null` = everything. */
function ScopePicker({ targets, value, onChange }: { targets: TeamTarget[]; value: string[] | null; onChange: (v: string[] | null) => void }) {
  const all = value === null;
  const toggle = (id: string) => {
    const cur = value ?? [];
    onChange(cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]);
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Access">
        {[
          { on: all, label: "Everything", sub: "All venues and events, including new ones", pick: () => onChange(null) },
          { on: !all, label: "Only some", sub: "Pick venues and events below", pick: () => onChange(value ?? []) },
        ].map((o) => (
          <button key={o.label} type="button" role="radio" aria-checked={o.on} onClick={o.pick} className={cn("flex flex-col items-start rounded-xl border px-3 py-2.5 text-left", o.on ? "border-brand bg-tint" : "border-line-strong bg-surface")}>
            <span className="text-sm font-semibold">{o.label}</span>
            <span className="text-xs text-muted">{o.sub}</span>
          </button>
        ))}
      </div>
      {!all && (
        <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded-xl border border-line">
          {targets.length === 0 && <li className="px-3 py-3 text-sm text-muted">Nothing listed yet. Create a venue or event first.</li>}
          {targets.map((t) => {
            const on = (value ?? []).includes(t.id);
            return (
              <li key={t.id}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-field/50">
                  <input type="checkbox" checked={on} onChange={() => toggle(t.id)} className="size-4 accent-brand" />
                  {t.kind === "venue" ? <Building2 className="size-4 shrink-0 text-muted" aria-hidden /> : <Ticket className="size-4 shrink-0 text-muted" aria-hidden />}
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{t.title}</span>
                  <span className="shrink-0 text-xs text-muted">{t.kind === "venue" ? "Venue" : "Event"}{t.status !== "live" ? ` · ${t.status}` : ""}</span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function TeamManager({ initial }: { initial: Team }) {
  const { data = initial } = useTeam(initial);
  const invite = useInvite();
  const remove = useRemoveMember();
  const update = useUpdateMember();
  const saveRole = useSaveRole();
  const deleteRole = useDeleteRole();
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [scope, setScopeDraft] = useState<string[] | null>(null);
  const [roleId, setRoleId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ member: HostMember; scope: string[] | null; roleId: string | null } | null>(null);
  const [roleDraft, setRoleDraft] = useState<{ id?: string; name: string; permissions: HostPermission[] } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const roles = data.roles ?? [];
  const membersOf = (id: string) => data.items.filter((m) => m.roleId === id).length;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const p = PhoneSchema.safeParse(phone);
    if (!p.success) return setErr(p.error.issues[0].message);
    if (scope !== null && scope.length === 0) return setErr("Pick at least one venue or event, or give them everything");
    setErr(null);
    invite.mutate(
      { phone, name: name || undefined, scope, roleId },
      {
        onSuccess: () => {
          toast.success("Invite saved. They join your team when they log in with that number.");
          setPhone("");
          setName("");
          setScopeDraft(null);
          setRoleId(null);
        },
        onError: (e) => setErr(e.message),
      },
    );
  };

  const saveMember = () => {
    if (!editing) return;
    if (editing.scope !== null && editing.scope.length === 0) return toast.error("Pick at least one venue or event, or give them everything");
    update.mutate(
      { id: editing.member.id, scope: editing.scope, roleId: editing.roleId },
      {
        onSuccess: () => {
          toast.success("Access updated. It applies the next time they open a page.");
          setEditing(null);
        },
        onError: (e) => toast.error(e.message),
      },
    );
  };

  const submitRole = () => {
    if (!roleDraft) return;
    if (roleDraft.name.trim().length < 2) return toast.error("Give the role a name");
    saveRole.mutate(
      { id: roleDraft.id, name: roleDraft.name, permissions: roleDraft.permissions },
      {
        onSuccess: () => {
          toast.success(roleDraft.id ? "Role saved" : "Role created. Give it to someone below.");
          setRoleDraft(null);
        },
        onError: (e) => toast.error(e.message),
      },
    );
  };

  const removeRole = (id: string) =>
    deleteRole.mutate(id, {
      onSuccess: () => {
        toast.success("Role deleted. Its members are back on the built-in Manager role.");
        setConfirmDelete(null);
      },
      onError: (e) => toast.error(e.message),
    });

  return (
    <div className="flex flex-col gap-6">
      <section className="rounded-[20px] border border-line bg-surface">
        <h2 className="px-4 pt-4 text-lg font-semibold md:px-5">Team</h2>
        <ul className="divide-y divide-line">
          <AnimatePresence initial={false}>
            {data.items.map((member) => (
              <m.li key={member.id} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, height: 0 }} className="flex items-center gap-3 px-4 py-3.5 md:px-5">
                <span className={cn("grid size-10 shrink-0 place-items-center rounded-full font-semibold", member.role === "owner" ? "bg-brand text-on-brand" : "bg-tint text-brand-ink")}>{(member.name ?? "?")[0]}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{member.name ?? "Invited"}</p>
                  <p className="truncate text-sm text-muted">
                    {maskPhone(member.phone)} · {scopeLabel(member, data.targets)}
                  </p>
                </div>
                {member.status === "invited" && <span className="rounded-full bg-warn-tint px-2.5 py-1 text-xs font-semibold text-warn">Invite pending</span>}
                {member.role === "owner" ? (
                  <span className="rounded-md bg-brand px-2 py-1 text-xs font-semibold text-on-brand">Owner</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setEditing({ member, scope: member.scope, roleId: member.roleId })}
                    className="flex items-center gap-1.5 rounded-md bg-field px-2 py-1 text-xs font-semibold text-ink-2 hover:bg-tint"
                    aria-label={`Change role and access for ${member.name ?? maskPhone(member.phone)}`}
                  >
                    {roleName(member, roles)} <Pencil className="size-3" />
                  </button>
                )}
                {member.role !== "owner" && (
                  <button
                    type="button"
                    onClick={() => remove.mutate(member.id, { onSuccess: () => toast.success("Removed from team") })}
                    className="grid size-9 place-items-center rounded-full hover:bg-danger-tint hover:text-danger"
                    aria-label={`Remove ${member.name ?? member.phone}`}
                  >
                    <X className="size-4" />
                  </button>
                )}
              </m.li>
            ))}
          </AnimatePresence>
        </ul>
      </section>

      <section className="flex flex-col gap-3 rounded-[20px] border border-line bg-surface p-4 md:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Roles</h2>
            <p className="text-sm text-muted">What each kind of team member can do. Managing the team stays with you.</p>
          </div>
          <Button size="md" onClick={() => setRoleDraft({ name: "", permissions: [] })}>
            <Plus className="size-4" /> New role
          </Button>
        </div>
        <ul className="divide-y divide-line rounded-xl border border-line">
          <li className="flex items-start gap-3 px-3 py-3">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">Owner</p>
              <p className="text-xs text-muted">Everything, including the team and roles.</p>
            </div>
          </li>
          <li className="flex items-start gap-3 px-3 py-3">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">
                Manager <span className="font-normal text-muted">(built-in, for anyone without a role)</span>
              </p>
              <p className="text-xs text-muted">{permLabels(MANAGER_PERMISSIONS).join(" · ")}. Recording bookings and changing prices follow your booking settings.</p>
            </div>
          </li>
          {roles.map((r) => (
            <li key={r.id} className="flex items-start gap-3 px-3 py-3">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-brand-ink" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">
                  {r.name} <span className="font-normal text-muted">· {membersOf(r.id) === 1 ? "1 person" : `${membersOf(r.id)} people`}</span>
                </p>
                <p className="text-xs text-muted">{r.permissions.length ? permLabels(r.permissions).join(" · ") : "Nothing yet: they can only see the dashboard"}</p>
              </div>
              {confirmDelete === r.id ? (
                <span className="flex shrink-0 items-center gap-1">
                  <Button size="sm" variant="secondary" onClick={() => setConfirmDelete(null)}>
                    Keep
                  </Button>
                  <Button size="sm" className="bg-danger text-surface hover:bg-danger/90" loading={deleteRole.isPending} onClick={() => removeRole(r.id)}>
                    Delete
                  </Button>
                </span>
              ) : (
                <span className="flex shrink-0 items-center">
                  <button type="button" onClick={() => setRoleDraft({ id: r.id, name: r.name, permissions: r.permissions })} className="grid size-9 place-items-center rounded-full hover:bg-field" aria-label={`Edit role ${r.name}`}>
                    <Pencil className="size-4" />
                  </button>
                  <button type="button" onClick={() => setConfirmDelete(r.id)} className="grid size-9 place-items-center rounded-full hover:bg-danger-tint hover:text-danger" aria-label={`Delete role ${r.name}`}>
                    <Trash2 className="size-4" />
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>

      <form onSubmit={submit} className="flex flex-col gap-3 rounded-[20px] border border-line bg-surface p-4 md:p-5">
        <h2 className="text-lg font-semibold">Invite someone</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex h-12 items-center rounded-xl border border-line-strong bg-surface focus-within:border-brand">
            <span className="border-r border-line px-3 text-sm font-medium text-muted">+91</span>
            <input value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))} inputMode="numeric" placeholder="Mobile number" className="h-full min-w-0 flex-1 bg-transparent px-3 outline-none" aria-label="Mobile number" />
          </div>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name (optional)" className="h-12 rounded-xl border border-line-strong px-3 outline-none focus:border-brand" aria-label="Name" />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="invite-role" className="text-sm font-semibold">
            Role
          </label>
          <RoleSelect id="invite-role" roles={roles} value={roleId} onChange={setRoleId} />
        </div>
        <div className="flex flex-col gap-1.5">
          <p className="text-sm font-semibold">Venues and events</p>
          <ScopePicker targets={data.targets} value={scope} onChange={setScopeDraft} />
        </div>
        <div className="flex items-center gap-3">
          <Button type="submit" size="lg" className="h-12" loading={invite.isPending}>
            <UserPlus className="size-4" /> Invite
          </Button>
          {err && <p className="text-sm text-danger">{err}</p>}
        </div>
        <p className="text-xs text-muted">They log in with OTP on this number and land in your console, seeing only what their role and these venues and events allow.</p>
      </form>

      <Sheet
        open={!!editing}
        onOpenChange={(o) => !o && setEditing(null)}
        title={editing ? (editing.member.name ?? maskPhone(editing.member.phone)) : "Access"}
        description="Their role, and the venues and events they can see and run."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button onClick={saveMember} loading={update.isPending}>
              Save
            </Button>
          </div>
        }
      >
        {editing && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="member-role" className="text-sm font-semibold">
                Role
              </label>
              <RoleSelect id="member-role" roles={roles} value={editing.roleId} onChange={(roleId) => setEditing({ ...editing, roleId })} />
              <p className="text-xs text-muted">{permLabels(editing.roleId ? (roles.find((r) => r.id === editing.roleId)?.permissions ?? []) : MANAGER_PERMISSIONS).join(" · ") || "Only the dashboard"}</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <p className="text-sm font-semibold">Venues and events</p>
              <ScopePicker targets={data.targets} value={editing.scope} onChange={(scope) => setEditing({ ...editing, scope })} />
            </div>
          </div>
        )}
      </Sheet>

      <Sheet
        open={!!roleDraft}
        onOpenChange={(o) => !o && setRoleDraft(null)}
        title={roleDraft?.id ? "Edit role" : "New role"}
        description="Tick what people with this role can do. Changes apply to everyone who has it."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRoleDraft(null)}>
              Cancel
            </Button>
            <Button onClick={submitRole} loading={saveRole.isPending}>
              {roleDraft?.id ? "Save role" : "Create role"}
            </Button>
          </div>
        }
      >
        {roleDraft && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="role-name" className="text-sm font-semibold">
                Name
              </label>
              <input id="role-name" value={roleDraft.name} onChange={(e) => setRoleDraft({ ...roleDraft, name: e.target.value })} maxLength={40} placeholder="e.g. Box office" className="h-12 rounded-xl border border-line-strong px-3 outline-none focus:border-brand" />
            </div>
            {!roleDraft.id && (
              <div className="flex flex-col gap-1.5">
                <p className="text-sm font-semibold">Start from</p>
                <div className="flex flex-wrap gap-2">
                  {ROLE_PRESETS.map((p) => (
                    <button
                      key={p.name}
                      type="button"
                      onClick={() => setRoleDraft({ ...roleDraft, name: roleDraft.name || p.name, permissions: [...p.permissions] })}
                      className="h-9 rounded-full border border-line-strong px-3 text-sm font-semibold hover:border-brand"
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <PermissionPicker value={roleDraft.permissions} onChange={(permissions) => setRoleDraft({ ...roleDraft, permissions })} />
          </div>
        )}
      </Sheet>
    </div>
  );
}
