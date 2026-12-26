import { z } from "zod";
import { CashPartSchema } from "./booking";
import { TICKET_DESCRIPTION_MAX, TICKET_PRICE_MAX } from "./limits";
import { DISCOUNT_AUDIENCES, DISCOUNT_KINDS, type DiscountRule } from "@/lib/discounts/engine";
import { VENDOR_NAME_MAX, fssaiProblem, gstinProblem, vendorPhoneProblem } from "@/lib/festival/vendor";

/**
 * Multi-day events with per-day entry, add-ons, season passes, tap-card wallets, booths and staff.
 *
 * A listing opts in with `listing.festival.enabled`; every other listing keeps the plain ticket flow.
 * This file is the single agreed shape between the buying flow, the host setup screens, the staff
 * portal (`/ops`), its API (`/api/ops`) and the stats screens. Money is rupees here (integer paise
 * in the database, like the rest of the app); item-credit purses count units, not money.
 */

// ---------------------------------------------------------------------------
// Tickets: entry, add-ons and passes
// ---------------------------------------------------------------------------

/**
 * - `standard`: the existing ticket (non-festival listings; the default).
 * - `entry`: admission for one day (`sessionId` is that day). Price is set per day.
 * - `addon`: an extra for one day (DJ on Track, Movie Night). Needs that day's entry or a pass.
 * - `pass`: admission on every day, plus optional bundled credits (`includes`). `isPass` is true.
 */
export const TicketKindSchema = z.enum(["standard", "entry", "addon", "pass"]);
export type TicketKind = z.infer<typeof TicketKindSchema>;

/** Where a ticket type can be sold. `counter` = staff portal only (not pre-bookable). */
export const SalesChannelSchema = z.enum(["both", "online", "counter"]);
export type SalesChannel = z.infer<typeof SalesChannelSchema>;

/** Groups the same thing across days ("movie-night", "dj", "entry", "season-pass", "go-karting"). */
export const ItemKeySchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/, "Use lowercase letters, numbers and dashes");

export const PassIncludesSchema = z.object({
  /** Free entry on every day of the event. */
  entryAllDays: z.boolean(),
  /** Undated credits that come with the pass, e.g. 1 × Movie Night, 1 × Go-Karting ride. */
  credits: z.array(z.object({ itemKey: ItemKeySchema, label: z.string().max(60), qty: z.number().int().min(1).max(20) })).max(10),
  /**
   * Member tags (keys, see `tagKey`) the buyer gets with the pass, e.g. ["vip"]. The tag sits on their phone
   * number, so every discount rule for that tag (50% at the food stalls, say) applies to them from then on.
   * Given once when the booking is confirmed; taken back when it is cancelled. Left out = none.
   */
  tags: z.array(z.string().trim().min(2).max(30)).max(5).optional(),
});
export type PassIncludes = z.infer<typeof PassIncludesSchema>;

/** Extra fields on `TicketType` (see contracts/listing). All have defaults, so old rows are `standard`. */
export const TicketFestivalFieldsSchema = z.object({
  kind: TicketKindSchema.default("standard"),
  itemKey: ItemKeySchema.nullable().default(null),
  /** Price at the counter; null = same as `price` (the pre-booking price). */
  counterPrice: z.number().min(0).nullable().default(null),
  channel: SalesChannelSchema.default("both"),
  /** Passes only. */
  includes: PassIncludesSchema.nullable().default(null),
});
export type TicketFestivalFields = z.infer<typeof TicketFestivalFieldsSchema>;
/** What a plain ticket carries: spread into `TicketType` literals built outside the festival setup. */
export const STANDARD_TICKET: TicketFestivalFields = { kind: "standard", itemKey: null, counterPrice: null, channel: "both", includes: null };

export const WalletConfigSchema = z.object({
  enabled: z.boolean(),
  /** Charged once when a card is issued. 0 = free (the default). */
  cardFee: z.number().min(0).max(10_000),
  minTopup: z.number().min(0).max(100_000),
  maxTopup: z.number().min(1).max(100_000),
  maxBalance: z.number().min(1).max(1_000_000),
  /** What happens to unspent money after the last day. Only `forfeit` for now. */
  leftover: z.enum(["forfeit"]),
});
export type WalletConfig = z.infer<typeof WalletConfigSchema>;

export const DEFAULT_WALLET: WalletConfig = { enabled: false, cardFee: 0, minTopup: 0, maxTopup: 10_000, maxBalance: 50_000, leftover: "forfeit" };

/**
 * How people get in.
 * - `qr`: the gate scans the booking QR and admits (the original flow; the default).
 * - `card`: entry is a credit on the tap card, one per person per day (`item:<entry itemKey>@<sessionId>`).
 *   The box office puts what was booked onto the card; the gate taps the card and takes today's credit, or refuses.
 * - `both`: either works. A unit is only ever used once: loading it onto a card uses it up on the QR.
 */
export const ENTRY_MODES = ["qr", "card", "both"] as const;
export const EntryModeSchema = z.enum(ENTRY_MODES);
export type EntryMode = z.infer<typeof EntryModeSchema>;
export const ENTRY_MODE_LABELS: Record<EntryMode, string> = { qr: "Scan the ticket QR at the gate", card: "Entry credits on the tap card", both: "Either: QR or tap card" };
export const entryOnCard = (mode: EntryMode) => mode !== "qr";
export const entryByQr = (mode: EntryMode) => mode !== "card";

/** The public "check my balance" page of the event (`/<city>/e/<slug>/wallet`). */
export const WalletPageConfigSchema = z.object({
  enabled: z.boolean(),
  /** true = the guest proves the number with a login code and also sees their transactions; false = the number alone shows balances and credits only. */
  otp: z.boolean(),
});
export type WalletPageConfig = z.infer<typeof WalletPageConfigSchema>;
export const DEFAULT_WALLET_PAGE: WalletPageConfig = { enabled: false, otp: true };

/**
 * When an event day ends for the people working it (IST, minutes from midnight). Until then, what is billed, sold
 * or let in after midnight belongs to the night before (see lib/festival/day). 0 = midnight: every date is its own.
 */
export const DEFAULT_DAY_ENDS_MINS = 6 * 60;
export const DayEndsSchema = z.number().int().min(0).max(10 * 60);

/** Stored on the listing (`listings.festival`, JSON). null / `enabled: false` = an ordinary listing. */
export const FestivalConfigSchema = z.object({
  enabled: z.boolean(),
  wallet: WalletConfigSchema,
  /** Left out on rows saved before these existed: `qr`, no wallet page, and days that end at 6 AM. Read through `festivalOf()`, which fills them in. */
  entryMode: EntryModeSchema.optional(),
  walletPage: WalletPageConfigSchema.optional(),
  dayEndsMins: DayEndsSchema.optional(),
});
export type FestivalConfig = z.infer<typeof FestivalConfigSchema>;
/** A festival setup with every setting present: what `festivalOf()` and `fillFestival()` return. */
export type FestivalSettings = Required<FestivalConfig>;
export const DEFAULT_FESTIVAL: FestivalSettings = { enabled: false, wallet: DEFAULT_WALLET, entryMode: "qr", walletPage: DEFAULT_WALLET_PAGE, dayEndsMins: DEFAULT_DAY_ENDS_MINS };

