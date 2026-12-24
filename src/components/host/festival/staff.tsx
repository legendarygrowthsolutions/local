"use client";

import { useState } from "react";
import { Link2, LogIn, Pencil, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { OPS_PERMISSIONS, OPS_PERMISSION_LABELS, PhoneSchema, type EventStaff, type FestivalSetup, type OpsPermission } from "@/contracts";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { maskPhone } from "@/components/host/bits";
import { Note, STAFF_PRESETS, festivalApi, samePermissions } from "./shared";
import { openAsStaffAction } from "@/app/admin/host-view-actions";

type Props = { setup: FestivalSetup; onSetup: (next: FestivalSetup) => void; /** A superadmin: can open the portal as each staff member. */ adminView?: boolean };
type Editing = { id?: string; phone: string; name: string; boothIds: string[] | null; permissions: OpsPermission[] };

const presetOf = (p: OpsPermission[]) => STAFF_PRESETS.find((x) => samePermissions(x.permissions, p))?.label ?? null;

/** People who work the event in the staff portal. They never see the host console. */
export function Staff({ setup, onSetup, adminView }: Props) {
  const id = setup.listing.id;
  const [editing, setEditing] = useState<Editing | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const run = async (fn: () => Promise<FestivalSetup>, done: string) => {
    setBusy(true);
    try {
      onSetup(await fn());
      toast.success(done);
      return true;
    } catch (e) {
      setErr((e as Error).message);
      toast.error((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const open = (s?: EventStaff) => {
    setErr(null);
    setEditing(s ? { id: s.id, phone: s.phone, name: s.name ?? "", boothIds: s.boothIds, permissions: s.permissions } : { phone: "", name: "", boothIds: null, permissions: STAFF_PRESETS[0].permissions });
  };

  const save = async () => {
    if (!editing) return;
    if (!editing.id) {
      const p = PhoneSchema.safeParse(editing.phone);
      if (!p.success) return setErr(p.error.issues[0].message);
    }
    if (editing.permissions.length === 0) return setErr("Tick at least one thing they can do");
    if (editing.boothIds !== null && editing.boothIds.length === 0) return setErr("Pick at least one booth, or choose every booth");
    setErr(null);
    const body = { name: editing.name.trim(), boothIds: editing.boothIds, permissions: editing.permissions };
    const ok = editing.id
      ? await run(() => festivalApi.updateStaff(id, editing.id!, body), "Staff member updated")
      : await run(() => festivalApi.addStaff(id, { ...body, name: body.name || undefined, phone: editing.phone }), "Added. They can sign in at /host/login with this number.");
    if (ok) setEditing(null);
  };

  /** A message to send the person (WhatsApp, SMS): where to sign in and with which number. */
  const copyInvite = async (s: EventStaff) => {
    const text = `You've been added to the ${setup.listing.title} staff portal. Sign in at ${window.location.origin}/host/login with your mobile number ending ${s.phone.slice(-4)}.`;
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Invite copied. Paste it into WhatsApp or SMS.");
    } catch {
      toast.message(text);
    }
  };

  const boothsLabel = (s: EventStaff) => {
    if (s.boothIds === null) return "Every booth";
    const names = s.boothIds.map((b) => setup.booths.find((x) => x.id === b)?.name).filter(Boolean) as string[];
    if (names.length === 0) return "No booth yet";
    return names.length <= 2 ? names.join(", ") : `${names[0]}, ${names[1]} +${names.length - 2}`;
  };

  return (
    <div className="flex flex-col gap-4">
      <Note>
Event staff and outside vendors sign in at <b>/host/login</b> with their phone number and a one-time code. For a food vendor, pick <b>Food vendor (marks items out of stock)</b> and their stall: they can take payments there and switch items off when they run out, nothing else. Only you add and price items, under Booths or on the stall&apos;s Menu screen. They only see the staff portal for this event, with the booths and actions you tick here. They get no access to your host console, bookings or payouts.
      </Note>

      <section className="rounded-[20px] border border-line bg-surface">
        <div className="flex items-center justify-between gap-3 px-4 py-3.5 md:px-5">
          <h2 className="text-lg font-semibold">Staff {setup.staff.length > 0 && <span className="text-muted">({setup.staff.length})</span>}</h2>
          <Button size="sm" onClick={() => open()}>
            <UserPlus className="size-4" /> Add staff
          </Button>
        </div>
        {setup.staff.length === 0 ? (
          <p className="border-t border-line px-4 py-6 text-center text-sm text-muted md:px-5">Nobody yet. You and your team managers can already use the staff portal; add the people who will work the gates, counters and stalls.</p>
        ) : (
          <ul className="divide-y divide-line border-t border-line">
            {setup.staff.map((s) => (
              <li key={s.id} className="flex items-center gap-3 px-4 py-3.5 md:px-5">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-tint font-semibold text-brand-ink">{(s.name ?? "?")[0]?.toUpperCase()}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{s.name || "No name yet"}</p>
                  <p className="truncate text-sm text-muted">
                    {maskPhone(s.phone)} · {boothsLabel(s)}
                  </p>
                  <p className="truncate text-xs text-muted">{presetOf(s.permissions) ?? s.permissions.map((p) => OPS_PERMISSION_LABELS[p]).join(", ")}</p>
                </div>
                {!s.userId && <span className="rounded-full bg-warn-tint px-2.5 py-1 text-xs font-semibold text-warn max-sm:hidden">Not signed in yet</span>}
                {adminView && (
                  <form action={openAsStaffAction.bind(null, id, s.id)}>
                    <button type="submit" className="flex h-10 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold text-brand hover:bg-field" title="Superadmin: open the staff portal with this person's booths and actions">
                      <LogIn className="size-4" /> <span className="max-sm:hidden">Use portal as</span>
                    </button>
                  </form>
                )}
                <button type="button" onClick={() => copyInvite(s)} className="grid size-10 place-items-center rounded-lg hover:bg-field" aria-label={`Copy invite for ${s.name ?? s.phone}`} title="Copy invite message">
                  <Link2 className="size-4" />
                </button>
                <button type="button" onClick={() => open(s)} className="grid size-10 place-items-center rounded-lg hover:bg-field" aria-label={`Edit ${s.name ?? s.phone}`}>
                  <Pencil className="size-4" />
                </button>
                <button type="button" disabled={busy} onClick={() => run(() => festivalApi.removeStaff(id, s.id), `${s.name ?? "Staff member"} removed. They can no longer open this event.`)} className="grid size-10 place-items-center rounded-full hover:bg-danger-tint hover:text-danger" aria-label={`Remove ${s.name ?? s.phone}`}>
                  <X className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Sheet
        open={!!editing}
        onOpenChange={(o) => !o && setEditing(null)}
        title={editing?.id ? "Edit staff member" : "Add staff"}
        description={editing?.id ? maskPhone(editing.phone) : "They sign in at /ops with this number."}
        footer={
          <div className="flex items-center justify-end gap-2">
            {err && <p className="mr-auto text-sm text-danger" role="alert">{err}</p>}
            <Button variant="secondary" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button onClick={save} loading={busy}>
              {editing?.id ? "Save" : "Add"}
            </Button>
          </div>
        }
      >
        {editing && (
          <div className="flex flex-col gap-5 pt-1">
            <div className="grid gap-3 sm:grid-cols-2">
              {!editing.id && (
                <div className="flex h-12 items-center rounded-xl border border-line-strong bg-surface focus-within:border-brand">
                  <span className="border-r border-line px-3 text-sm font-medium text-muted">+91</span>
                  <input value={editing.phone} onChange={(e) => setEditing({ ...editing, phone: e.target.value.replace(/\D/g, "").slice(0, 10) })} inputMode="numeric" placeholder="Mobile number" className="h-full min-w-0 flex-1 bg-transparent px-3 outline-none" aria-label="Mobile number" autoFocus />
                </div>
              )}
              <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value.slice(0, 80) })} placeholder="Name" className={cn("h-12 rounded-xl border border-line-strong px-3 outline-none focus:border-brand", editing.id && "sm:col-span-2")} aria-label="Name" />
            </div>

            <div className="flex flex-col gap-2">
              <p className="text-sm font-semibold">What they do</p>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Quick picks">
                {STAFF_PRESETS.map((p) => {
                  const on = samePermissions(p.permissions, editing.permissions);
                  return (
                    <button key={p.label} type="button" aria-pressed={on} onClick={() => setEditing({ ...editing, permissions: [...p.permissions] })} className={cn("h-9 rounded-full border px-3 text-[13px] font-semibold", on ? "border-brand bg-brand text-on-brand" : "border-line-strong bg-surface")}>
                      {p.label}
                    </button>
                  );
                })}
              </div>
              <ul className="divide-y divide-line rounded-xl border border-line">
                {OPS_PERMISSIONS.map((p) => (
                  <li key={p}>
                    <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 hover:bg-field/50">
                      <input
                        type="checkbox"
                        checked={editing.permissions.includes(p)}
                        onChange={() => setEditing({ ...editing, permissions: editing.permissions.includes(p) ? editing.permissions.filter((x) => x !== p) : OPS_PERMISSIONS.filter((x) => x === p || editing.permissions.includes(x)) })}
                        className="size-4 accent-brand"
                      />
                      <span className="text-sm font-medium">{OPS_PERMISSION_LABELS[p]}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex flex-col gap-2">
              <p className="text-sm font-semibold">Where they work</p>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Booths">
                {[
                  { on: editing.boothIds === null, label: "Every booth", sub: "Including ones you add later", pick: () => setEditing({ ...editing, boothIds: null }) },
                  { on: editing.boothIds !== null, label: "Only some", sub: "Pick booths below", pick: () => setEditing({ ...editing, boothIds: editing.boothIds ?? [] }) },
                ].map((o) => (
                  <button key={o.label} type="button" role="radio" aria-checked={o.on} onClick={o.pick} className={cn("flex flex-col items-start rounded-xl border px-3 py-2.5 text-left", o.on ? "border-brand bg-tint" : "border-line-strong bg-surface")}>
                    <span className="text-sm font-semibold">{o.label}</span>
                    <span className="text-xs text-muted">{o.sub}</span>
                  </button>
                ))}
              </div>
              {editing.boothIds !== null && (
                <ul className="divide-y divide-line rounded-xl border border-line">
                  {setup.booths.length === 0 && <li className="px-3 py-3 text-sm text-muted">No booths yet. Add them under Booths &amp; menus.</li>}
                  {setup.booths.map((b) => {
                    const on = editing.boothIds!.includes(b.id);
                    return (
                      <li key={b.id}>
                        <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 hover:bg-field/50">
                          <input type="checkbox" checked={on} onChange={() => setEditing({ ...editing, boothIds: on ? editing.boothIds!.filter((x) => x !== b.id) : [...editing.boothIds!, b.id] })} className="size-4 accent-brand" />
                          <span className="min-w-0 flex-1 truncate text-sm font-medium">{b.name}</span>
                          {!b.active && <span className="text-xs text-muted">Off</span>}
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}
              {editing.boothIds !== null && <p className="text-xs text-muted">They only see the booths ticked here, and a card&apos;s history only at those booths (unless they issue cards, top up or refund).</p>}
              {editing.permissions.includes("stats") && <p className="text-xs font-semibold text-warn">Event stats show sales of every booth, whichever booths they work at. Don&apos;t give it to outside vendors: everyone already sees their own counter&apos;s stats.</p>}
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
}
