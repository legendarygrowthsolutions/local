"use client";

import { useEffect, useState } from "react";
import { ChevronDown, Pencil, Plus, Trash2, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { NO_PERKS, readGuestLines, type GuestListDiscount, type GuestListPerks, type GuestListsSetup, type GuestListView } from "@/contracts";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { Select } from "@/components/ui/select";
import { maskPhone } from "@/components/host/bits";
import { Note, NumInput, Switch, festivalApi, selectCls } from "./shared";

type Editing = { id?: string; name: string; active: boolean; perks: GuestListPerks };

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const discountWords = (d: GuestListDiscount) => (d.kind === "pct" ? `${d.value}% off${d.maxDiscount ? ` (up to ${rupees(d.maxDiscount)})` : ""}` : `${rupees(d.value)} off`);

/** One line per perk, in plain words: what someone on this list gets. */
function perkLines(p: GuestListPerks, setup: GuestListsSetup): string[] {
  const out: string[] = [];
  if (p.entryDays.length) out.push(p.entryDays.length === setup.days.length && setup.days.length > 1 ? "Free entry, every day" : `Free entry: ${p.entryDays.map((d) => setup.days.find((x) => x.id === d)?.label ?? "a day").join(", ")}`);
  for (const c of p.credits) {
    const a = setup.addons.find((x) => x.itemKey === c.itemKey);
    out.push(`${c.qty} × ${a?.name ?? c.itemKey} free · ${a?.days.find((d) => d.sessionId === c.sessionId)?.label ?? "a day"}`);
  }
  if (p.ticketDiscount) out.push(`Tickets: ${discountWords(p.ticketDiscount)}`);
  if (p.stallDiscount) out.push(`Food stalls: ${discountWords(p.stallDiscount)}`);
  return out.length ? out : ["No perks yet"];
}

/**
 * Guest lists: VIP, press, sponsors, friends of the band. Each list has its own perks (free entry on chosen days, free
 * add-ons, discounts on tickets and at the food stalls), and people are added by mobile number. Saves as you go.
 */
export function GuestLists({ listingId }: { listingId: string }) {
  const [setup, setSetup] = useState<GuestListsSetup | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    festivalApi
      .guestLists(listingId)
      .then((s) => live && setSetup(s))
      .catch((e: Error) => live && setLoadError(e.message));
    return () => {
      live = false;
    };
  }, [listingId]);

  const run = async (fn: () => Promise<GuestListsSetup>, done: string) => {
    setBusy(true);
    try {
      setSetup(await fn());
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

  if (loadError) return <Note tone="warn">{loadError}</Note>;
  if (!setup) return <p className="py-8 text-center text-sm text-muted">Loading guest lists…</p>;

  const save = async () => {
    if (!editing) return;
    if (editing.name.trim().length < 2) return setErr("Name the list, like “VIP”");
    for (const d of [editing.perks.ticketDiscount, editing.perks.stallDiscount])
      if (d && (!(d.value > 0) || (d.kind === "pct" && d.value > 100))) return setErr("Enter how much the discount takes off (a percentage up to 100, or an amount)");
    setErr(null);
    const body = { name: editing.name.trim(), active: editing.active, perks: editing.perks };
    const ok = editing.id ? await run(() => festivalApi.updateGuestList(listingId, editing.id!, body), "Guest list saved") : await run(() => festivalApi.addGuestList(listingId, body), "Guest list created");
    if (ok) setEditing(null);
  };
  const remove = async (l: GuestListView) => {
    if (!window.confirm(`Delete “${l.name}”? ${l.members.length ? `The ${l.members.length} people on it lose its perks, and their free entry and add-ons are cancelled unless already used.` : ""}`)) return;
    await run(() => festivalApi.removeGuestList(listingId, l.id), "Guest list deleted");
  };

  return (
    <div className="flex flex-col gap-4">
      <Note>
        Keep a list for each kind of guest (VIP, press, sponsors) and give each its own perks: free entry, free add-ons, and money off tickets and at the food stalls. Add people by mobile number. The gate, the box office and the stalls find them by that number, so they don&apos;t need to book.
      </Note>

      {setup.lists.map((l) => (
        <section key={l.id} className="rounded-[20px] border border-line bg-surface">
          <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-3.5 md:px-5">
            <button type="button" onClick={() => setOpen(open === l.id ? null : l.id)} className="min-w-0 flex-1 basis-60 text-left" aria-expanded={open === l.id}>
              <span className="flex items-center gap-2">
                <span className="text-lg font-semibold">{l.name}</span>
                {!l.active && <span className="rounded-md bg-field px-1.5 py-0.5 text-[11px] font-semibold text-muted">Off</span>}
                <span className="text-sm text-muted">· {l.members.length} {l.members.length === 1 ? "person" : "people"}</span>
                <ChevronDown className={cn("size-4 text-muted transition-transform", open === l.id && "rotate-180")} aria-hidden />
              </span>
              <span className="mt-0.5 block text-sm text-muted">{perkLines(l.perks, setup).join(" · ")}</span>
            </button>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => (setErr(null), setEditing({ id: l.id, name: l.name, active: l.active, perks: l.perks }))}>
                <Pencil className="size-4" /> Edit
              </Button>
              <Button size="sm" variant="ghost" onClick={() => remove(l)} disabled={busy} aria-label={`Delete ${l.name}`}>
                <Trash2 className="size-4" />
              </Button>
            </div>
          </div>
          {open === l.id && <Members listingId={listingId} list={l} onSetup={setSetup} />}
        </section>
      ))}

      {setup.lists.length === 0 && <p className="rounded-[20px] border border-dashed border-line-strong bg-surface p-6 text-center text-sm text-muted">No guest lists yet.</p>}

      <div>
        <Button onClick={() => (setErr(null), setEditing({ name: "", active: true, perks: NO_PERKS }))}>
          <Plus className="size-4" /> New guest list
        </Button>
      </div>

      <Sheet
        open={!!editing}
        onOpenChange={(o) => !o && setEditing(null)}
        title={editing?.id ? "Edit guest list" : "New guest list"}
        description="What everyone on this list gets."
        footer={
          <div className="flex w-full flex-col gap-2">
            {err && <p role="alert" className="text-sm font-semibold text-danger">{err}</p>}
            <Button block onClick={save} loading={busy}>{editing?.id ? "Save" : "Create list"}</Button>
          </div>
        }
      >
        {editing && <ListEditor editing={editing} setEditing={setEditing} setup={setup} />}
      </Sheet>
    </div>
  );
}

