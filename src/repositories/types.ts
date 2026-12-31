import type { DiscountRule } from "@/lib/discounts/engine";
import type { ListingInput, PayoutAccount } from "@/contracts";
import type {
  Area, Block, Booking, Category, City, EntityRating, Guide, GuideItem, Host, HostMember, JourneyTemplate, Listing, Place, PlaceClaim, RatingSummary, Resource, Review,
  ReviewTargetKind, Session, SlotRule, TicketType, User, Venue,
} from "@/contracts";
import type { FoodBill } from "@/contracts";
import type {
  Booth, BoothItem, Entitlement, EventStaff, FestivalConfig, LedgerEntry, LedgerType, OpsEvent, Redemption, WalletBalance, WalletCard,
} from "@/contracts";
import type { PlaySession, TeamRole } from "@/contracts";
import type { Coupon } from "@/lib/pricing";
import type { TakenRange } from "@/lib/slots/engine";

export interface ReviewAdminFilter {
  published?: boolean;
  source?: Review["source"];
  targetKind?: ReviewTargetKind;
  targetId?: string;
  rating?: number;
  q?: string;
  offset: number;
  limit: number;
}

export interface OtpRecord {
  codeHash: string;
  expiresAt: string;
  attempts: number;
  sentAt: string;
  /** How the code went out; null/absent before delivery finished. */
  channel?: "sms" | "whatsapp" | null;
  /** The provider's message id (WhatsApp `wamid…`), for matching delivery-status webhooks. */
  deliveryRef?: string | null;
}

