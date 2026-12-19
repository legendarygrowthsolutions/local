import "server-only";
import type { Booking, PayoutAccount, PayoutAccountInput, PayoutInput, User } from "@/contracts";
import { repo } from "@/repositories";
import type { PayoutRecord } from "@/repositories/types";
import { newId } from "@/lib/crypto";
import { hostFundedDiscount, ticketsPaid } from "@/lib/pricing";
import { addDays, formatDate, istParts } from "@/lib/time";
import { badRequest, conflict, notFound } from "./errors";
import type { HostContext } from "./host";
import { assertCan } from "./host-permissions";
import { accountPhones, accountsToLook, bookingPhone, tagsByPhone, tagsText } from "./member-tags";

/**
 * Host payouts are paid by hand (bank transfer, UPI or cheque) once a week, and every payment is
 * recorded here with its reference, so the statement, the money sent and the proof stay together.
 *
 * Cycle: bookings made Monday to Sunday (IST), paid out the following Wednesday.
 * Statement per booking: the host earns the ticket value (`subtotal`). Coupons are funded by the
 * platform and the convenience fee is the platform's, so neither touches the host's share.
 * Refunds take back the same fraction of the ticket value as the guest got back.
 *
 * Bookings paid into a host's own Razorpay account (see gateway-accounts.ts) never passed through
 * the platform, so they are left out of every statement here. For those the money runs the other
 * way: the host holds the platform's fee and owes it back (`directCollections`).
 */

const PAID_STATUSES: Booking["status"][] = ["confirmed", "checked_in", "cancelled", "refunded"];
const r2 = (n: number) => Math.round(n * 100) / 100;

export const METHOD_LABEL: Record<PayoutRecord["method"], string> = { bank_transfer: "Bank transfer", upi: "UPI", cheque: "Cheque", other: "Other" };

/** Monday of the week that `ymd` falls in. */
export function cycleStart(ymd: string) {
  const wd = new Date(ymd + "T00:00:00Z").getUTCDay();
  return addDays(ymd, -((wd + 6) % 7));
}
export const cycleEnd = (from: string) => addDays(from, 6);
export const payoutDue = (from: string) => addDays(from, 9);
export const cycleLabel = (from: string) => `${formatDate(from).split(", ")[1]} to ${formatDate(cycleEnd(from)).split(", ")[1]}`;

export interface CycleStatement {
  hostId: string;
  from: string;
  to: string;
  bookings: number;
  gross: number;
  refunds: number;
  net: number;
  bookingIds: string[];
}

/** Paid bookings made from `fromYmd` up to now, split by whose gateway account took the money. */
async function paidBookings(hostIds: string[] | null, fromYmd: string, now: Date) {
  const [listings, venues] = await Promise.all([repo.listings.listAll(), repo.venues.listAll()]);
  const hostOf = new Map<string, string>([...listings.map((l) => [l.id, l.hostId] as const), ...venues.map((v) => [v.id, v.hostId] as const)]);
  const wanted = hostIds ? new Set(hostIds) : null;
  const since = new Date(Date.parse(`${fromYmd}T00:00:00+05:30`)).toISOString();
  const all = (await repo.bookings.listCreatedSince(since)).filter((b) => {
    const h = hostOf.get(b.listingId ?? b.venueId ?? "");
    return h && (!wanted || wanted.has(h)) && b.paymentRef && b.price.total > 0 && PAID_STATUSES.includes(b.status) && new Date(b.createdAt) <= now;
  });
  const direct = await repo.payments.vendorCollected(all.map((b) => b.id));
  const refunded = await repo.payments.refundTotals(all.filter((b) => b.status === "refunded" || b.status === "cancelled").map((b) => b.id));
  return {
    platform: all.filter((b) => !direct.has(b.id)),
    direct: all.filter((b) => direct.has(b.id)),
    hostOf: (b: Booking) => hostOf.get(b.listingId ?? b.venueId ?? "")!,
    refunded,
  };
}

/** The organiser's share of one booking, and how much of it a refund took back. */
function ticketShare(b: Booking, back: number) {
  // The organiser is paid the ticket value, less any discount their own rule gave. Coupons and platform rules are the platform's cost.
  // Ticket GST is the organiser's to remit, so it is paid out to them with the ticket value.
  const ticket = r2(b.price.subtotal - hostFundedDiscount(b.price) + (b.price.gstOnTickets ?? 0));
  const paidForTickets = ticketsPaid(b.price);
  const share = back <= 0 ? 0 : paidForTickets > 0 ? Math.min(1, back / paidForTickets) : 1;
  return { ticket, refund: r2(ticket * share) };
}