// ---------------------------------------------------------------------------
// Entitlements: what a confirmed booking lets its holder do, and each use of it
// ---------------------------------------------------------------------------

export const EntitlementSchema = z.object({
  id: z.string(),
  listingId: z.string(),
  bookingId: z.string(),
  userId: z.string(),
  /** `entry` = admission for a day; `addon` = an extra (dated when bought per day, undated from a pass). */
  kind: z.enum(["entry", "addon"]),
  itemKey: z.string(),
  label: z.string(),
  /** The day it is valid for; null = any day of the event (pass credits). */
  sessionId: z.string().nullable(),
  qty: z.number().int(),
  /** Units already admitted, used, or moved onto a card. Never more than `qty`. */
  used: z.number().int(),
  source: z.enum(["ticket", "pass"]),
  createdAt: z.string(),
});
export type Entitlement = z.infer<typeof EntitlementSchema>;

export const RedemptionSchema = z.object({
  id: z.string(),
  entitlementId: z.string(),
  bookingId: z.string(),
  listingId: z.string(),
  /** `admit` = let in at the gate; `load_card` = moved onto a tap card as credit; `use` = used directly from the QR. */
  kind: z.enum(["admit", "load_card", "use"]),
  qty: z.number().int(),
  boothId: z.string().nullable(),
  operatorId: z.string(),
  cardId: z.string().nullable(),
  /** IST date (YYYY-MM-DD) it happened, for per-day stats. */
  day: z.string(),
  /** The staff request that caused it (see `ops_requests`). Several rows can share one. Not unique. */
  requestId: z.string(),
  createdAt: z.string(),
});
export type Redemption = z.infer<typeof RedemptionSchema>;

// ---------------------------------------------------------------------------
// Booths, menus and staff
// ---------------------------------------------------------------------------

/**
 * - `gate`: the entry gate. Scans booking QRs and admits people; when entry is on the card (`entryMode`),
 *   a tap takes today's entry credit from the card, or refuses.
 * - `desk`: the box office. Finds a guest by booking code or mobile number, shows what they hold, sells more
 *   (entry, add-ons, passes), then links a card and puts everything on it.
 * - `topup`: the recharge counter. Adds money to cards; can print a receipt for each addition (`receiptMode`).
 * - `fnb`: charges money from cards for menu items (or a typed amount when `allowCustomAmount`).
 * - `activity`: an event stall. A tap takes `creditsPerTap` credits of `itemKey` (Movie Night, Go-Karting) from the card, or refuses.
 * - `billing`: the central food billing counter. Takes one order across every food stall's menu, takes the money
 *   (cash / UPI / card machine), and prints one kitchen ticket per stall. Needs no tap cards.
 * Types describe the default screen; what an operator may actually do is set by their permissions.
 */
export const BoothTypeSchema = z.enum(["gate", "desk", "topup", "fnb", "activity", "billing"]);
export type BoothType = z.infer<typeof BoothTypeSchema>;

const text = (max: number) => z.string().trim().max(max).nullable();
export const VendorSchema = z.object({ businessName: text(VENDOR_NAME_MAX), gstin: z.string().nullable(), fssai: z.string().nullable(), contactName: text(80), phone: z.string().nullable() });
/** What the organiser types: blanks are fine, anything filled in must be well formed. */
export const VendorInputSchema = z
  .object({ businessName: text(VENDOR_NAME_MAX), gstin: text(20), fssai: text(20), contactName: text(80), phone: text(10) })
  .partial()
  .superRefine((v, ctx) => {
    const bad = (path: string, why: string | null) => why && ctx.addIssue({ code: "custom", path: [path], message: why });
    if (v.gstin) bad("gstin", gstinProblem(v.gstin));
    if (v.fssai) bad("fssai", fssaiProblem(v.fssai));
    if (v.phone) bad("phone", vendorPhoneProblem(v.phone));
  });

/** Kitchen order tickets at a food stall: none, a Print button after each charge, or print straight away. */
export const KOT_MODES = ["off", "manual", "auto"] as const;
export const KotModeSchema = z.enum(KOT_MODES);
export type KotMode = z.infer<typeof KotModeSchema>;

export const BoothSchema = z.object({
  id: z.string(),
  listingId: z.string(),
  name: z.string(),
  type: BoothTypeSchema,
  /** `activity` booths: the credit this booth takes. */
  itemKey: z.string().nullable(),
  /** `fnb` booths: may the operator type an amount instead of picking menu items. */
  allowCustomAmount: z.boolean(),
  active: z.boolean(),
  sort: z.number().int(),
  /** `fnb` booths: GST percent on what is sold here (0 = no GST). */
  gstRate: z.number().min(0).max(40),
  /** true = menu prices include GST; false = GST is added on top of the bill. */
  gstInclusive: z.boolean(),
  /** `fnb` booths: the business that runs the stall. Staff devices get it without the contact person and phone. */
  vendor: VendorSchema.nullable(),
  /** `fnb` booths: print a kitchen order ticket (KOT) for each charge. */
  kotMode: KotModeSchema,
  /** `fnb` booths: tickets per print (1–3), e.g. one for the kitchen and one for the customer. */
  kotCopies: z.number().int().min(1).max(3),
  /** `topup`, `desk` and `billing` booths: a receipt for each top-up / sale. Off, a Print button after each one, or print straight away. */
  receiptMode: KotModeSchema,
  /** `gate` and `activity` booths: how many credits one tap takes by default (the operator can change it before the tap). */
  creditsPerTap: z.number().int().min(1).max(20),
  /**
   * `gate` and `activity` booths: when the card is short of credits, buy the missing ones with the card's
   * money at the counter price on the same tap. Off = the tap is refused and the guest goes to the box office.
   */
  buyWhenShort: z.boolean(),
});
export type Booth = z.infer<typeof BoothSchema>;
/** The item key entry credits use when the event's entry tickets don't name one. */
export const ENTRY_ITEM_KEY = "entry";

export const BoothItemSchema = z.object({
  id: z.string(),
  boothId: z.string(),
  listingId: z.string(),
  name: z.string(),
  price: z.number(),
  active: z.boolean(),
  sort: z.number().int(),
});
export type BoothItem = z.infer<typeof BoothItemSchema>;

export const OPS_PERMISSIONS = ["scan", "issue_card", "sell", "topup", "comp_topup", "charge", "bill", "discount", "menu", "refund", "lookup", "stats"] as const;
export const OpsPermissionSchema = z.enum(OPS_PERMISSIONS);
export type OpsPermission = z.infer<typeof OpsPermissionSchema>;
export const OPS_PERMISSION_LABELS: Record<OpsPermission, string> = {
  scan: "Scan tickets and admit",
  issue_card: "Issue and replace cards",
  sell: "Sell tickets and add-ons",
  topup: "Top up cards",
  comp_topup: "Give complimentary top-ups",
  charge: "Charge cards",
  bill: "Bill food orders at the billing counter",
  discount: "Give a discount by hand on a food bill",
  menu: "Mark menu items in or out of stock at their booth",
  refund: "Refund a charge at any booth",
  lookup: "Look up card balance and history",
  stats: "See stats of the whole event",
};

