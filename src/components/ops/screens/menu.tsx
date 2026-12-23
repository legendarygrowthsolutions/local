"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ListPlus, Pencil, Plus, Trash2 } from "lucide-react";
import type { BoothItem } from "@/contracts/festival";
import { Button } from "@/components/ui/button";
import { gstSummary } from "@/lib/festival/gst";
import { vendorLine } from "@/lib/festival/vendor";
import { parseMenuLines } from "@/lib/festival/menu-bulk";
import { describeOpsError, opsFetch } from "@/lib/ops/api";
import { useOps } from "@/lib/ops/context";
import { cn } from "@/lib/utils";
import { Card, ErrorNote, Field, fieldCls, KeyButton, rupees, SectionTitle } from "../ui";

type Draft = { id?: string; name: string; price: string };
const digits = (v: string) => v.replace(/[^0-9]/g, "").replace(/^0+(?=\d)/, "").slice(0, 6);

/**
 * A food stall's menu. The stall's staff only switch items off when they run out and back on. Adding, renaming, pricing
 * and removing are the organiser's (an event manager signed in here, or the host console); the server refuses them too.
 */
export function MenuScreen() {
  const { booth, path, refresh, listingId, state } = useOps();
  const edits = state.me.isManager;
  const qc = useQueryClient();
  const key = ["ops", "menu", listingId, booth?.id ?? ""];
  const menu = useQuery({ queryKey: key, enabled: !!booth, queryFn: () => opsFetch<BoothItem[]>(path("booths", booth!.id, "items")), refetchOnMount: "always", staleTime: 0 });
  const [draft, setDraft] = useState<Draft | null>(null);
  /** "Add many": the text being typed, one item per line. Null when the box is closed. */
  const [bulk, setBulk] = useState<string | null>(null);
  const [removing, setRemoving] = useState<BoothItem | null>(null);
  const [busy, setBusy] = useState(false);

  if (!booth) return <ErrorNote error={new Error("Pick a food & drinks booth at the top to see its menu.")} />;

  /** Every change answers with the whole menu; prices on every device follow within seconds. */
  const send = async (url: string, init: { method?: string; body?: unknown }, done: string) => {
    setBusy(true);
    try {
      qc.setQueryData(key, await opsFetch<BoothItem[]>(url, init));
      refresh();
      toast.success(done);
      return true;
    } catch (e) {
      toast.error(describeOpsError(e, "menu"));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!draft) return;
    const name = draft.name.trim();
    if (!name) return toast.error("Give the item a name");
    if (draft.price === "") return toast.error("Enter a price");
    const body = { name, price: Number(draft.price) };
    const ok = draft.id ? await send(path("booths", booth.id, "items", draft.id), { method: "PATCH", body }, "Saved") : await send(path("booths", booth.id, "items"), { body }, `${name} added`);
    if (ok) setDraft(null);
  };

  const items = [...(menu.data ?? [])].sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
  const parsed = bulk === null ? null : parseMenuLines(bulk, items.map((i) => i.name));

  const saveBulk = async () => {
    if (!parsed?.items.length) return toast.error("Type at least one item with a price");
    const n = parsed.items.length;
    if (await send(path("booths", booth.id, "items", "bulk"), { body: { items: parsed.items } }, `${n} item${n === 1 ? "" : "s"} added`)) setBulk(null);
  };

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-medium leading-tight">{booth.name} menu</h1>
          <p className="text-base text-muted">{edits ? "" : "Switch an item off when it runs out, and back on when you have it again. The organiser sets the items and prices. "}Changes show on every device at this booth within a few seconds.{booth.allowCustomAmount ? " You can also type any amount on the Charge screen." : ""}</p>
          {booth.gstRate > 0 && <p className="text-base font-semibold text-ink-2">{gstSummary(booth)}. The organiser sets this.</p>}
          {vendorLine(booth.vendor) && <p className="text-base text-muted">Sold by {vendorLine(booth.vendor)}</p>}
        </div>
        {edits && !draft && bulk === null && (
          <div className="flex shrink-0 gap-2">
            <KeyButton size="lg" variant="secondary" shortcut="m" onClick={() => setBulk("")}>
              <ListPlus className="size-5" /> Add many
            </KeyButton>
            <KeyButton size="lg" shortcut="a" onClick={() => setDraft({ name: "", price: "" })}>
              <Plus className="size-5" /> Add item
            </KeyButton>
          </div>
        )}
      </div>

      {draft && (
        <Card className="flex flex-col gap-3">
          <SectionTitle>{draft.id ? "Edit item" : "New item"}</SectionTitle>
          <div className="grid gap-3 sm:grid-cols-[1fr_160px]">
            <Field label="Name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value.slice(0, 60) })} placeholder="e.g. Masala Dosa" autoFocus autoComplete="off" />
            <Field label="Price (₹)" value={draft.price} onChange={(e) => setDraft({ ...draft, price: digits(e.target.value) })} inputMode="numeric" placeholder="0" autoComplete="off" onKeyDown={(e) => e.key === "Enter" && void save()} />
          </div>
          <div className="flex gap-2">
            <KeyButton size="lg" variant="secondary" className="flex-1" shortcut="Escape" disabled={busy} onClick={() => setDraft(null)}>Cancel</KeyButton>
            <Button size="lg" className="flex-1" loading={busy} onClick={() => void save()}>{draft.id ? "Save" : "Add to menu"}</Button>
          </div>
        </Card>
      )}

      {parsed && bulk !== null && (
        <Card className="flex flex-col gap-3">
          <SectionTitle>Add many items</SectionTitle>
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-2">One item per line: name, then price</span>
            <textarea value={bulk} onChange={(e) => setBulk(e.target.value)} rows={8} autoFocus spellCheck={false} autoComplete="off" placeholder={"Pav Bhaji, 120\nCold Coffee, 80\nWater Bottle, 20"} className={cn(fieldCls, "h-auto min-h-48 resize-y py-3 leading-relaxed")} />
          </label>
          <p className="text-sm text-muted">You can paste two columns from a spreadsheet. Up to 100 items at a time.</p>
          {parsed.items.length > 0 && (
            <div>
              <p className="mb-1 text-sm font-semibold text-ink-2">Ready to add ({parsed.items.length})</p>
              <ul className="max-h-56 divide-y divide-line overflow-y-auto rounded-2xl border border-line">
                {parsed.items.map((i) => (
                  <li key={i.name} className="flex items-baseline justify-between gap-3 px-4 py-2 text-base">
                    <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">{i.name}</span>
                    <span className="shrink-0 tabular-nums text-muted">{rupees(i.price)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {parsed.problems.length > 0 && (
            <div role="status">
              <p className="mb-1 text-sm font-semibold text-danger">Won&apos;t be added ({parsed.problems.length})</p>
              <ul className="flex flex-col gap-1 text-sm">
                {parsed.problems.map((p) => (
                  <li key={p.line} className="[overflow-wrap:anywhere]">
                    <span className="font-semibold">Line {p.line}: {p.text}</span> <span className="text-muted">· {p.why}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex gap-2">
            <KeyButton size="lg" variant="secondary" className="flex-1" shortcut="Escape" disabled={busy} onClick={() => setBulk(null)}>Cancel</KeyButton>
            {/* Enter is a new line in the box; Ctrl/⌘+Enter adds. */}
            <KeyButton size="lg" className="flex-1" shortcut="Mod+Enter" shortcutLabel="Add the items" loading={busy} disabled={!parsed.items.length} onClick={() => void saveBulk()}>
              {parsed.items.length ? `Add ${parsed.items.length} item${parsed.items.length === 1 ? "" : "s"}` : "Add to menu"}
            </KeyButton>
          </div>
        </Card>
      )}

      {menu.isError ? (
        <ErrorNote error={menu.error} permission="menu" />
      ) : menu.isPending ? (
        <Card className="text-center text-base text-muted">Loading the menu…</Card>
      ) : items.length === 0 ? (
        <Card className="text-center text-base text-muted">Nothing on the menu yet. {edits ? "Add your first item above." : "Ask the event manager to add your items."}</Card>
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-line">
            {items.map((i) => (
              <li key={i.id} className={cn("flex items-center gap-2 px-4 py-3", !i.active && "bg-field/60")}>
                <div className="min-w-0 flex-1">
                  <p className={cn("text-lg font-semibold leading-tight [overflow-wrap:anywhere]", !i.active && "text-muted")}>{i.name}</p>
                  <p className="text-base tabular-nums text-muted">{rupees(i.price)}{!i.active && " · out of stock"}</p>
                </div>
                <button type="button" role="switch" aria-checked={i.active} aria-label={`${i.name}: in stock`} disabled={busy} onClick={() => void send(path("booths", booth.id, "items", i.id), { method: "PATCH", body: { active: !i.active } }, i.active ? `${i.name} marked out of stock` : `${i.name} is back in stock`)} className="grid size-12 shrink-0 place-items-center disabled:opacity-50">
                  <span className={cn("relative h-7 w-12 rounded-full transition-colors", i.active ? "bg-brand" : "bg-line-strong")}>
                    <span className={cn("absolute top-[2px] size-[24px] rounded-full bg-white transition-[left]", i.active ? "left-[22px]" : "left-[2px]")} />
                  </span>
                </button>
                {edits && <button type="button" aria-label={`Edit ${i.name}`} disabled={busy} onClick={() => setDraft({ id: i.id, name: i.name, price: String(i.price) })} className="grid size-12 shrink-0 place-items-center rounded-xl border border-line-strong bg-surface active:bg-field"><Pencil className="size-5" /></button>}
                {edits && <button type="button" aria-label={`Remove ${i.name}`} disabled={busy} onClick={() => setRemoving(i)} className="grid size-12 shrink-0 place-items-center rounded-xl border border-line-strong bg-surface text-danger active:bg-field"><Trash2 className="size-5" /></button>}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {removing && (
        <div role="alertdialog" aria-modal="true" aria-label={`Remove ${removing.name}`} className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4">
          <Card className="flex w-full max-w-sm flex-col gap-3">
            <p className="font-display text-xl font-medium">Remove {removing.name}?</p>
            <p className="text-base text-muted">It leaves the menu for good. Past sales keep their record. To hide it for now, switch it off instead.</p>
            <div className="flex gap-2">
              <Button size="lg" variant="secondary" className="flex-1" disabled={busy} onClick={() => setRemoving(null)}>Keep</Button>
              <Button size="lg" variant="danger" className="flex-1" loading={busy} onClick={async () => { if (await send(path("booths", booth.id, "items", removing.id), { method: "DELETE" }, `${removing.name} removed`)) setRemoving(null); }}>Remove</Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