/** What each host earned per weekly cycle, for bookings made from `fromYmd` up to today. Only money the platform collected. */
async function statements(hostIds: string[] | null, fromYmd: string, now: Date) {
  const { platform, hostOf, refunded } = await paidBookings(hostIds, fromYmd, now);
  const out = new Map<string, CycleStatement>();
  for (const b of platform) {
    const hostId = hostOf(b);
    const from = cycleStart(istParts(new Date(b.createdAt)).ymd);
    const key = `${hostId}:${from}`;
    const s = out.get(key) ?? { hostId, from, to: cycleEnd(from), bookings: 0, gross: 0, refunds: 0, net: 0, bookingIds: [] };
    const { ticket, refund } = ticketShare(b, refunded.get(b.id) ?? 0);
    s.bookings++;
    s.gross = r2(s.gross + ticket);
    s.refunds = r2(s.refunds + refund);
    s.net = r2(s.gross - s.refunds);
    s.bookingIds.push(b.id);
    out.set(key, s);
  }
  return out;
}

export interface DirectCollection {
  hostId: string;
  from: string;
  bookings: number;
  /** What guests paid into the host's own account, less what was refunded from it. */
  collected: number;
  /** The part of that which is the platform's: fees and their GST, less discounts the platform funded. Negative = the platform owes the host. */
  owed: number;
}

/** Per host and week: money that went straight into the host's own gateway account, and the platform's part of it. */
async function directCollections(fromYmd: string, now: Date) {
  const { direct, hostOf, refunded } = await paidBookings(null, fromYmd, now);
  const out = new Map<string, DirectCollection>();
  for (const b of direct) {
    const hostId = hostOf(b);
    const from = cycleStart(istParts(new Date(b.createdAt)).ymd);
    const key = `${hostId}:${from}`;
    const s = out.get(key) ?? { hostId, from, bookings: 0, collected: 0, owed: 0 };
    const back = refunded.get(b.id) ?? 0;
    const { ticket, refund } = ticketShare(b, back);
    const kept = r2(b.price.total - back);
    s.bookings++;
    s.collected = r2(s.collected + kept);
    s.owed = r2(s.owed + kept - (ticket - refund));
    out.set(key, s);
  }
  return [...out.values()];
}

export function maskAccount(a: PayoutAccount | null) {
  if (!a) return null;
  if (a.method === "upi") return `UPI ${a.upiId}`;
  return `${a.bankName} ···· ${(a.accountNumber ?? "").slice(-4)}`;
}

// ---------------------------------------------------------------------------
// Host side
// ---------------------------------------------------------------------------