function ListEditor({ editing, setEditing, setup }: { editing: Editing; setEditing: (e: Editing) => void; setup: GuestListsSetup }) {
  const p = editing.perks;
  const setPerks = (patch: Partial<GuestListPerks>) => setEditing({ ...editing, perks: { ...p, ...patch } });
  const creditQty = (itemKey: string, sessionId: string) => p.credits.find((c) => c.itemKey === itemKey && c.sessionId === sessionId)?.qty ?? null;
  const setCredit = (itemKey: string, sessionId: string, qty: number | null) =>
    setPerks({ credits: [...p.credits.filter((c) => !(c.itemKey === itemKey && c.sessionId === sessionId)), ...(qty && qty > 0 ? [{ itemKey, sessionId, qty: Math.min(20, qty) }] : [])] });
  const allDays = setup.days.length > 0 && setup.days.every((d) => p.entryDays.includes(d.id));

  return (
    <div className="flex flex-col gap-5">
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold">Name</span>
        <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value.slice(0, 30) })} placeholder="e.g. VIP, Press, Sponsors" className="h-11 rounded-xl border border-line-strong px-3.5 outline-none focus:border-brand" />
        {!editing.id && <span className="text-xs text-muted">Everyone on it also carries a member tag with this name. A discount you have set elsewhere for that tag applies to them too.</span>}
      </label>
      {editing.id && (
        <div className="flex items-center justify-between gap-3">
          <span className="min-w-0">
            <span className="block text-sm font-semibold">List is on</span>
            <span className="block text-xs text-muted">Off pauses its discounts. Free entry and add-ons already given stay.</span>
          </span>
          <Switch on={editing.active} set={(active) => setEditing({ ...editing, active })} label="List is on" />
        </div>
      )}

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-semibold">Free entry</legend>
        {setup.days.length === 0 ? (
          <p className="text-sm text-muted">Add entry prices under Days &amp; prices first.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {setup.days.length > 1 && (
              <Chip on={allDays} onClick={() => setPerks({ entryDays: allDays ? [] : setup.days.map((d) => d.id) })}>Every day</Chip>
            )}
            {setup.days.map((d) => (
              <Chip key={d.id} on={p.entryDays.includes(d.id)} onClick={() => setPerks({ entryDays: p.entryDays.includes(d.id) ? p.entryDays.filter((x) => x !== d.id) : [...p.entryDays, d.id] })}>
                {d.label}
              </Chip>
            ))}
          </div>
        )}
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-semibold">Free add-ons</legend>
        {setup.addons.length === 0 ? (
          <p className="text-sm text-muted">This event has no add-ons yet.</p>
        ) : (
          <div className="flex flex-col gap-3">
            {setup.addons.map((a) => (
              <div key={a.itemKey} className="rounded-xl border border-line p-3">
                <p className="mb-2 text-sm font-semibold">{a.name}</p>
                <ul className="flex flex-col gap-1.5">
                  {a.days.map((d) => (
                    <li key={d.sessionId} className="flex items-center justify-between gap-3">
                      <span className="min-w-0 truncate text-sm">{d.label}</span>
                      <span className="w-24 shrink-0">
                        <NumInput value={creditQty(a.itemKey, d.sessionId)} onChange={(q) => setCredit(a.itemKey, d.sessionId, q)} label={`${a.name} ${d.label}: how many free`} placeholder="None" max={20} />
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </fieldset>

      <DiscountField label="Discount on tickets" hint="On anything they buy for this event, online or at the counter." value={p.ticketDiscount} set={(ticketDiscount) => setPerks({ ticketDiscount })} />
      <DiscountField label="Discount at the food stalls" hint={setup.hasStalls ? "On card payments at the stalls and on bills at the food billing counter." : "This event has no food stalls yet; it starts working when you add them."} value={p.stallDiscount} set={(stallDiscount) => setPerks({ stallDiscount })} />
      {editing.id && <p className="text-xs text-muted">Changes to free entry and add-ons apply to people you add from now on. Discounts change for everyone on the list straight away.</p>}
    </div>
  );
}

function DiscountField({ label, hint, value, set }: { label: string; hint: string; value: GuestListDiscount | null; set: (d: GuestListDiscount | null) => void }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <legend className="min-w-0">
          <span className="block text-sm font-semibold">{label}</span>
          <span className="block text-xs text-muted">{hint}</span>
        </legend>
        <Switch on={!!value} set={(on) => set(on ? { kind: "pct", value: 10, maxDiscount: null } : null)} label={label} />
      </div>
      {value && (
        <div className="grid grid-cols-[auto_1fr] gap-2 sm:grid-cols-[auto_1fr_1fr]">
          <Select value={value.kind} onChange={(k) => set({ ...value, kind: k as GuestListDiscount["kind"], maxDiscount: k === "pct" ? value.maxDiscount : null })} className={selectCls}>
            <option value="pct">Percent</option>
            <option value="flat">Amount</option>
          </Select>
          <NumInput value={value.value} onChange={(v) => set({ ...value, value: v ?? 0 })} label={`${label}: how much`} prefix={value.kind === "pct" ? "%" : "₹"} max={value.kind === "pct" ? 100 : 100_000} />
          {value.kind === "pct" && <NumInput value={value.maxDiscount} onChange={(v) => set({ ...value, maxDiscount: v && v > 0 ? v : null })} label={`${label}: most it takes off`} prefix="₹" placeholder="No cap" max={100_000} />}
        </div>
      )}
    </fieldset>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={cn("h-9 rounded-full border px-3.5 text-sm font-semibold", on ? "border-brand bg-tint text-brand-ink" : "border-line-strong bg-surface text-muted hover:text-ink")}>
      {children}
    </button>
  );
}

/** The people on one list: add by pasting numbers (and names), remove one by one. */
function Members({ listingId, list, onSetup }: { listingId: string; list: GuestListView; onSetup: (s: GuestListsSetup) => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const read = readGuestLines(text);

  const add = async () => {
    if (!read.people.length) return toast.error("Enter at least one 10-digit mobile number");
    setBusy(true);
    try {
      const r = await festivalApi.addGuests(listingId, list.id, text);
      onSetup(r.setup);
      setText(r.bad.length ? r.bad.join("\n") : "");
      toast.success([`${r.added} added`, r.already ? `${r.already} already on the list` : "", r.bad.length ? `${r.bad.length} ${r.bad.length === 1 ? "line" : "lines"} without a number left in the box` : ""].filter(Boolean).join(" · "));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async (memberId: string, who: string) => {
    if (!window.confirm(`Take ${who} off “${list.name}”? Their free entry and add-ons are cancelled unless already used, and the list's discounts stop.`)) return;
    setBusy(true);
    try {
      onSetup(await festivalApi.removeGuest(listingId, list.id, memberId));
      toast.success(`${who} removed`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 border-t border-line px-4 py-4 md:px-5">
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold">Add people</span>
        <span className="text-xs text-muted">One per line: mobile number, then the name if you have it. You can paste a column from a sheet.</span>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} placeholder={"98765 43210, Asha Rao\n91234 56789"} className="rounded-xl border border-line-strong px-3.5 py-2.5 font-mono text-sm outline-none focus:border-brand" />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" onClick={add} loading={busy} disabled={!read.people.length}>
          <UserPlus className="size-4" /> Add {read.people.length > 0 ? `${read.people.length} ${read.people.length === 1 ? "person" : "people"}` : ""}
        </Button>
        {read.bad.length > 0 && <span className="text-xs font-semibold text-warn">{read.bad.length} {read.bad.length === 1 ? "line has" : "lines have"} no mobile number</span>}
      </div>

      {list.members.length > 0 && (
        <ul className="flex flex-col divide-y divide-line rounded-xl border border-line">
          {list.members.map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{m.name || "No name"}</span>
                <span className="block text-xs text-muted">
                  {maskPhone(m.phone)}
                  {m.bookingCode && <> · <span className="font-mono">{m.bookingCode}</span></>}
                  {m.total > 0 && <> · {m.used} of {m.total} used</>}
                </span>
              </span>
              <Button size="sm" variant="ghost" onClick={() => remove(m.id, m.name || maskPhone(m.phone))} disabled={busy} aria-label={`Remove ${m.name || m.phone}`}>
                <X className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
