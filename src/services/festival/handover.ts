import "server-only";
import { parsePurse, type FestivalAuditRow, type LedgerEntry, type OpsEvent, type OpsHandoverRow, type Redemption } from "@/contracts";
import { repo } from "@/repositories";
import { moneyParts, splitWords } from "@/lib/split-payment";
import { badRequest } from "../errors";
import { entryItemKeys, eventDay } from "./config";
import { opsBooth, type OpsContext } from "./ops-context";
import { r2 } from "./state";
import { opsNames } from "./wallet";

/**
 * End-of-shift money (what each operator should hand over) and the recent-activity list.
 * Both are read straight from the immutable rows: the card ledger's `collected`, and the `sale` ops
 * events counter sales write (sale money is never in the ledger, so nothing is counted twice).
 */

const MONEY = ["cash", "upi", "card"] as const;
type Money = (typeof MONEY)[number];
type Paid = Money | "split";
const isMoney = (m: unknown): m is Paid => m === "split" || (MONEY as readonly string[]).includes(m as string);
const inWords = (method: string | null, cashPart: unknown, amount: number) => (method === "split" ? splitWords(typeof cashPart === "number" ? cashPart : null, amount) : method);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const str = (v: unknown) => (typeof v === "string" && v ? v : null);

/**
 * Money taken on one event day, per operator and booth.
 * - `cash` / `upi` / `card`: everything collected by that method: top-ups and card fees (ledger
 *   `collected`) PLUS counter sales paid that way.
 * - `counterSales`: the counter-sale part of those three, for reference.
 * - `complimentary`: value given away (complimentary top-ups, and complimentary sales at their list price). Not money to hand over.
 * - `count`: how many of those transactions there were.
 * Money paid part cash, part UPI counts in both columns, each with its part.
 * An operator without the `stats` permission sees only their own rows. `day` defaults to today's (last night's until the event's day ends).
 */
export async function handover(ctx: OpsContext, day: string | null | undefined, now = new Date()): Promise<OpsHandoverRow[]> {
  if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw badRequest("Use a date like 2026-12-23");
  const listingId = ctx.listing.id;
  const sessions = await repo.listings.sessions([listingId]);
  const date = day || eventDay(sessions, now, ctx.festival.dayEndsMins);
  const own = ctx.permissions.includes("stats") ? undefined : ctx.user.id;
  const [ledger, sales, foodBills] = await Promise.all([
    repo.festival.ledger.listByListing(listingId, { day: date, operatorId: own }),
    repo.festival.opsEvents.listByListing(listingId, { kind: "sale", operatorId: own }),
    repo.festival.foodBills.listByListing(listingId, { day: date, operatorId: own }),
  ]);
  const rows = new Map<string, OpsHandoverRow>();
  const row = (operatorId: string, boothId: string | null) => {
    const key = `${operatorId}|${boothId ?? ""}`;
    if (!rows.has(key)) rows.set(key, { operatorId, operatorName: null, boothId, boothName: null, cash: 0, upi: 0, card: 0, complimentary: 0, counterSales: 0, count: 0 });
    return rows.get(key)!;
  };
  const add = (r: OpsHandoverRow, method: Paid, cashPart: number | null | undefined, amount: number, sign: 1 | -1 = 1) => {
    for (const p of moneyParts(method, cashPart, amount)) r[p.method] = r2(r[p.method] + sign * p.amount);
  };
  for (const l of ledger) {
    if (l.collected > 0 && isMoney(l.method)) {
      const r = row(l.operatorId, l.boothId);
      add(r, l.method, l.cashPart, l.collected);
      r.count++;
    } else if (l.type === "comp_topup") {
      const r = row(l.operatorId, l.boothId);
      r.complimentary = r2(r.complimentary + l.amount);
      r.count++;
    }
  }
  for (const s of sales) {
    if ((str(s.data?.day) ?? eventDay(sessions, new Date(s.createdAt), ctx.festival.dayEndsMins)) !== date) continue;
    const r = row(s.operatorId, s.boothId);
    const total = num(s.data?.total);
    if (isMoney(s.data?.method)) {
      add(r, s.data.method, num(s.data.cashPart), total);
      r.counterSales = r2(r.counterSales + total);
    } else r.complimentary = r2(r.complimentary + num(s.data?.value));
    r.count++;
  }
  // Food-counter bills: the money with whoever took it; a cancelled bill comes back out for whoever handed it back, on that day.
  const food = (operatorId: string, b: (typeof foodBills)[number], made: boolean) => {
    const r = row(operatorId, b.boothId);
    add(r, b.method, b.cashPart, b.total, made ? 1 : -1);
    r.foodSales = r2((r.foodSales ?? 0) + (made ? b.total : -b.total));
    if (made) r.count++;
  };
  for (const b of foodBills) {
    if (b.day === date && (!own || b.operatorId === own)) food(b.operatorId, b, true);
    if (b.refund && b.refund.day === date && (!own || b.refund.operatorId === own)) food(b.refund.operatorId, b, false);
  }
  const names = await opsNames(ctx, [...rows.values()].map((r) => r.operatorId));
  return [...rows.values()]
    .map((r) => ({ ...r, operatorName: names.operator(r.operatorId), boothName: names.booth(r.boothId) }))
    .sort((a, b) => (a.operatorName ?? "").localeCompare(b.operatorName ?? "") || a.operatorId.localeCompare(b.operatorId) || (a.boothName ?? "").localeCompare(b.boothName ?? ""));
}