export async function hostPayouts(ctx: HostContext, now = new Date()) {
  assertCan(ctx, "payouts");
  const today = istParts(now).ymd;
  const thisCycle = cycleStart(today);
  const weeks = 8;
  const firstCycle = addDays(thisCycle, -7 * (weeks - 1));
  const [stmts, records, account, gateway] = await Promise.all([
    statements([ctx.host.id], firstCycle, now),
    repo.payouts.list({ hostId: ctx.host.id }),
    repo.payoutAccounts.get(ctx.host.id),
    repo.gatewayAccounts.get(ctx.host.id),
  ]);
  const paid = records.filter((p) => !p.voidedAt);
  const cycles = Array.from({ length: weeks }, (_, i) => {
    const from = addDays(thisCycle, -7 * i);
    const s = stmts.get(`${ctx.host.id}:${from}`);
    const rec = paid.find((p) => p.cycleFrom === from) ?? null;
    const net = s?.net ?? 0;
    const status = rec ? ("paid" as const) : from === thisCycle ? ("accruing" as const) : net > 0 ? ("due" as const) : ("nothing" as const);
    return {
      id: `cy_${from}`,
      from,
      to: cycleEnd(from),
      label: cycleLabel(from),
      bookings: s?.bookings ?? 0,
      gross: s?.gross ?? 0,
      refunds: s?.refunds ?? 0,
      net,
      payoutDate: payoutDue(from),
      status,
      /** Due, and the payout date (IST) has passed. */
      overdue: status === "due" && payoutDue(from) < today,
      paid: rec && { amount: rec.amount, deductions: rec.deductions, adjustment: rec.adjustment, reference: rec.reference, paidOn: rec.paidOn, method: METHOD_LABEL[rec.method], paidTo: rec.paidTo },
    };
  });
  // What's owed now: every finished week not yet paid (oldest due date first), else this week so far.
  const dueCycles = cycles.filter((c) => c.status === "due");
  const accruing = cycles.find((c) => c.status === "accruing")!;
  const next = dueCycles.length
    ? { net: r2(dueCycles.reduce((s, c) => s + c.net, 0)), payoutDate: dueCycles[dueCycles.length - 1].payoutDate, label: dueCycles.length === 1 ? dueCycles[0].label : `${dueCycles.length} weeks` }
    : accruing;
  return {
    account: account && { ...account, accountNumber: account.accountNumber ? `···· ${account.accountNumber.slice(-4)}` : null, label: maskAccount(account)! },
    kycStatus: ctx.host.kycStatus,
    /** True when guests pay into this host's own Razorpay account, so those bookings aren't paid out from here. */
    collectsDirectly: !!gateway?.enabled,
    // `overdue`: the payout date (IST) has passed. `needsAccount`: we can't pay until the host adds bank or UPI details.
    next: next && next.net > 0 ? { amount: next.net, date: next.payoutDate, label: next.label, overdue: next.payoutDate < today, needsAccount: !account } : null,
    cycles,
    totalPaid: r2(paid.reduce((s, p) => s + p.amount, 0)),
    history: paid.map((p) => ({ id: p.id, label: cycleLabel(p.cycleFrom), amount: p.amount, reference: p.reference, paidOn: p.paidOn, method: METHOD_LABEL[p.method] })),
  };
}

/** The host's own payout account, with the account number masked. */
export async function getPayoutAccount(ctx: HostContext) {
  assertCan(ctx, "payouts");
  const a = await repo.payoutAccounts.get(ctx.host.id);
  return a && { ...a, accountNumber: a.accountNumber ? `···· ${a.accountNumber.slice(-4)}` : null };
}

export async function savePayoutAccount(ctx: HostContext, input: PayoutAccountInput, now = new Date()) {
  assertCan(ctx, "payouts");
  const bank = input.method === "bank";
  await repo.payoutAccounts.upsert(
    ctx.host.id,
    {
      method: input.method,
      holderName: input.holderName,
      accountNumber: bank ? input.accountNumber! : null,
      ifsc: bank ? input.ifsc! : null,
      bankName: bank ? input.bankName! : null,
      upiId: bank ? null : input.upiId!,
      updatedAt: now.toISOString(),
    },
    ctx.user.id,
  );
  return getPayoutAccount(ctx);
}

// ---------------------------------------------------------------------------
// Superadmin side
// ---------------------------------------------------------------------------

/** Unpaid cycles this far back are listed as due. Older ones need a payout recorded by hand anyway. */
const LOOKBACK_WEEKS = 12;

