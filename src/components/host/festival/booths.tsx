"use client";

import { Select } from "@/components/ui/select";
import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { entryOnCard, type BoothItem, type BoothType, type FestivalSetup, type KotMode } from "@/contracts";
import { GST_RATE_MAX, gstSummary } from "@/lib/festival/gst";
import { VENDOR_NAME_MAX, cleanGstin, fssaiProblem, gstinProblem, tidyVendor, vendorLine, vendorPhoneProblem } from "@/lib/festival/vendor";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { Toggle } from "@/components/host/ops-ui";
import { BOOTH_TYPES, NumInput, Note, Switch, festivalApi, selectCls } from "./shared";

type Props = { setup: FestivalSetup; onSetup: (next: FestivalSetup) => void };
type BoothRow = FestivalSetup["booths"][number];
/** `gst` is the rate as typed ("", "5", "2.5"). */
type Editing = { id?: string; name: string; type: BoothType; itemKey: string | null; allowCustomAmount: boolean; active: boolean; gst: string; gstInclusive: boolean; vendor: VendorText; kotMode: KotMode; kotCopies: number; receiptMode: KotMode; creditsPerTap: number | null; buyWhenShort: boolean };
type VendorText = { businessName: string; gstin: string; fssai: string; contactName: string; phone: string };
const NO_VENDOR: VendorText = { businessName: "", gstin: "", fssai: "", contactName: "", phone: "" };
const inputCls = "h-11 rounded-xl border border-line-strong px-3.5 outline-none focus:border-brand";
/** Digits with at most one dot and two decimals. */
const rateText = (v: string) => (v.replace(/[^0-9.]/g, "").match(/^\d{0,2}(?:\.\d{0,2})?/)?.[0] ?? "");
/** Booths where money or tickets change hands can print a receipt; booths where a tap takes credits have tap settings. */
const hasReceipt = (t: BoothType) => t === "topup" || t === "desk" || t === "billing";
/** Booths that print kitchen tickets: a food stall for its own orders, the billing counter for every stall on a bill. */
const hasKot = (t: BoothType) => t === "fnb" || t === "billing";
const takesTaps = (t: BoothType) => t === "gate" || t === "activity";
/** A stall sells its own add-on on the tap unless told not to; a gate refuses unless told to sell. */
const defaultBuyWhenShort = (t: BoothType) => t === "activity";
const blank = (type: BoothType, itemKey: string | null): Editing => ({ name: "", type, itemKey, allowCustomAmount: type === "fnb", active: true, gst: "", gstInclusive: true, vendor: NO_VENDOR, kotMode: "off", kotCopies: 1, receiptMode: "off", creditsPerTap: 1, buyWhenShort: defaultBuyWhenShort(type) });
const editingOf = (b: BoothRow): Editing => ({
  id: b.id, name: b.name, type: b.type, itemKey: b.itemKey, allowCustomAmount: b.allowCustomAmount, active: b.active, gst: b.gstRate > 0 ? String(b.gstRate) : "", gstInclusive: b.gstInclusive,
  vendor: { businessName: b.vendor?.businessName ?? "", gstin: b.vendor?.gstin ?? "", fssai: b.vendor?.fssai ?? "", contactName: b.vendor?.contactName ?? "", phone: b.vendor?.phone ?? "" },
  kotMode: b.kotMode, kotCopies: b.kotCopies, receiptMode: b.receiptMode, creditsPerTap: b.creditsPerTap, buyWhenShort: b.buyWhenShort,
});

