/**
 * Row types as Kysely sees them (camelCase; CamelCasePlugin maps to snake_case columns).
 * Booleans are 0/1 integers, money is integer paise, JSON columns are strings.
 */
type Bool = number;
type Json = string;

export interface CitiesTable { id: string; slug: string; name: string; state: string; lat: number; lng: number; active: Bool; tagline: string }
export interface AreasTable { id: string; cityId: string; slug: string; name: string; lat: number; lng: number }
export interface CategoriesTable { id: string; slug: string; name: string; singular: string; parentId: string | null; icon: string; sort: number; blurb: string | null; hidden: Bool }
export interface JourneyTemplatesTable {
  id: string; name: string; description: string; allowedCategories: Json; bookingMode: string; schedule: string; pricing: string;
  ticketScope: string | null; steps: Json; rules: Json; fees: Json; cancellation: Json; ctaLabel: string; sort: number; active: Bool;
  reschedule: Json | null;
}
export interface UsersTable {
  id: string; phone: string; name: string | null; gender: string | null; dob: string | null; cityId: string | null; interests: Json;
  role: string; avatar: string | null; notifications: Json | null; createdAt: string;
}
export interface UserSavedTable { userId: string; itemId: string; createdAt: string }
export interface UserFollowingTable { userId: string; hostId: string; createdAt: string }
export interface HostsTable {
  id: string; userId: string | null; type: string; slug: string; brandName: string; cityId: string; bio: string; instagram: string | null;
  kycStatus: string; status: string; since: string; contactName: string; contactPhone: string; email: string | null;
  website: string | null; gstin: string | null; expectedPerMonth: string; wantsPaid: Bool; reviewNote: string | null; submittedAt: string;
  settings: Json | null;
  mode: string;
  /** See 0016_host_contact: opt-in public number and social links (JSON). */
  publicPhone?: string | null;
  links?: Json | null;
  /** 1 = a real host account runs it; 0 = a brand created from imported data (see 0010_places). */
  claimed: Bool;
  /** See 0013_content_updated_at; null on older rows, set by the repository. */
  updatedAt?: string | null;
  /** See 0014_reviews: blended rating (null = none) and how many ratings it is from. Set by repo.ratings only. */
  rating?: number | null; ratingCount?: number;
}
export interface HostDocumentsTable { id: string; hostId: string; kind: string; fileName: string; mediaId: string | null; status: string; sort: number }
export interface HostMembersTable {
  id: string; hostId: string; userId: string | null; phone: string; name: string | null; role: string; status: string;
  invitedBy: string | null; createdAt: string; scope: Json | null;
  /** See 0026_team_roles: the member's custom role, null = built-in Manager. */
  roleId?: string | null;
}
export interface HostRolesTable { id: string; hostId: string; name: string; permissions: Json; createdAt: string }
export interface ListingsTable {
  id: string; hostId: string; cityId: string; areaId: string | null; categoryId: string; subcategoryId: string | null; templateId: string;
  slug: string; title: string; summary: string; description: string; media: Json; venueName: string | null; address: string | null; lat: number | null;
  lng: number | null; ageLimit: string; languages: Json; tags: Json; thingsToKnow: Json; externalUrl: string | null; status: string;
  featuredRank: number | null; formFields: Json; createdAt: string; reviewNote: string | null;
  visibility: string; shareToken: string | null; inviteOnly: Bool;
  /** See 0035_listing_password: scrypt hash of the share link's password (null = none). Only repo.listings.setPasswordHash writes it. */
  passwordHash?: string | null;
  /** See 0013_content_updated_at; null on older rows, set by the repository. */
  updatedAt?: string | null;
  /** See 0014_reviews: blended rating (null = none) and how many ratings it is from. Set by repo.ratings only. */
  rating?: number | null; ratingCount?: number;
  /** See 0017_festival: JSON FestivalConfig (null = an ordinary listing), and the staff-catalogue version (only repo.listings.bumpOpsVersion writes it). */
  festival?: Json | null; opsVersion?: number;
  /** See 0024_listing_terms: JSON ListingTerms; null = none. */
  terms?: Json | null;
}
export interface ListingSessionsTable { id: string; listingId: string; startsAt: string; endsAt: string; capacity: number; sold: number; label: string }
export interface TicketTypesTable {
  id: string; listingId: string; sessionId: string | null; name: string; description: string; price: number; qty: number; sold: number;
  perOrderMax: number; isPass: Bool; sort: number;
  /** See 0027_ticket_gst: hundredths of a percent (1800 = 18%); 0 = no GST. */
  gstRate?: number;
  /** See 0044_gst_included. */
  gstInclusive?: Bool;
  /** See 0017_festival. `counterPrice` is paise; `includes` is JSON PassIncludes. */
  kind: string; itemKey: string | null; counterPrice: number | null; channel: string; includes: Json | null;
  /** See 0038_ticket_featured. */
  featured?: number;
  /** See 0039_ticket_section. */
  section?: string | null;
  /** See 0042_guest_lists. */
  dayTitle?: string | null;
}
export interface VenuesTable {
  id: string; hostId: string; cityId: string; areaId: string; templateId: string; slug: string; name: string; summary: string;
  description: string; media: Json; address: string; lat: number; lng: number; amenities: Json; hoursLabel: string; sports: Json;
  thingsToKnow: Json; featuredRank: number | null; status: string; reviewNote: string | null;
  /** See 0013_content_updated_at; null on older rows, set by the repository. */
  updatedAt?: string | null;
  /** See 0014_reviews: blended rating (null = none) and how many ratings it is from. Set by repo.ratings only. */
  rating?: number | null; ratingCount?: number;
}
export interface ResourcesTable {
  id: string; venueId: string; name: string; sport: string; indoor: Bool; surface: string; slotLengthMins: number; capacity: number; sort: number;
}
export interface SlotRulesTable {
  id: string; resourceId: string; openMins: number; closeMins: number; minMins: number; maxMins: number; bufferMins: number;
  advanceDays: number; priceBase: number; pricePeak: number; peak: Json;
}
export interface BlocksTable { id: string; resourceId: string; startsAt: string; endsAt: string; reason: string }
export interface CouponsTable {
  id: string; code: string; type: string; value: number; maxDiscount: number; description: string; perUserLimit: number | null;
  firstBookingOnly: Bool; minSubtotal: number; validUntil: string | null; active: Bool;
  validFrom: string | null; totalLimit: number | null; cityId: string | null; createdAt: string | null; updatedAt: string | null;
}
export interface HostPayoutAccountsTable {
  hostId: string; method: string; holderName: string; accountNumber: string | null; ifsc: string | null; bankName: string | null;
  upiId: string | null; updatedAt: string; updatedBy: string | null;
}
/** See 0034_host_gateway_accounts. The two `…Enc` columns are sealed with src/lib/secret-box.ts. */
export interface HostGatewayAccountsTable {
  hostId: string; provider: string; keyId: string; keySecretEnc: string; webhookSecretEnc: string; webhookToken: string; enabled: number;
  createdAt: string; updatedAt: string; updatedBy: string | null;
}
export interface PayoutsTable {
  id: string; hostId: string; cycleFrom: string; cycleTo: string; bookings: number; gross: number; refunds: number; deductions: number;
  adjustment: number; amount: number; method: string; reference: string; paidOn: string; paidTo: string; notes: string | null;
  recordedBy: string; createdAt: string; voidedAt: string | null; voidedBy: string | null; voidReason: string | null;
}
export interface BookingsTable {
  id: string; code: string; userId: string; kind: string; listingId: string | null; venueId: string | null; cityId: string; title: string;
  venueName: string; status: string; subtotal: number; discount: number; convenienceFee: number; gstOnFee: number; total: number;
  couponCode: string | null; attendee: Json | null; startsAt: string; endsAt: string; holdExpiresAt: string | null; createdAt: string;
  paymentRef: string | null; seeded: Bool; checkedInAt: string | null;
  source: string; paymentMethod: string | null; amountDue: number; notes: string | null; rescheduledCount: number; rescheduledFrom: string | null;
  createdBy: string | null; groupId: string | null;
  /** See 0028_booking_gst: paise; 0 = none. */
  gstOnTickets?: number;
  /** See 0044_gst_included: paise; 0 = none. */
  gstInTickets?: number;
  /** JSON of the discount rule applied automatically (see TicketDiscount); null = none, or a coupon. */
  discountRule: Json | null;
  /** See 0043_split_payments: paise. */
  cashPart?: number | null;
  /** See 0024_listing_terms. */
  termsAcceptedAt?: string | null;
  /** See 0040_booking_import: all null unless the booking came in from an uploaded sheet. */
  soldVia?: string | null;
  externalRef?: string | null;
  importId?: string | null;
  importRow?: string | null;
}
/** Another platform selling the same imported event. `priceFrom` is paise; null = free. */
export interface ListingOffersTable { listingId: string; source: string; url: string; priceFrom: number | null; soldOut: Bool; checkedAt: string }
export interface ListingSoldHereTable { importedId: string; listingId: string; urls: Json; createdBy: string; createdAt: string }
/** See 0045_listing_whatsapp: a row = booking confirmations for this event also go out on WhatsApp. */
export interface ListingWhatsappTable { listingId: string; createdBy: string; createdAt: string }
export interface BookingEventsTable { id: string; bookingId: string; kind: string; actorUserId: string | null; actorRole: string; data: Json | null; createdAt: string }
export interface NotificationsTable {
  id: string; bookingId: string; kind: string; dedupeKey: string; recipient: string; audience: string; channel: string; status: string;
  provider: string; providerRef: string | null; error: string | null; body: string | null; createdAt: string;
}
export interface UserNotificationsTable {
  id: string; userId: string; kind: string; dedupeKey: string; title: string; body: string | null; href: string | null;
  bookingId: string | null; readAt: string | null; createdAt: string;
}
export interface BroadcastsTable {
  id: string; kind: string; title: string; body: string | null; href: string | null; audience: string; audienceLabel: string;
  recipients: number; sentBy: string | null; createdAt: string;
}
/** See 0031_club_members. */
/** See 0042_guest_lists. `perks` is JSON GuestListPerks. */
export interface GuestListsTable {
  id: string; listingId: string; hostId: string; name: string; tag: string; perks: Json; ticketRuleId: string | null; stallRuleId: string | null;
  active: Bool; sort: number; createdBy: string; createdAt: string;
}
export interface GuestListMembersTable { id: string; listId: string; listingId: string; phone: string; name: string | null; bookingId: string | null; addedBy: string; createdAt: string; removedAt: string | null }
export interface ClubMembersTable {
  userId: string; cityId: string | null; source: string; bookingId: string | null; consentText: string; joinedAt: string; leftAt: string | null;
}
export interface BookingItemsTable {
  id: string; bookingId: string; line: number; ticketTypeId: string | null; sessionId: string | null; resourceId: string | null;
  startsAt: string | null; endsAt: string | null; label: string; qty: number; unitPrice: number;
  /** See 0028_booking_gst: hundredths of a percent; 0 = none. */
  gstRate?: number;
  /** See 0044_gst_included. */
  gstInclusive?: Bool;
}
export interface PaymentsTable { id: string; bookingId: string; provider: string; method: string; status: string; amount: number; ref: string; orderId: string | null; gatewayHostId: string | null; createdAt: string }
/** See 0025_otp_delivery for `channel` and `deliveryRef`. */
export interface OtpCodesTable { phone: string; codeHash: string; expiresAt: string; attempts: number; sentAt: string; channel: string | null; deliveryRef: string | null }
export interface AuthSessionsTable { id: string; userId: string; createdAt: string; expiresAt: string }
export interface RateLimitsTable { key: string; count: number; resetAt: string }
export interface MediaTable { id: string; ownerId: string; contentType: string; private: number; bytes: number; data: string; createdAt: string }
export interface ListingRevisionsTable {
  id: string; targetId: string; kind: string; hostId: string; submittedBy: string; input: string; status: string; note: string | null;
  createdAt: string; decidedAt: string | null;
}
export interface ListingViewsTable { targetId: string; day: string; count: number }
export interface GuidesTable {
  id: string; cityId: string; slug: string; title: string; intro: string; categoryId: string | null; status: string; authorName: string;
  coverMediaId: string | null; faq: Json; publishedAt: string | null; updatedAt: string; createdAt: string;
}
export interface GuideItemsTable {
  id: string; guideId: string; position: number; kind: string; listingId: string | null; venueId: string | null; name: string | null;
  areaId: string | null; address: string | null; lat: number | null; lng: number | null; mapsUrl: string | null; blurb: string; imageMediaId: string | null;
}
export interface PlacesTable {
  id: string; hostId: string; cityId: string; areaId: string | null; slug: string; name: string; type: string; address: string | null;
  postcode: string | null; lat: number; lng: number; phone: string | null; website: string | null; email: string | null; instagram: string | null;
  openingHours: Json | null; priceRange: number | null; cuisines: Json; tags: Json; media: Json; description: string | null; venueId: string | null;
  status: string; source: string; fsqPlaceId: string | null; fsqCategories: Json | null; fsqRefreshedAt: string | null; googlePlaceId: string | null;
  googleBusinessStatus: string | null; googleCheckedAt: string | null; createdAt: string; updatedAt: string;
  /** See 0033_place_editorial: JSON PlaceEditorial, null = none. */
  editorial?: Json | null;
  /** See 0014_reviews: blended rating (null = none) and how many ratings it is from. Set by repo.ratings only. */
  rating?: number | null; ratingCount?: number;
}
/** Google Places Details responses, at most 30 days old (see 0011_google_place_cache). */
export interface GooglePlaceCacheTable { googlePlaceId: string; fields: string; payload: Json; fetchedAt: string }
export interface PlaceClaimsTable {
  id: string; hostId: string; userId: string; placeId: string | null; method: string; phoneUsed: string | null; status: string;
  message: string | null; notes: string | null; documents: Json; createdAt: string; updatedAt: string; decidedAt: string | null; decidedBy: string | null;
}

