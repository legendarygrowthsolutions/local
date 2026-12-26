import { counterRules } from "@/lib/discounts/engine";
import { knownTags } from "./tags";
import "server-only";
import { publicVendor } from "@/lib/festival/vendor";
import type { OpsPermission, OpsState } from "@/contracts";
import { repo } from "@/repositories";
import { festivalSaleItems } from "@/lib/festival/cart";
import { forbidden, ServiceError } from "../errors";
import { loadInventory } from "../inventory";
import { canWorkBooth, type OpsContext } from "./ops-context";
import { dayEndsOf, entryItemKeys, festivalOf, sessionDay, todaySession } from "./config";

/**
 * What a staff device needs to draw its screens and price a cart: the operator's permissions and
 * booths, menus, counter prices and the catalogue version they belong to (see "Stale prices" in
 * contracts/festival). Also the helpers every staff action shares.
 */

export const r2 = (n: number) => Math.round(n * 100) / 100;
/** Compare money in whole paise, never as floats. */
export const paise = (n: number) => Math.round(n * 100);
export const sameMoney = (a: number, b: number) => paise(a) === paise(b);

/**
 * Every error code the staff API answers with beyond the generic ones (`unauthorized` 401,
 * `forbidden` 403, `not_found` 404, `bad_request` 400, `validation` 422, `bad_origin` 403) and the
 * order problems `buildFestivalLines` reports on a sale (`sold_out`, `session_unavailable`,
 * `pass_tier_unavailable`, 409). The staff screens switch on these.
 */
export const OPS_ERRORS = {
  /** 403: signed in, but not on this event's team. */
  not_staff: 403,
  /** 409: prices / options changed, or the total differs. `error.state` is the fresh `OpsState`. Nothing was changed. */
  stale_catalog: 409,
  /** 409 (from `withOpsRequest`): the key was used for a different kind of action / is being processed right now. */
  idempotency_mismatch: 409,
  request_in_progress: 409,
  /** 409: the event has no tap-card wallet switched on. */
  wallet_disabled: 409,
  /** 404: no card with that number has been issued for this event. */
  card_not_found: 404,
  /** 409: that card number is already issued for this event. */
  card_exists: 409,
  /** 409: the card is blocked. */
  card_blocked: 409,
  /** 409: the card was replaced; `error.replacementUid` is the card that holds its balances now. */
  card_replaced: 409,
  /** 409: `{ balance, shortBy }`. Nothing was changed. */
  insufficient_balance: 409,
  /** 409: the card holds no usable credit for this booth's activity; `{ available }`. */
  no_credit: 409,
  /** 409: this booth can't do that (charging at a non-F&B booth, using credits at a non-activity booth). */
  wrong_booth: 409,
  /** 400: the booth doesn't take typed amounts. */
  custom_amount_not_allowed: 400,
  /** 400: below the wallet's minimum top-up; `{ minTopup }`. */
  topup_too_small: 400,
  /** 400: above the wallet's maximum top-up; `{ maxTopup }`. */
  topup_too_large: 400,
  /** 409: the card would hold more than the wallet allows; `{ balance, maxBalance, room }`. */
  max_balance: 409,
  /** 400: the event charges a card fee and no `feeMethod` was sent. */
  fee_method_required: 400,
  /** 409: the booking still has money to collect; `{ amountDue }`. */
  payment_due: 409,
  /** 409: the booking is cancelled / unpaid / not for this event. */
  booking_invalid: 409,
  /** 409: the entitlement isn't an entry for today's session. */
  not_valid_today: 409,
  /** 409: fewer units left than asked for (admissions or add-on credits); `{ remaining }`. */
  not_enough_left: 409,
  /** 400: only add-ons can be put on a card. */
  not_an_addon: 400,
  /** 403: the add-on belongs to a different guest than the card. */
  not_card_guest: 403,
  /** 400: only charges and credit uses can be refunded. */
  not_refundable: 400,
  /** 409: the card holder gets a member discount the screen didn't show; nothing charged. `{ discount, listed, was, total, balance, memberTags }`. Confirm by sending `total` as `expectedTotal`. */
  discount_applies: 409,
  /** 400: a card needs its holder's mobile number (at issue), or isn't linked to a person yet (tagging). */
  phone_required: 400,
  /** 409: the card already belongs to another person; replace it instead of relinking. */
  card_has_holder: 409,
  /** 409: that entry was already refunded. */
  already_refunded: 409,
} as const;
export type OpsErrorCode = keyof typeof OPS_ERRORS;

export const opsError = (code: OpsErrorCode, message: string, extra?: Record<string, unknown>) => new ServiceError(OPS_ERRORS[code], code, message, extra);