/** Someone who works the event. They sign in to `/ops` with their phone; no host console access. */
export const EventStaffSchema = z.object({
  id: z.string(),
  listingId: z.string(),
  phone: z.string(),
  userId: z.string().nullable(),
  name: z.string().nullable(),
  /** Booths they can work; null = every booth. */
  boothIds: z.array(z.string()).nullable(),
  permissions: z.array(OpsPermissionSchema),
  status: z.enum(["active", "removed"]),
  createdAt: z.string(),
});
export type EventStaff = z.infer<typeof EventStaffSchema>;

// ---------------------------------------------------------------------------
// Tap cards and the wallet ledger
// ---------------------------------------------------------------------------

/** What the reader gives us: trimmed, upper-cased, letters and digits only. */
export const normaliseCardUid = (raw: string) => raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
export const CardUidSchema = z.string().max(64).transform(normaliseCardUid).refine((s) => s.length >= 4 && s.length <= 32, "That doesn't look like a card number");

/**
 * A balance on a card. `cash` is money (rupees) and is the only purse F&B and general booths accept.
 * `item:<itemKey>` and `item:<itemKey>@<sessionId>` count credits for one add-on (undated, or valid
 * on one day only) and are only accepted by an activity booth for that item, never as money.
 */
export const CASH_PURSE = "cash";
export const itemPurse = (itemKey: string, sessionId?: string | null) => (sessionId ? `item:${itemKey}@${sessionId}` : `item:${itemKey}`);
export function parsePurse(purse: string): { cash: true } | { cash: false; itemKey: string; sessionId: string | null } {
  if (purse === CASH_PURSE) return { cash: true };
  const [itemKey, sessionId] = purse.slice(5).split("@");
  return { cash: false, itemKey, sessionId: sessionId ?? null };
}

export const WalletCardSchema = z.object({
  id: z.string(),
  listingId: z.string(),
  uid: z.string(),
  userId: z.string().nullable(),
  bookingId: z.string().nullable(),
  holderName: z.string().nullable(),
  holderPhone: z.string().nullable(),
  status: z.enum(["active", "blocked", "replaced"]),
  issuedBy: z.string(),
  issuedBoothId: z.string().nullable(),
  issuedAt: z.string(),
  /** Set on the old card when its balances were moved to a new one. */
  replacedById: z.string().nullable(),
});
export type WalletCard = z.infer<typeof WalletCardSchema>;

export const WalletBalanceSchema = z.object({ cardId: z.string(), purse: z.string(), balance: z.number() });
export type WalletBalance = z.infer<typeof WalletBalanceSchema>;

/** `split` = part cash, part UPI: the row's `cashPart` says how much was cash (see lib/split-payment). */
export const WALLET_METHODS = ["cash", "upi", "card", "split", "complimentary"] as const;
export const WalletMethodSchema = z.enum(WALLET_METHODS);
export type WalletMethod = z.infer<typeof WalletMethodSchema>;

export const LedgerTypeSchema = z.enum([
  "card_fee", // amount 0; `collected` = the fee
  "topup", // amount +, collected = amount
  "comp_topup", // amount +, collected 0, method complimentary
  "charge", // amount −, cash purse
  "credit_load", // amount + units on an item purse (from an entitlement)
  "credit_use", // amount − units on an item purse
  "refund", // amount + back to the purse; `refId` = the charge it reverses
  "transfer_in", // card replacement
  "transfer_out",
  "adjust",
]);
export type LedgerType = z.infer<typeof LedgerTypeSchema>;

/** The GST on a charge as it was when taken (rupees). A refund carries its charge's copy. */
export const AppliedDiscountSchema = z.object({ ruleId: z.string(), name: z.string(), kind: z.enum(DISCOUNT_KINDS), value: z.number(), audience: z.enum(DISCOUNT_AUDIENCES), tag: z.string().nullable(), amount: z.number() });
export const LedgerTaxSchema = z.object({ rate: z.number(), inclusive: z.boolean(), taxable: z.number(), gst: z.number() });
export type LedgerTax = z.infer<typeof LedgerTaxSchema>;

export const LedgerLineSchema = z.object({ itemId: z.string().nullable(), name: z.string(), qty: z.number().int(), unitPrice: z.number() });
export type LedgerLine = z.infer<typeof LedgerLineSchema>;

/** One immutable row per thing that happened to a card. Balances and every stat derive from these. */
export const LedgerEntrySchema = z.object({
  id: z.string(),
  listingId: z.string(),
  cardId: z.string(),
  purse: z.string(),
  type: LedgerTypeSchema,
  /** Signed change to the purse: rupees for `cash`, units for item purses. */
  amount: z.number(),
  balanceAfter: z.number(),
  /** Real money taken from the guest for this entry (top-ups and card fees), in rupees. */
  collected: z.number(),
  method: WalletMethodSchema.nullable(),
  /** Method `split`: the rupees of `collected` that were cash; the rest was UPI. */
  cashPart: z.number().nullable().optional(),
  boothId: z.string().nullable(),
  operatorId: z.string(),
  note: z.string().nullable(),
  items: z.array(LedgerLineSchema).nullable(),
  refId: z.string().nullable(),
  bookingId: z.string().nullable(),
  /** IST date (YYYY-MM-DD). */
  day: z.string(),
  /** The staff request that caused it (see `ops_requests`). Several rows can share one. Not unique. */
  requestId: z.string(),
  createdAt: z.string(),
  /** Charges and their refunds at a stall with GST; null otherwise. */
  tax: LedgerTaxSchema.nullable(),
  /** The discount rule applied to a charge (copied to its refund); `amount` is rupees taken off before GST. */
  discount: AppliedDiscountSchema.nullable(),
  /** Food charges (and their refunds): the stall's order number, running for the whole festival. Null otherwise. */
  orderNo: z.number().int().nullable(),
});
export type LedgerEntry = z.infer<typeof LedgerEntrySchema>;

/** Things that aren't money or admission: card issued / blocked / replaced, setup changes, sign-ins. */
export const OpsEventSchema = z.object({
  id: z.string(),
  listingId: z.string(),
  kind: z.string(),
  boothId: z.string().nullable(),
  operatorId: z.string(),
  cardId: z.string().nullable(),
  bookingId: z.string().nullable(),
  data: z.record(z.string(), z.unknown()).nullable(),
  createdAt: z.string(),
});
export type OpsEvent = z.infer<typeof OpsEventSchema>;

// ---------------------------------------------------------------------------
// Staff portal API  (/api/ops/...)
// ---------------------------------------------------------------------------

/**
 * Stale prices. `listing.opsVersion` goes up whenever anything a device shows a price or option for
 * changes (ticket prices, counter prices, menu items, booths, wallet settings, staff permissions).
 * - Devices poll `GET /api/ops/[listingId]/state` (every few seconds, on focus and on reconnect).
 * - Requests that take money for priced things (`charge` with items, `sell`, `issue` with a fee)
 *   carry the `version` the device priced against and the `expectedTotal` it showed.
 * - The server always prices from the database by id. If the version or total differs it changes
 *   nothing and answers 409 `stale_catalog` with the fresh `OpsState` in `error.state`; the device
 *   swaps it in, re-prices the cart and asks the operator to confirm the new total.
 */
