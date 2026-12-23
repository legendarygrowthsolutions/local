import "server-only";
import { phoneKey, tagKey, tagLabel, type DiscountRule } from "@/lib/discounts/engine";
import { priceStallBill } from "@/lib/discounts/stall";
import type { z } from "zod";
import {
  CASH_PURSE, entryOnCard, itemPurse, parsePurse,
  type LedgerEntry, type LedgerLine, type LedgerTax, type LedgerType, type OpsBlockCardSchema, type OpsCardHolderSchema, type OpsCardTagSchema, type OpsCardView, type OpsChargeResult, type OpsChargeSchema, type OpsIssueCardSchema,
  type OpsLoadCreditsSchema, type OpsRefundSchema, type OpsReplaceCardSchema, type OpsTopupSchema, type OpsUseCreditResult, type OpsUseCreditSchema, type WalletCard, type WalletConfig, type WalletMethod,
} from "@/contracts";
import { repo } from "@/repositories";
import { checkedCash } from "../split";
import { newId } from "@/lib/crypto";
import { badRequest, forbidden, notFound, ServiceError } from "../errors";
import { accountForPhone } from "./accounts";
import { entryItemKeys, festivalOf, isSharedWalkIn, opsDay, todaySession } from "./config";
import { entitlementUnitPrice } from "./entitlements";
import { guestView } from "./guest";
import { ENTITLED } from "./lines";
import { assertOps, canRefundAt, canWorkBooth, opsBooth, seesCardRow, withOpsRequest, type OpsContext } from "./ops-context";
import { assertAnyOps, assertTotal, assertVersion, LOOKUP_PERMISSIONS, opsError, r2, sameMoney, staleCatalog, TAG_PERMISSIONS } from "./state";
import { knownTags, tagKeysFor } from "./tags";

/**
 * Tap cards: issue, top up, charge, use credits, block, replace, refund.
 *
 * Every change runs inside `withOpsRequest` (one transaction, once per idempotency key) and every
 * check that depends on stored state (card status, prices, balances) happens INSIDE it, so a retry of
 * a request that already succeeded gets the stored answer back instead of a fresh refusal.
 * Balances move only through the repository's conditional statements (`balances.debit` answers null
 * when the purse is short, `entitlements.consume` false when units ran out); a refusal throws, which
 * rolls the whole request back, so nothing is ever half-done.
 */

/** One staff request while it runs: who, when, and the id every row it writes carries. */
export interface OpsRun {
  ctx: OpsContext;
  now: Date;
  requestId: string;
  boothId: string | null;
}

const FNB = "fnb";
const ACTIVITY = "activity";
const GATE = "gate";

/** How people get in, as stored right now (see `EntryModeSchema`). */
export async function freshEntryMode(ctx: OpsContext) {
  const listing = await repo.listings.byId(ctx.listing.id);
  return ((listing && festivalOf(listing)) || ctx.festival).entryMode;
}

// ---------------------------------------------------------------------------
// Shared pieces (also used by gate / sales)
// ---------------------------------------------------------------------------

/** The wallet settings as stored right now (the context was resolved before the transaction). */
export async function freshWallet(ctx: OpsContext): Promise<WalletConfig> {
  const listing = await repo.listings.byId(ctx.listing.id);
  return (listing && festivalOf(listing)?.wallet) || ctx.festival.wallet;
}

/** The card with this number at this event; 404 `card_not_found` when none was issued. */
export async function loadCard(ctx: OpsContext, uid: string): Promise<WalletCard> {
  const card = await repo.festival.cards.byUid(ctx.listing.id, uid);
  if (!card) throw opsError("card_not_found", "That card hasn't been issued for this event");
  return card;
}

/** A blocked or replaced card refuses everything except being looked at. */
export async function assertCardUsable(card: WalletCard): Promise<void> {
  if (card.status === "blocked") throw opsError("card_blocked", "This card is blocked");
  if (card.status === "replaced") {
    const next = card.replacedById ? await repo.festival.cards.byId(card.replacedById) : null;
    throw opsError("card_replaced", next ? `This card was replaced by card ${next.uid}` : "This card was replaced", { replacementUid: next?.uid ?? null });
  }
}

/** Load the booth a request names (must be this event's, active, and one the operator works); null when none is named. */
async function runBooth(ctx: OpsContext, boothId: string | null | undefined) {
  return boothId ? opsBooth(ctx, boothId) : null;
}

export function writeLedger(
  run: OpsRun,
  card: Pick<WalletCard, "id">,
  row: { purse: string; type: LedgerType; amount: number; balanceAfter: number; collected?: number; method?: WalletMethod | null; /** Method `split`: the rupees of `collected` that were cash. */ cashPart?: number | null; note?: string | null; items?: LedgerLine[] | null; refId?: string | null; bookingId?: string | null; boothId?: string | null; tax?: LedgerTax | null; discount?: LedgerEntry["discount"]; orderNo?: number | null },
): Promise<LedgerEntry> {
  return repo.festival.ledger.insert({
    id: newId("wl"),
    listingId: run.ctx.listing.id,
    cardId: card.id,
    purse: row.purse,
    type: row.type,
    amount: row.amount,
    balanceAfter: row.balanceAfter,
    collected: row.collected ?? 0,
    method: row.method ?? null,
    ...(row.method === "split" ? { cashPart: row.cashPart ?? null } : {}),
    boothId: row.boothId !== undefined ? row.boothId : run.boothId,
    operatorId: run.ctx.user.id,
    note: row.note || null,
    items: row.items ?? null,
    refId: row.refId ?? null,
    bookingId: row.bookingId ?? null,
    day: opsDay(run.now),
    requestId: run.requestId,
    createdAt: run.now.toISOString(),
    tax: row.tax ?? null,
    discount: row.discount ?? null,
    orderNo: row.orderNo ?? null,
  });
}