export interface ReviewsTable {
  id: string; targetKind: string; targetId: string; resourceId: string | null; source: string; sourceUrl: string | null; sourceRef: string | null;
  userId: string | null; bookingId: string | null; authorName: string; authorAvatar: string | null; rating: number; title: string | null; body: string | null;
  published: Bool; publishedAt: string | null; moderationNote: string | null; reviewedAt: string; createdAt: string; updatedAt: string;
}
export interface RatingSummariesTable {
  targetKind: string; targetId: string; source: string; rating: number | null; ratingCount: number; sourceUrl: string | null; fetchedAt: string;
}
/** Background fetches from a source for one city (see 0015_import_runs). */
export interface ImportRunsTable {
  id: string; source: string; cityId: string; status: string; startedBy: string | null; startedAt: string; finishedAt: string | null;
  progress: Json | null; error: string | null; snapshot: string | null; summary: Json | null;
}


// ---------- festivals (0017_festival). `balance` / `amount` / `balanceAfter`: paise for purse 'cash', units for item purses. ----------
export interface EntitlementsTable {
  id: string; listingId: string; bookingId: string; userId: string; kind: string; itemKey: string; label: string; sessionId: string | null;
  qty: number; used: number; source: string; createdAt: string;
}
export interface RedemptionsTable {
  id: string; entitlementId: string; bookingId: string; listingId: string; kind: string; qty: number; boothId: string | null; operatorId: string;
  cardId: string | null; day: string; requestId: string; createdAt: string;
}
export interface BoothsTable { id: string; listingId: string; name: string; type: string; itemKey: string | null; allowCustomAmount: Bool; active: Bool; sort: number; gstRate: number; gstInclusive: Bool; vendor: Json | null;
  /** 0023: "off" | "manual" | "auto". */ kotMode: string; kotCopies: number; /** Internal counter, never sent to clients. */ lastOrderNo: number;
  /** 0036. Optional so rows built before it still type-check; the columns have defaults. */ receiptMode?: string; creditsPerTap?: number; buyWhenShort?: Bool }
