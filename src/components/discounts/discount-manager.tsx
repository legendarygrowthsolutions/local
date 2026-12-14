"use client";

import { Select } from "@/components/ui/select";
import Link from "next/link";
import { useMemo, useState } from "react";
import { BadgePercent, Plus, Trash2, Users, X } from "lucide-react";
import { splitPhones, type DiscountRuleRow, type DiscountsView } from "@/contracts";
import { useAdminAction } from "@/components/admin/use-admin-action";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { audienceLabel, DISCOUNT_NAME_MAX, ruleValueLabel, TAG_MAX, tagKey, tagLabel, type DiscountAudience, type DiscountKind, type DiscountTarget } from "@/lib/discounts/engine";
import { cn } from "@/lib/utils";

/**
 * Discount rules and member tags, for an organiser (`/api/host/discounts`) or the platform
 * (`/api/admin/discounts`). The page is server-rendered; every change goes through the API and the
 * route is refreshed.
 */
type Draft = { id?: string; name: string; active: boolean; target: DiscountTarget; listingId: string; boothIds: string[]; kind: DiscountKind; value: string; maxDiscount: string; audience: DiscountAudience; tag: string };

const input = "h-11 w-full rounded-xl border border-line-strong bg-surface px-3 text-[15px] outline-none focus:border-brand";
const label = "text-sm font-semibold";
const maskPhone = (p: string) => `${p.slice(0, 2)}•••••${p.slice(-3)}`;

function ruleBody(d: Draft) {
  return {
    name: d.name.trim(),
    active: d.active,
    target: d.target,
    listingId: d.listingId || null,
    boothIds: d.target === "stall" && d.boothIds.length ? d.boothIds : null,
    kind: d.kind,
    value: Number(d.value),
    maxDiscount: d.kind === "pct" && d.maxDiscount.trim() ? Number(d.maxDiscount) : null,
    audience: d.audience,
    tag: d.audience === "tag" ? d.tag.trim() : null,
  };
}
const toDraft = (r: DiscountRuleRow): Draft => ({
  id: r.id, name: r.name, active: r.active, target: r.target, listingId: r.listingId ?? "", boothIds: r.boothIds ?? [], kind: r.kind, value: String(r.value),
  maxDiscount: r.maxDiscount == null ? "" : String(r.maxDiscount), audience: r.audience, tag: r.tag ? tagLabel(r.tag) : "",
});

function where(r: DiscountRuleRow, platform: boolean) {
  if (platform) return "Tickets booked online, every listing";
  if (r.target === "tickets") return `Tickets, online and at the counter · ${r.listingTitle ?? (r.listingId ? "An event that was removed" : "all my events")}`;
  return `Card payments · ${r.boothNames.length ? r.boothNames.join(", ") : "every food stall"} · ${r.listingTitle ?? "An event that was removed"}`;
}

function Choice<T extends string>({ value, onChange, options, name }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; hint?: string }[]; name: string }) {
  return (
    <div role="radiogroup" aria-label={name} className="flex flex-col gap-2">
      {options.map((o) => (
        <label key={o.value} className={cn("flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5", value === o.value ? "border-brand bg-tint" : "border-line-strong bg-surface")}>
          <input type="radio" name={name} className="mt-1 accent-[var(--color-brand)]" checked={value === o.value} onChange={() => onChange(o.value)} />
          <span>
            <span className="block text-[15px] font-semibold">{o.label}</span>
            {o.hint && <span className="block text-xs text-muted">{o.hint}</span>}
          </span>
        </label>
      ))}
    </div>
  );
}

/**
 * `fixedListingId`: the event workspace's view. `view` then holds only that event's rules and the ones for
 * all events; new rules start on this event. Member tags are host-wide, so they stay on the main page.
 */