/** Booths by type, with a menu editor for food stalls, an add-on picker and tap settings for event stalls, and receipts for counters. Changes save straight away. */
export function Booths({ setup, onSetup }: Props) {
  const id = setup.listing.id;
  const cardEntry = entryOnCard(setup.config.entryMode ?? "qr");
  const addons = setup.items.filter((i) => i.kind === "addon");
  const [editing, setEditing] = useState<Editing | null>(null);
  const [busy, setBusy] = useState(false);

  /** Run one change; staff devices follow within seconds, so there is nothing else to save. */
  const run = async (fn: () => Promise<FestivalSetup>, done?: string) => {
    setBusy(true);
    try {
      onSetup(await fn());
      if (done) toast.success(done);
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveBooth = async () => {
    if (!editing) return;
    if (!editing.name.trim()) return toast.error("Give the booth a name, like “Main Gate”");
    if (editing.type === "activity" && !editing.itemKey) return toast.error("Choose which add-on this booth takes");
    const gstRate = editing.type === "fnb" ? Number(editing.gst || 0) : 0;
    if (!Number.isFinite(gstRate) || gstRate > GST_RATE_MAX) return toast.error(`GST can be 0 to ${GST_RATE_MAX}%`);
    const vendor = editing.type === "fnb" ? tidyVendor(editing.vendor) : null;
    const wrong = (vendor?.gstin && gstinProblem(vendor.gstin)) || (vendor?.fssai && fssaiProblem(vendor.fssai)) || (vendor?.phone && vendorPhoneProblem(vendor.phone));
    if (wrong) return toast.error(wrong);
    const body = {
      vendor, name: editing.name.trim(), type: editing.type, itemKey: editing.type === "activity" ? editing.itemKey : null, allowCustomAmount: editing.type === "fnb" && editing.allowCustomAmount, active: editing.active, gstRate, gstInclusive: gstRate > 0 ? editing.gstInclusive : true, kotMode: hasKot(editing.type) ? editing.kotMode : "off", kotCopies: editing.kotCopies,
      ...(hasReceipt(editing.type) ? { receiptMode: editing.receiptMode } : {}),
      ...(takesTaps(editing.type) ? { creditsPerTap: editing.creditsPerTap ?? 1, buyWhenShort: editing.buyWhenShort } : {}),
    };
    if (await run(() => (editing.id ? festivalApi.updateBooth(id, editing.id, body) : festivalApi.addBooth(id, body)), editing.id ? "Booth updated" : "Booth added")) setEditing(null);
  };
  const deleteBooth = async () => {
    if (!editing?.id) return;
    if (await run(() => festivalApi.removeBooth(id, editing.id!), "Booth deleted")) setEditing(null);
  };

  return (
    <div className="flex flex-col gap-4">
      <Note>
        A booth is a place where staff work: a gate, a counter, a food stall. Each staff member sees only the booths you give them. Changes here reach staff devices within a few seconds.
      </Note>

      {BOOTH_TYPES.map((t) => {
        const booths = setup.booths.filter((b) => b.type === t.type);
        return (
          <section key={t.type} className="rounded-[20px] border border-line bg-surface">
            <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-3.5 md:px-5">
              <div className="min-w-0 flex-1 basis-60">
                <h2 className="text-lg font-semibold">{t.plural}</h2>
                <p className="text-sm text-muted">{t.about}</p>
              </div>
              <Button size="sm" variant="secondary" onClick={() => setEditing(blank(t.type, addons.length === 1 ? addons[0].itemKey : null))}>
                <Plus className="size-4" /> Add
              </Button>
            </div>
            {booths.length > 0 && (
              <ul className="divide-y divide-line border-t border-line">
                {booths.map((b) => (
                  <li key={b.id} className="px-4 py-3.5 md:px-5">
                    <div className="flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <p className={cn("truncate font-semibold", !b.active && "text-muted")}>{b.name}</p>
                        <p className="truncate text-sm text-muted">{boothSummary(b, addons, cardEntry, setup.config.wallet.enabled)}</p>
                      </div>
                      {!b.active && <span className="rounded-full bg-field px-2.5 py-1 text-xs font-medium text-muted">Off</span>}
                      <Switch on={b.active} set={(active) => run(() => festivalApi.updateBooth(id, b.id, { active }), active ? `${b.name} is on` : `${b.name} is off: staff no longer see it`)} label={`${b.name} is open`} disabled={busy} />
                      <button type="button" onClick={() => setEditing(editingOf(b))} className="grid size-10 place-items-center rounded-lg hover:bg-field" aria-label={`Edit ${b.name}`}>
                        <Pencil className="size-4" />
                      </button>
                    </div>
                    {b.type === "fnb" && <Menu booth={b} listingId={id} run={run} busy={busy} />}
                    {b.type === "activity" && (
                      <label className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-semibold">Takes {b.creditsPerTap === 1 ? "one credit" : `${b.creditsPerTap} credits`} of</span>
                        <Select value={b.itemKey ?? ""} disabled={busy} onChange={(val) => val && run(() => festivalApi.updateBooth(id, b.id, { itemKey: val }), "Booth updated")} className={selectCls}>
                          {!addons.some((a) => a.itemKey === b.itemKey) && <option value="">{b.itemKey ? `${b.itemKey} (not in the price list)` : "Choose an add-on"}</option>}
                          {addons.map((a) => (
                            <option key={a.itemKey} value={a.itemKey}>{a.name}</option>
                          ))}
                        </Select>
                      </label>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}

      <Sheet
        open={!!editing}
        onOpenChange={(o) => !o && setEditing(null)}
        title={editing?.id ? "Edit booth" : "Add a booth"}
        description={editing ? BOOTH_TYPES.find((t) => t.type === editing.type)?.about : undefined}
        footer={
          <div className="flex items-center gap-2">
            {editing?.id && (
              <Button variant="danger" onClick={deleteBooth} disabled={busy} className="mr-auto">
                <Trash2 className="size-4" /> Delete
              </Button>
            )}
            <Button variant="secondary" onClick={() => setEditing(null)} className={editing?.id ? undefined : "ml-auto"}>
              Cancel
            </Button>
            <Button onClick={saveBooth} loading={busy}>
              {editing?.id ? "Save" : "Add booth"}
            </Button>
          </div>
        }
      >
        {editing && (
          <div className="flex flex-col gap-4 pt-1">
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold">Name</span>
              <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value.slice(0, 60) })} placeholder={PLACEHOLDER[editing.type]} autoFocus className="h-11 rounded-xl border border-line-strong px-3.5 outline-none focus:border-brand" />
              <span className="text-xs text-muted">Staff pick their booth by this name.</span>
            </label>
            {!editing.id && (
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-semibold">What happens here</span>
                <div className="flex flex-col gap-2" role="radiogroup" aria-label="Booth type">
                  {BOOTH_TYPES.map((t) => (
                    <button key={t.type} type="button" role="radio" aria-checked={editing.type === t.type} onClick={() => setEditing({ ...editing, type: t.type, buyWhenShort: defaultBuyWhenShort(t.type) })} className={cn("flex flex-col items-start rounded-xl border px-3 py-2.5 text-left", editing.type === t.type ? "border-brand bg-tint" : "border-line-strong bg-surface")}>
                      <span className="text-sm font-semibold">{t.label}</span>
                      <span className="text-xs text-muted">{t.about}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {editing.type === "activity" &&
              (addons.length === 0 ? (
                <Note tone="warn">This event has no saved add-ons yet. Add one under Days &amp; prices and save, then come back.</Note>
              ) : (
                <label className="flex flex-col gap-1.5">
                  <span className="text-sm font-semibold">Which add-on does it take?</span>
                  <Select value={editing.itemKey ?? ""} onChange={(val) => setEditing({ ...editing, itemKey: val || null })} className={cn(selectCls, "h-11")}>
                    <option value="">Choose an add-on</option>
                    {addons.map((a) => (
                      <option key={a.itemKey} value={a.itemKey}>{a.name}</option>
                    ))}
                  </Select>
                  <span className="text-xs text-muted">Each tap or scan here uses the guest&apos;s credits for it.</span>
                </label>
              ))}
            {editing.type === "gate" && (
              <Note>
                {cardEntry ? "Entry is on the tap card at this event, so a tap here takes the day's entry credit." : "When entry is on the tap card (Entry & tap cards tab), a tap here takes the day's entry credit."} There is no item to choose: the gate always takes entry for today.
              </Note>
            )}
            {takesTaps(editing.type) && (setup.config.wallet.enabled || editing.type === "activity") && (
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-semibold">{!setup.config.wallet.enabled ? "Units per scan" : editing.type === "gate" ? "Entry credits per tap" : "Credits per tap"}</span>
                <label className="flex items-center gap-2">
                  <NumInput value={editing.creditsPerTap} onChange={(v) => setEditing({ ...editing, creditsPerTap: v === null ? null : Math.max(1, v) })} label="Credits per tap" max={20} className="h-11 w-20" />
                  <span className="text-sm text-muted">{editing.type === "gate" ? "people per tap, 1 to 20" : "1 to 20"}</span>
                </label>
                <span className="text-xs text-muted">{setup.config.wallet.enabled ? "The default for each tap. Staff can change it before tapping, for example for a family on one card." : "Tap cards are off at this event, so the stall scans the ticket QR. This is how many it offers to use each time; staff can change it."}</span>
                {setup.config.wallet.enabled && <Toggle
                  label="Sell a missing credit on the tap, from the card's money"
                  sub={editing.buyWhenShort ? "When the card is short, the missing credits are bought with the card's balance at the counter price, on the same tap." : "Off: when the card is short, the machine shows an error and the guest goes to the box office."}
                  on={editing.buyWhenShort}
                  set={(buyWhenShort) => setEditing({ ...editing, buyWhenShort })}
                />}
              </div>
            )}
            {hasReceipt(editing.type) && (
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-semibold">Receipt</span>
                <div className="flex flex-col gap-2" role="radiogroup" aria-label="Receipt">
                  {RECEIPT_CHOICES(editing.type).map((o) => (
                    <button key={o.mode} type="button" role="radio" aria-checked={editing.receiptMode === o.mode} onClick={() => setEditing({ ...editing, receiptMode: o.mode })} className={cn("flex flex-col items-start rounded-xl border px-3 py-2.5 text-left", editing.receiptMode === o.mode ? "border-brand bg-tint" : "border-line-strong bg-surface")}>
                      <span className="text-sm font-semibold">{o.label}</span>
                      <span className="text-xs text-muted">{o.sub}</span>
                    </button>
                  ))}
                </div>
                <span className="text-xs text-muted">Receipts print from the staff device to its default printer; a 58 or 80 mm thermal printer works best.</span>
              </div>
            )}
            {editing.type === "fnb" && (
              <Toggle label="Allow typing a custom amount" sub="Staff can charge any amount instead of picking menu items" on={editing.allowCustomAmount} set={(allowCustomAmount) => setEditing({ ...editing, allowCustomAmount })} />
            )}
            {editing.type === "fnb" && (
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-semibold">GST on what this stall sells</span>
                <label className="flex items-center gap-2">
                  <input value={editing.gst} onChange={(e) => setEditing({ ...editing, gst: rateText(e.target.value) })} inputMode="decimal" placeholder="0" aria-label="GST rate in percent" className="h-11 w-24 rounded-xl border border-line-strong px-3.5 text-right tabular-nums outline-none focus:border-brand" />
                  <span className="text-sm text-muted">% · leave at 0 for no GST</span>
                </label>
                {Number(editing.gst) > 0 && (
                  <div className="flex flex-col gap-2" role="radiogroup" aria-label="How GST is charged">
                    {[
                      { inclusive: true, label: "Menu prices include GST", sub: "Guests pay the menu price. Reports show the GST inside it." },
                      { inclusive: false, label: "Add GST on top", sub: "GST is added to the bill when the card is charged." },
                    ].map((o) => (
                      <button key={String(o.inclusive)} type="button" role="radio" aria-checked={editing.gstInclusive === o.inclusive} onClick={() => setEditing({ ...editing, gstInclusive: o.inclusive })} className={cn("flex flex-col items-start rounded-xl border px-3 py-2.5 text-left", editing.gstInclusive === o.inclusive ? "border-brand bg-tint" : "border-line-strong bg-surface")}>
                        <span className="text-sm font-semibold">{o.label}</span>
                        <span className="text-xs text-muted">{o.sub}</span>
                      </button>
                    ))}
                  </div>
                )}
                <span className="text-xs text-muted">Applies to charges from now on. Earlier charges keep the GST they were taken with.</span>
              </div>
            )}
            {hasKot(editing.type) && (
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-semibold">Kitchen order tickets (KOT)</span>
                <div className="flex flex-col gap-2" role="radiogroup" aria-label="Kitchen order tickets">
                  {KOT_CHOICES.map((o) => (
                    <button key={o.mode} type="button" role="radio" aria-checked={editing.kotMode === o.mode} onClick={() => setEditing({ ...editing, kotMode: o.mode })} className={cn("flex flex-col items-start rounded-xl border px-3 py-2.5 text-left", editing.kotMode === o.mode ? "border-brand bg-tint" : "border-line-strong bg-surface")}>
                      <span className="text-sm font-semibold">{o.label}</span>
                      <span className="text-xs text-muted">{o.sub}</span>
                    </button>
                  ))}
                </div>
                {editing.type === "billing" && <span className="text-xs text-muted">A bill with items from several stalls prints one ticket per stall, each with that stall&apos;s own order number. Copies per ticket are set on each food stall.</span>}
                {editing.kotMode !== "off" && editing.type === "fnb" && (
                  <label className="mt-1 flex items-center gap-2">
                    <span className="text-sm">Copies per order</span>
                    <Select value={editing.kotCopies} onChange={(val) => setEditing({ ...editing, kotCopies: Number(val) })} className={cn(selectCls, "h-11 w-20")} aria-label="Copies per order">
                      {[1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}
                    </Select>
                    <span className="text-xs text-muted">e.g. 2 = kitchen + customer</span>
                  </label>
                )}
                <span className="text-xs text-muted">Every order gets a number (#1, #2, …) that runs for the whole festival. Tickets print from the staff device to its default printer; a 58 or 80 mm thermal printer works best.</span>
              </div>
            )}
            {editing.type === "fnb" && <VendorFields value={editing.vendor} set={(vendor) => setEditing({ ...editing, vendor })} />}
            {editing.id && <p className="text-xs text-muted">A booth that has taken payments or scans can&apos;t be deleted, so its records stay intact. Switch it off instead.</p>}
          </div>
        )}
      </Sheet>
    </div>
  );
}

/** Who runs the stall. Everything is optional; a GSTIN is checked for typos as it is typed. */
function VendorFields({ value, set }: { value: VendorText; set: (v: VendorText) => void }) {
  const gstin = cleanGstin(value.gstin);
  const gstinWrong = gstin.length >= 15 ? gstinProblem(gstin) : null;
  const field = (key: keyof VendorText, label: string, props: React.InputHTMLAttributes<HTMLInputElement>, hint?: React.ReactNode) => (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <input value={value[key]} onChange={(e) => set({ ...value, [key]: e.target.value })} className={inputCls} {...props} />
      {hint}
    </label>
  );
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="text-sm font-semibold">Vendor details (optional)</legend>
      <p className="-mt-1 text-xs text-muted">The business that runs this stall. The name and GSTIN appear in your reports; the contact person and phone are only for you.</p>
      {field("businessName", "Business name", { placeholder: "As on the GST certificate", maxLength: VENDOR_NAME_MAX })}
      {field(
        "gstin",
        "GSTIN",
        { placeholder: "e.g. 27AAPFU0939F1ZV", maxLength: 20, autoCapitalize: "characters", spellCheck: false, "aria-invalid": !!gstinWrong, className: cn(inputCls, "font-mono uppercase tracking-wide placeholder:normal-case", gstinWrong && "border-danger") },
        gstinWrong ? <span className="text-xs font-medium text-danger">{gstinWrong}</span> : gstin.length === 15 ? <span className="text-xs text-muted">Looks right. We check the format, not whether it is registered.</span> : null,
      )}
      {field("fssai", "FSSAI licence number", { placeholder: "14 digits", inputMode: "numeric", maxLength: 17, onChange: (e) => set({ ...value, fssai: e.target.value.replace(/[^0-9 ]/g, "") }) })}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {field("contactName", "Contact person", { maxLength: 80 })}
        {field("phone", "Contact phone", { placeholder: "10-digit mobile", inputMode: "numeric", maxLength: 10, onChange: (e) => set({ ...value, phone: e.target.value.replace(/\D/g, "").slice(0, 10) }) })}
      </div>
    </fieldset>
  );
}

const KOT_CHOICES: { mode: KotMode; label: string; sub: string }[] = [
  { mode: "off", label: "Don't print", sub: "Staff still see the order number on screen." },
  { mode: "manual", label: "Print button", sub: "After each order staff press Print to get the ticket." },
  { mode: "auto", label: "Print every order", sub: "The ticket prints as soon as the order is paid." },
];

/** A receipt for each top-up (recharge counter) or sale (box office). */
const RECEIPT_CHOICES = (type: BoothType): { mode: KotMode; label: string; sub: string }[] => {
  const each = type === "topup" ? "top-up" : type === "billing" ? "bill" : "sale";
  if (type === "billing")
    return [
      { mode: "off", label: "No customer bill", sub: "Only kitchen tickets print." },
      { mode: "manual", label: "Customer bill with the tickets", sub: "The guest's bill prints first, then a kitchen ticket per stall." },
      { mode: "auto", label: "Customer bill with every order", sub: "Same, and it prints by itself when kitchen tickets are set to print every order." },
    ];
  return [
    { mode: "off", label: "Don't print", sub: "Guests see the new balance on screen." },
    { mode: "manual", label: "Print button", sub: `After each ${each} staff press Print to get the receipt.` },
    { mode: "auto", label: `Print every ${each}`, sub: `The receipt prints as soon as the ${each} goes through.` },
  ];
};

const PLACEHOLDER: Record<BoothType, string> = { gate: "e.g. Main Gate", desk: "e.g. Box Office", topup: "e.g. Recharge Counter 1", fnb: "e.g. Chai Stall", activity: "e.g. Movie Hall", billing: "e.g. Food Billing Counter" };

const RECEIPT_SHORT: Record<KotMode, string> = { off: "no receipts", manual: "receipt on request", auto: "prints a receipt each time" };
const tapSummary = (b: BoothRow) => `${b.creditsPerTap} per tap · ${b.buyWhenShort ? "sells a missing credit from the card" : "short card: send to the box office"}`;

function boothSummary(b: BoothRow, addons: FestivalSetup["items"], cardEntry: boolean, cards: boolean) {
  if (b.type === "fnb") {
    const on = b.items.filter((i) => i.active).length;
    return `${on} menu ${on === 1 ? "item" : "items"}${b.allowCustomAmount ? " · custom amounts allowed" : ""} · ${gstSummary(b)}${b.kotMode !== "off" ? ` · KOT ${b.kotMode === "auto" ? "auto" : "on"}${b.kotCopies > 1 ? ` ×${b.kotCopies}` : ""}` : ""}${vendorLine(b.vendor) ? ` · ${vendorLine(b.vendor)}` : ""}`;
  }
  if (b.type === "activity") return `${addons.find((a) => a.itemKey === b.itemKey)?.name ?? "No add-on chosen"} · ${cards ? tapSummary(b) : "scans the ticket QR"}`;
  if (b.type === "gate") return cardEntry ? `Takes today's entry credit · ${tapSummary(b)}` : "Scans ticket QR codes";
  if (b.type === "billing") return `Bills every food stall · ${b.kotMode === "off" ? "no kitchen tickets" : b.kotMode === "auto" ? "kitchen tickets print by themselves" : "kitchen tickets on request"}${b.receiptMode !== "off" ? " · customer bill" : ""}`;
  if (hasReceipt(b.type)) return `${BOOTH_TYPES.find((t) => t.type === b.type)!.label} · ${RECEIPT_SHORT[b.receiptMode]}`;
  return BOOTH_TYPES.find((t) => t.type === b.type)!.label;
}

function Menu({ booth, listingId, run, busy }: { booth: BoothRow; listingId: string; run: (fn: () => Promise<FestivalSetup>, done?: string) => Promise<boolean>; busy: boolean }) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState<number | null>(null);
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return toast.error("Type the item's name");
    if (price === null) return toast.error("Type the item's price");
    if (await run(() => festivalApi.addItem(listingId, booth.id, { name: name.trim(), price, active: true }))) {
      setName("");
      setPrice(null);
    }
  };
  return (
    <div className="mt-3 rounded-xl border border-line">
      <div className="flex items-center justify-between gap-3 border-b border-line px-3 py-1">
        <p className="text-sm font-semibold">Menu</p>
        <label className="flex items-center gap-1 text-[13px] text-muted">
          Custom amounts
          <Switch on={booth.allowCustomAmount} set={(allowCustomAmount) => run(() => festivalApi.updateBooth(listingId, booth.id, { allowCustomAmount }))} label={`${booth.name}: allow typing a custom amount`} disabled={busy} />
        </label>
      </div>
      {booth.items.length === 0 && <p className="px-3 py-3 text-sm text-muted">Nothing on the menu yet. Add the first item below.</p>}
      <ul className="divide-y divide-line">
        {booth.items.map((item) => (
          <MenuRow key={item.id} item={item} busy={busy} onPatch={(patch, done) => run(() => festivalApi.updateItem(listingId, booth.id, item.id, patch), done)} onRemove={() => run(() => festivalApi.removeItem(listingId, booth.id, item.id), `${item.name} removed`)} />
        ))}
      </ul>
      <form onSubmit={add} className="flex items-center gap-2 border-t border-line p-2">
        <input value={name} onChange={(e) => setName(e.target.value.slice(0, 60))} placeholder="New item" aria-label={`New menu item for ${booth.name}`} className="h-10 min-w-0 flex-1 rounded-lg border border-line-strong px-2.5 text-[15px] outline-none focus:border-brand" />
        <NumInput value={price} onChange={setPrice} label="Price" prefix="₹" placeholder="Price" max={100_000} className="w-24 shrink-0" />
        <Button type="submit" size="sm" variant="soft" className="h-10" disabled={busy}>
          <Plus className="size-4" /> Add
        </Button>
      </form>
    </div>
  );
}

/** One menu line. Name and price save when you leave the field. */
function MenuRow({ item, busy, onPatch, onRemove }: { item: BoothItem; busy: boolean; onPatch: (patch: { name?: string; price?: number; active?: boolean }, done?: string) => Promise<boolean>; onRemove: () => void }) {
  const [name, setName] = useState(item.name);
  const [price, setPrice] = useState<number | null>(item.price);
  const commit = async () => {
    const patch: { name?: string; price?: number } = {};
    if (name.trim() && name.trim() !== item.name) patch.name = name.trim();
    if (price !== null && price !== item.price) patch.price = price;
    if (!name.trim()) setName(item.name);
    if (price === null) setPrice(item.price);
    if (Object.keys(patch).length === 0) return;
    const ok = await onPatch(patch, patch.price !== undefined ? `${patch.name ?? item.name} is now ₹${patch.price}` : "Renamed");
    if (!ok) {
      setName(item.name);
      setPrice(item.price);
    }
  };
  return (
    <li className="flex items-center gap-2 px-2 py-1.5">
      <input value={name} onChange={(e) => setName(e.target.value.slice(0, 60))} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} aria-label="Item name" className={cn("h-10 min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 text-[15px] outline-none hover:border-line-strong focus:border-brand", !item.active && "text-muted line-through")} />
      <span onBlur={commit} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLElement).blur()} className="w-24 shrink-0">
        <NumInput value={price} onChange={setPrice} label={`${item.name} price`} prefix="₹" max={100_000} />
      </span>
      <Switch on={item.active} set={(active) => onPatch({ active }, active ? `${item.name} is back on the menu` : `${item.name} is off the menu`)} label={`${item.name} is on the menu`} disabled={busy} />
      <button type="button" onClick={onRemove} disabled={busy} className="grid size-10 shrink-0 place-items-center rounded-lg text-muted hover:bg-danger-tint hover:text-danger" aria-label={`Remove ${item.name}`}>
        <Trash2 className="size-4" />
      </button>
    </li>
  );
}
