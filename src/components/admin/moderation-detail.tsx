"use client";

import Link from "next/link";
import { useState } from "react";
import { Check, CircleAlert, ExternalLink, Star, X } from "lucide-react";
import type { ModerationRow, ModerationTicket } from "@/services/admin";
import { formatINR } from "@/lib/pricing";
import { Button } from "@/components/ui/button";
import { Cover } from "@/components/ui/cover";
import { ListingStatus } from "@/components/host/bits";
import { cn } from "@/lib/utils";
import { useAdminAction } from "./use-admin-action";
import { openHostAction } from "@/app/admin/host-view-actions";
import { urlId } from "@/lib/url-id";
import type { ImportedCopy } from "@/services/sold-here";
import { SoldHere } from "./sold-here";
import { WhatsappConfirmations } from "./whatsapp-confirmations";

export function ModerationDetail({ row, copies, whatsapp }: { row: ModerationRow; copies?: ImportedCopy[] | null; /** WhatsApp confirmations on or off; null = not an event that takes bookings here. */ whatsapp?: boolean | null }) {
  const [note, setNote] = useState(row.reviewNote ?? "");
  const rev = row.revision;
  const decideEdit = useAdminAction<{ decision: "approve" | "reject" }>(
    (v) => ({ url: `/api/admin/listings/${row.id}/decision`, body: { decision: v.decision, note: note || undefined, revision: true } }),
    { success: (v) => (v.decision === "approve" ? "Edit approved and live" : "Edit declined; the host has been told why") },
  );
  const decide = useAdminAction<{ decision: "approve" | "reject" }>(
    (v) => ({ url: `/api/admin/listings/${row.id}/decision`, body: { decision: v.decision, note: note || undefined } }),
    { success: (v) => (v.decision === "approve" ? "Published" : row.status === "live" ? "Taken down and sent back to the host" : "Sent back to the host") },
  );
  const feature = useAdminAction<boolean>((featured) => ({ url: `/api/admin/listings/${row.id}/feature`, body: { featured } }), {
    success: (f) => (f ? "Featured on the city home page" : "Removed from featured"),
  });
  const blockers = row.checks.filter((c) => !c.ok && (c.label.startsWith("Host") || c.label.startsWith("Paid") || c.label.startsWith("Has upcoming") || c.label.startsWith("Booking type") || c.label.startsWith("At least")));
  return (
    <section className="flex flex-col gap-5 rounded-[20px] border border-line bg-surface p-5 md:p-6">
      <div className="grid gap-5 md:grid-cols-[240px_1fr]">
        <Cover media={row.media} tone={row.title.length % 4} icon={row.kind === "venue" ? "Activity" : "Ticket"} alt={row.title} className="aspect-[4/3] rounded-2xl" sizes="240px" />
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <ListingStatus status={row.status} />
            {row.featured && (
              <span className="inline-flex h-6 items-center gap-1 rounded-full bg-tint px-2.5 text-xs font-semibold text-brand-ink">
                <Star className="size-3 fill-brand text-brand" /> Featured
              </span>
            )}
            <span className="text-xs font-semibold text-brand">{row.categoryLabel}</span>
          </div>
          <h2 className="font-display text-2xl font-medium leading-tight">{row.title}</h2>
          <p className="text-[15px] text-ink-2">{row.summary}</p>
          <p className="text-sm text-muted">
            {row.whenLabel} · {row.areaName}, {row.cityName} · {row.priceLabel}
          </p>
          <p className="text-sm text-muted">
            By <b className="text-ink">{row.hostName}</b> · {row.templateName}
          </p>
          {row.publicHref && (
            <Link href={row.publicHref} target="_blank" className="inline-flex w-fit items-center gap-1 text-sm font-semibold text-brand">
              View on tonite <ExternalLink className="size-3.5" />
            </Link>
          )}
          {/* Everything the host's team sees for this item: bookings, check-in, reports, discounts, the staff portal and the editor. */}
          <form action={openHostAction.bind(null, row.hostId, row.kind === "event" ? `/host/listings/${urlId(row.id)}` : `/host/listings/${urlId(row.id)}/edit`)}>
            <button type="submit" className="inline-flex w-fit items-center gap-1 text-sm font-semibold text-brand">
              Open in host console <ExternalLink className="size-3.5" />
            </button>
          </form>
          {row.staffPortal && (
            <Link href={`/ops/${urlId(row.id)}`} className="inline-flex w-fit items-center gap-1 text-sm font-semibold text-brand">
              Open staff portal <ExternalLink className="size-3.5" />
            </Link>
          )}
        </div>
      </div>

      <div className="grid gap-x-8 gap-y-5 border-t border-line pt-5 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex flex-col gap-2">
          <p className="text-sm font-semibold">Checks</p>
          <ul className="flex flex-col gap-1.5">
            {row.checks.map((c) => (
              <li key={c.label} className="flex items-start gap-2 text-sm">
                {c.ok ? <Check className="mt-0.5 size-4 shrink-0 text-free" /> : <CircleAlert className="mt-0.5 size-4 shrink-0 text-warn" />}
                <span className={cn(c.ok ? "text-ink-2" : "font-semibold text-ink")}>{c.label}</span>
              </li>
            ))}
          </ul>
        </div>
        <dl className="grid content-start gap-x-4 gap-y-2 text-sm sm:grid-cols-[7.5rem_minmax(0,1fr)]">
          {row.details.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted">{k}</dt>
              <dd className="mb-1 font-medium sm:mb-0">{v}</dd>
            </div>
          ))}
        </dl>
      </div>

      {row.tickets.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-semibold">
            Tickets <span className="font-normal text-muted">· {row.tickets.length}</span>
          </p>
          <ul className="divide-y divide-line rounded-xl border border-line">
            {row.tickets.map((t) => (
              <TicketRow key={t.name} ticket={t} />
            ))}
          </ul>
        </div>
      )}

      <details className="rounded-xl bg-field/60 p-3">
        <summary className="cursor-pointer text-sm font-semibold">Full description</summary>
        <div className="mt-2 flex flex-col gap-2 text-sm leading-relaxed text-ink-2">
          {row.description.split("\n\n").map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </div>
      </details>

      {row.reviewNote && row.status === "rejected" && <p className="rounded-xl bg-danger-tint p-3 text-sm text-danger">Sent back: {row.reviewNote}</p>}

      {rev && (
        <div className="flex flex-col gap-3 rounded-2xl border border-warn/30 bg-warn-tint/50 p-4">
          <p className="text-sm font-semibold">Edit to a live listing · guests see the current version until you approve</p>
          {rev.changes.length ? (
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th className="py-1 pr-3 font-semibold">Field</th>
                  <th className="py-1 pr-3 font-semibold">Now</th>
                  <th className="py-1 font-semibold">Proposed</th>
                </tr>
              </thead>
              <tbody className="align-top">
                {rev.changes.map(([field, before, after]) => (
                  <tr key={field} className="border-t border-line">
                    <td className="py-1.5 pr-3 font-semibold">{field}</td>
                    <td className="py-1.5 pr-3 text-muted line-through decoration-muted/50">{before}</td>
                    <td className="py-1.5">{after}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-sm text-muted">Only minor changes.</p>
          )}
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold">Note to host</span>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Required when declining the edit" className="resize-y rounded-xl border border-line-strong bg-surface px-3 py-2.5 text-[15px] outline-none focus:border-brand" />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button className="bg-free text-surface hover:bg-free/90" disabled={decideEdit.isPending} loading={decideEdit.isPending && decideEdit.variables?.decision === "approve"} onClick={() => decideEdit.mutate({ decision: "approve" })}>
              <Check className="size-4" /> Approve edit
            </Button>
            <Button variant="danger" disabled={decideEdit.isPending || !note.trim()} loading={decideEdit.isPending && decideEdit.variables?.decision === "reject"} onClick={() => decideEdit.mutate({ decision: "reject" })}>
              <X className="size-4" /> Decline edit
            </Button>
          </div>
        </div>
      )}

      {!rev && (
      <div className="flex flex-col gap-3 border-t border-line pt-5">
        {row.status === "live" && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl bg-field/60 p-3">
            <Star className={cn("size-5", row.featured ? "fill-brand text-brand" : "text-muted")} />
            <p className="flex-1 text-sm">{row.featured ? "Tagged Featured, shown in the home page carousel and at the top of Explore." : "Tag it Featured: it leads the city home page and Explore (up to 8 events per city)."}</p>
            <Button size="sm" variant={row.featured ? "secondary" : "soft"} loading={feature.isPending} onClick={() => feature.mutate(!row.featured)}>
              {row.featured ? "Unfeature" : "Feature"}
            </Button>
          </div>
        )}
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold">{row.status === "live" ? "Reason (to take it down)" : "Note to host"}</span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Required when sending back, e.g. “Please add a clearer description of what's included.”" className="resize-y rounded-xl border border-line-strong px-3 py-2.5 text-[15px] outline-none focus:border-brand" />
        </label>
        <div className="flex flex-wrap gap-2">
          {row.status !== "live" && (
            <Button className="bg-free text-surface hover:bg-free/90" disabled={decide.isPending || blockers.length > 0} loading={decide.isPending && decide.variables?.decision === "approve"} onClick={() => decide.mutate({ decision: "approve" })}>
              <Check className="size-4" /> Approve & publish
            </Button>
          )}
          <Button variant="danger" disabled={decide.isPending || !note.trim()} loading={decide.isPending && decide.variables?.decision === "reject"} onClick={() => decide.mutate({ decision: "reject" })}>
            <X className="size-4" /> {row.status === "live" ? "Take down" : "Send back"}
          </Button>
        </div>
        {blockers.length > 0 && row.status !== "live" && <p className="text-sm text-warn">Can&apos;t publish yet: {blockers.map((b) => b.label.toLowerCase()).join("; ")}.</p>}
      </div>
      )}
      {whatsapp != null && <WhatsappConfirmations listingId={row.id} on={whatsapp} />}
      {copies && <SoldHere listingId={row.id} copies={copies} />}
    </section>
  );
}

const qtyLabel = (qty: number | null) => (qty === null ? "No limit" : `${qty.toLocaleString("en-IN")} seats`);

/** One ticket name. Sold on several dates at one price and quantity it stays a single line; otherwise the dates are listed under it. */
function TicketRow({ ticket }: { ticket: ModerationTicket }) {
  const { lines } = ticket;
  const prices = lines.map((l) => l.price);
  const lo = Math.min(...prices);
  const hi = Math.max(...prices);
  const dated = lines.filter((l) => l.date);
  const sameQty = lines.every((l) => l.qty === lines[0].qty);
  const varies = lines.length > 1 && (lo !== hi || !sameQty);
  const when = ticket.tag === "Pass" ? "All dates" : dated.length > 1 ? `${dated.length} dates` : (dated[0]?.date ?? "Any date");
  return (
    <li className="px-3.5 py-2.5 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <span className="min-w-0 flex-1 font-medium">
          {ticket.name}
          {ticket.tag && <span className="ml-2 rounded-full bg-tint px-2 py-0.5 text-xs font-semibold text-brand-ink">{ticket.tag}</span>}
        </span>
        <span className="text-muted">{when}</span>
        {!varies && <span className="text-muted">{qtyLabel(lines[0].qty)}{dated.length > 1 ? " each" : ""}</span>}
        <span className="w-28 text-right font-semibold tabular-nums">{lo === hi ? formatINR(lo, { free: "Free" }) : `${formatINR(lo)} – ${formatINR(hi)}`}</span>
      </div>
      {varies && (
        <ul className="mt-1.5 flex flex-col gap-0.5 text-[13px] text-muted">
          {lines.map((l, i) => (
            <li key={i} className="flex gap-x-3">
              <span className="flex-1">{l.date ?? "Any date"}</span>
              <span>{qtyLabel(l.qty)}</span>
              <span className="w-28 text-right tabular-nums text-ink-2">{formatINR(l.price, { free: "Free" })}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