/**
 * Retries. Every state-changing staff request carries an `idempotencyKey` made once per operator
 * action by the device. The server stores `(listingId, key) -> result` in `ops_requests` inside the
 * same transaction as the work; a repeat of the key returns the stored result and changes nothing.
 * One request may write several ledger / redemption rows (fee + top-up + credit loads;
 * transfer out + in); they all carry that request's id as `requestId`.
 *
 * Guests, not bookings. One person can hold several bookings for an event (a pre-booking, then a DJ
 * add-on bought at the desk). A counter sale to an existing guest creates a NEW booking for the same
 * user (bookings are never appended to). Scanning any of their QRs, or any card linked to them,
 * resolves to the guest: `OpsBookingView` aggregates the entitlements and cards of ALL their
 * confirmed bookings for this event. Each entitlement keeps its own `bookingId`.
 *
 * Card reads. Cards are read by a USB reader in keyboard mode (types the card number, then Enter) on
 * PCs, tablets and Android phones. Phone NFC is NOT used: it reports the same card in a different
 * format. The portal listens at document level for a fast burst of keys ending in Enter and treats it
 * as a read, never letting it land in a focused field; a read that is a booking ID in any form
 * (`LOCAL:LCLXXXXXX` / `LCLXXXXXX` / `bk-LCLXXXXXX` / a booking page link, e.g. from a handheld QR scanner;
 * lib/ops/lookup.ts) is a ticket scan, anything else a card. A typed-in card number is the manual fallback.
 *
 * Finding a guest. Every box that finds a guest (gate, box office, issue, sell, event stalls, food billing) and the
 * server behind it read what is typed or scanned the same way, with `readQuery` in lib/ops/lookup.ts: a booking ID
 * in any form or a 10-digit mobile number. A number can belong to several guests: the screen lists them to pick from.
 */
const Idem = z.string().min(8).max(64);
const Version = z.number().int().min(0);
const Note = z.string().trim().max(200).optional();

export interface OpsEventSummary { listingId: string; title: string; venueName: string; startsAt: string; endsAt: string; walletEnabled: boolean }

export interface OpsSaleItem {
  ticketTypeId: string;
  kind: "entry" | "addon" | "pass";
  itemKey: string;
  name: string;
  sessionId: string | null;
  /** What the counter charges now (counterPrice ?? price). */
  price: number;
  remaining: number;
  includes: PassIncludes | null;
}

export interface OpsState {
  version: number;
  serverTime: string;
  listing: { id: string; title: string; venueName: string };
  sessions: { id: string; label: string; startsAt: string; endsAt: string; day: string }[];
  /** The session running today (IST), or null outside the event days. */
  todaySessionId: string | null;
  wallet: WalletConfig;
  me: { userId: string; name: string | null; isManager: boolean; permissions: OpsPermission[]; boothIds: string[] | null };
  /** Active booths this operator can work, each with its active menu items. */
  booths: (Booth & { items: BoothItem[] })[];
  /** Tickets, add-ons and passes sellable at the counter right now. */
  saleItems: OpsSaleItem[];
  /** Active discount rules for card payments at this event's stalls. Rules for a member tag are applied by the server at the tap. */
  discounts: DiscountRule[];
  hostId: string;
  /** The organiser's active ticket discounts, which also apply to counter sales. Member-tag rules are applied by the server from the buyer's number. */
  ticketDiscounts: DiscountRule[];
  /** Member tags the organiser uses (keys), which desk staff can give to a card holder. */
  memberTags: string[];
  /** How people get in (see `EntryModeSchema`): decides whether gates tap cards and whether entry can go onto a card. */
  entryMode: EntryMode;
  /** When a day ends here (see `DEFAULT_DAY_ENDS_MINS`): the counter sells a day's tickets until then. */
  dayEndsMins: number;
  /** Item keys that are admission (the event's entry tickets): their dated purses are what a gate takes. */
  entryItemKeys: string[];
  /**
   * Tap cards are part of this event right now: the event's wallet switch is on.
   * False = an event run without cards: no card screens anywhere, and nothing is "put on a card". Cards issued
   * before it was switched off stay stored with their balances, and every card screen returns when it is switched back on.
   */
  cardsInUse: boolean;
  /** The event has an active billing counter: food stalls get the orders it takes for them. */
  hasFoodCounter: boolean;
  /** For operators who bill food orders (`bill`): every active food stall with its active menu, whichever booths they are assigned to. Empty otherwise. */
  foodStalls: FoodStall[];
}
/** A food stall as the billing counter needs it: what it sells, its GST and how its kitchen tickets print. */
export type FoodStall = Pick<Booth, "id" | "name" | "gstRate" | "gstInclusive" | "vendor" | "kotMode" | "kotCopies"> & { items: BoothItem[] };

/** The gate: a booking ID in any form (lib/ops/lookup.ts) or a mobile number, as scanned or typed. */
export const OpsScanSchema = z.object({ code: z.string().trim().min(3).max(200), boothId: z.string().max(60).nullable().optional() });

/**
 * Box office: find a guest by what they say at the counter. A booking ID (`LCLXXXXXX` in any form, typed or scanned) or
 * a 10-digit mobile number (their account's, or the one typed on a booking). Read-only.
 */
export const OpsFindGuestSchema = z.object({ query: z.string().trim().min(3).max(200) });
export interface OpsFindGuestResult {
  /** What the query was read as. */
  by: "code" | "phone";
  /** The guests found (one for a code; for a number, the account plus any phone-less walk-in bookings carrying it). Empty = nobody yet: a walk-in. */
  guests: OpsBookingView[];
  /** For a mobile number with no booking: the cards already issued to that number at this event (a returning walk-in). */
  cards: OpsCardSummary[];
  /** The number searched, when it was one: pre-fills the walk-in form. */
  phone: string | null;
}
/** Give (`on`) or remove a member tag for a guest by their booking (no card needed). */
export const OpsGuestTagSchema = z.object({ tag: z.string().trim().min(2).max(30), on: z.boolean() });

/** One ticket line of a guest's bookings, as bought: "1 × Event Membership", "2 × Entry · Day 1". */
export interface OpsTicketLine {
  name: string;
  kind: TicketKind;
  /** The day it is for; null = every day (a pass). */
  dayLabel: string | null;
  qty: number;
  /** Member tags this ticket gives its buyer, as shown ("VIP"). */
  tags: string[];
  bookingCode: string;
}
export interface OpsEntitlementView extends Entitlement { remaining: number; dayLabel: string | null; validToday: boolean }
export interface OpsCardSummary { id: string; uid: string; status: WalletCard["status"]; holderName: string | null; cash: number }
/** A guest at this event: the scanned booking plus everything from their other bookings for it. */
export interface OpsBookingView {
  /** The booking that was scanned (or the guest's first, when reached through a card). */
  id: string;
  code: string;
  /** Every confirmed booking of this guest for the event, including `id`. */
  bookingIds: string[];
  name: string;
  phone: string;
  status: string;
  /** Member tags of this guest with the organiser, as shown ("Vip"). */
  memberTags: string[];
  /** Unpaid amount to collect before admitting (pay-at-venue bookings). */
  amountDue: number;
  /** Today's admission: null = this booking has no entry for today. */
  entryToday: OpsEntitlementView | null;
  entries: OpsEntitlementView[];
  addons: OpsEntitlementView[];
  cards: OpsCardSummary[];
  /** What the guest bought, ticket by ticket (passes and memberships included), across their confirmed bookings. */
  tickets: OpsTicketLine[];
}
export interface OpsScanResult {
  /** ok = can admit now; used = everyone already in today; no_entry_today; invalid = cancelled / not paid / not this event. */
  verdict: "ok" | "used" | "no_entry_today" | "invalid";
  message: string;
  booking: OpsBookingView | null;
  /** A mobile number several guests booked with (verdict `invalid`, no booking): who they are. Staff pick one, then scan their booking ID. */
  choices?: OpsBookingView[];
}