export interface BoothItemsTable { id: string; boothId: string; listingId: string; name: string; price: number; active: Bool; sort: number }
export interface EventStaffTable {
  id: string; listingId: string; phone: string; userId: string | null; name: string | null; boothIds: Json | null; permissions: Json; status: string; createdAt: string;
}
export interface WalletCardsTable {
  id: string; listingId: string; uid: string; userId: string | null; bookingId: string | null; holderName: string | null; holderPhone: string | null;
  status: string; issuedBy: string; issuedBoothId: string | null; issuedAt: string; replacedById: string | null;
}
export interface WalletBalancesTable { cardId: string; purse: string; balance: number }
export interface WalletLedgerTable {
  id: string; listingId: string; cardId: string; purse: string; type: string; amount: number; balanceAfter: number; collected: number; method: string | null;
  boothId: string | null; operatorId: string; note: string | null; items: Json | null; refId: string | null; bookingId: string | null; day: string; requestId: string;
  createdAt: string; tax: Json | null; discount: Json | null; orderNo: number | null;
  /** See 0043_split_payments: paise. */
  cashPart?: number | null;
}
/** `value`: hundredths of a percent (pct) or paise (flat); `maxDiscount`: paise. `hostId` null = platform rule. */
export interface DiscountRulesTable {
  id: string; hostId: string | null; listingId: string | null; name: string; active: Bool; target: string; boothIds: Json | null; kind: string; value: number;
  maxDiscount: number | null; audience: string; tag: string | null; createdBy: string | null; createdAt: string; updatedAt: string;
}
/** `hostId` '' = a tag given by the platform. */
export interface MemberTagsTable { hostId: string; phone: string; tag: string; name: string | null; createdBy: string | null; createdAt: string }
export interface OpsRequestsTable { listingId: string; key: string; kind: string; result: Json | null; operatorId: string; createdAt: string }
export interface OpsEventsTable {
  id: string; listingId: string; kind: string; boothId: string | null; operatorId: string; cardId: string | null; bookingId: string | null; data: Json | null; createdAt: string;
}