export function DiscountManager({ view, api, fixedListingId }: { view: DiscountsView; api: string; fixedListingId?: string }) {
  const platform = view.scope === "platform";
  const stallEvents = view.listings.filter((l) => l.booths.length > 0);
  const blank: Draft = { name: "", active: true, target: platform || !stallEvents.length ? "tickets" : "stall", listingId: fixedListingId ?? (platform ? "" : stallEvents[0]?.id ?? ""), boothIds: [], kind: "pct", value: "", maxDiscount: "", audience: "everyone", tag: "" };
  const [draft, setDraft] = useState<Draft | null>(null);
  const [member, setMember] = useState({ tag: "", phones: "", name: "" });
  const [filter, setFilter] = useState("");
  const [search, setSearch] = useState("");

  const save = useAdminAction<Draft>((d) => ({ url: d.id ? `${api}/rules/${d.id}` : `${api}/rules`, method: d.id ? "PUT" : "POST", body: ruleBody(d) }), { success: (d) => `${d.name.trim()} saved` });
  const toggle = useAdminAction<DiscountRuleRow>((r) => ({ url: `${api}/rules/${r.id}`, method: "PUT", body: ruleBody({ ...toDraft(r), active: !r.active }) }), { success: (r) => (r.active ? `${r.name} paused` : `${r.name} switched on`) });
  const remove = useAdminAction<DiscountRuleRow>((r) => ({ url: `${api}/rules/${r.id}`, method: "DELETE" }), { success: (r) => `${r.name} deleted` });
  const addTags = useAdminAction<typeof member>((m) => ({ url: `${api}/members`, body: { tag: m.tag, phones: m.phones, name: m.name.trim() || null } }), { success: (m) => `${tagLabel(tagKey(m.tag))} given` });
  const dropTag = useAdminAction<{ phone: string; tag: string }>((m) => ({ url: `${api}/members`, method: "DELETE", body: m }), { success: (m) => `${tagLabel(m.tag)} removed` });

  const typed = useMemo(() => splitPhones(member.phones), [member.phones]);
  const memberOk = tagKey(member.tag).length >= 2 && typed.good.length > 0 && typed.bad.length === 0;
  const shown = view.members.filter((m) => (!filter || m.tags.includes(filter)) && (!search.trim() || m.phone.includes(search.replace(/\D/g, "")) || (m.name ?? "").toLowerCase().includes(search.trim().toLowerCase())));

  const event = draft ? view.listings.find((l) => l.id === draft.listingId) : undefined;
  const value = Number(draft?.value);
  const problem = !draft
    ? null
    : draft.name.trim().length < 2
      ? "Give the rule a name"
      : !(value > 0)
        ? "Enter how much to take off"
        : draft.kind === "pct" && value > 100
          ? "A percentage can't be more than 100"
          : draft.kind === "pct" && draft.maxDiscount.trim() && !(Number(draft.maxDiscount) > 0)
            ? "The most it can take off must be more than zero"
            : draft.target === "stall" && !event
              ? "Pick the event"
              : draft.audience === "tag" && tagKey(draft.tag).length < 2
                ? "Pick the member tag"
                : null;
  const example = draft && !problem ? ruleValueLabel({ kind: draft.kind, value, maxDiscount: draft.kind === "pct" && draft.maxDiscount.trim() ? Number(draft.maxDiscount) : null }) : null;

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-xl font-medium">Rules</h2>
          <Button onClick={() => setDraft({ ...blank })}>
            <Plus className="size-4" /> New rule
          </Button>
        </div>
        {view.rules.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-[20px] border border-dashed border-line-strong bg-surface px-6 py-10 text-center">
            <BadgePercent className="size-8 text-brand" />
            <p className="font-semibold">No discount rules yet</p>
            <p className="max-w-md text-sm text-muted">
              {platform
                ? "A rule takes money off tickets booked online without a code: for everyone, for first-time customers, or for people you have tagged."
                : "A rule takes money off without a code: at your food stalls when a card is tapped, or on tickets booked online. For everyone, or only for people you have tagged, like Prime Member."}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="text-left text-xs text-muted">
                  {["Rule", "Discount", "Who gets it", "Where", ""].map((h, i) => (
                    <th key={i} className="border-b border-line px-4 py-2.5 font-semibold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {view.rules.map((r) => (
                  <tr key={r.id} className="border-b border-line align-top last:border-0">
                    <td className="px-4 py-3">
                      <span className="font-semibold [overflow-wrap:anywhere]">{r.name}</span>{" "}
                      <span className={cn("ml-1 rounded-full px-2 py-0.5 text-[11px] font-semibold", r.active ? "bg-free-tint text-free" : "bg-field text-muted")}>{r.active ? "On" : "Paused"}</span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">{ruleValueLabel(r)}</td>
                    <td className="px-4 py-3">
                      {audienceLabel(r)}
                      {r.members !== null && <span className={cn("block text-xs", r.members ? "text-muted" : "font-semibold text-warn")}>{r.members ? `${r.members} ${r.members === 1 ? "person has" : "people have"} this tag` : "Nobody has this tag yet"}</span>}
                    </td>
                    <td className="px-4 py-3 text-xs leading-5 text-muted">{where(r, platform)}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <Button size="sm" variant="secondary" onClick={() => setDraft(toDraft(r))}>Edit</Button>
                      <Button size="sm" variant={r.active ? "ghost" : "soft"} className="ml-1" loading={toggle.isPending && toggle.variables?.id === r.id} onClick={() => toggle.mutate(r)}>
                        {r.active ? "Pause" : "Switch on"}
                      </Button>
                      <button type="button" onClick={() => window.confirm(`Delete "${r.name}"? Past payments keep the discount they were given.`) && remove.mutate(r)} className="ml-1 inline-grid size-9 place-items-center rounded-lg align-middle text-muted hover:bg-danger-tint hover:text-danger" aria-label={`Delete ${r.name}`}>
                        <Trash2 className="size-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <ul className="flex list-disc flex-col gap-1 pl-5 text-xs text-subtle">
          <li>Discounts never add up. When more than one rule fits, the customer gets the one that takes the most off. On tickets, a coupon code and a rule don&apos;t combine either: the bigger of the two is used.</li>
          {platform ? (
            <li>These discounts come out of the platform&apos;s share, like coupons. Organisers are paid the full ticket value.</li>
          ) : (
            <>
              <li>Your discounts come out of your own earnings: the stall takes less, and your payout for a discounted ticket is the ticket value less the discount.</li>
              <li>At a stall the discount comes off before GST. A member discount needs the card to carry the person&apos;s phone number: cards issued without one pay the normal price.</li>
              <li>Ticket rules apply to online bookings and to tickets your staff sell at the counter. At the counter a member discount needs the buyer&apos;s mobile number.</li>
            </>
          )}
        </ul>
      </section>

      {fixedListingId ? (
        <p className="rounded-2xl border border-line bg-surface px-4 py-3 text-sm text-muted">
          Rules marked “all my events” apply here too. Member tags are shared by all your events: give and remove them on the main{" "}
          <Link href="/host/discounts" className="font-semibold text-ink underline underline-offset-2">Discounts</Link> page.
        </p>
      ) : (
      <section className="flex flex-col gap-3">
        <h2 className="font-display text-xl font-medium">Members</h2>
        <p className="-mt-2 text-sm text-muted">
          A tag marks a person by mobile number, for example Prime Member or Crew. Rules can then give that tag a discount{platform ? " on any listing" : " at your events"}. {platform ? "These are the platform's own tags; organisers keep their own." : "Tags you give are yours alone: other organisers can't see or use them."}
        </p>
        <form
          className="grid gap-3 rounded-2xl border border-line bg-surface p-4 md:grid-cols-[220px_1fr_auto] md:items-start"
          onSubmit={(e) => {
            e.preventDefault();
            if (memberOk) addTags.mutate(member, { onSuccess: () => setMember({ tag: member.tag, phones: "", name: "" }) });
          }}
        >
          <label className="flex flex-col gap-1.5">
            <span className={label}>Tag</span>
            <input className={input} list="discount-tags" value={member.tag} maxLength={TAG_MAX} onChange={(e) => setMember({ ...member, tag: e.target.value })} placeholder="e.g. Prime Member" autoComplete="off" />
            <datalist id="discount-tags">{view.tags.map((t) => <option key={t} value={tagLabel(t)} />)}</datalist>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className={label}>Mobile numbers</span>
            <textarea className={cn(input, "h-auto min-h-11 py-2.5")} rows={typed.good.length > 3 ? 4 : 1} value={member.phones} onChange={(e) => setMember({ ...member, phones: e.target.value })} placeholder="One number, or paste a list (one per line or separated by commas)" inputMode="tel" />
            <span className={cn("text-xs", typed.bad.length ? "font-semibold text-danger" : "text-muted")}>
              {typed.bad.length ? `Not a mobile number: ${typed.bad.slice(0, 3).join(", ")}${typed.bad.length > 3 ? ` and ${typed.bad.length - 3} more` : ""}` : typed.good.length > 1 ? `${typed.good.length} numbers` : "10-digit Indian mobile numbers"}
            </span>
            {typed.good.length === 1 && !typed.bad.length && (
              <input className={input} value={member.name} maxLength={80} onChange={(e) => setMember({ ...member, name: e.target.value })} placeholder="Name (optional)" aria-label="Name (optional)" autoComplete="off" />
            )}
          </label>
          <Button type="submit" className="md:mt-[28px]" loading={addTags.isPending} disabled={!memberOk}>
            Give tag
          </Button>
        </form>

        {view.members.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-[20px] border border-dashed border-line-strong bg-surface px-6 py-10 text-center">
            <Users className="size-8 text-brand" />
            <p className="font-semibold">Nobody is tagged yet</p>
            <p className="max-w-md text-sm text-muted">Add mobile numbers above. The person doesn&apos;t need an account yet: the tag is waiting when they book or get a card with that number.</p>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <input className={cn(input, "max-w-xs")} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search number or name" aria-label="Search members" />
              <Select className={cn(input, "w-auto")} value={filter} onChange={(val) => setFilter(val)} aria-label="Show tag">
                <option value="">All tags ({view.members.length})</option>
                {view.tags.filter((t) => view.members.some((m) => m.tags.includes(t))).map((t) => (
                  <option key={t} value={t}>{tagLabel(t)} ({view.members.filter((m) => m.tags.includes(t)).length})</option>
                ))}
              </Select>
            </div>
            <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
              <table className="w-full min-w-[520px] text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted">
                    {["Mobile number", "Name", "Tags"].map((h) => <th key={h} className="border-b border-line px-4 py-2.5 font-semibold">{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {shown.slice(0, 200).map((m) => (
                    <tr key={m.phone} className="border-b border-line last:border-0">
                      <td className="px-4 py-2.5 font-mono tabular-nums" title={m.phone}>{search.trim() ? m.phone : maskPhone(m.phone)}</td>
                      <td className="px-4 py-2.5">{m.name ?? <span className="text-subtle">-</span>}</td>
                      <td className="px-4 py-2.5">
                        <span className="flex flex-wrap gap-1.5">
                          {m.tags.map((t) => (
                            <span key={t} className="inline-flex items-center gap-1 rounded-full bg-tint py-0.5 pl-2.5 pr-1 text-xs font-semibold text-brand-ink">
                              {tagLabel(t)}
                              <button type="button" onClick={() => dropTag.mutate({ phone: m.phone, tag: t })} className="grid size-5 place-items-center rounded-full hover:bg-surface/70" aria-label={`Remove ${tagLabel(t)} from ${m.name ?? maskPhone(m.phone)}`}>
                                <X className="size-3" />
                              </button>
                            </span>
                          ))}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {shown.length === 0 && (
                    <tr><td colSpan={3} className="px-4 py-6 text-center text-muted">No one matches.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            {shown.length > 200 && <p className="text-xs text-subtle">Showing the first 200 of {shown.length}. Search to find someone.</p>}
          </>
        )}
      </section>
      )}

      <Sheet
        open={!!draft}
        onOpenChange={(o) => !o && setDraft(null)}
        title={draft?.id ? "Edit rule" : "New rule"}
        description="Applied automatically. No code to enter."
        footer={
          draft && (
            <div className="flex flex-col gap-2">
              {problem ? <p className="text-sm text-muted">{problem}</p> : <p className="text-sm font-semibold">{example}</p>}
              <Button size="lg" block loading={save.isPending} disabled={!!problem} onClick={() => save.mutate(draft, { onSuccess: () => setDraft(null) })}>
                Save rule
              </Button>
            </div>
          )
        }
      >
        {draft && (
          <div className="flex flex-col gap-5 pb-2">
            <label className="flex flex-col gap-1.5">
              <span className={label}>Name</span>
              <input className={input} value={draft.name} maxLength={DISCOUNT_NAME_MAX} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. Prime member discount" autoComplete="off" />
              <span className="text-xs text-muted">Customers and staff see this name next to the amount taken off.</span>
            </label>

            {!platform && (
              <div className="flex flex-col gap-1.5">
                <span className={label}>What it applies to</span>
                <Choice
                  name="Applies to"
                  value={draft.target}
                  onChange={(target) => setDraft({ ...draft, target, boothIds: [], listingId: target === "stall" ? stallEvents.find((l) => l.id === draft.listingId)?.id ?? stallEvents[0]?.id ?? "" : draft.listingId })}
                  options={[
                    { value: "stall", label: "Card payments at food stalls", hint: stallEvents.length ? "Everything bought with a tap card at the stalls you pick." : "You have no multi-day event with food stalls yet." },
                    { value: "tickets", label: "Tickets", hint: "Entry tickets, passes and add-ons: booked online, or sold by your staff at the ticket counter." },
                  ]}
                />
              </div>
            )}

            {!platform && (
              <label className="flex flex-col gap-1.5">
                <span className={label}>Event</span>
                <Select className={input} value={draft.listingId} onChange={(val) => setDraft({ ...draft, listingId: val, boothIds: [] })}>
                  {draft.target === "tickets" && <option value="">All my events</option>}
                  {draft.target === "stall" && !event && <option value="">Pick an event</option>}
                  {(draft.target === "stall" ? stallEvents : view.listings).map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}
                </Select>
              </label>
            )}

            {!platform && draft.target === "stall" && event && (
              <fieldset className="flex flex-col gap-1.5">
                <legend className={cn(label, "mb-1.5")}>Stalls</legend>
                <label className="flex items-center gap-2.5 text-[15px]">
                  <input type="checkbox" className="size-4 accent-[var(--color-brand)]" checked={draft.boothIds.length === 0} onChange={(e) => setDraft({ ...draft, boothIds: e.target.checked ? [] : event.booths.map((b) => b.id) })} />
                  Every food stall, including ones added later
                </label>
                {draft.boothIds.length > 0 &&
                  event.booths.map((b) => (
                    <label key={b.id} className="ml-6 flex items-center gap-2.5 text-[15px]">
                      <input type="checkbox" className="size-4 accent-[var(--color-brand)]" checked={draft.boothIds.includes(b.id)} onChange={(e) => setDraft({ ...draft, boothIds: e.target.checked ? [...draft.boothIds, b.id] : draft.boothIds.filter((x) => x !== b.id) })} />
                      {b.name}
                    </label>
                  ))}
              </fieldset>
            )}

            <div className="flex flex-col gap-1.5">
              <span className={label}>Discount</span>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Discount type">
                {([["pct", "Percent off"], ["flat", "Flat amount off"]] as const).map(([k, text]) => (
                  <button key={k} type="button" role="radio" aria-checked={draft.kind === k} onClick={() => setDraft({ ...draft, kind: k })} className={cn("h-11 rounded-xl border text-[15px] font-semibold", draft.kind === k ? "border-brand bg-tint text-brand-ink" : "border-line-strong bg-surface")}>
                    {text}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-muted">{draft.kind === "pct" ? "Percent (%)" : "Amount (₹)"}</span>
                  <input className={input} inputMode="decimal" value={draft.value} onChange={(e) => setDraft({ ...draft, value: e.target.value.replace(/[^0-9.]/g, "").slice(0, 8) })} placeholder={draft.kind === "pct" ? "e.g. 10" : "e.g. 50"} />
                </label>
                {draft.kind === "pct" && (
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-muted">Most it can take off (₹), optional</span>
                    <input className={input} inputMode="decimal" value={draft.maxDiscount} onChange={(e) => setDraft({ ...draft, maxDiscount: e.target.value.replace(/[^0-9.]/g, "").slice(0, 8) })} placeholder="No limit" />
                  </label>
                )}
              </div>
              <span className="text-xs text-muted">A discount is never more than the bill.</span>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className={label}>Who gets it</span>
              <Choice
                name="Who gets it"
                value={draft.audience}
                onChange={(audience) => setDraft({ ...draft, audience })}
                options={[
                  { value: "everyone" as const, label: "Everyone" },
                  { value: "tag" as const, label: "People with a member tag", hint: draft.target === "stall" ? "Applied when their card is tapped. The card must carry their phone number." : platform ? "Applied when they book while signed in with that number." : "Applied when they book while signed in with that number, or when staff enter it at the counter." },
                  ...(platform ? [{ value: "first_time" as const, label: "First-time customers", hint: "Accounts with no earlier paid or confirmed booking. Checked again at payment." }] : []),
                ]}
              />
              {draft.audience === "tag" && (
                <label className="mt-1 flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-muted">Member tag</span>
                  <input className={input} list="discount-tags" value={draft.tag} maxLength={TAG_MAX} onChange={(e) => setDraft({ ...draft, tag: e.target.value })} placeholder="e.g. Prime Member" autoComplete="off" />
                  <span className="text-xs text-muted">Pick an existing tag or type a new one, then add people under Members.</span>
                </label>
              )}
            </div>

            <label className="flex items-center gap-2.5 text-[15px]">
              <input type="checkbox" className="size-4 accent-[var(--color-brand)]" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} />
              Switched on
            </label>
          </div>
        )}
      </Sheet>
    </div>
  );
}