/** Things that aren't money or admission (card issued / blocked / replaced, a sale made). */
export function writeOpsEvent(run: Pick<OpsRun, "ctx" | "now" | "boothId">, kind: string, ref: { cardId?: string | null; bookingId?: string | null }, data: Record<string, unknown>) {
  return repo.festival.opsEvents.insert({ id: newId("oe"), listingId: run.ctx.listing.id, kind, boothId: run.boothId, operatorId: run.ctx.user.id, cardId: ref.cardId ?? null, bookingId: ref.bookingId ?? null, data, createdAt: run.now.toISOString() });
}

/** Names for ledger / audit rows: booths by id, operators by account (their staff name first). */
export async function opsNames(ctx: OpsContext, operatorIds: string[]) {
  const [booths, staff] = await Promise.all([repo.festival.booths.listByListing(ctx.listing.id), repo.festival.staff.byListing(ctx.listing.id)]);
  const operators = new Map<string, string | null>();
  for (const id of new Set(operatorIds)) operators.set(id, staff.find((s) => s.userId === id)?.name ?? (await repo.users.byId(id))?.name ?? null);
  return {
    booth: (id: string | null) => (id ? booths.find((b) => b.id === id)?.name ?? null : null),
    operator: (id: string) => operators.get(id) ?? null,
  };
}

/**
 * Whose card this is: a real account (all their bookings), or for a phone-less walk-in just the one
 * booking it was issued against. The shared walk-in account is many strangers, so it is never used.
 */
async function cardGuest(card: WalletCard): Promise<{ userId: string } | { bookingId: string } | null> {
  // Issued against a phone-less walk-in's booking: that booking sits in the shared walk-in account, so the card
  // shows and uses only that one booking, even though the card itself now belongs to the holder's own account.
  if (card.bookingId) {
    const booking = await repo.bookings.byId(card.bookingId);
    if (booking && isSharedWalkIn(await repo.users.byId(booking.userId))) return { bookingId: booking.id };
  }
  if (card.userId) {
    const user = await repo.users.byId(card.userId);
    if (user && !isSharedWalkIn(user)) return { userId: user.id };
  }
  return card.bookingId ? { bookingId: card.bookingId } : null;
}

/** A card is linked when it belongs to a real account (never the shared walk-in one). */
async function isLinked(card: Pick<WalletCard, "userId">): Promise<boolean> {
  const u = card.userId ? await repo.users.byId(card.userId) : null;
  return !!u && !isSharedWalkIn(u);
}

/** Everything a staff screen shows for a card: money, credits, its latest ledger rows and its guest. */
export async function cardView(ctx: OpsContext, card: WalletCard, now: Date): Promise<OpsCardView> {
  const listingId = ctx.listing.id;
  const [balances, history, sessions, tickets] = await Promise.all([
    repo.festival.balances.listByCard(card.id),
    repo.festival.ledger.listByCard(card.id, 20),
    repo.listings.sessions([listingId]),
    repo.listings.ticketTypes([listingId]),
  ]);
  // A stall only sees the card's history at its own booths: what the guest spent elsewhere isn't its business.
  const recent = history.filter((r) => seesCardRow(ctx, r.boothId));
  const today = todaySession(sessions, now);
  const labels = new Map<string, string>();
  const entryKeys = entryItemKeys(tickets);
  for (const t of tickets) {
    if (t.kind === "entry" && !labels.has(t.itemKey ?? "entry")) labels.set(t.itemKey ?? "entry", t.name);
    if (t.kind === "addon" && t.itemKey && !labels.has(t.itemKey)) labels.set(t.itemKey, t.name);
    for (const c of t.includes?.credits ?? []) if (!labels.has(c.itemKey)) labels.set(c.itemKey, c.label);
  }
  const start = (sessionId: string | null) => (sessionId ? sessions.find((s) => s.id === sessionId)?.startsAt ?? "" : "~");
  const credits = balances
    .filter((b) => b.purse !== CASH_PURSE && b.balance > 0)
    .map((b) => {
      const p = parsePurse(b.purse) as { cash: false; itemKey: string; sessionId: string | null };
      return {
        purse: b.purse,
        itemKey: p.itemKey,
        label: labels.get(p.itemKey) ?? p.itemKey,
        sessionId: p.sessionId,
        dayLabel: p.sessionId ? sessions.find((s) => s.id === p.sessionId)?.label ?? null : null,
        balance: b.balance,
        validToday: p.sessionId ? p.sessionId === today?.id : today !== null,
        entry: entryKeys.includes(p.itemKey) && !!p.sessionId,
      };
    })
    .sort((a, b) => (start(a.sessionId) < start(b.sessionId) ? -1 : start(a.sessionId) > start(b.sessionId) ? 1 : a.purse < b.purse ? -1 : 1));
  const names = await opsNames(ctx, recent.map((r) => r.operatorId));
  const guest = await cardGuest(card);
  return {
    card,
    cash: balances.find((b) => b.purse === CASH_PURSE)?.balance ?? 0,
    credits,
    recent: recent.map((r) => ({ ...r, boothName: names.booth(r.boothId), operatorName: names.operator(r.operatorId) })),
    booking: guest ? await guestView(ctx, guest, now) : null,
    memberTags: (await cardTags(ctx, card)).map(tagLabel).sort(),
    linked: await isLinked(card),
  };
}

/**
 * Add money to a card's cash purse and write the ledger row. A complimentary top-up collects nothing
 * (type `comp_topup`).
 */