/** 0037_food_bills: bills paid in money at a central food counter. Money columns are paise. */
export interface FoodBillsTable {
  id: string; listingId: string; billNo: number; boothId: string; operatorId: string; phone: string | null; guestName: string | null; bookingId: string | null;
  method: string; listed: number; discount: number; manual: Json | null; total: number; note: string | null; day: string; requestId: string; createdAt: string;
  refundedAt: string | null; refundNote: string | null; refundedBy: string | null; refundDay: string | null;
  /** See 0043_split_payments: paise. */
  cashPart?: number | null;
}
/** One row per stall on a bill. `method`, `day` and `refunded` are copied from the bill so a stall's rows read on their own. */
export interface FoodBillPartsTable {
  id: string; billId: string; listingId: string; boothId: string; boothName: string; orderNo: number; items: Json; listed: number; discount: Json | null; tax: Json | null;
  total: number; day: string; createdAt: string; refunded: Bool;
}

// ---------- open games (0021_play_sessions). `totalCost` is paise; times are UTC ISO strings. ----------
export interface PlaySessionsTable {
  id: string; cityId: string; sport: string; venueId: string; hostUserId: string; startsAt: string; endsAt: string;
  spots: number; joined: number; totalCost: number | null; note: string | null; status: string; createdAt: string;
}
export interface PlaySessionPlayersTable { sessionId: string; userId: string; joinedAt: string }

