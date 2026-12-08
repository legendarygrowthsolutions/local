import type { ListingInput, PayoutAccount } from "@/contracts";
import type {
  Area, Block, Booking, Category, City, EntityRating, Guide, GuideItem, Host, HostMember, JourneyTemplate, Listing, Place, PlaceClaim, RatingSummary, Resource, Review,
  ReviewTargetKind, Session, SlotRule, TicketType, User, Venue,
} from "@/contracts";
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
  channel: "sms" | "whatsapp";
  status: "sent" | "failed" | "skipped";
  provider: string;
  providerRef: string | null;
  error: string | null;
  body: string | null;
  createdAt: string;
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
  createdAt: string;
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
    insert(m: HostMember): Promise<HostMember>;
    update(id: string, patch: Partial<HostMember>): Promise<HostMember | null>;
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
    sessions(listingIds: string[]): Promise<Session[]>;
    ticketTypes(listingIds: string[]): Promise<TicketType[]>;
    listByHost(hostId: string): Promise<Listing[]>;
    insert(l: Listing): Promise<Listing>;
    update(id: string, patch: Partial<Listing>): Promise<Listing | null>;
    replaceSessions(listingId: string, sessions: Session[]): Promise<void>;
    replaceTicketTypes(listingId: string, tickets: TicketType[]): Promise<void>;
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
    listByBooking(bookingId: string): Promise<NotificationRecord[]>;
    /** Latest attempts across these bookings (for the host's activity view). */
    listForBookings(bookingIds: string[], limit?: number): Promise<NotificationRecord[]>;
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
    update(id: string, patch: Partial<Pick<PaymentRecord, "status" | "ref" | "method">>): Promise<void>;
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
  media: {
    insert(m: { id: string; ownerId: string; contentType: string; data: Buffer; createdAt: string; private?: boolean }): Promise<void>;
    get(id: string): Promise<{ contentType: string; data: Buffer; private: boolean; ownerId: string } | null>;
    exists(id: string): Promise<boolean>;
  };
}