export async function applyTopup(run: OpsRun, card: WalletCard, wallet: WalletConfig, rawAmount: number, method: WalletMethod, note: string | null | undefined, cashPart?: number | null): Promise<LedgerEntry> {
  const amount = r2(rawAmount);
  if (amount <= 0) throw badRequest("Enter an amount to add");
  if (amount < wallet.minTopup) throw opsError("topup_too_small", `The smallest top-up is ₹${wallet.minTopup}`, { minTopup: wallet.minTopup });
  if (amount > wallet.maxTopup) throw opsError("topup_too_large", `The largest top-up is ₹${wallet.maxTopup}`, { maxTopup: wallet.maxTopup });
  // Judge the cap on what the purse holds AFTER the atomic add (never on a balance read beforehand); throwing undoes the add.
  const balance = await repo.festival.balances.credit(card.id, CASH_PURSE, amount);
  if (balance > wallet.maxBalance) {
    const before = r2(balance - amount);
    throw opsError("max_balance", `A card can hold up to ₹${wallet.maxBalance}. This one has ₹${before}.`, { balance: before, maxBalance: wallet.maxBalance, room: Math.max(0, r2(wallet.maxBalance - before)) });
  }
  const comp = method === "complimentary";
  return writeLedger(run, card, { purse: CASH_PURSE, type: comp ? "comp_topup" : "topup", amount, balanceAfter: balance, collected: comp ? 0 : amount, method, cashPart: checkedCash(method, cashPart, amount), note });
}

/**
 * Move units from entitlements onto a card as credits: consume the entitlement, write a
 * `load_card` redemption, add to the item purse (dated for a day's add-on or entry, undated for pass
 * credits) and write a `credit_load` ledger row carrying what each unit cost when it was bought.
 * Add-ons always; entry only when the event keeps entry on the card (`entryMode` card / both).
 *
 * `trusted` skips the ownership check (a sale putting what was just bought onto the card the buyer
 * is holding). Otherwise the add-on must belong to the card's guest: the same account, or for a
 * phone-less walk-in the same booking. A card not linked to anyone yet becomes that guest's card.
 * Returns the card (re-read when it was linked).
 */
export async function applyCreditLoad(run: OpsRun, card: WalletCard, picks: { entitlementId: string; qty: number }[], opts: { trusted?: boolean } = {}): Promise<WalletCard> {
  const listingId = run.ctx.listing.id;
  const merged = new Map<string, number>();
  for (const p of picks) merged.set(p.entitlementId, (merged.get(p.entitlementId) ?? 0) + p.qty);
  const entryMode = merged.size ? await freshEntryMode(run.ctx) : "qr";
  for (const [entitlementId, qty] of merged) {
    const e = await repo.festival.entitlements.byId(entitlementId);
    if (!e || e.listingId !== listingId) throw notFound("That add-on wasn't found for this event");
    if (e.kind === "entry" ? !entryOnCard(entryMode) || !e.sessionId : e.kind !== "addon") throw opsError("not_an_addon", "Only add-ons can be put on a card. Entry is checked at the gate.");
    const booking = await repo.bookings.byId(e.bookingId);
    if (!booking || !ENTITLED.includes(booking.status)) throw opsError("booking_invalid", "That booking isn't confirmed");
    if ((booking.amountDue ?? 0) > 0) throw opsError("payment_due", `₹${booking.amountDue} is still to be paid on booking ${booking.code}. Collect it first.`, { amountDue: booking.amountDue, bookingId: booking.id });
    const owner = await repo.users.byId(e.userId);
    const shared = isSharedWalkIn(owner);
    if (!opts.trusted) {
      const guest = await cardGuest(card);
      if (!guest) card = (await repo.festival.cards.update(card.id, { bookingId: e.bookingId, userId: shared ? null : e.userId })) ?? card;
      else if ("userId" in guest ? shared || e.userId !== guest.userId : e.bookingId !== guest.bookingId) throw opsError("not_card_guest", "That add-on belongs to a different guest than this card");
    }
    if (!(await repo.festival.entitlements.consume(e.id, qty))) {
      const remaining = Math.max(0, e.qty - e.used);
      throw opsError("not_enough_left", remaining ? `Only ${remaining} × ${e.label} left to load` : `${e.label} has already been used or loaded`, { remaining, entitlementId: e.id });
    }
    await repo.festival.redemptions.insert({ id: newId("rd"), entitlementId: e.id, bookingId: e.bookingId, listingId, kind: "load_card", qty, boothId: run.boothId, operatorId: run.ctx.user.id, cardId: card.id, day: opsDay(run.now), requestId: run.requestId, createdAt: run.now.toISOString() });
    const purse = itemPurse(e.itemKey, e.sessionId);
    const balance = await repo.festival.balances.credit(card.id, purse, qty);
    await writeLedger(run, card, { purse, type: "credit_load", amount: qty, balanceAfter: balance, items: [{ itemId: null, name: e.label, qty, unitPrice: entitlementUnitPrice(booking, e) }], note: e.source === "pass" ? "Included in pass" : null, bookingId: e.bookingId });
  }
  return card;
}

/**
 * Two requests issuing the same card number at once: the second insert fails on the unique index
 * (which aborts its transaction, so it can't be handled inside). Outside it, answer what really
 * happened: the stored result when it was a retry of the same request, else `card_exists`.
 */