export const OpsAdmitSchema = z.object({ entitlementId: z.string().max(60), qty: z.number().int().min(1).max(50), boothId: z.string().max(60).nullable().optional(), idempotencyKey: Idem });

const CreditPick = z.object({ entitlementId: z.string().max(60), qty: z.number().int().min(1).max(50) });

export const OpsIssueCardSchema = z.object({
  uid: CardUidSchema,
  boothId: z.string().max(60).nullable().optional(),
  /** The booking this card belongs to (from a scan); null for a walk-in card with no booking. */
  bookingId: z.string().max(60).nullable().optional(),
  holderName: z.string().trim().max(80).optional(),
  /** Required unless the booking already gives the holder an account or a number: every card belongs to a person. */
  holderPhone: z.string().regex(/^[6-9]\d{9}$/).optional().or(z.literal("")),
  /** How the card fee was paid, when the event has one. */
  feeMethod: WalletMethodSchema.optional(),
  /** Method `split` for the fee and / or the top-up: the cash part of everything collected. */
  cashPart: CashPartSchema,
  /** Add-on units to put on this card straight away. */
  loadCredits: z.array(CreditPick).max(20).optional(),
  /** Money to load at issue (walk-ins). */
  topup: z.object({ amount: z.number().positive().max(100_000), method: WalletMethodSchema }).optional(),
  expectedTotal: z.number().min(0),
  version: Version,
  note: Note,
  idempotencyKey: Idem,
});

export const OpsLoadCreditsSchema = z.object({ credits: z.array(CreditPick).min(1).max(20), boothId: z.string().max(60).nullable().optional(), idempotencyKey: Idem });

export const OpsTopupSchema = z.object({
  amount: z.number().positive().max(100_000),
  /** `complimentary` needs the `comp_topup` permission; nothing is collected. */
  method: WalletMethodSchema,
  cashPart: CashPartSchema,
  boothId: z.string().max(60).nullable().optional(),
  note: Note,
  idempotencyKey: Idem,
});

export const OpsChargeSchema = z.object({
  boothId: z.string().max(60),
  /** Menu items; priced by the server. */
  items: z.array(z.object({ itemId: z.string().max(60), qty: z.number().int().min(1).max(99) })).max(40).optional(),
  /** A typed amount, only at booths with `allowCustomAmount`. */
  customAmount: z.number().positive().max(100_000).optional(),
  /** The total the screen showed (0 when a discount covers the whole order). */
  expectedTotal: z.number().min(0),
  version: Version,
  // A short card answers 409 `insufficient_balance` with `{ balance, shortBy }` and nothing changes: a stall
  // never collects the difference. Balance is added only at a top-up counter.
  note: Note,
  idempotencyKey: Idem,
});

/**
 * A tap at an event stall (`activity`) or an entry gate (`gate`, when entry is on the card).
 * - Stall: takes credits for the booth's item, today's dated credit first, then undated (pass) ones.
 * - Gate: takes today's entry credits only. One card can hold several for the same day (a family on one card): `qty` people walk in.
 * `qty` left out = the booth's `creditsPerTap`. A card that is short is refused (`no_credit`) unless the booth has
 * `buyWhenShort`, in which case the missing ones are bought with the card's money on the same tap.
 */
export const OpsUseCreditSchema = z.object({ boothId: z.string().max(60), qty: z.number().int().min(1).max(20).optional(), idempotencyKey: Idem });

/** A credit use; `bought` = credits the card was short of, bought on the same tap with its money (else null). `taken` = what this tap took in all, and how many of that item are left for today. */
export type OpsUseCreditResult = OpsCardView & { bought: { qty: number; unitPrice: number; amount: number } | null; taken?: { qty: number; label: string; leftToday: number } };

/**
 * An event stall at an event without tap cards: the guest shows their ticket QR (or says the booking code or their
 * mobile number) and the stall takes units of its add-on straight from what they bought. Finding the guest changes
 * nothing; `OpsAddonUseSchema` takes the units, exactly once per request.
 */
export const OpsAddonFindSchema = z.object({ boothId: z.string().max(60), query: z.string().trim().min(3).max(200) });
export const OpsAddonUseSchema = z.object({ boothId: z.string().max(60), bookingId: z.string().max(60), qty: z.number().int().min(1).max(20), idempotencyKey: Idem });
/** One guest at an event stall: only what the stall needs (no money, no cards). */
export interface OpsAddonGuest {
  bookingId: string;
  bookingCode: string;
  name: string;
  phone: string;
  memberTags: string[];
  /** ok = units can be taken now; used = they had some for today and all are used; none = nothing of this stall's item for today; unpaid / invalid = see `message`. */
  verdict: "ok" | "used" | "none" | "unpaid" | "invalid";
  message: string;
  /** Units of this stall's item that can be taken right now (today's, plus any-day ones from a pass or membership). */
  available: number;
  /** What they hold of this stall's item, every day, soonest first. */
  lines: { label: string; dayLabel: string | null; qty: number; remaining: number; validToday: boolean }[];
}
/** `phone`: the mobile number that was searched, when nobody with a booking was found under it (the stall can sell to it). */
export interface OpsAddonFindResult { item: string; guests: OpsAddonGuest[]; phone?: string | null }
/**
 * Sell the stall's add-on for today and use it at once: to a guest already found (`bookingId`), or to a new person by
 * mobile number. The server picks the ticket (the stall's item, today) and its counter price; `expectedTotal` is the money
 * the operator collected. All `qty` units sold are used in the same request.
 */
export const OpsAddonSellSchema = z.object({
  boothId: z.string().max(60),
  bookingId: z.string().max(60).nullable().optional(),
  customer: z.object({ name: z.string().trim().max(80), phone: z.string().regex(/^[6-9]\d{9}$/) }).optional(),
  qty: z.number().int().min(1).max(20),
  method: WalletMethodSchema,
  cashPart: CashPartSchema,
  expectedTotal: z.number().min(0),
  version: Version,
  idempotencyKey: Idem,
}).refine((v) => !!v.bookingId || !!v.customer, "Pick a guest or enter a mobile number");
export interface OpsAddonSellResult extends OpsAddonUseResult { sale: { code: string; total: number; method: WalletMethod; cashPart?: number | null } }
export interface OpsAddonUseResult { taken: { qty: number; label: string }; guest: OpsAddonGuest }