/** See 0032_blog. JSON in `links`; `featured` is 0/1. */
export interface BlogAuthorsTable { id: string; slug: string; name: string; role: string | null; bio: string; avatarMediaId: string | null; links: Json; createdAt: string; updatedAt: string }
export interface BlogCategoriesTable { id: string; slug: string; name: string; description: string | null; sort: number; createdAt: string }
export interface BlogPostsTable {
  id: string; slug: string; title: string; excerpt: string; body: string; coverMediaId: string | null; coverAlt: string | null; authorId: string;
  categoryId: string | null; featured: number; seoTitle: string | null; seoDescription: string | null; status: string; publishedAt: string | null;
  createdAt: string; updatedAt: string;
}
export interface BlogPostTagsTable { postId: string; tag: string; tagSlug: string; position: number }
export interface BlogPostStatsTable { postId: string; day: string; views: number; d25: number; d50: number; d75: number; d100: number }
export interface Database {
  cities: CitiesTable;
  areas: AreasTable;
  categories: CategoriesTable;
  journeyTemplates: JourneyTemplatesTable;
  users: UsersTable;
  userSaved: UserSavedTable;
  userFollowing: UserFollowingTable;
  hosts: HostsTable;
  hostDocuments: HostDocumentsTable;
  hostMembers: HostMembersTable;
  hostRoles: HostRolesTable;
  listings: ListingsTable;
  listingSessions: ListingSessionsTable;
  ticketTypes: TicketTypesTable;
  venues: VenuesTable;
  resources: ResourcesTable;
  slotRules: SlotRulesTable;
  blocks: BlocksTable;
  coupons: CouponsTable;
  hostPayoutAccounts: HostPayoutAccountsTable;
  hostGatewayAccounts: HostGatewayAccountsTable;
  payouts: PayoutsTable;
  bookings: BookingsTable;
  bookingItems: BookingItemsTable;
  payments: PaymentsTable;
  otpCodes: OtpCodesTable;
  authSessions: AuthSessionsTable;
  rateLimits: RateLimitsTable;
  listingViews: ListingViewsTable;
  media: MediaTable;
  listingRevisions: ListingRevisionsTable;
  bookingEvents: BookingEventsTable;
  listingOffers: ListingOffersTable;
  listingSoldHere: ListingSoldHereTable;
  listingWhatsapp: ListingWhatsappTable;
  discountRules: DiscountRulesTable;
  memberTags: MemberTagsTable;
  notifications: NotificationsTable;
  userNotifications: UserNotificationsTable;
  broadcasts: BroadcastsTable;
  clubMembers: ClubMembersTable;
  guestLists: GuestListsTable;
  guestListMembers: GuestListMembersTable;
  guides: GuidesTable;
  guideItems: GuideItemsTable;
  blogAuthors: BlogAuthorsTable;
  blogCategories: BlogCategoriesTable;
  blogPosts: BlogPostsTable;
  blogPostTags: BlogPostTagsTable;
  blogPostStats: BlogPostStatsTable;
  places: PlacesTable;
  googlePlaceCache: GooglePlaceCacheTable;
  placeClaims: PlaceClaimsTable;
  reviews: ReviewsTable;
  ratingSummaries: RatingSummariesTable;
  importRuns: ImportRunsTable;
  entitlements: EntitlementsTable;
  redemptions: RedemptionsTable;
  booths: BoothsTable;
  boothItems: BoothItemsTable;
  eventStaff: EventStaffTable;
  walletCards: WalletCardsTable;
  walletBalances: WalletBalancesTable;
  walletLedger: WalletLedgerTable;
  opsRequests: OpsRequestsTable;
  opsEvents: OpsEventsTable;
  foodBills: FoodBillsTable;
  foodBillParts: FoodBillPartsTable;
  playSessions: PlaySessionsTable;
  playSessionPlayers: PlaySessionPlayersTable;
}