async function settleDuplicateCard<T>(ctx: OpsContext, key: string, uid: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (e) {
    if (e instanceof ServiceError) throw e;
    const done = await repo.festival.opsRequests.get(ctx.listing.id, key);
    if (done && done.result != null) return done.result as T;
    if (await repo.festival.cards.byUid(ctx.listing.id, uid)) throw opsError("card_exists", "That card is already issued for this event");
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Look up
// ---------------------------------------------------------------------------

export async function getCard(ctx: OpsContext, uid: string, now = new Date()): Promise<OpsCardView> {
  assertAnyOps(ctx, LOOKUP_PERMISSIONS);
  return cardView(ctx, await loadCard(ctx, uid), now);
}

// ---------------------------------------------------------------------------
// Issue
// ---------------------------------------------------------------------------

/**
 * Give a guest a card: optionally linked to their booking, with add-ons loaded and money added in the
 * same step. `expectedTotal` is the money the operator collects: the card fee plus the top-up, each
 * counted as 0 when its method is complimentary.
 */
export async function issueCard(ctx: OpsContext, input: z.infer<typeof OpsIssueCardSchema>, now = new Date()): Promise<OpsCardView> {
  assertOps(ctx, "issue_card", input.boothId);
  if (input.topup?.method === "complimentary") assertOps(ctx, "comp_topup");
  const listingId = ctx.listing.id;
  // Every card belongs to a person. The typed number's account is found (or made) up front; see accountForPhone.
  const typed = input.holderPhone ? await accountForPhone(ctx, input.holderPhone, input.holderName) : null;
  return settleDuplicateCard(ctx, input.idempotencyKey, input.uid, () =>
    withOpsRequest(ctx, input.idempotencyKey, "issue_card", async () => {
      const booth = await runBooth(ctx, input.boothId);
      const run: OpsRun = { ctx, now, requestId: input.idempotencyKey, boothId: booth?.id ?? null };
      const wallet = await freshWallet(ctx);
      if (!wallet.enabled) throw opsError("wallet_disabled", "Tap cards aren't switched on for this event");
      if (await repo.festival.cards.byUid(listingId, input.uid)) throw opsError("card_exists", "That card is already issued for this event");

      const fee = r2(wallet.cardFee);
      if (fee > 0) await assertVersion(ctx, input.version, now);
      if (fee > 0 && !input.feeMethod) throw opsError("fee_method_required", `Choose how the ₹${fee} card fee was paid`);
      const feeCollected = fee > 0 && input.feeMethod !== "complimentary" ? fee : 0;
      const topupCollected = input.topup && input.topup.method !== "complimentary" ? r2(input.topup.amount) : 0;
      await assertTotal(ctx, input.expectedTotal, r2(feeCollected + topupCollected), now);

      // Paid part cash, part UPI: one cash figure for everything collected. It covers the fee first, then the top-up, so each
      // row says how its own money came in (a row paid wholly one way is that method, not a split).
      const feeSplit = feeCollected > 0 && input.feeMethod === "split" ? feeCollected : 0;
      const topupSplit = input.topup?.method === "split" ? topupCollected : 0;
      let cashLeft = feeSplit + topupSplit > 0 ? checkedCash("split", input.cashPart, r2(feeSplit + topupSplit))! : 0;
      const paidBy = (method: WalletMethod, amount: number): { method: WalletMethod; cashPart: number | null } => {
        if (method !== "split" || amount <= 0) return { method, cashPart: null };
        const cash = Math.min(cashLeft, amount);
        cashLeft = r2(cashLeft - cash);
        return cash <= 0 ? { method: "upi", cashPart: null } : sameMoney(cash, amount) ? { method: "cash", cashPart: null } : { method, cashPart: cash };
      };

      let userId: string | null = null;
      let holderName = input.holderName || null;
      let holderPhone = input.holderPhone || null;
      if (input.bookingId) {
        const booking = await repo.bookings.byId(input.bookingId);
        if (!booking || booking.listingId !== listingId) throw notFound("Booking not found for this event");
        if (!ENTITLED.includes(booking.status)) throw opsError("booking_invalid", "That booking isn't confirmed");
        const owner = await repo.users.byId(booking.userId);
        const shared = isSharedWalkIn(owner);
        // The booking's own account, unless it is the shared walk-in account (many strangers): then the number below decides.
        userId = shared || !owner ? null : owner.id;
        holderName ??= booking.attendee?.name || (shared ? null : owner?.name ?? null) || null;
        holderPhone ??= phoneKey(booking.attendee?.phone) || (shared ? null : phoneKey(owner?.phone)) || null;
      }
      // No account from the booking: the card goes to the person whose number it carries. No number, no card.
      if (!userId) {
        const holder = typed ?? (holderPhone ? await repo.users.byPhone(holderPhone) : null);
        if (!holder) throw opsError("phone_required", "Enter the card holder's mobile number. Every card belongs to a person.");
        userId = holder.id;
        holderPhone ??= holder.phone;
        holderName ??= holder.name ?? null;
      }
      let card = await repo.festival.cards.insert({ id: newId("wc"), listingId, uid: input.uid, userId, bookingId: input.bookingId ?? null, holderName, holderPhone, status: "active", issuedBy: ctx.user.id, issuedBoothId: run.boothId, issuedAt: now.toISOString(), replacedById: null });
      if (fee > 0) await writeLedger(run, card, { purse: CASH_PURSE, type: "card_fee", amount: 0, balanceAfter: 0, collected: feeCollected, ...paidBy(input.feeMethod!, feeCollected), note: input.note, bookingId: card.bookingId });
      if (input.topup) {
        const by = paidBy(input.topup.method, topupCollected);
        await applyTopup(run, card, wallet, input.topup.amount, by.method, input.note, by.cashPart);
      }
      if (input.loadCredits?.length) card = await applyCreditLoad(run, card, input.loadCredits);
      await writeOpsEvent(run, "card_issued", { cardId: card.id, bookingId: card.bookingId }, { uid: card.uid, fee, feeCollected, feeMethod: fee > 0 ? input.feeMethod ?? null : null, ...(input.cashPart != null ? { cashPart: input.cashPart } : {}), topup: input.topup ? r2(input.topup.amount) : 0, note: input.note || null, requestId: run.requestId });
      return cardView(ctx, card, now);
    }),
  );
}

// ---------------------------------------------------------------------------
// Load add-on credits
// ---------------------------------------------------------------------------

export async function loadCredits(ctx: OpsContext, uid: string, input: z.infer<typeof OpsLoadCreditsSchema>, now = new Date()): Promise<OpsCardView> {
  assertOps(ctx, "issue_card", input.boothId);
  return withOpsRequest(ctx, input.idempotencyKey, "load_credits", async () => {
    const booth = await runBooth(ctx, input.boothId);
    const run: OpsRun = { ctx, now, requestId: input.idempotencyKey, boothId: booth?.id ?? null };
    const card = await loadCard(ctx, uid);
    await assertCardUsable(card);
    return cardView(ctx, await applyCreditLoad(run, card, input.credits), now);
  });
}

// ---------------------------------------------------------------------------
// Top up
// ---------------------------------------------------------------------------

export async function topupCard(ctx: OpsContext, uid: string, input: z.infer<typeof OpsTopupSchema>, now = new Date()): Promise<OpsCardView> {
  assertOps(ctx, "topup", input.boothId);
  if (input.method === "complimentary") assertOps(ctx, "comp_topup");
  return withOpsRequest(ctx, input.idempotencyKey, "topup", async () => {
    const booth = await runBooth(ctx, input.boothId);
    const run: OpsRun = { ctx, now, requestId: input.idempotencyKey, boothId: booth?.id ?? null };
    const wallet = await freshWallet(ctx);
    if (!wallet.enabled) throw opsError("wallet_disabled", "Tap cards aren't switched on for this event");
    const card = await loadCard(ctx, uid);
    await assertCardUsable(card);
    await applyTopup(run, card, wallet, input.amount, input.method, input.note, input.cashPart);
    return cardView(ctx, card, now);
  });
}

// ---------------------------------------------------------------------------
// Charge (F&B) and use a credit (activities)
// ---------------------------------------------------------------------------

/**
 * Take money from a card at an F&B booth. Items are priced here, by id, from that booth's active
 * menu; only the `cash` purse is ever debited (item credits are not money). A short card answers
 * `insufficient_balance` unless `topupShortfall` says how the difference was just collected: then
 * exactly the difference is added and the charge goes through, in this one request.
 */
/** The event's active discount rules for card payments at stalls. */
export const stallRules = async (listingId: string, hostId: string): Promise<DiscountRule[]> =>
  (await repo.discounts.rules.forSale(hostId)).filter((r) => r.target === "stall" && r.hostId === hostId && r.listingId === listingId);

/**
 * The member tags of whoever holds this card, with this organiser. The card's own phone number first;
 * otherwise the account it was issued to, unless that is the shared walk-in account (many people).
 * A card with no phone number has no tags.
 */
export async function cardPhone(card: Pick<WalletCard, "holderPhone" | "userId">): Promise<string | null> {
  const own = phoneKey(card.holderPhone);
  if (own || !card.userId) return own;
  const u = await repo.users.byId(card.userId);
  return u && !isSharedWalkIn(u) ? phoneKey(u.phone) : null;
}
export const cardTags = async (ctx: OpsContext, card: Pick<WalletCard, "holderPhone" | "userId">): Promise<string[]> => tagKeysFor(ctx, await cardPhone(card));

/**
 * Link a card that has no person behind it (issued before every card needed one) to the holder's
 * mobile number: their account is found or created, and the card then counts as theirs. A card that
 * already belongs to someone is not moved: that is a replacement, not a relink.
 */
export async function linkCardHolder(ctx: OpsContext, uid: string, input: z.infer<typeof OpsCardHolderSchema>, now = new Date()): Promise<OpsCardView> {
  assertAnyOps(ctx, TAG_PERMISSIONS);
  const holder = await accountForPhone(ctx, input.phone, input.name);
  return repo.transaction(async () => {
    const card = await loadCard(ctx, uid);
    const current = card.userId ? await repo.users.byId(card.userId) : null;
    if (current && !isSharedWalkIn(current) && current.id !== holder.id) throw opsError("card_has_holder", "This card already belongs to someone else. Replace the card instead.");
    const updated = (await repo.festival.cards.update(card.id, { userId: holder.id, holderPhone: holder.phone, holderName: input.name?.trim() || card.holderName || holder.name || null }))!;
    await writeOpsEvent({ ctx, now, boothId: null }, "card_linked", { cardId: card.id, bookingId: card.bookingId }, { uid: card.uid, summary: `Card ${card.uid} linked to its holder` });
    return cardView(ctx, updated, now);
  });
}

/**
 * Give a member tag to the card's holder, or take it away, from the staff portal. The tag sits on the
 * person's phone number (not on the plastic), so it follows them to a replacement card and to online
 * bookings. Staff can only give tags the organiser already uses.
 */
export async function setCardTag(ctx: OpsContext, uid: string, input: z.infer<typeof OpsCardTagSchema>, now = new Date()): Promise<OpsCardView> {
  assertAnyOps(ctx, TAG_PERMISSIONS);
  return repo.transaction(async () => {
    const card = await loadCard(ctx, uid);
    const tag = tagKey(input.tag);
    if (!(await knownTags(ctx.host.id)).includes(tag)) throw badRequest("That tag doesn't exist. The organiser adds tags under Discounts.");
    const phone = await cardPhone(card);
    if (!phone) throw opsError("phone_required", "This card isn't linked to a person yet. Add the holder's mobile number first.");
    if (input.on) await repo.discounts.tags.add({ hostId: ctx.host.id, phone, tag, name: card.holderName ?? null, createdAt: now.toISOString() }, ctx.user.id);
    else await repo.discounts.tags.remove(ctx.host.id, phone, tag);
    await writeOpsEvent({ ctx, now, boothId: null }, "member_tag", { cardId: card.id, bookingId: card.bookingId }, { uid: card.uid, summary: `Member tag ${input.on ? "given" : "removed"}: ${tagLabel(tag)} · card ${card.uid}` });
    return cardView(ctx, card, now);
  });
}

export async function chargeCard(ctx: OpsContext, uid: string, input: z.infer<typeof OpsChargeSchema>, now = new Date()): Promise<OpsChargeResult> {
  assertOps(ctx, "charge", input.boothId);
  const picked = new Map<string, number>();
  for (const i of input.items ?? []) picked.set(i.itemId, (picked.get(i.itemId) ?? 0) + i.qty);
  if (!picked.size && input.customAmount === undefined) throw badRequest("Pick at least one item or enter an amount");
  return withOpsRequest(ctx, input.idempotencyKey, "charge", async () => {
    const booth = await opsBooth(ctx, input.boothId, "charge");
    if (booth.type !== FNB) throw opsError("wrong_booth", `${booth.name} doesn't take card payments`);
    if (input.customAmount !== undefined && !booth.allowCustomAmount) throw opsError("custom_amount_not_allowed", `${booth.name} only charges for menu items`);
    const run: OpsRun = { ctx, now, requestId: input.idempotencyKey, boothId: booth.id };
    const card = await loadCard(ctx, uid);
    await assertCardUsable(card);

    const lines: LedgerLine[] = [];
    if (picked.size) {
      await assertVersion(ctx, input.version, now);
      const menu = await repo.festival.boothItems.byIds([...picked.keys()]);
      for (const [itemId, qty] of picked) {
        const item = menu.find((m) => m.id === itemId);
        if (item && item.boothId !== booth.id) throw badRequest(`${item.name} isn't on ${booth.name}'s menu`);
        // Taken off the menu since the device last looked: its list is out of date.
        if (!item || !item.active) throw await staleCatalog(ctx, now, "The menu changed. Check the order and confirm again.");
        lines.push({ itemId: item.id, name: item.name, qty, unitPrice: item.price });
      }
    }
    if (input.customAmount !== undefined) lines.push({ itemId: null, name: "Custom amount", qty: 1, unitPrice: r2(input.customAmount) });
    // The stall's GST as it is right now. A device still showing the old setting sent another total and is told to re-price.
    const listed = r2(lines.reduce((s, l) => s + l.qty * l.unitPrice, 0));
    if (listed <= 0) throw badRequest("There is nothing to charge");
    // Discounts: the screen priced the order before it saw the card, so it can only know the rules that are
    // for everyone. Its total is checked against exactly that; then the card holder's member tags are added,
    // which can only make the bill smaller. Discount first, the stall's GST on what is left.
    const where = { listingId: ctx.listing.id, hostId: ctx.host.id };
    const rules = await stallRules(ctx.listing.id, ctx.host.id);
    const open = priceStallBill(listed, booth, rules, where);
    const priced = priceStallBill(listed, booth, rules, where, rules.some((r) => r.audience === "tag") ? await cardTags(ctx, card) : []);
    const total = priced.total;
    // This card's holder gets a member discount the screen couldn't know about: nothing is taken yet. The screen
    // shows the discount and the new total, and the operator confirms once (the same request, with the new total).
    if (!sameMoney(open.total, total) && sameMoney(input.expectedTotal, open.total))
      throw opsError("discount_applies", `${priced.discount!.name}: ₹${priced.discount!.amount} off. New total ₹${total}.`, {
        discount: priced.discount, listed, was: open.total, total, gst: priced.gst, balance: await repo.festival.balances.get(card.id, CASH_PURSE), memberTags: (await cardTags(ctx, card)).map(tagLabel).sort(), holderName: card.holderName,
      });
    await assertTotal(ctx, input.expectedTotal, total, now);
    const tax: LedgerTax | null = booth.gstRate > 0 ? { rate: booth.gstRate, inclusive: booth.gstInclusive, taxable: priced.taxable, gst: priced.gst } : null;

    // A discount can bring the bill to nothing: the sale is still recorded, and no money moves.
    const after = total > 0 ? await repo.festival.balances.debit(card.id, CASH_PURSE, total) : await repo.festival.balances.get(card.id, CASH_PURSE);
    if (after === null) {
      const balance = await repo.festival.balances.get(card.id, CASH_PURSE);
      const shortBy = r2(total - balance);
      // A stall never takes money to make up the difference: only a top-up counter adds balance.
      throw opsError("insufficient_balance", `Not enough on the card: ₹${balance} available, ₹${shortBy} short`, { balance, shortBy, total, discount: priced.discount });
    }
    // Taken last, once nothing can fail: a refused charge doesn't use up a number (the transaction would undo it anyway).
    const orderNo = await repo.festival.booths.nextOrderNo(booth.id);
    const entry = await writeLedger(run, card, { purse: CASH_PURSE, type: "charge", amount: total > 0 ? -total : 0, balanceAfter: after, items: lines, note: input.note, bookingId: card.bookingId, tax, discount: priced.discount, orderNo });
    return { entry, card: await cardView(ctx, card, now) };
  });
}

/**
 * What a card short of credits can buy at this booth on the same tap, at counter price: at a stall the
 * booth's add-on (today's dated one first, else an undated one); at a gate today's entry. Null when
 * there is none to sell.
 */
async function boothProduct(ctx: OpsContext, booth: { type: string; itemKey: string | null }, keys: string[], todayId: string | null): Promise<{ name: string; itemKey: string; sessionId: string | null; unitPrice: number } | null> {
  const kind = booth.type === GATE ? "entry" : "addon";
  const tickets = (await repo.listings.ticketTypes([ctx.listing.id])).filter((t) => t.kind === kind && keys.includes(t.itemKey ?? "entry") && t.channel !== "online");
  const t = (todayId ? tickets.find((x) => x.sessionId === todayId) : undefined) ?? (kind === "addon" ? tickets.find((x) => !x.sessionId) : undefined);
  if (!t) return null;
  return { name: t.name, itemKey: t.itemKey ?? "entry", sessionId: t.sessionId, unitPrice: r2(t.counterPrice ?? t.price) };
}

/**
 * A tap at an event stall or an entry gate: take the right credits from the card, or refuse.
 *
 * - Stall (`activity`): the booth's item only. Today's dated credit first, then the undated (pass) one.
 * - Gate (`gate`, when the event keeps entry on the card): today's entry credits only. A card can hold
 *   several for the same day; `qty` people walk in on one tap.
 * `qty` left out = the booth's `creditsPerTap`.
 *
 * A card holding too few is refused with `no_credit` and nothing is taken, unless the booth has
 * `buyWhenShort`: then the rest are bought on the same tap with the card's money, at the price set right
 * now (a `charge` on the cash purse at counter price, a `credit_load` of the units bought whose `refId`
 * is that charge, then the `credit_use`). Not enough money either: nothing is taken.
 * Every unit taken is a `credit_use` ledger row at this booth.
 */
export async function useCredit(ctx: OpsContext, uid: string, input: z.infer<typeof OpsUseCreditSchema>, now = new Date()): Promise<OpsUseCreditResult> {
  // A gate is worked with the gate permission; a stall with the stall one. Checked again against the booth inside.
  assertAnyOps(ctx, ["charge", "scan"]);
  return withOpsRequest(ctx, input.idempotencyKey, "use_credit", async () => {
    const found = await repo.festival.booths.byId(input.boothId);
    const gate = found?.type === GATE;
    const booth = await opsBooth(ctx, input.boothId, gate ? "scan" : "charge");
    assertOps(ctx, gate ? "scan" : "charge", booth.id);
    if (gate ? !entryOnCard(await freshEntryMode(ctx)) : booth.type !== ACTIVITY || !booth.itemKey) throw opsError("wrong_booth", gate ? `${booth.name} admits by ticket QR: scan the booking instead` : `${booth.name} doesn't take activity credits`);
    const run: OpsRun = { ctx, now, requestId: input.idempotencyKey, boothId: booth.id };
    const card = await loadCard(ctx, uid);
    await assertCardUsable(card);
    const today = todaySession(await repo.listings.sessions([ctx.listing.id]), now);
    const what = gate ? "entry" : booth.name;
    if (gate && !today) throw opsError("no_credit", "The event isn't on today, so nobody can be let in", { available: 0, gate: true, asked: input.qty ?? booth.creditsPerTap ?? 1 });
    const keys = gate ? entryItemKeys(await repo.listings.ticketTypes([ctx.listing.id])) : [booth.itemKey!];
    // Dated for today first; undated (pass credits) after, and never at a gate: entry is always for a day.
    const purses = [...(today ? keys.map((k) => itemPurse(k, today.id)) : []), ...(gate ? [] : keys.map((k) => itemPurse(k)))];
    const qty = input.qty ?? booth.creditsPerTap ?? 1;
    let left = qty;
    let available = 0;
    const label = gate ? `Entry${today ? ` · ${today.label}` : ""}` : booth.name;
    const take = async (purse: string, n: number) => {
      const after = await repo.festival.balances.debit(card.id, purse, n);
      if (after === null) return false;
      await writeLedger(run, card, { purse, type: "credit_use", amount: -n, balanceAfter: after, items: [{ itemId: null, name: label, qty: n, unitPrice: 0 }], bookingId: card.bookingId });
      return true;
    };
    // Counted before anything is taken, so a refusal can say what the card really holds.
    const held = new Map<string, number>();
    for (const purse of purses) {
      const have = await repo.festival.balances.get(card.id, purse);
      held.set(purse, have);
      available += have;
    }
    const plural = (n: number) => `${n} credit${n === 1 ? "" : "s"}`;
    const noCredit = (extra: Record<string, unknown> = {}, why?: string) =>
      opsError("no_credit", why ?? (available > 0 ? `Only ${plural(available)} for ${what} on this card${gate ? " today" : ""}: ${qty} asked for` : gate ? `No entry for today (${today!.label}) on this card` : `No credit for ${what} on this card today`), { available, asked: qty, gate, ...extra });
    // Nothing is taken unless the whole tap can go through: either the card holds enough, or it may buy the rest.
    if (available < qty && !booth.buyWhenShort) throw noCredit();
    for (const purse of purses) {
      const n = Math.min(held.get(purse) ?? 0, left);
      if (n <= 0) continue;
      // Lost a race for the same credit: stop here and refuse below (which undoes anything taken so far).
      if (!(await take(purse, n))) break;
      left -= n;
    }

    let bought: OpsUseCreditResult["bought"] = null;
    if (left > 0) {
      const product = booth.buyWhenShort ? await boothProduct(ctx, booth, keys, today?.id ?? null) : null;
      if (!product) throw noCredit();
      const amount = r2(product.unitPrice * left);
      const cash = amount > 0 ? await repo.festival.balances.debit(card.id, CASH_PURSE, amount) : await repo.festival.balances.get(card.id, CASH_PURSE);
      if (cash === null) {
        const balance = await repo.festival.balances.get(card.id, CASH_PURSE);
        const shortBy = r2(amount - balance);
        throw noCredit({ unitPrice: product.unitPrice, toBuy: left, amount, balance, shortBy }, `${available > 0 ? `Only ${plural(available)}` : "No credit"} for ${what}, and not enough money to buy ${left === 1 ? "one" : left}: ₹${amount} needed, ₹${balance} on the card`);
      }
      const line = { itemId: null, name: product.name, qty: left, unitPrice: product.unitPrice };
      const charge = await writeLedger(run, card, { purse: CASH_PURSE, type: "charge", amount: -amount, balanceAfter: cash, items: [line], bookingId: card.bookingId });
      const purse = itemPurse(product.itemKey, product.sessionId);
      const loaded = await repo.festival.balances.credit(card.id, purse, left);
      await writeLedger(run, card, { purse, type: "credit_load", amount: left, balanceAfter: loaded, items: [line], refId: charge.id, bookingId: card.bookingId });
      if (!(await take(purse, left))) throw new ServiceError(409, "conflict", "The card was used just now. Try again.");
      bought = { qty: left, unitPrice: product.unitPrice, amount };
    }
    let leftToday = 0;
    for (const purse of purses) leftToday += await repo.festival.balances.get(card.id, purse);
    return { ...(await cardView(ctx, card, now)), bought, taken: { qty, label, leftToday } };
  });
}

// ---------------------------------------------------------------------------
// Block, replace, refund
// ---------------------------------------------------------------------------

/** Block or unblock a card. Has no idempotency key: repeating it changes nothing (and writes nothing). */
export async function blockCard(ctx: OpsContext, uid: string, input: z.infer<typeof OpsBlockCardSchema>, now = new Date()): Promise<OpsCardView> {
  assertOps(ctx, "issue_card");
  return repo.transaction(async () => {
    const card = await loadCard(ctx, uid);
    if (card.status === "replaced") await assertCardUsable(card);
    const status = input.blocked ? "blocked" : "active";
    if (card.status === status) return cardView(ctx, card, now);
    const updated = (await repo.festival.cards.update(card.id, { status }))!;
    await writeOpsEvent({ ctx, now, boothId: null }, input.blocked ? "card_blocked" : "card_unblocked", { cardId: card.id, bookingId: card.bookingId }, { uid: card.uid, note: input.note || null });
    return cardView(ctx, updated, now);
  });
}

/**
 * Lost or damaged card: issue a new one to the same guest and move every purse across
 * (`transfer_out` on the old card, `transfer_in` on the new). The old card becomes `replaced`.
 * A blocked card can be replaced (that is the usual order: block when reported lost, replace at the desk).
 */
export async function replaceCard(ctx: OpsContext, uid: string, input: z.infer<typeof OpsReplaceCardSchema>, now = new Date()): Promise<OpsCardView> {
  assertOps(ctx, "issue_card");
  const listingId = ctx.listing.id;
  return settleDuplicateCard(ctx, input.idempotencyKey, input.newUid, () =>
    withOpsRequest(ctx, input.idempotencyKey, "replace_card", async () => {
      const run: OpsRun = { ctx, now, requestId: input.idempotencyKey, boothId: null };
      const old = await loadCard(ctx, uid);
      if (old.status === "replaced") await assertCardUsable(old);
      if (input.newUid === old.uid) throw badRequest("Tap the NEW card: that's the card being replaced");
      if (await repo.festival.cards.byUid(listingId, input.newUid)) throw opsError("card_exists", "That card is already issued for this event");
      const fresh = await repo.festival.cards.insert({ id: newId("wc"), listingId, uid: input.newUid, userId: old.userId, bookingId: old.bookingId, holderName: old.holderName, holderPhone: old.holderPhone, status: "active", issuedBy: ctx.user.id, issuedBoothId: null, issuedAt: now.toISOString(), replacedById: null });
      const moved: Record<string, number> = {};
      for (const b of await repo.festival.balances.listByCard(old.id)) {
        if (b.balance <= 0) continue;
        const left = await repo.festival.balances.debit(old.id, b.purse, b.balance);
        if (left === null) throw new ServiceError(409, "conflict", "The card was used just now. Try again.");
        const out = await writeLedger(run, old, { purse: b.purse, type: "transfer_out", amount: -b.balance, balanceAfter: left, note: input.note, bookingId: old.bookingId });
        const got = await repo.festival.balances.credit(fresh.id, b.purse, b.balance);
        await writeLedger(run, fresh, { purse: b.purse, type: "transfer_in", amount: b.balance, balanceAfter: got, note: input.note, refId: out.id, bookingId: old.bookingId });
        moved[b.purse] = b.balance;
      }
      await repo.festival.cards.update(old.id, { status: "replaced", replacedById: fresh.id });
      await writeOpsEvent(run, "card_replaced", { cardId: fresh.id, bookingId: old.bookingId }, { oldUid: old.uid, oldCardId: old.id, newUid: fresh.uid, moved, note: input.note || null, requestId: run.requestId });
      return cardView(ctx, fresh, now);
    }),
  );
}

/**
 * Undo a charge or a credit use: the same amount goes back to the same purse, once. If the card was
 * replaced since, it goes to the card that holds its balances now. Money is never handed back here.
 */
/**
 * A food order, to print its kitchen ticket again (or the VOID slip of its refund). Anyone who could
 * see it elsewhere may: staff who look up cards or give refunds, and the stall's own staff.
 */
export async function orderEntry(ctx: OpsContext, entryId: string): Promise<LedgerEntry> {
  const entry = await repo.festival.ledger.byId(entryId);
  if (!entry || entry.listingId !== ctx.listing.id || entry.orderNo == null) throw notFound("That order wasn't found for this event");
  const atStall = ctx.permissions.includes("charge") && !!entry.boothId && canWorkBooth(ctx, entry.boothId);
  if (!atStall && !ctx.permissions.includes("lookup") && !ctx.permissions.includes("refund")) assertOps(ctx, "charge", entry.boothId);
  return entry;
}

export async function refundEntry(ctx: OpsContext, entryId: string, input: z.infer<typeof OpsRefundSchema>, now = new Date()): Promise<OpsCardView> {
  assertAnyOps(ctx, ["refund", "topup", "charge"]);
  return withOpsRequest(ctx, input.idempotencyKey, "refund", async () => {
    const entry = await repo.festival.ledger.byId(entryId);
    if (!entry || entry.listingId !== ctx.listing.id) throw notFound("That entry wasn't found for this event");
    // With `refund` or `topup`: anything. With only `charge`: what was sold at a booth they work.
    if (!canRefundAt(ctx, entry.boothId)) throw forbidden("You can only refund what was sold at your own booth");
    if (entry.type !== "charge" && entry.type !== "credit_use") throw opsError("not_refundable", "Only a charge or a used credit can be refunded");
    if ((await repo.festival.ledger.byRef(entry.id)).some((r) => r.type === "refund")) throw opsError("already_refunded", "That was already refunded");
    let card = await repo.festival.cards.byId(entry.cardId);
    for (let hops = 0; card?.status === "replaced" && card.replacedById && hops < 20; hops++) card = await repo.festival.cards.byId(card.replacedById);
    if (!card) throw opsError("card_not_found", "The card for that entry wasn't found");
    await assertCardUsable(card);
    const amount = Math.abs(entry.amount);
    if (amount <= 0) throw opsError("not_refundable", "There is nothing to refund on that entry");
    // Booth staff see the refund against the booth that made the sale.
    const run: OpsRun = { ctx, now, requestId: input.idempotencyKey, boothId: entry.boothId };
    const balance = await repo.festival.balances.credit(card.id, entry.purse, amount);
    await writeLedger(run, card, { purse: entry.purse, type: "refund", amount, balanceAfter: balance, items: entry.items, note: input.note, refId: entry.id, bookingId: entry.bookingId, tax: entry.tax, discount: entry.discount, orderNo: entry.orderNo });
    return cardView(ctx, card, now);
  });
}