export async function adminPayouts(now = new Date()) {
  const today = istParts(now).ymd;
  const thisCycle = cycleStart(today);
  const firstCycle = addDays(thisCycle, -7 * LOOKBACK_WEEKS);
  const [hosts, cities, templates, stmts, records, direct] = await Promise.all([
    repo.hosts.list(),
    repo.cities.listAll(),
    repo.templates.list(),
    statements(null, firstCycle, now),
    repo.payouts.list(),
    directCollections(firstCycle, now),
  ]);
  const staffIds = [...new Set(records.flatMap((p) => [p.recordedBy, p.voidedBy]).filter((x): x is string => !!x))];
  const users = (await Promise.all(staffIds.map((id) => repo.users.byId(id)))).filter((u): u is User => !!u);
  const accounts = await repo.payoutAccounts.list(hosts.map((h) => h.id));
  const hostName = (id: string) => hosts.find((h) => h.id === id)?.brandName ?? "Unknown host";
  const recorded = new Set(records.filter((p) => !p.voidedAt).map((p) => `${p.hostId}:${p.cycleFrom}`));

  const due = [...stmts.values()]
    .filter((s) => s.from < thisCycle && s.net > 0 && !recorded.has(`${s.hostId}:${s.from}`))
    .map((s) => {
      const h = hosts.find((x) => x.id === s.hostId);
      const a = accounts.get(s.hostId) ?? null;
      return {
        key: `${s.hostId}:${s.from}`,
        hostId: s.hostId,
        brandName: h?.brandName ?? "Unknown host",
        city: cities.find((c) => c.id === h?.cityId)?.name ?? "",
        kycStatus: h?.kycStatus ?? "none",
        gstin: h?.gstin ?? null,
        account: a,
        cycleFrom: s.from,
        label: cycleLabel(s.from),
        dueOn: payoutDue(s.from),
        overdue: payoutDue(s.from) < today,
        bookings: s.bookings,
        gross: s.gross,
        refunds: s.refunds,
        net: s.net,
      };
    })
    .sort((a, b) => a.cycleFrom.localeCompare(b.cycleFrom) || a.brandName.localeCompare(b.brandName));

  const current = [...stmts.values()].filter((s) => s.from === thisCycle);
  // Platform side of the same bookings: fees collected and coupon discounts the platform funded.
  const sinceIso = new Date(Date.parse(`${thisCycle}T00:00:00+05:30`)).toISOString();
  const paidThisCycle = (await repo.bookings.listCreatedSince(sinceIso)).filter((b) => b.paymentRef && PAID_STATUSES.includes(b.status));
  // Fees on bookings a host collected in their own account haven't reached the platform: they show under `direct`.
  const collectedByHost = await repo.payments.vendorCollected(paidThisCycle.map((b) => b.id));
  const cycleBookings = paidThisCycle.filter((b) => !collectedByHost.has(b.id));
  const userName = (id: string) => users.find((u) => u.id === id)?.name ?? "Superadmin";

  return {
    current: {
      label: cycleLabel(thisCycle),
      dueOn: payoutDue(thisCycle),
      net: r2(current.reduce((s, x) => s + x.net, 0)),
      fees: r2(cycleBookings.reduce((s, b) => s + b.price.convenienceFee + b.price.gstOnFee, 0)),
      couponCost: r2(cycleBookings.reduce((s, b) => s + b.price.discount - hostFundedDiscount(b.price), 0)),
    },
    dueTotal: r2(due.reduce((s, d) => s + d.net, 0)),
    /** Money hosts collected in their own Razorpay accounts, newest week first, with the platform's part to invoice. */
    direct: direct
      .map((d) => ({ ...d, key: `${d.hostId}:${d.from}`, brandName: hostName(d.hostId), label: cycleLabel(d.from) }))
      .sort((a, b) => b.from.localeCompare(a.from) || a.brandName.localeCompare(b.brandName)),
    directOwed: r2(direct.reduce((s, d) => s + d.owed, 0)),
    due,
    history: records.map((p) => ({
      ...p,
      brandName: hostName(p.hostId),
      label: cycleLabel(p.cycleFrom),
      methodLabel: METHOD_LABEL[p.method],
      recordedByName: userName(p.recordedBy),
      voidedByName: p.voidedBy ? userName(p.voidedBy) : null,
    })),
    fees: templates.map((t) => ({ id: t.id, name: t.name, pricing: t.pricing, ...t.fees })),
  };
}

export async function recordPayout(admin: User, input: PayoutInput, now = new Date()) {
  const today = istParts(now).ymd;
  const host = await repo.hosts.byId(input.hostId);
  if (!host) throw notFound("Host not found");
  if (cycleStart(input.cycleFrom) !== input.cycleFrom) throw badRequest("A payout cycle starts on a Monday");
  if (cycleEnd(input.cycleFrom) >= today) throw badRequest("This cycle hasn't ended yet");
  if (input.paidOn > today) throw badRequest("The payment date can't be in the future");
  const existing = (await repo.payouts.list({ hostId: host.id })).find((p) => p.cycleFrom === input.cycleFrom && !p.voidedAt);
  if (existing) throw conflict(`A payout for this week is already recorded (${existing.reference}). Void it first to correct it.`, "payout_exists");
  const s = (await statements([host.id], input.cycleFrom, now)).get(`${host.id}:${input.cycleFrom}`);
  const net = s?.net ?? 0;
  const amount = r2(net - input.deductions + input.adjustment);
  if (amount <= 0) throw badRequest("The amount paid has to be more than zero");
  const account = await repo.payoutAccounts.get(host.id);
  if ((input.method === "bank_transfer" || input.method === "upi") && !account) throw badRequest(`${host.brandName} hasn't added payout details yet`);
  const record: PayoutRecord = {
    id: newId("po"),
    hostId: host.id,
    cycleFrom: input.cycleFrom,
    cycleTo: cycleEnd(input.cycleFrom),
    bookings: s?.bookings ?? 0,
    gross: s?.gross ?? 0,
    refunds: s?.refunds ?? 0,
    deductions: r2(input.deductions),
    adjustment: r2(input.adjustment),
    amount,
    method: input.method,
    reference: input.reference.toUpperCase(),
    paidOn: input.paidOn,
    paidTo: maskAccount(account) ?? METHOD_LABEL[input.method],
    notes: input.notes || null,
    recordedBy: admin.id,
    createdAt: now.toISOString(),
    voidedAt: null,
    voidedBy: null,
    voidReason: null,
  };
  await repo.payouts.insert(record);
  return record;
}