const LEDGER_WORDS: Record<LedgerEntry["type"], string> = {
  card_fee: "Card fee", topup: "Top-up", comp_topup: "Complimentary top-up", charge: "Charge", credit_load: "Credit loaded", credit_use: "Credit used",
  refund: "Refund", transfer_in: "Moved from old card", transfer_out: "Moved to new card", adjust: "Adjustment",
};
const EVENT_WORDS: Record<string, string> = { card_issued: "Card issued", card_blocked: "Card blocked", card_unblocked: "Card unblocked", card_replaced: "Card replaced", sale: "Counter sale", food_discount: "Discount by hand on a food bill", food_refund: "Food bill cancelled" };
const itemList = (items: { name: string; qty: number }[] | null | undefined) => (items?.length ? items.map((i) => `${i.qty} × ${i.name}`).join(", ") : "");

/**
 * The most recent actions, newest first: for one booth (the operator must be able to work it), or
 * with no booth everything the calling operator did. Card-ledger rows, admissions and direct uses,
 * and non-money events. (`load_card` redemptions are left out: their `credit_load` ledger row is the same action.)
 */
export async function recentActivity(ctx: OpsContext, opts: { boothId?: string | null; limit?: number } = {}): Promise<FestivalAuditRow[]> {
  const listingId = ctx.listing.id;
  const limit = Math.min(100, Math.max(1, Math.floor(opts.limit || 30)));
  const booth = opts.boothId ? await opsBooth(ctx, opts.boothId) : null;
  const who = booth ? { boothId: booth.id } : { operatorId: ctx.user.id };
  const [ledger, redemptions, events] = await Promise.all([
    repo.festival.ledger.listByListing(listingId, { ...who, limit }),
    repo.festival.redemptions.listByListing(listingId, { ...who, limit: limit * 2 }),
    // Ops events can't be filtered by booth in the query: take a generous page and filter here.
    repo.festival.opsEvents.listByListing(listingId, booth ? { limit: 500 } : { operatorId: ctx.user.id, limit }),
  ]);
  const mine: (
    | { at: string; id: string; ledger: LedgerEntry }
    | { at: string; id: string; redemption: Redemption }
    | { at: string; id: string; event: OpsEvent }
  )[] = [
    ...ledger.map((l) => ({ at: l.createdAt, id: l.id, ledger: l })),
    ...redemptions.filter((r) => r.kind !== "load_card").map((r) => ({ at: r.createdAt, id: r.id, redemption: r })),
    ...events.filter((e) => !booth || e.boothId === booth.id).map((e) => ({ at: e.createdAt, id: e.id, event: e })),
  ];
  mine.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? -1 : 1));
  const top = mine.slice(0, limit);

  const operatorIds: string[] = [];
  const cardIds = new Set<string>();
  const bookingIds = new Set<string>();
  const entitlementIds = new Set<string>();
  for (const x of top) {
    const r = "ledger" in x ? x.ledger : "redemption" in x ? x.redemption : x.event;
    operatorIds.push(r.operatorId);
    if (r.cardId) cardIds.add(r.cardId);
    if (r.bookingId) bookingIds.add(r.bookingId);
    if ("redemption" in x) entitlementIds.add(x.redemption.entitlementId);
  }
  const [names, cards, tickets] = await Promise.all([opsNames(ctx, operatorIds), repo.festival.cards.byIds([...cardIds]), repo.listings.ticketTypes([listingId])]);
  // Entry on the card: a gate tap reads as people let in, a load as entry put on the card. Row kinds stay the ledger's (the Refund button goes by them).
  const entryKeys = new Set(entryItemKeys(tickets));
  const entryWords = (l: LedgerEntry): string | null => {
    const p = parsePurse(l.purse);
    if (p.cash || !p.sessionId || !entryKeys.has(p.itemKey)) return null;
    const n = Math.abs(l.amount);
    const who = `${n} ${n === 1 ? "person" : "people"}`;
    return l.type === "credit_use" ? `Entry by card · ${who}` : l.type === "credit_load" ? `Entry put on card · ${who}` : l.type === "refund" ? `Entry by card reversed · ${who}` : null;
  };
  const codes = new Map<string, string>();
  for (const id of bookingIds) {
    const b = await repo.bookings.byId(id);
    if (b) codes.set(id, b.code);
  }
  const labels = new Map<string, string>();
  for (const id of entitlementIds) {
    const e = await repo.festival.entitlements.byId(id);
    if (e) labels.set(id, e.label);
  }
  const uid = (cardId: string | null) => (cardId ? cards.find((c) => c.id === cardId)?.uid ?? null : null);

  return top.map((x): FestivalAuditRow => {
    if ("ledger" in x) {
      const l = x.ledger;
      const money = l.purse === "cash";
      const what = itemList(l.items);
      const units = money ? "" : ` ${Math.abs(l.amount)}`;
      const entry = entryWords(l);
      // The ledger line names the day ("Entry · Day 3"): keep just the day after the entry words.
      const day = entry ? l.items?.[0]?.name.split(" · ").slice(1).join(" · ") : "";
      return {
        id: l.id, at: l.createdAt, kind: l.type, summary: entry ? `${entry}${day ? ` · ${day}` : ""}` : `${l.orderNo != null ? `#${l.orderNo} · ` : ""}${LEDGER_WORDS[l.type]}${units}${what ? ` · ${what}` : ""}`, orderNo: l.orderNo,
        amount: l.type === "card_fee" ? l.collected : money ? l.amount : null, method: inWords(l.method, l.cashPart, l.collected),
        boothName: names.booth(l.boothId), operatorName: names.operator(l.operatorId), cardUid: uid(l.cardId), bookingCode: l.bookingId ? codes.get(l.bookingId) ?? null : null, note: l.note,
      };
    }
    if ("redemption" in x) {
      const r = x.redemption;
      const label = labels.get(r.entitlementId) ?? "";
      return {
        id: r.id, at: r.createdAt, kind: r.kind, summary: `${r.kind === "admit" ? "Admitted" : "Used"} ${r.qty}${label ? ` · ${label}` : ""}`,
        amount: null, method: null, boothName: names.booth(r.boothId), operatorName: names.operator(r.operatorId), cardUid: uid(r.cardId), bookingCode: codes.get(r.bookingId) ?? null, note: null,
      };
    }
    const e = x.event;
    const sale = e.kind === "sale";
    const what = sale ? itemList(e.data?.items as { name: string; qty: number }[] | undefined) : "";
    return {
      id: e.id, at: e.createdAt, kind: e.kind, summary: `${EVENT_WORDS[e.kind] ?? e.kind}${what ? ` · ${what}` : ""}`,
      amount: sale ? num(e.data?.total) : null, method: sale ? inWords(str(e.data?.method), e.data?.cashPart, num(e.data?.total)) : null,
      boothName: names.booth(e.boothId), operatorName: names.operator(e.operatorId), cardUid: uid(e.cardId) ?? str(e.data?.uid), bookingCode: e.bookingId ? codes.get(e.bookingId) ?? null : str(e.data?.code), note: str(e.data?.note),
    };
  });
}