export const OpsRefundSchema = z.object({ note: z.string().trim().min(2).max(200), idempotencyKey: Idem });
export const OpsBlockCardSchema = z.object({ blocked: z.boolean(), note: Note });
export const OpsReplaceCardSchema = z.object({ newUid: CardUidSchema, note: Note, idempotencyKey: Idem });

/** Sell at the counter: walk-in entry, an add-on for someone already inside, or a pass. Counter prices. */
export const OpsSellSchema = z.object({
  boothId: z.string().max(60).nullable().optional(),
  /** Sell to an existing guest (from a scan): a new booking for the same user, so it shows under their QR and cards. Else a new walk-in. */
  bookingId: z.string().max(60).nullable().optional(),
  /** A walk-in: their mobile number is required (every booking has one). */
  customer: z.object({ name: z.string().trim().max(80), phone: z.string().regex(/^[6-9]\d{9}$/, "Enter the guest's 10-digit mobile number") }).optional(),
  lines: z.array(z.object({ ticketTypeId: z.string().max(60), qty: z.number().int().min(1).max(50) })).min(1).max(20),
  method: WalletMethodSchema,
  cashPart: CashPartSchema,
  /** Put the add-ons just bought onto this card as credits. */
  cardUid: CardUidSchema.optional(),
  expectedTotal: z.number().min(0),
  version: Version,
  note: Note,
  idempotencyKey: Idem,
}).refine((v) => !!v.bookingId || !!v.customer, { message: "Enter the guest's mobile number", path: ["customer"] });

export interface OpsCardView {
  card: WalletCard;
  cash: number;
  /** Item credits on the card, with a readable label and whether each can be used today. */
  credits: { purse: string; itemKey: string; label: string; sessionId: string | null; dayLabel: string | null; balance: number; validToday: boolean; /** Admission (an entry credit) rather than an add-on. */ entry?: boolean }[];
  recent: (LedgerEntry & { boothName: string | null; operatorName: string | null })[];
  booking: OpsBookingView | null;
  /** Member tags of the card holder with this organiser, as shown ("Prime Member"). */
  memberTags: string[];
  /** The card belongs to a real account. False only for cards issued before every card needed a holder. */
  linked: boolean;
}

/** Give (`on`) or remove a member tag for a card's holder. */
export const OpsCardTagSchema = z.object({ tag: z.string().trim().min(2).max(30), on: z.boolean() });
/** Link a card that has no person behind it to its holder's mobile number. */
export const OpsCardHolderSchema = z.object({ phone: z.string().regex(/^[6-9]\d{9}$/, "Enter a 10-digit mobile number"), name: z.string().trim().max(80).optional() });

export interface OpsChargeResult { entry: LedgerEntry; card: OpsCardView }
export interface OpsSellResult { bookingId: string; code: string; total: number; card: OpsCardView | null; booking: OpsBookingView }

// ---------------------------------------------------------------------------
// Central food billing counter  (/api/ops/[listingId]/food/...)
// ---------------------------------------------------------------------------

/**
 * One counter takes the order for every food stall and the money for it; each stall gets its own kitchen
 * ticket (KOT) with its own order number. Nothing here touches a tap card: a bill is paid in real money.
 *
 * - A bill is split into one PART per stall: that stall's lines, its share of the discount, its GST and
 *   its order number. Stall revenue, GST and discounts in the stats are the sum of its parts (and its card charges).
 * - Discounts: the event's stall rules apply per stall exactly as at the stall itself. Member rules (VIP)
 *   apply when the bill names a guest (mobile number or booking); the SERVER reads that guest's tags.
 *   A discount typed by hand (`manual`) needs the `discount` permission and a reason, and replaces the rules.
 * - Cancelling a bill (`refund`) voids all its parts; the counter hands the money back the way it was paid.
 */
export const FOOD_PAY_METHODS = ["cash", "upi", "card", "split"] as const;
export const FoodPayMethodSchema = z.enum(FOOD_PAY_METHODS);
export type FoodPayMethod = z.infer<typeof FoodPayMethodSchema>;

export const ManualDiscountSchema = z.object({
  kind: z.enum(DISCOUNT_KINDS),
  /** Percent (up to 100) or rupees off the whole bill. */
  value: z.number().positive().max(100_000),
  /** Why: shown on the bill and in the reports. */
  note: z.string().trim().min(2, "Say why the discount is given").max(120),
}).refine((d) => d.kind !== "pct" || d.value <= 100, "A percentage can't be more than 100");
export type ManualDiscount = z.infer<typeof ManualDiscountSchema>;

/** Who the bill is for, as said at the counter: a booking ID in any form (typed or scanned) or a 10-digit mobile number. Read-only. */
export const OpsFoodGuestSchema = z.object({ query: z.string().trim().min(3).max(200) });
export interface OpsFoodGuest {
  by: "code" | "phone";
  phone: string | null;
  name: string | null;
  /** Their booking for this event, when one was found. */
  bookingId: string | null;
  bookingCode: string | null;
  /** Member tags with the organiser: keys (for pricing on the screen) and as shown. The server reads them again when billing. */
  tagKeys: string[];
  memberTags: string[];
  /** What they bought for this event (empty when no booking). */
  tickets: OpsTicketLine[];
}

export const OpsFoodBillSchema = z.object({
  /** The billing counter taking the order. */
  boothId: z.string().max(60),
  items: z.array(z.object({ itemId: z.string().max(60), qty: z.number().int().min(1).max(99) })).min(1).max(80),
  /** The guest, for member discounts: their number and/or booking. */
  phone: z.string().regex(/^[6-9]\d{9}$/).optional(),
  bookingId: z.string().max(60).optional(),
  guestName: z.string().trim().max(80).optional(),
  manual: ManualDiscountSchema.optional(),
  method: FoodPayMethodSchema,
  cashPart: CashPartSchema,
  expectedTotal: z.number().min(0),
  version: Version,
  note: Note,
  idempotencyKey: Idem,
});

export interface FoodBillPart {
  id: string;
  billId: string;
  /** The stall that cooks it. */
  boothId: string;
  boothName: string;
  /** The stall's own order number (the number on its kitchen ticket). */
  orderNo: number;
  items: LedgerLine[];
  /** Lines at menu prices. */
  listed: number;
  discount: z.infer<typeof AppliedDiscountSchema> | null;
  tax: LedgerTax | null;
  total: number;
}
export interface FoodBill {
  id: string;
  listingId: string;
  /** The counter's running bill number. */
  billNo: number;
  /** The billing counter. */
  boothId: string;
  operatorId: string;
  phone: string | null;
  guestName: string | null;
  bookingId: string | null;
  method: FoodPayMethod;
  /** Method `split`: the rupees of `total` that were cash. */
  cashPart?: number | null;
  listed: number;
  /** Everything taken off, across the parts. */
  discount: number;
  manual: ManualDiscount | null;
  total: number;
  note: string | null;
  /** IST date. */
  day: string;
  requestId: string;
  createdAt: string;
  refund: { at: string; note: string | null; operatorId: string; day: string } | null;
  parts: FoodBillPart[];
}
/** A bill as the staff screens show it. At a stall only that stall's part is included. */
export type OpsFoodBill = Omit<FoodBill, "refund"> & {
  boothName: string | null;
  operatorName: string | null;
  bookingCode: string | null;
  memberTags: string[];
  refund: { at: string; note: string | null; operatorName: string | null } | null;
};
export interface OpsFoodBillsPage {
  bills: OpsFoodBill[]; total: number; page: number; pageSize: number;
  /** The day's (or every day's) bills at this counter or stall, whatever the search: `sales` is net of cancelled bills. */
  stats: { bills: number; gross: number; cancelledBills: number; cancelled: number; sales: number; byMethod: { method: Exclude<FoodPayMethod, "split">; amount: number }[] };
}