/** Records are never deleted. A wrong one is voided with a reason, and the week shows as due again. */
export async function voidPayout(admin: User, id: string, reason: string, now = new Date()) {
  const p = await repo.payouts.byId(id);
  if (!p) throw notFound("Payout not found");
  if (p.voidedAt) throw conflict("This payout is already voided");
  await repo.payouts.void(id, admin.id, reason, now.toISOString());
  return repo.payouts.byId(id);
}

// ---------------------------------------------------------------------------
// CSV exports (for accounts and audit)
// ---------------------------------------------------------------------------

const csvCell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  // Neutralise spreadsheet formulas, and quote anything with separators.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export const toCsv = (rows: unknown[][]) => rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n";

export async function payoutsCsv(hostId?: string) {
  const [records, hosts] = await Promise.all([repo.payouts.list(hostId ? { hostId } : {}), repo.hosts.list()]);
  const rows: unknown[][] = [
    ["Payout ID", "Host", "GSTIN", "Week from", "Week to", "Bookings", "Ticket sales", "Refunds", "Deductions", "Adjustment", "Amount paid", "Method", "Reference", "Paid on", "Paid to", "Notes", "Recorded at", "Status", "Void reason"],
  ];
  for (const p of records) {
    const h = hosts.find((x) => x.id === p.hostId);
    rows.push([
      p.id, h?.brandName ?? p.hostId, h?.gstin ?? "", p.cycleFrom, p.cycleTo, p.bookings, p.gross.toFixed(2), p.refunds.toFixed(2), p.deductions.toFixed(2),
      p.adjustment.toFixed(2), p.amount.toFixed(2), METHOD_LABEL[p.method], p.reference, p.paidOn, p.paidTo, p.notes ?? "", p.createdAt, p.voidedAt ? "Voided" : "Paid", p.voidReason ?? "",
    ]);
  }
  return toCsv(rows);
}

/**
 * Every booking behind one host's week, for reconciling a payout line by line. Each row ends with the
 * guest's member tags with that host; `platformTags` (the admin's copy) adds the platform's own, marked "(platform)".
 */
export async function cycleBookingsCsv(hostId: string, cycleFrom: string, now = new Date(), opts: { platformTags?: boolean } = {}) {
  if (cycleStart(cycleFrom) !== cycleFrom) throw badRequest("A payout cycle starts on a Monday");
  const s = (await statements([hostId], cycleFrom, now)).get(`${hostId}:${cycleFrom}`);
  const rows: unknown[][] = [["Booking code", "Booked at", "Title", "Status", "Ticket value", "Coupon or discount rule", "Discount (platform)", "Refunded to guest", "Discount (your rule)", "Tags"]];
  if (s) {
    const [refunds, tags] = await Promise.all([repo.payments.refundTotals(s.bookingIds), tagsByPhone(hostId, { platform: opts.platformTags })]);
    const bookings = (await Promise.all(s.bookingIds.map((id) => repo.bookings.byId(id)))).filter((b): b is Booking => !!b);
    const accounts = await accountPhones(accountsToLook(bookings));
    for (const b of bookings) {
      rows.push([b.code, b.createdAt, b.title, b.status, b.price.subtotal.toFixed(2), b.couponCode ?? b.price.discountRule?.name ?? "", (b.price.discount - hostFundedDiscount(b.price)).toFixed(2), (refunds.get(b.id) ?? 0).toFixed(2), hostFundedDiscount(b.price).toFixed(2), tagsText(tags, bookingPhone(b, accounts))]);
    }
  }
  return toCsv(rows);
}