export interface ListingRevision {
  id: string;
  targetId: string;
  kind: "event" | "venue";
  hostId: string;
  submittedBy: string;
  input: ListingInput;
  status: "pending" | "approved" | "rejected";
  note: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export interface CouponRecord extends Coupon {
  id: string;
  active: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

/** A payout made to a host by hand (bank transfer, UPI, cheque), kept as a permanent record. Money in rupees. */
export interface PayoutRecord {
  id: string;
  hostId: string;
  cycleFrom: string;
  cycleTo: string;
  bookings: number;
  gross: number;
  refunds: number;
  deductions: number;
  adjustment: number;
  amount: number;
  method: "bank_transfer" | "upi" | "cheque" | "other";
  reference: string;
  paidOn: string;
  paidTo: string;
  notes: string | null;
  recordedBy: string;
  createdAt: string;
  voidedAt: string | null;
  voidedBy: string | null;
  voidReason: string | null;
}

/** Something that happened to a booking after it was made (an audit trail hosts and admins can read). */
export interface BookingEvent {
  id: string;
  bookingId: string;
  kind: "created" | "extended" | "charge_added" | "charge_removed" | "settled" | "rescheduled" | "cancelled" | "notes" | "pay_at_venue" | "no_show" | "no_show_undone";
  actorUserId: string | null;
  actorRole: "guest" | "host" | "admin" | "system";
  data: Record<string, unknown>;
  createdAt: string;
}

/** One message attempt to one number. `status` is final: a failed send is not retried automatically. */
export interface NotificationRecord {
  id: string;
  bookingId: string;
  kind: string;
  dedupeKey: string;
  recipient: string;
  audience: "guest" | "host";
  channel: "sms" | "whatsapp" | "email";
  status: "sent" | "failed" | "skipped";
  provider: string;
  providerRef: string | null;
  error: string | null;
  body: string | null;
  createdAt: string;
}

/** One message in a user's in-app inbox (table `user_notifications`). `readAt` null = unread. */
export interface InboxItem {
  id: string;
  userId: string;
  kind: string;
  dedupeKey: string;
  title: string;
  body: string | null;
  /** Where tapping it goes (a path on this site). */
  href: string | null;
  bookingId: string | null;
  readAt: string | null;
  createdAt: string;
}

/** tonite membership (table `club_members`). */
export interface ClubRepository {
  get(userId: string): Promise<import("@/db/tables").ClubMembersTable | null>;
  /** Join, or join again after leaving (clears `leftAt`). */
  upsert(row: import("@/db/tables").ClubMembersTable): Promise<void>;
  leave(userId: string, at: string): Promise<void>;
  countActive(): Promise<number>;
}

/** One admin broadcast (table `broadcasts`). */
export interface BroadcastRecord {
  id: string;
  kind: "update" | "promo";
  title: string;
  body: string | null;
  href: string | null;
  audience: import("@/contracts").BroadcastAudience;
  /** Human-readable audience ("Booked Sunburn Arena · upcoming"), fixed at send time. */
  audienceLabel: string;
  recipients: number;
  sentBy: string | null;
  createdAt: string;
}

/** A user in a broadcast audience, with what's needed to filter it. */
export interface AudienceMember {
  id: string;
  phone: string;
  /** "Offers and picks" switched on. */
  offers: boolean;
}

export interface BroadcastTarget {
  id: string;
  label: string;
  sub: string;
}

export interface BroadcastsRepository {
  insert(b: BroadcastRecord): Promise<void>;
  /** Newest first. */
  list(limit?: number): Promise<BroadcastRecord[]>;
  /** Everyone matching the audience (unfiltered: the service drops placeholders and opted-out users). */
  audience(a: import("@/contracts").BroadcastAudience, now: string): Promise<AudienceMember[]>;
  /** Pickers on the compose form: listings, venues or hosts whose name contains `q`. */
  searchTargets(type: "listing" | "venue" | "host", q: string): Promise<BroadcastTarget[]>;
}

/** One background fetch of a source for a city (table `import_runs`). Snapshot is read separately. */
export interface ImportRun {
  id: string;
  source: "khelomore";
  cityId: string;
  status: "queued" | "running" | "done" | "failed";
  startedBy: string | null;
  startedAt: string;
  finishedAt: string | null;
  progress: { step: string; done: number; total: number } | null;
  error: string | null;
  /** Fetch counts, then a record of every apply. Shape owned by the importer. */
  summary: Record<string, unknown> | null;
}

/** Filters for the admin places table. Every field is optional. */
export interface PlaceAdminFilter {
  cityId?: string;
  type?: Place["type"];
  status?: Place["status"];
  source?: Place["source"];
  /** Only places of claimed (true) / unclaimed (false) brands. */
  claimed?: boolean;
  /** Only places with (true) / without (false) a Google place id. */
  hasGoogleId?: boolean;
  hostId?: string;
  /** Case-insensitive substring of the name or address. */
  q?: string;
  offset: number;
  limit: number;
}

/** A brand (host) as places need it: no documents, settings or contact details. */
export interface BrandSummary {
  id: string;
  slug: string;
  brandName: string;
  cityId: string;
  status: Host["status"];
  claimed: boolean;
}

/** One staff request, keyed by the device's idempotency key (table `ops_requests`). `result` is whatever JSON the action returned. */
export interface OpsRequestRecord {
  listingId: string;
  key: string;
  kind: string;
  result: unknown;
  operatorId: string;
  createdAt: string;
}

/** Filters for an event's wallet ledger. Every field is optional; newest first. */
export interface LedgerFilter {
  /** IST date (YYYY-MM-DD). */
  day?: string;
  boothId?: string;
  operatorId?: string;
  cardId?: string;
  bookingId?: string;
  purse?: string;
  types?: LedgerType[];
  limit?: number;
  offset?: number;
}

/** Which of a booth's bills to list. `day` is an IST date; without it every day. */
export interface BillFilter {
  boothId: string;
  day?: string;
  q?: string;
  status?: "all" | "paid" | "refunded";
  limit: number;
  offset: number;
}

/** Filters for an event's redemptions. Every field is optional; newest first. */
export interface RedemptionFilter {
  day?: string;
  boothId?: string;
  operatorId?: string;
  cardId?: string;
  bookingId?: string;
  entitlementId?: string;
  kind?: Redemption["kind"];
  limit?: number;
  offset?: number;
}

/** Open games (0021_play_sessions; shapes in contracts/play). Times are UTC ISO strings, money is rupees. */
export interface PlayRepository {
  insert(s: PlaySession): Promise<PlaySession>;
  byId(id: string): Promise<PlaySession | null>;
  /** Open games in a city for a sport that haven't ended, soonest first. */
  listUpcoming(cityId: string, sport: string, nowIso: string): Promise<PlaySession[]>;
  /** Open games at one venue (any sport) that haven't ended, soonest first. */
  listUpcomingByVenue(venueId: string, nowIso: string): Promise<PlaySession[]>;
  /** How many open games that haven't ended each sport has in a city. */
  countUpcomingByCity(cityId: string, nowIso: string): Promise<Map<string, number>>;
  /** Open games this user is hosting that haven't ended (abuse guard). */
  countUpcomingByHost(userId: string, nowIso: string): Promise<number>;
  /** Who joined these games, in joining order. The host has no row. */
  players(sessionIds: string[]): Promise<{ sessionId: string; userId: string; joinedAt: string }[]>;
  /** Name, photo and number for these users. The number is for people in the same game only. */
  people(userIds: string[]): Promise<{ id: string; name: string | null; avatar: string | null; phone: string }[]>;
  /** Take a spot atomically: "full" when none is left or the game is no longer open, "already" on a repeat. */
  join(sessionId: string, userId: string, at: string): Promise<"joined" | "already" | "full">;
  /** Give a spot back; false when the user wasn't in the game. */
  leave(sessionId: string, userId: string): Promise<boolean>;
  cancel(id: string): Promise<void>;
}

/**
 * Festival data (0017_festival; shapes in contracts/festival). Money is rupees here like everywhere
 * else. UNITS: a balance or ledger amount is rupees for the `cash` purse and whole credits for item
 * purses (`itemPurse(...)`); the repository converts, callers never see paise.
 *
 * The four counters (`balances.credit` / `debit`, `entitlements.consume` / `release`) are each ONE
 * conditional SQL statement, so they stay correct under concurrent requests on every database without
 * row locks. Call them inside `repo.transaction` together with the ledger / redemption rows they belong to.
 */
export interface FestivalRepository {
  entitlements: {
    byId(id: string): Promise<Entitlement | null>;
    /** Oldest first. */
    byBooking(bookingId: string): Promise<Entitlement[]>;
    byBookings(bookingIds: string[]): Promise<Entitlement[]>;
    /** Everything this account holds for the event, across its bookings. */
    byUserListing(userId: string, listingId: string): Promise<Entitlement[]>;
    byListing(listingId: string, filter?: { sessionId?: string | null; kind?: Entitlement["kind"]; itemKey?: string }): Promise<Entitlement[]>;
    /** Insert unless a row with this id exists; false when it did. Never throws on a duplicate (safe inside a transaction). */
    insertIfMissing(e: Entitlement): Promise<boolean>;
    /** Use `qty` units if that many are left (`used + qty <= qty`); false, changing nothing, otherwise. `qty` must be a positive integer. */
    consume(id: string, qty: number): Promise<boolean>;
    /** Give `qty` used units back (undo / refund); false, changing nothing, if fewer than that are in use. */
    release(id: string, qty: number): Promise<boolean>;
    /** Cancellation: delete the booking's untouched rows and cap partly-used ones at what was used. */
    revoke(bookingId: string): Promise<{ removed: number; capped: number }>;
  };
  redemptions: {
    insert(r: Redemption): Promise<Redemption>;
    listByListing(listingId: string, filter?: RedemptionFilter): Promise<Redemption[]>;
    listByEntitlements(entitlementIds: string[]): Promise<Redemption[]>;
    /** Rows written by one staff request. */
    byRequest(listingId: string, requestId: string): Promise<Redemption[]>;
  };
  booths: {
    /** By `sort`. Inactive booths are included unless `activeOnly`. */
    listByListing(listingId: string, opts?: { activeOnly?: boolean }): Promise<Booth[]>;
    byId(id: string): Promise<Booth | null>;
    insert(b: Booth): Promise<Booth>;
    update(id: string, patch: Partial<Omit<Booth, "id" | "listingId">>): Promise<Booth | null>;
    /** Deletes the booth and its menu. Ledger rows keep the id (history survives). */
    remove(id: string): Promise<void>;
    /** Take the booth's next order number (1, 2, …, for the whole festival). Call inside the charge's transaction. */
    nextOrderNo(id: string): Promise<number>;
  };
  boothItems: {
    /** Every booth's menu for the event, by booth then `sort`. Inactive items are included unless `activeOnly`. */
    listByListing(listingId: string, opts?: { activeOnly?: boolean }): Promise<BoothItem[]>;
    listByBooth(boothId: string, opts?: { activeOnly?: boolean }): Promise<BoothItem[]>;
    byId(id: string): Promise<BoothItem | null>;
    byIds(ids: string[]): Promise<BoothItem[]>;
    insert(i: BoothItem): Promise<BoothItem>;
    update(id: string, patch: Partial<Omit<BoothItem, "id" | "boothId" | "listingId">>): Promise<BoothItem | null>;
    remove(id: string): Promise<void>;
  };
  staff: {
    /** Everyone ever added to the event (removed too), oldest first. */
    byListing(listingId: string): Promise<EventStaff[]>;
    byId(id: string): Promise<EventStaff | null>;
    /** Rows for this phone across events (any status). */
    byPhone(phone: string): Promise<EventStaff[]>;
    /** Rows bound to this account across events (any status). */
    byUser(userId: string): Promise<EventStaff[]>;
    /** The one row for this phone at this event (unique), any status. */
    byListingPhone(listingId: string, phone: string): Promise<EventStaff | null>;
    insert(s: EventStaff): Promise<EventStaff>;
    update(id: string, patch: Partial<Omit<EventStaff, "id" | "listingId">>): Promise<EventStaff | null>;
  };
  cards: {
    /** `uid` is normalised (`normaliseCardUid`) before the lookup. */
    byUid(listingId: string, uid: string): Promise<WalletCard | null>;
    byId(id: string): Promise<WalletCard | null>;
    byIds(ids: string[]): Promise<WalletCard[]>;
    byBooking(bookingId: string): Promise<WalletCard[]>;
    byBookings(bookingIds: string[]): Promise<WalletCard[]>;
    /** Cards linked to this account, for one event when `listingId` is given. */
    byUser(userId: string, listingId?: string): Promise<WalletCard[]>;
    /** Oldest first. */
    listByListing(listingId: string): Promise<WalletCard[]>;
    /** Has any card ever been issued for the event? One cheap read (staff devices ask on every refresh). */
    /** Throws on a duplicate (listing, uid): catch it outside the transaction. */
    insert(c: WalletCard): Promise<WalletCard>;
    update(id: string, patch: Partial<Omit<WalletCard, "id" | "listingId">>): Promise<WalletCard | null>;
  };
  balances: {
    /** 0 when the card has never held that purse. */
    get(cardId: string, purse: string): Promise<number>;
    listByCard(cardId: string): Promise<WalletBalance[]>;
    listByCards(cardIds: string[]): Promise<WalletBalance[]>;
    /** Every balance on every card of the event. */
    listByListing(listingId: string): Promise<WalletBalance[]>;
    /** Add to a purse (creating it at 0 first); returns the new balance. `amount` must be > 0 (a whole number for item purses). */
    credit(cardId: string, purse: string, amount: number): Promise<number>;
    /** Take from a purse if it holds at least `amount`; returns the new balance, or null (nothing changed) if it doesn't. A balance can never go below 0. */
    debit(cardId: string, purse: string, amount: number): Promise<number | null>;
  };
  ledger: {
    /** Returns the stored entry (`createdAt` may be nudged forward so a card's rows keep their order). */
    insert(e: LedgerEntry): Promise<LedgerEntry>;
    byId(id: string): Promise<LedgerEntry | null>;
    /** Rows written by one staff request, oldest first. */
    byRequest(listingId: string, requestId: string): Promise<LedgerEntry[]>;
    /** Rows pointing at this entry through `refId` (refunds of a charge), oldest first. */
    byRef(refId: string): Promise<LedgerEntry[]>;
    /** The card's latest rows, newest first (default 20). */
    listByCard(cardId: string, limit?: number): Promise<LedgerEntry[]>;
    /** Newest first; no limit unless given. */
    listByListing(listingId: string, filter?: LedgerFilter): Promise<LedgerEntry[]>;
    /**
     * A booth's bills: its cash `charge` rows, newest first, each with its card number and its refund row if any.
     * `total` counts the rows matching `q` and `status`; `stats` cover the booth and day whatever `q` and `status` are.
     * `q`: digits match an order number exactly (or, from 4 digits, part of a card number); words match part of a card number, an item name or the remark.
     */
    bills(listingId: string, filter: BillFilter): Promise<{
      rows: { entry: LedgerEntry; cardUid: string | null; refund: LedgerEntry | null }[];
      total: number;
      stats: { bills: number; gross: number; refundedBills: number; refunded: number };
    }>;
    /**
     * Every ledger row of the event, newest first, with its card number and (for a charge or a used credit) its refund row.
     * `total` counts the rows matching `types` and `q` (searched as in `bills`). `money` sums the money (cash-purse)
     * rows of the day(s) by type, whatever `types` and `q` are: `amount` keeps its sign, `collected` is real money taken.
     */
    transactions(listingId: string, filter: { day?: string; types?: LedgerType[]; q?: string; limit: number; offset: number }): Promise<{
      rows: { entry: LedgerEntry; cardUid: string | null; refund: LedgerEntry | null }[];
      total: number;
      money: { type: LedgerType; count: number; amount: number; collected: number }[];
    }>;
  };
  opsRequests: {
    get(listingId: string, key: string): Promise<OpsRequestRecord | null>;
    /**
     * Take the key for this request: true if it was free, false if a request already holds it.
     * Never throws on a duplicate. Racing duplicates can't both get true: the primary key decides,
     * and the loser's transaction either sees the winner's row or is retried by `repo.transaction`.
     */
    claim(r: { listingId: string; key: string; kind: string; operatorId: string; createdAt: string }): Promise<boolean>;
    /** Store what the request returned (JSON-serialisable). */
    saveResult(listingId: string, key: string, result: unknown): Promise<void>;
  };
  /** Bills paid in money at a central food counter (0037_food_bills). Each carries its parts, one per stall. */
  foodBills: {
    /** The bill and its parts, in one go. Call inside the request's transaction. */
    insert(bill: FoodBill): Promise<FoodBill>;
    byId(id: string): Promise<FoodBill | null>;
    /** Mark a bill (and its parts) cancelled, once: false, changing nothing, when it already was. */
    refund(id: string, r: NonNullable<FoodBill["refund"]>): Promise<boolean>;
    /** Every bill of the event, oldest first (stats and exports). `day` also returns bills cancelled on that day. */
    listByListing(listingId: string, filter?: { day?: string; operatorId?: string }): Promise<FoodBill[]>;
    /**
     * A page of bills, newest first: those made at a billing counter (`counterId`) or those with a part for a stall (`stallId`).
     * `q`: digits match a bill number, a stall order number or part of a mobile number; words match the guest's name or the remark.
     * `all` covers the booth and day whatever `q` and `status` are.
     */
    page(listingId: string, filter: { counterId?: string; stallId?: string; day?: string; q?: string; status?: "all" | "paid" | "refunded"; limit: number; offset: number }): Promise<{ bills: FoodBill[]; total: number; all: FoodBill[] }>;
  };
  opsEvents: {
    insert(e: OpsEvent): Promise<OpsEvent>;
    /** Newest first. */
    listByListing(listingId: string, filter?: { kind?: string; cardId?: string; bookingId?: string; operatorId?: string; limit?: number; offset?: number }): Promise<OpsEvent[]>;
  };
}

export interface PaymentRecord {
  id: string;
  bookingId: string;
  provider: string;
  method: string;
  /** created = checkout opened; success = paid; failed = declined; refund = money returned (amount refunded). */
  status: "created" | "success" | "failed" | "refund";
  amount: number; // rupees
  ref: string;
  orderId?: string | null;
  /** The host whose own gateway account took this payment. Absent/null = the platform's account. */
  gatewayHostId?: string | null;
  createdAt: string;
}

/** A host's own Razorpay account, as stored (secrets still sealed). */
export interface GatewayAccountRecord {
  hostId: string;
  provider: "razorpay";
  keyId: string;
  keySecretEnc: string;
  webhookSecretEnc: string;
  webhookToken: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  updatedBy: string | null;
}

/**
 * Data access boundary, implemented by `sql/` (Kysely; SQLite locally, any SQL database in
 * production). Services depend only on this interface.
 */
export interface Repository {
  /** Run `fn` atomically; repository calls made inside join the transaction. */
  transaction<T>(fn: () => Promise<T>): Promise<T>;
  cities: {
    /** Active cities only (public). */
    list(): Promise<City[]>;
    listAll(): Promise<City[]>;
    insert(c: City): Promise<City>;
    update(id: string, patch: Partial<City>): Promise<City | null>;
    bySlug(slug: string): Promise<City | null>;
    byId(id: string): Promise<City | null>;
  };
  areas: {
    listByCity(cityId: string): Promise<Area[]>;
    byId(id: string): Promise<Area | null>;
    insert(a: Area): Promise<Area>;
    update(id: string, patch: Partial<Area>): Promise<Area | null>;
    remove(id: string): Promise<void>;
  };
  categories: {
    list(): Promise<Category[]>;
    insert(c: Category): Promise<Category>;
    update(id: string, patch: Partial<Category>): Promise<Category | null>;
    remove(id: string): Promise<void>;
  };
  templates: {
    list(): Promise<JourneyTemplate[]>;
    byId(id: string): Promise<JourneyTemplate | null>;
    insert(t: JourneyTemplate): Promise<JourneyTemplate>;
    update(id: string, patch: Partial<JourneyTemplate>): Promise<JourneyTemplate | null>;
  };
  hosts: {
    byId(id: string): Promise<Host | null>;
    bySlug(slug: string): Promise<Host | null>;
    /** How many users follow each host (missing = 0). */
    followerCounts(hostIds: string[]): Promise<Map<string, number>>;
    /** The host whose verification documents include this upload. */
    hostIdForDocumentMedia(mediaId: string): Promise<string | null>;
    /**
     * Real hosts (claimed), newest application first. Unclaimed brands (imported place data) are left
     * out unless `includeUnclaimed` is set, so host consoles, admin queues, payouts and sitemaps never
     * see them. `byId` / `bySlug` return either kind.
     */
    list(opts?: { includeUnclaimed?: boolean }): Promise<Host[]>;
    /** Lean brand rows (no documents) for matching and joining places; all hosts, or just `ids`. */
    brandSummaries(ids?: string[]): Promise<BrandSummary[]>;
    insert(h: Host): Promise<Host>;
    update(id: string, patch: Partial<Host>): Promise<Host | null>;
  };
  members: {
    listByUser(userId: string): Promise<HostMember[]>;
    listByHost(hostId: string): Promise<HostMember[]>;
    /** Pending invites for a phone number (activated on login). */
    invitesForPhone(phone: string): Promise<HostMember[]>;
    /** `roleId` left out = the built-in Manager role (and always for owners). */
    insert(m: Omit<HostMember, "roleId"> & { roleId?: string | null }): Promise<HostMember>;
    update(id: string, patch: Partial<HostMember>): Promise<HostMember | null>;
    remove(id: string): Promise<void>;
  };
  /** Custom team roles (0026_team_roles). Removing a role puts its members back on the built-in Manager role. */
  teamRoles: {
    listByHost(hostId: string): Promise<TeamRole[]>;
    byId(id: string): Promise<TeamRole | null>;
    insert(r: TeamRole): Promise<TeamRole>;
    update(id: string, patch: Pick<TeamRole, "name" | "permissions">): Promise<TeamRole | null>;
    remove(id: string): Promise<void>;
  };
  /** When each listing / venue / host page last changed (ISO), for the sitemap's lastmod. */
  content: {
    lastModified(): Promise<{ listings: Map<string, string>; venues: Map<string, string>; hosts: Map<string, string> }>;
  };
  listings: {
    listLive(cityId: string): Promise<Listing[]>;
    listAll(): Promise<Listing[]>;
    bySlug(cityId: string, slug: string): Promise<Listing | null>;
    byId(id: string): Promise<Listing | null>;
    byShareToken(token: string): Promise<Listing | null>;
    /** The share link's password hash (null = no password). Never part of a Listing. */
    passwordHash(listingId: string): Promise<string | null>;
    setPasswordHash(listingId: string, hash: string | null): Promise<void>;
    sessions(listingIds: string[]): Promise<Session[]>;
    ticketTypes(listingIds: string[]): Promise<TicketType[]>;
    listByHost(hostId: string): Promise<Listing[]>;
    insert(l: Listing): Promise<Listing>;
    update(id: string, patch: Partial<Listing>): Promise<Listing | null>;
    replaceSessions(listingId: string, sessions: Session[]): Promise<void>;
    replaceTicketTypes(listingId: string, tickets: TicketType[]): Promise<void>;
    /** Store the festival setup (null switches it off). Does not bump the ops version. */
    setFestival(listingId: string, config: FestivalConfig | null): Promise<Listing | null>;
    /** The staff-catalogue version (0 for a listing that never had one). */
    opsVersion(listingId: string): Promise<number>;
    /** `ops_version = ops_version + 1` in one statement; returns the new version. */
    bumpOpsVersion(listingId: string): Promise<number>;
    ticketTypeById(id: string): Promise<TicketType | null>;
    /** Add one ticket type without touching the others. `sort` defaults to after the listing's last one. */
    insertTicketType(t: TicketType, sort?: number): Promise<TicketType>;
    /** Patch one ticket type in place (its id, and so its sales history, is kept). `sort` reorders it. */
    updateTicketType(id: string, patch: Partial<Omit<TicketType, "id" | "listingId">> & { sort?: number }): Promise<TicketType | null>;
    removeTicketType(id: string): Promise<void>;
  };
  venues: {
    listLive(cityId: string): Promise<Venue[]>;
    listAll(): Promise<Venue[]>;
    bySlug(cityId: string, slug: string): Promise<Venue | null>;
    byId(id: string): Promise<Venue | null>;
    resources(venueIds: string[]): Promise<Resource[]>;
    slotRules(resourceIds: string[]): Promise<SlotRule[]>;
    blocks(resourceIds: string[]): Promise<Block[]>;
    /** Booked + held ranges for these resources on a date (includes other users). `exceptBookingId` leaves one booking out (when moving it). */
    taken(resourceIds: string[], date: string, exceptBookingId?: string): Promise<TakenRange[]>;
    listByHost(hostId: string): Promise<Venue[]>;
    insert(v: Venue): Promise<Venue>;
    update(id: string, patch: Partial<Venue>): Promise<Venue | null>;
    replaceResources(venueId: string, resources: Resource[], rules: SlotRule[]): Promise<void>;
    insertBlock(b: Block): Promise<Block>;
    removeBlock(id: string): Promise<void>;
  };
  bookings: {
    byId(id: string): Promise<Booking | null>;
    listByUser(userId: string): Promise<Booking[]>;
    listForTargets(listingIds: string[], venueIds: string[]): Promise<Booking[]>;
    byCode(code: string): Promise<Booking | null>;
    listAll(): Promise<Booking[]>;
    /** Bookings created at or after `sinceIso`, newest first. */
    listCreatedSince(sinceIso: string): Promise<Booking[]>;
    /** Count of bookings by start day (YYYY-MM-DD, IST) in the given statuses. */
    countStartingOn(ymd: string, statuses: Booking["status"][]): Promise<number>;
    /** Booking count per user, excluding the given statuses. */
    countByUser(excludeStatuses: Booking["status"][]): Promise<Map<string, number>>;
    /** Lifetime no-shows per user (every host), for the given users or everyone when null. */
    noShowCounts(userIds: string[] | null): Promise<Map<string, number>>;
    /** Filtered, paged search (newest first). `q` matches code, title, venue, attendee and customer name/phone. */
    search(opts: { q?: string; statuses?: Booking["status"][]; excludeStatuses?: Booking["status"][]; cityId?: string; offset: number; limit: number }): Promise<{ total: number; items: Booking[] }>;
    /** This user's bookings that used `couponCode` and count as redemptions (held, paid or attended), excluding `exceptId`. */
    /** Bookings holding or settled with this coupon: one account's (userId) or everyone's (null). */
    countCouponUses(userId: string | null, couponCode: string, exceptId?: string): Promise<number>;
    /** Whether the user has any settled booking (requested / confirmed / checked in / refunded), excluding `exceptId`. */
    hasSettledBooking(userId: string, exceptId?: string): Promise<boolean>;
    /** Expire this user's unpaid holds on a listing or venue (they're starting over). */
    releaseHolds(userId: string, targetId: string): Promise<void>;
    /** Unpaid holds that are still running for this user (abuse guard). */
    countLiveHolds(userId: string): Promise<number>;
    /** Active (held / pending / confirmed / checked-in) quantities, keyed by ticketTypeId and sessionId. */
    activeQuantities(listingIds: string[]): Promise<{ byTicket: Map<string, number>; bySession: Map<string, number> }>;
    /** Bookings made together by one bulk action. */
    listByGroup(groupId: string): Promise<Booking[]>;
    insert(b: Booking): Promise<Booking>;
    update(id: string, patch: Partial<Booking>): Promise<Booking | null>;
  };
  bookingEvents: {
    insert(e: BookingEvent): Promise<void>;
    listByBooking(bookingId: string): Promise<BookingEvent[]>;
  };
  notifications: {
    /** Insert unless a row with the same (booking, dedupe key, recipient) exists; false when it did. */
    tryInsert(n: NotificationRecord): Promise<boolean>;
    update(id: string, patch: Partial<Pick<NotificationRecord, "status" | "providerRef" | "error" | "body" | "channel" | "provider">>): Promise<void>;
    /** The provider reported later that this message wasn't delivered. False when no sent message has that id. */
    failByRef(provider: string, ref: string, error: string): Promise<boolean>;
    listByBooking(bookingId: string): Promise<NotificationRecord[]>;
    /** Latest attempts across these bookings (for the host's activity view). */
    listForBookings(bookingIds: string[], limit?: number): Promise<NotificationRecord[]>;
  };
  inbox: {
    /** Insert unless this user already has a row with the same dedupe key; false when they did. */
    tryInsert(n: InboxItem): Promise<boolean>;
    /** Newest first; `before` = a createdAt to page back from. */
    listByUser(userId: string, opts?: { before?: string; limit?: number }): Promise<InboxItem[]>;
    countUnread(userId: string): Promise<number>;
    /** Marks these ids (or every unread row when `ids` is null) read, only among the user's own rows. */
    markRead(userId: string, ids: string[] | null, at: string): Promise<void>;
    /** Bulk insert (broadcasts). Rows must have fresh dedupe keys. */
    insertMany(rows: InboxItem[]): Promise<void>;
  };
  users: {
    list(): Promise<User[]>;
    count(): Promise<number>;
    byId(id: string): Promise<User | null>;
    byPhone(phone: string): Promise<User | null>;
    insert(u: User): Promise<User>;
    update(id: string, patch: Partial<User>): Promise<User | null>;
  };
  otps: {
    get(phone: string): Promise<OtpRecord | null>;
    put(phone: string, rec: OtpRecord): Promise<void>;
    /** Atomically use up one attempt if fewer than `max` were used; false when none are left. */
    reserveAttempt(phone: string, max: number): Promise<boolean>;
    remove(phone: string): Promise<void>;
    /** Record how a stored code was delivered (and its final expiry) without touching attempts. */
    setDelivery(phone: string, d: { channel: "sms" | "whatsapp"; deliveryRef: string | null; expiresAt: string }): Promise<void>;
    /** The code a provider message id belongs to. */
    byDeliveryRef(ref: string): Promise<{ phone: string; rec: OtpRecord } | null>;
  };
  authSessions: {
    create(s: { id: string; userId: string; createdAt: string; expiresAt: string }): Promise<void>;
    /** Session row if it exists and hasn't expired. */
    get(id: string, nowIso: string): Promise<{ userId: string; expiresAt: string } | null>;
    touch(id: string, expiresAt: string): Promise<void>;
    remove(id: string): Promise<void>;
    removeForUser(userId: string): Promise<void>;
  };
  rateLimits: {
    /** Count one hit against `key` in a fixed window; returns the count so far and when the window resets. */
    hit(key: string, windowMs: number, now: Date): Promise<{ count: number; resetAt: string }>;
  };
  payments: {
    insert(p: PaymentRecord): Promise<void>;
    listByBooking(bookingId: string): Promise<PaymentRecord[]>;
    byOrderId(orderId: string): Promise<PaymentRecord | null>;
    /** Total refunded per booking (rupees), for bookings that had any refund. */
    refundTotals(bookingIds: string[]): Promise<Map<string, number>>;
    /** Of these bookings, the ones paid into a host's own gateway account (booking id → host id). */
    vendorCollected(bookingIds: string[]): Promise<Map<string, string>>;
    /** The newest successful payment taken through this host's own gateway account, if any. */
    lastCollectedBy(hostId: string): Promise<PaymentRecord | null>;
    update(id: string, patch: Partial<Pick<PaymentRecord, "status" | "ref" | "method">>): Promise<void>;
  };
  listingOffers: {
    /** Every platform the event sync found this listing on (prices in rupees; null = free). */
    byListing(listingId: string): Promise<{ source: string; url: string; priceFrom: number | null; soldOut: boolean; checkedAt: string }[]>;
  };
  views: {
    record(targetId: string, day: string): Promise<void>;
    /** Total views per target for days in [fromDay, toDay] (YYYY-MM-DD, inclusive). */
    totals(targetIds: string[], fromDay: string, toDay: string): Promise<number>;
  };
  coupons: {
    /** An active coupon by code (what checkout uses). */
    byCode(code: string): Promise<Coupon | null>;
    byId(id: string): Promise<CouponRecord | null>;
    list(): Promise<CouponRecord[]>;
    insert(c: CouponRecord): Promise<CouponRecord>;
    update(id: string, c: CouponRecord): Promise<CouponRecord | null>;
    remove(id: string): Promise<void>;
    /** Redemptions per code: paid or free bookings that kept the coupon (not holds, not expired). */
    usage(): Promise<Map<string, { uses: number; discount: number }>>;
  };
  gatewayAccounts: {
    get(hostId: string): Promise<GatewayAccountRecord | null>;
    byWebhookToken(token: string): Promise<GatewayAccountRecord | null>;
    list(): Promise<GatewayAccountRecord[]>;
    upsert(a: GatewayAccountRecord): Promise<void>;
    setEnabled(hostId: string, enabled: boolean, by: string, at: string): Promise<void>;
  };
  payoutAccounts: {
    get(hostId: string): Promise<PayoutAccount | null>;
    list(hostIds: string[]): Promise<Map<string, PayoutAccount>>;
    upsert(hostId: string, a: PayoutAccount, by: string): Promise<void>;
  };
  payouts: {
    list(filter?: { hostId?: string }): Promise<PayoutRecord[]>;
    byId(id: string): Promise<PayoutRecord | null>;
    insert(p: PayoutRecord): Promise<void>;
    void(id: string, by: string, reason: string, at: string): Promise<void>;
  };
  revisions: {
    /** The pending revision for a listing/venue, if any. */
    pendingFor(targetId: string): Promise<ListingRevision | null>;
    /** Pending revisions for these targets (moderation queue). */
    listPending(): Promise<ListingRevision[]>;
    /** Replace any pending revision for the target with this one. */
    submit(r: ListingRevision): Promise<void>;
    decide(id: string, status: "approved" | "rejected", note: string | null, at: string): Promise<void>;
    /** Most recent approved/rejected revision for the target (so hosts see why an edit was declined). */
    lastDecided(targetId: string): Promise<ListingRevision | null>;
  };
  guides: {
    /** Guides with their items, newest edit first. Filters are optional. */
    list(filter?: { cityId?: string; status?: Guide["status"] }): Promise<Guide[]>;
    byId(id: string): Promise<Guide | null>;
    bySlug(cityId: string, slug: string): Promise<Guide | null>;
    /** Insert a guide and its items (`g.items`) atomically. */
    insert(g: Guide): Promise<Guide>;
    /** Patch the guide row; when `items` is given, replace all of its items. */
    update(id: string, patch: Partial<Omit<Guide, "id" | "items">>, items?: GuideItem[]): Promise<Guide | null>;
    remove(id: string): Promise<void>;
  };
  blog: {
    authors: {
      list(): Promise<import("@/contracts").BlogAuthor[]>;
      byId(id: string): Promise<import("@/contracts").BlogAuthor | null>;
      bySlug(slug: string): Promise<import("@/contracts").BlogAuthor | null>;
      insert(a: import("@/contracts").BlogAuthor): Promise<void>;
      update(id: string, patch: Partial<Omit<import("@/contracts").BlogAuthor, "id" | "createdAt">>): Promise<void>;
      remove(id: string): Promise<void>;
    };
    categories: {
      /** By `sort`, then name. */
      list(): Promise<import("@/contracts").BlogCategory[]>;
      byId(id: string): Promise<import("@/contracts").BlogCategory | null>;
      bySlug(slug: string): Promise<import("@/contracts").BlogCategory | null>;
      insert(c: import("@/contracts").BlogCategory): Promise<void>;
      update(id: string, patch: Partial<Omit<import("@/contracts").BlogCategory, "id" | "createdAt">>): Promise<void>;
      remove(id: string): Promise<void>;
    };
    posts: {
      /** Posts with their tags. Newest first: by publish time (unpublished last), then last edit. */
      list(filter?: { status?: import("@/contracts").BlogPostStatus; authorId?: string; categoryId?: string; tagSlug?: string }): Promise<import("@/contracts").BlogPost[]>;
      byId(id: string): Promise<import("@/contracts").BlogPost | null>;
      bySlug(slug: string): Promise<import("@/contracts").BlogPost | null>;
      /** How many posts (any status) use this author / category. */
      countBy(filter: { authorId?: string; categoryId?: string }): Promise<number>;
      /** Insert a post and its tags atomically. */
      insert(p: import("@/contracts").BlogPost): Promise<void>;
      /** Patch the post row; when `tags` is in the patch, replace all of its tags. */
      update(id: string, patch: Partial<Omit<import("@/contracts").BlogPost, "id" | "createdAt">>): Promise<void>;
      remove(id: string): Promise<void>;
    };
    stats: {
      /** Count a page view (depth 0) or a reader passing 25/50/75/100% of a post on `day`. */
      record(postId: string, day: string, depth: import("@/contracts").BlogDepth): Promise<void>;
      /** Totals per post since `fromDay` (inclusive); posts with no rows are left out. */
      totals(fromDay: string): Promise<Map<string, import("@/contracts").BlogPostStats>>;
    };
  };
  places: {
    byId(id: string): Promise<Place | null>;
    bySlug(cityId: string, slug: string): Promise<Place | null>;
    /** Places in a city, by name. Hidden places are left out unless `includeHidden`. */
    listByCity(cityId: string, opts?: { type?: Place["type"]; includeHidden?: boolean }): Promise<Place[]>;
    /** A brand's places in every city, by name. Hidden places are left out unless `includeHidden`. */
    listByHost(hostId: string, opts?: { includeHidden?: boolean }): Promise<Place[]>;
    /** Places already imported from these Foursquare ids, keyed by fsq id. */
    byFsqIds(fsqIds: string[]): Promise<Map<string, Place>>;
    /** Places linked to these sports venues (hidden too), keyed by venue id. */
    byVenueIds(venueIds: string[]): Promise<Map<string, Place>>;
    /** Every slug used in a city (hidden places too), for picking a free one. */
    slugsInCity(cityId: string): Promise<Set<string>>;
    insert(p: Place): Promise<Place>;
    update(id: string, patch: Partial<Place>): Promise<Place | null>;
    /** Admin search over every place (hidden too), by name; paged. */
    adminSearch(f: PlaceAdminFilter): Promise<{ total: number; items: Place[] }>;
  };
  claims: {
    byId(id: string): Promise<PlaceClaim | null>;
    /** A brand's claims, newest first. */
    listByHost(hostId: string): Promise<PlaceClaim[]>;
    /** A person's claims, newest first. */
    listByUser(userId: string): Promise<PlaceClaim[]>;
    /** Claims in these states, oldest first (the review queue). */
    listByStatus(statuses: PlaceClaim["status"][]): Promise<PlaceClaim[]>;
    insert(c: PlaceClaim): Promise<PlaceClaim>;
    update(id: string, patch: Partial<Omit<PlaceClaim, "id">>): Promise<PlaceClaim | null>;
  };
  /**
   * Reviews of venues, listings, hosts and places (see 0014_reviews). Every write recomputes the
   * target's internal rating summary and blended rating in the same transaction.
   */
  reviews: {
    byId(id: string): Promise<Review | null>;
    bySourceRef(source: Review["source"], sourceRef: string): Promise<Review | null>;
    /** A target's reviews, newest first. `published` filters by state; omitted = all. */
    listForTarget(kind: ReviewTargetKind, targetId: string, opts?: { published?: boolean; limit?: number; offset?: number }): Promise<Review[]>;
    /** A person's internal reviews, newest first. */
    listByUser(userId: string): Promise<Review[]>;
    insert(r: Review): Promise<Review>;
    /** Patch any field but `id`; moving a review to another target recomputes both. */
    update(id: string, patch: Partial<Omit<Review, "id">>): Promise<Review | null>;
    remove(id: string): Promise<void>;
    /** Insert, or update the review with the same (source, sourceRef): re-importing an external source. Needs a sourceRef. */
    upsertBySourceRef(r: Review): Promise<Review>;
    /** Admin search, newest first, paged. `q` matches author, title and body. */
    adminSearch(f: ReviewAdminFilter): Promise<{ total: number; items: Review[] }>;
    /** How many reviews are published / unpublished. */
    counts(): Promise<{ published: number; unpublished: number }>;
  };
  /** Per-source rating summaries and the blended rating on each entity. */
  ratings: {
    summaries(kind: ReviewTargetKind, targetId: string): Promise<RatingSummary[]>;
    /** Store what an external source says (not `internal`: that one is computed). Recomputes the blend. */
    upsertSummary(s: RatingSummary): Promise<void>;
    removeSummary(kind: ReviewTargetKind, targetId: string, source: RatingSummary["source"]): Promise<void>;
    /** Admin list of summaries, most recently fetched first, paged. */
    search(f: { source?: RatingSummary["source"]; targetKind?: ReviewTargetKind; targetId?: string; offset: number; limit: number }): Promise<{ total: number; items: RatingSummary[] }>;
    /** Rebuild the internal summary from published internal reviews and write the blend onto the entity. */
    recompute(kind: ReviewTargetKind, targetId: string): Promise<EntityRating>;
  };
  /** Background imports (src/services/importers/runs.ts). Reads never include the snapshot unless asked. */
  importRuns: {
    insert(r: ImportRun): Promise<ImportRun>;
    byId(id: string): Promise<ImportRun | null>;
    /** The fetched raw data (gzip+base64 JSON), or null. */
    snapshot(id: string): Promise<string | null>;
    /** Newest first. */
    list(filter?: { source?: string; cityId?: string; limit?: number }): Promise<ImportRun[]>;
    /** Queued or running runs for this source and city. */
    active(source: string, cityId: string): Promise<ImportRun[]>;
    update(id: string, patch: Partial<Omit<ImportRun, "id">> & { snapshot?: string | null }): Promise<void>;
    /** Mark queued/running runs started before `before` as failed with `error`; returns how many. */
    failStale(before: string, at: string, error: string): Promise<number>;
  };
  /** Google Places Details responses (src/services/places-google.ts decides what is fresh). */
  googlePlaceCache: {
    get(googlePlaceId: string): Promise<{ fields: string; payload: string; fetchedAt: string } | null>;
    /** Insert or replace the entry for this place id. */
    put(googlePlaceId: string, entry: { fields: string; payload: string; fetchedAt: string }): Promise<void>;
    /** Delete entries fetched before `before` (ISO); returns how many. */
    pruneBefore(before: string): Promise<number>;
  };
  /** Multi-day events: entitlements, booths, staff, tap cards and their ledger (see FestivalRepository). */
  festival: FestivalRepository;
  discounts: DiscountsRepository;
  /** Admin broadcasts to user inboxes (0030_broadcasts). */
  broadcasts: BroadcastsRepository;
  /** tonite membership (0031_club_members). */
  club: ClubRepository;
  guestLists: GuestListsRepository;
  /** Open games players post at sports venues (see PlayRepository). */
  play: PlayRepository;
  media: {
    insert(m: { id: string; ownerId: string; contentType: string; data: Buffer; createdAt: string; private?: boolean }): Promise<void>;
    get(id: string): Promise<{ contentType: string; data: Buffer; private: boolean; ownerId: string } | null>;
    exists(id: string): Promise<boolean>;
  };
}

/** A person (by phone) carrying a member tag with an organiser; `hostId` null = given by the platform. */
/** A guest list of one event (0042_guest_lists; contracts/guest-list). */
export interface GuestList {
  id: string; listingId: string; hostId: string; name: string;
  /** The member tag (key) everyone on the list carries. Fixed when the list is made. */
  tag: string;
  perks: import("@/contracts/guest-list").GuestListPerks;
  /** The discount rules the list keeps for its tag (tickets, food stalls); null = none. */
  ticketRuleId: string | null; stallRuleId: string | null;
  active: boolean; sort: number; createdBy: string; createdAt: string;
}
export type GuestListMember = import("@/db/tables").GuestListMembersTable;
export interface GuestListsRepository {
  byListing(listingId: string): Promise<GuestList[]>;
  byId(id: string): Promise<GuestList | null>;
  insert(l: GuestList): Promise<GuestList>;
  update(l: GuestList): Promise<GuestList>;
  /** The list and every row of its members. */
  remove(id: string): Promise<void>;
  members: {
    /** Every member row of the event's lists, removed ones included, oldest first. */
    byListing(listingId: string): Promise<GuestListMember[]>;
    byList(listId: string): Promise<GuestListMember[]>;
    byId(id: string): Promise<GuestListMember | null>;
    insert(m: GuestListMember): Promise<GuestListMember>;
    update(id: string, patch: Partial<Omit<GuestListMember, "id" | "listId" | "listingId">>): Promise<void>;
  };
}

export interface MemberTag { hostId: string | null; phone: string; tag: string; name: string | null; createdAt: string }

/** Discount rules and member tags (0022_discounts; rules in lib/discounts/engine). */
export interface DiscountsRepository {
  rules: {
    byId(id: string): Promise<DiscountRule | null>;
    /** Every rule of one organiser (null = the platform's), oldest first. */
    listByHost(hostId: string | null): Promise<DiscountRule[]>;
    /** Active rules that could apply to a sale by this organiser: theirs and the platform's. */
    forSale(hostId: string): Promise<DiscountRule[]>;
    insert(rule: DiscountRule, by: string | null): Promise<DiscountRule>;
    update(rule: DiscountRule, now: string): Promise<DiscountRule>;
    remove(id: string): Promise<void>;
  };
  tags: {
    listByHost(hostId: string | null): Promise<MemberTag[]>;
    /** The tag keys one phone carries with this organiser and with the platform. */
    forPhone(phone: string, hostId: string | null): Promise<{ host: string[]; platform: string[] }>;
    /** False when the person already had the tag. */
    add(tag: MemberTag, by: string | null): Promise<boolean>;
    remove(hostId: string | null, phone: string, tag: string): Promise<void>;
    /** Remove the tag only if it was given by `by` (e.g. `pass:<bookingId>`): a tag someone gave by hand stays. True when removed. */
    removeGranted(hostId: string | null, phone: string, tag: string, by: string): Promise<boolean>;
    countByTag(hostId: string | null): Promise<Map<string, number>>;
  };
}