/** What one operator should hand over for a day: money collected, by method. */
export interface OpsHandoverRow { operatorId: string; operatorName: string | null; boothId: string | null; boothName: string | null; cash: number; upi: number; card: number; complimentary: number; counterSales: number; /** Of the three money columns: food bills at a billing counter, net of bills this operator cancelled. */ foodSales?: number; count: number }

// ---------------------------------------------------------------------------
// Host setup API  (/api/host/festival/[listingId]/...)
// ---------------------------------------------------------------------------

export const FestivalItemInputSchema = z.object({
  itemKey: ItemKeySchema,
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(TICKET_DESCRIPTION_MAX).default(""),
  kind: z.enum(["entry", "addon"]),
  channel: SalesChannelSchema,
  /** Shown first and highlighted to guests (every day of the item). */
  featured: z.boolean().optional(),
  /** The heading guests see this under in the ticket list ("Rides"). Blank = not in a section. */
  section: z.string().trim().max(40).optional(),
  /** One price cell per day. A day left out means the item isn't offered that day. */
  days: z.array(z.object({
    sessionId: z.string().max(60), price: z.number().min(0).max(TICKET_PRICE_MAX), counterPrice: z.number().min(0).max(TICKET_PRICE_MAX).nullable(), qty: z.number().int().min(0).max(9999), perOrderMax: z.number().int().min(1).max(50),
    /** What this day of the item is, when days differ: the film showing ("Inception"). Buyers see "Movie Night: Inception". Blank = just the item's name. */
    title: z.string().trim().max(60).optional(),
  })).max(31),
});
export type FestivalItemInput = z.infer<typeof FestivalItemInputSchema>;

export const FestivalPassInputSchema = z.object({
  id: z.string().max(60).optional(),
  /**
   * Which product this pass is a tier of. Passes sharing a group are tiers sold one after another (Season
   * Pass first 100, then Season Pass); passes in different groups are sold side by side (Season Pass and
   * Event Membership). Left out = the event's season pass. Fixed once the pass exists.
   */
  group: ItemKeySchema.optional(),
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(TICKET_DESCRIPTION_MAX).default(""),
  price: z.number().min(0).max(TICKET_PRICE_MAX),
  counterPrice: z.number().min(0).max(TICKET_PRICE_MAX).nullable(),
  /** How many of this tier exist; the next tier (by order) goes on sale when this one sells out. */
  qty: z.number().int().min(0).max(9999),
  perOrderMax: z.number().int().min(1).max(50),
  /** Shown first and highlighted to guests. */
  featured: z.boolean().optional(),
  /** The heading guests see this under in the ticket list ("Rides"). Blank = not in a section. */
  section: z.string().trim().max(40).optional(),
  channel: SalesChannelSchema,
  includes: PassIncludesSchema,
});
export type FestivalPassInput = z.infer<typeof FestivalPassInputSchema>;

export const FestivalSetupInputSchema = z.object({
  enabled: z.boolean(),
  wallet: WalletConfigSchema,
  /** Left out = keep what is stored. */
  entryMode: EntryModeSchema.optional(),
  walletPage: WalletPageConfigSchema.optional(),
  dayEndsMins: DayEndsSchema.optional(),
  items: z.array(FestivalItemInputSchema).max(30),
  /** In sale order: tier 1 first. */
  passes: z.array(FestivalPassInputSchema).max(6),
});
export type FestivalSetupInput = z.infer<typeof FestivalSetupInputSchema>;

export const BoothInputSchema = BoothSchema.pick({ name: true, type: true, itemKey: true, allowCustomAmount: true, active: true }).extend({
  name: z.string().trim().min(1).max(60),
  /** Left out = no GST / prices include it. Up to two decimals (2.5). */
  gstRate: z.number().min(0).max(40).multipleOf(0.01).optional(),
  gstInclusive: z.boolean().optional(),
  /** Left out = keep what is there; null = clear. */
  vendor: VendorInputSchema.nullable().optional(),
  kotMode: KotModeSchema.optional(),
  kotCopies: z.number().int().min(1).max(3).optional(),
  receiptMode: KotModeSchema.optional(),
  creditsPerTap: z.number().int().min(1).max(20).optional(),
  buyWhenShort: z.boolean().optional(),
});
export const BoothItemInputSchema = z.object({ name: z.string().trim().min(1).max(60), price: z.number().min(0).max(100_000), active: z.boolean().default(true) });
/** Many menu items in one go (the staff portal's "Add many"). */
export const BoothItemBulkSchema = z.object({ items: z.array(BoothItemInputSchema).min(1).max(100) });
export const EventStaffInputSchema = z.object({
  phone: z.string().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit mobile number"),
  name: z.string().trim().max(80).optional(),
  boothIds: z.array(z.string().max(60)).max(50).nullable(),
  permissions: z.array(OpsPermissionSchema).max(OPS_PERMISSIONS.length),
});

/** Everything the setup screens show for one listing. */
export interface FestivalSetup {
  listing: { id: string; title: string; opsVersion: number };
  config: FestivalConfig;
  sessions: { id: string; label: string; startsAt: string; endsAt: string; day: string }[];
  items: (FestivalItemInput & { sold: Record<string, number> })[];
  passes: (FestivalPassInput & { id: string; sold: number })[];
  booths: (Booth & { items: BoothItem[] })[];
  staff: EventStaff[];
}

// ---------------------------------------------------------------------------
// Stats  (/api/host/festival/[listingId]/stats and /api/ops/[listingId]/stats)
// ---------------------------------------------------------------------------