/** 403 unless the operator holds at least one of these permissions (for read-only lookups). */
export function assertAnyOps(ctx: OpsContext, permissions: OpsPermission[]): void {
  if (!permissions.some((p) => ctx.permissions.includes(p))) throw forbidden("You don't have permission to do that at this event");
}
/** Who may give or remove a member tag: any counter that handles cards (issue, top-up, or billing at a stall). Every change is logged with the operator. */
export const TAG_PERMISSIONS: OpsPermission[] = ["issue_card", "topup", "charge"];
/** Who may look up a card or a guest. */
export const LOOKUP_PERMISSIONS: OpsPermission[] = ["lookup", "scan", "issue_card", "topup", "charge"];

export async function opsState(ctx: OpsContext, now: Date): Promise<OpsState> {
  const listingId = ctx.listing.id;
  // Read fresh: `ctx.listing` was loaded before whatever transaction we may be in.
  const listing = (await repo.listings.byId(listingId)) ?? ctx.listing;
  const wallet = festivalOf(listing)?.wallet ?? ctx.festival.wallet;
  const [version, inv, booths, items, rules, memberTags] = await Promise.all([
    repo.listings.opsVersion(listingId),
    loadInventory([listing], now),
    repo.festival.booths.listByListing(listingId, { activeOnly: true }),
    repo.festival.boothItems.listByListing(listingId, { activeOnly: true }),
    repo.discounts.rules.forSale(ctx.host.id),
    knownTags(ctx.host.id),
  ]);
  const { tickets, sessions } = inv.get(listingId)!;
  const ordered = [...sessions].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const dayEndsMins = dayEndsOf(listing);
  return {
    version,
    hostId: ctx.host.id,
    memberTags,
    ticketDiscounts: counterRules(rules, listingId, ctx.host.id),
    discounts: rules.filter((r) => r.target === "stall" && r.hostId === ctx.host.id && r.listingId === listingId),
    serverTime: now.toISOString(),
    listing: { id: listing.id, title: listing.title, venueName: listing.venueName ?? "" },
    sessions: ordered.map((s) => ({ id: s.id, label: s.label, startsAt: s.startsAt, endsAt: s.endsAt, day: sessionDay(s) })),
    todaySessionId: todaySession(ordered, now, dayEndsMins)?.id ?? null,
    wallet,
    // The tap-card switch of the event decides: off = no card screens on any device. Cards and balances stay stored, and come back with the switch.
    cardsInUse: wallet.enabled,
    hasFoodCounter: booths.some((b) => b.type === "billing"),
    // The billing counter sells for every food stall, whichever booths its operator is assigned to.
    foodStalls: ctx.permissions.includes("bill")
      ? booths.filter((b) => b.type === "fnb").map((b) => ({ id: b.id, name: b.name, gstRate: b.gstRate, gstInclusive: b.gstInclusive, vendor: publicVendor(b.vendor), kotMode: b.kotMode, kotCopies: b.kotCopies, items: items.filter((i) => i.boothId === b.id) }))
      : [],
    entryMode: (festivalOf(listing) ?? ctx.festival).entryMode,
    dayEndsMins,
    entryItemKeys: entryItemKeys(tickets),
    me: { userId: ctx.user.id, name: ctx.staff?.name ?? ctx.user.name ?? null, isManager: ctx.isManager, permissions: ctx.permissions, boothIds: ctx.boothIds },
    booths: booths.filter((b) => canWorkBooth(ctx, b.id))// Staff see which business runs the stall, never who to call there.
      .map((b) => ({ ...b, vendor: publicVendor(b.vendor), items: items.filter((i) => i.boothId === b.id) })),
    saleItems: festivalSaleItems(tickets, sessions, { channel: "counter", now, dayEndsMins })
      .filter((i) => i.available)
      .map((i) => ({
        ticketTypeId: i.ticket.id,
        kind: i.ticket.kind as "entry" | "addon" | "pass",
        itemKey: i.ticket.itemKey ?? i.ticket.id,
        name: i.ticket.name,
        sessionId: i.session?.id ?? null,
        price: i.price,
        remaining: i.remaining,
        includes: i.ticket.includes ?? null,
      })),
  };
}

/** The 409 a priced request gets when the device's prices are out of date: carries the fresh state, changes nothing. */
export async function staleCatalog(ctx: OpsContext, now: Date, message = "Prices or options changed. Check the new total and confirm again."): Promise<ServiceError> {
  return opsError("stale_catalog", message, { state: await opsState(ctx, now) });
}

/** Throw `stale_catalog` unless the device priced against the current catalogue version. Call inside the request's transaction. */
export async function assertVersion(ctx: OpsContext, version: number, now: Date): Promise<void> {
  if ((await repo.listings.opsVersion(ctx.listing.id)) !== version) throw await staleCatalog(ctx, now);
}

/** Throw `stale_catalog` unless the total the device showed is what the server priced. */
export async function assertTotal(ctx: OpsContext, expected: number, actual: number, now: Date): Promise<void> {
  if (!sameMoney(expected, actual)) throw await staleCatalog(ctx, now, "The total changed. Check the new total and confirm again.");
}