export interface FestivalStats {
  generatedAt: string;
  /** null = whole event; else one IST date. */
  day: string | null;
  days: { day: string; sessionId: string | null; label: string }[];
  /** The day it is at the event now: last night's until 6 AM. */
  today: string;
  sales: {
    /** online = on the site; counter = by the organiser's team at the event; imported = sold elsewhere, imported from a sheet. */
    revenue: number; orders: number; online: number; counter: number; imported: number;
    byItem: { itemKey: string; name: string; kind: "entry" | "addon" | "pass"; qty: number; revenue: number; online: number; counter: number; imported: number }[];
    byDay: { day: string; label: string; revenue: number; orders: number }[];
    byMethod: { method: string; amount: number; count: number }[];
    passTiers: { id: string; name: string; sold: number; qty: number }[];
  };
  gate: {
    /** QR admits plus gate taps of entry credits on cards (net of refunded taps). */
    admitted: number; expected: number;
    /** Of `admitted`, people let in by tapping a card (entry on the card). */
    byCard?: number;
    /** Entry put onto tap cards for the days shown (from bookings, or bought on a tap); each is admitted when tapped at the gate. */
    loadedOnCards?: number;
    /** `byCard` / `loadedOnCards` are set on every day once any entry has been put on a card. */
    byDay: { day: string; label: string; admitted: number; expected: number; byCard?: number; loadedOnCards?: number }[];
    byHour: { hour: number; admitted: number }[];
  };
  addons: { itemKey: string; label: string; sold: number; loadedToCards: number; used: number; unused: number }[];
  wallet: {
    cardsIssued: number; cardFees: number; loaded: number; complimentary: number; spent: number; refunded: number; unspent: number;
    byMethod: { method: string; amount: number; count: number }[];
    byDay: { day: string; label: string; loaded: number; spent: number }[];
  };
  /** Food bills paid in money at a billing counter (never card charges). Net of cancelled bills. Left out when the event has none. */
  foodCounter?: { bills: number; cancelled: number; revenue: number; gst: number; discounts: number; byMethod: { method: string; amount: number; count: number }[] };
  booths: { boothId: string; name: string; type: BoothType; /** The business running the stall and its GSTIN, when recorded. */ vendorName: string | null; gstin: string | null; charges: number; revenue: number; /** GST inside `revenue` (charges less refunds). */ gst: number; /** Discounts given (charges less refunds); `revenue` is already after them. */ discounts: number; topups: number; admits: number; topItems: { name: string; qty: number; revenue: number }[] }[];
  operators: OpsHandoverRow[];
}

/**
 * What one counter did, for the people working it (/api/ops/[listingId]/stats/booth). Only that booth's own rows, no names of
 * staff or guests. A cancelled or refunded order comes off the day it was made, as on the counter's Orders and Bills screens.
 */
export interface OpsBoothStats {
  generatedAt: string;
  /** null = whole event; else one IST date. */
  day: string | null;
  days: { day: string; label: string }[];
  /** The day it is at the event now: last night's until 6 AM. */
  today: string;
  booth: { id: string; name: string; type: BoothType };
  /** Orders that stand (bills, card charges, counter sales), and what they came to after discounts. */
  orders: number;
  sales: number;
  /** Inside `sales`. */
  gst: number;
  discounts: number;
  cancelled: { orders: number; amount: number };
  /** Money put onto tap cards here (not complimentary). */
  topups: { count: number; amount: number };
  /** People let in (a gate) or tickets and credits taken (a stall). */
  admits: number;
  /** Real money taken here, by method. null at a food stall: its orders are paid at the counter or from cards. */
  collected: { method: "cash" | "upi" | "card"; amount: number }[] | null;
  /** Everything sold, best seller first; `amount` is at listed prices, before discounts. */
  items: { name: string; qty: number; amount: number }[];
  byDay: { day: string; label: string; sales: number; orders: number; topups: number; admits: number }[];
  /** By IST hour, in the order of an event evening (6 AM … 5 AM). */
  byHour: { hour: number; orders: number; topups: number; admits: number }[];
}

/**
 * One food bill at a stall: a charge and, when it was reversed, its refund. Amounts are rupees (positive).
 * Carries the card number only: nothing about the holder beyond what the stall's activity list shows.
 */
export interface OpsBill {
  id: string; orderNo: number | null; at: string; day: string; amount: number; items: LedgerLine[] | null; note: string | null; tax: LedgerTax | null;
  discount: z.infer<typeof AppliedDiscountSchema> | null; cardUid: string | null; operatorName: string | null;
  refund: { at: string; note: string | null; operatorName: string | null } | null;
}
export type BillStatus = "all" | "paid" | "refunded";
/**
 * A page of a stall's bills, newest first. `total` counts the bills matching the search and status;
 * `stats` cover every bill of the stall in the chosen day(s), whatever the search: `sales` is net of refunds.
 */
export interface OpsBillsPage {
  bills: OpsBill[]; total: number; page: number; pageSize: number;
  stats: { bills: number; gross: number; refundedBills: number; refunded: number; sales: number };
}
/** Which transactions a top-up counter's list shows. */
export type TransactionKind = "all" | "topup" | "charge" | "refund";
/**
 * One card transaction of the event, as a counter that adds balance sees it. `amount` keeps the ledger's sign
 * (money in is positive) and is rupees when `money`, else credits. `refund` is set on a charge or used credit that was reversed.
 */
export interface OpsTransaction {
  id: string; at: string; day: string; type: LedgerType; money: boolean; amount: number; collected: number; method: WalletMethod | null; cashPart?: number | null; orderNo: number | null;
  items: LedgerLine[] | null; note: string | null; cardUid: string | null; boothId: string | null; boothName: string | null; operatorName: string | null;
  refund: { at: string; note: string | null; operatorName: string | null } | null;
}
/**
 * A page of the event's transactions, newest first. `stats` cover the chosen day(s) whatever the search and filter:
 * `collected` is real money taken (top-ups and card fees), `loaded` what went onto cards (including complimentary),
 * `spent` what was charged, `refunded` what went back.
 */
export interface OpsTransactionsPage {
  rows: OpsTransaction[]; total: number; page: number; pageSize: number;
  stats: { count: number; collected: number; loaded: number; spent: number; refunded: number };
}
export interface FestivalAuditRow { id: string; at: string; kind: string; summary: string; /** Food charges and their refunds. */ orderNo?: number | null; amount: number | null; method: string | null; boothName: string | null; operatorName: string | null; cardUid: string | null; bookingCode: string | null; note: string | null; /** The guest's member tags with the organiser, as shown ("VIP"); left out when none. */ memberTags?: string[] }

// ---------------------------------------------------------------------------
// Public wallet page  (/<city>/e/<slug>/wallet and /api/public/wallet/[listingId])
// ---------------------------------------------------------------------------

export const PublicWalletLookupSchema = z.object({ phone: z.string().regex(/^[6-9]\d{9}$/, "Enter a 10-digit mobile number") });

/** What the event's wallet page is, for whoever opens it (no personal data). */
export interface PublicWalletInfo { listingId: string; title: string; venueName: string; enabled: boolean; otp: boolean; walletEnabled: boolean }

/**
 * A guest's own view of what they hold at the event. Without a login code (`verified` false) it carries
 * balances and credits only: no name, no full card numbers, no transactions.
 */
export interface PublicWalletView {
  verified: boolean;
  /** Shown only when verified. */
  name: string | null;
  memberTags: string[];
  cards: {
    /** The last 4 characters of the card number. */
    last4: string;
    status: WalletCard["status"];
    cash: number;
    credits: { label: string; dayLabel: string | null; balance: number; validToday: boolean; entry: boolean }[];
  }[];
  /** Bought but not on a card yet: collect at the box office. */
  toCollect: { label: string; dayLabel: string | null; qty: number; entry: boolean }[];
  /** Newest first; empty unless verified. */
  recent: { at: string; type: LedgerType; label: string; amount: number; money: boolean; boothName: string | null }[];
}
