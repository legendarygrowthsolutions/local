import type {
  Area, Block, Booking, BookingItem, Category, City, Host, HostDocument, HostMember, JourneyTemplate, Listing, Resource, Session, SlotRule, TicketType, User, Venue,
} from "@/contracts";
import type { Guide, GuideItem, Place } from "@/contracts";
import type { Booth, BoothItem, Entitlement, EventStaff, FestivalConfig, FoodBill, FoodBillPart, LedgerEntry, LedgerLine, LedgerTax, OpsEvent, OpsPermission, PassIncludes, Redemption, WalletBalance, WalletCard } from "@/contracts";
import { CASH_PURSE, DEFAULT_RESCHEDULE, HOST_PERMISSIONS, KOT_MODES } from "@/contracts";
import type { HostPermission, TeamRole } from "@/contracts";
import type { Coupon } from "@/lib/pricing";
import type * as T from "./tables";

/** Money is stored as integer paise; the domain speaks rupees (2 dp). */
export const toPaise = (rupees: number) => Math.round(rupees * 100);
export const fromPaise = (paise: number) => Number(paise) / 100;
const b = (v: boolean | undefined | null) => (v ? 1 : 0);
const isTrue = (v: unknown) => v === 1 || v === true || v === "1";
const j = (v: unknown) => JSON.stringify(v);
function pj<V>(v: string | null | undefined, fallback: V): V {
  if (v == null || v === "") return fallback;
  try {
    return JSON.parse(v) as V;
  } catch {
    return fallback;
  }
}
const num = (v: unknown) => Number(v);
/** Instants are stored in UTC so they sort and compare correctly as strings. */
const utc = (v: string) => {
  const t = v ? Date.parse(v) : NaN;
  return Number.isNaN(t) ? v : new Date(t).toISOString();
};

/** Blended rating columns (0014_reviews): read on every rated entity, never written by its *ToRow / *Patch. */
type RatingCols = { rating?: number | null; ratingCount?: number };
/** Present only once something is rated, so unrated entities keep their pre-0011 shape (readers use `?? null` / `?? 0`). */
const ratingFromRow = (r: RatingCols): { rating?: number; ratingCount?: number } =>
  r.rating == null ? {} : { rating: num(r.rating), ratingCount: r.ratingCount == null ? 0 : num(r.ratingCount) };

/** Only keep keys that are present, so partial patches map to partial row updates. */
function pick<R>(full: R, patch: object): Partial<R> {
  const out: Partial<R> = {};
  for (const [k, v] of Object.entries(patch)) if (v !== undefined && k in (full as object)) (out as Record<string, unknown>)[k] = (full as Record<string, unknown>)[k];
  return out;
}

// ---------- cities / areas / categories ----------
export const cityToRow = (c: City): T.CitiesTable => ({ ...c, active: b(c.active) });
export const cityFromRow = (r: T.CitiesTable): City => ({ ...r, lat: num(r.lat), lng: num(r.lng), active: isTrue(r.active) });
export const cityPatch = (p: Partial<City>) => pick(cityToRow({ ...EMPTY_CITY, ...p }), p);
const EMPTY_CITY: City = { id: "", slug: "", name: "", state: "", lat: 0, lng: 0, active: false, tagline: "" };

export const areaToRow = (a: Area): T.AreasTable => ({ ...a });
export const areaFromRow = (r: T.AreasTable): Area => ({ ...r, lat: num(r.lat), lng: num(r.lng) });

export const categoryToRow = (c: Category): T.CategoriesTable => ({ ...c, blurb: c.blurb ?? null, hidden: c.hidden ? 1 : 0 });
export const categoryFromRow = (r: T.CategoriesTable): Category => {
  const { blurb, hidden, ...rest } = r;
  return { ...rest, sort: num(r.sort), ...(blurb != null ? { blurb } : {}), ...(hidden ? { hidden: true } : {}) };
};

// ---------- journey templates ----------
export const templateToRow = (t: JourneyTemplate, sort = 0): T.JourneyTemplatesTable => ({
  id: t.id,
  name: t.name,
  description: t.description,
  allowedCategories: j(t.allowedCategories),
  bookingMode: t.bookingMode,
  schedule: t.schedule,
  pricing: t.pricing,
  ticketScope: t.ticketScope,
  steps: j(t.steps),
  rules: j(t.rules),
  fees: j(t.fees),
  cancellation: j(t.cancellation),
  reschedule: j(t.reschedule ?? DEFAULT_RESCHEDULE),
  ctaLabel: t.ctaLabel,
  sort,
  active: b(t.active),
});
export const templateFromRow = (r: T.JourneyTemplatesTable): JourneyTemplate => ({
  id: r.id,
  name: r.name,
  description: r.description,
  allowedCategories: pj(r.allowedCategories, []),
  bookingMode: r.bookingMode as JourneyTemplate["bookingMode"],
  schedule: r.schedule as JourneyTemplate["schedule"],
  pricing: r.pricing as JourneyTemplate["pricing"],
  ticketScope: r.ticketScope as JourneyTemplate["ticketScope"],
  steps: pj(r.steps, []),
  rules: pj(r.rules, {} as JourneyTemplate["rules"]),
  fees: pj(r.fees, {} as JourneyTemplate["fees"]),
  cancellation: pj(r.cancellation, {} as JourneyTemplate["cancellation"]),
  reschedule: pj(r.reschedule, DEFAULT_RESCHEDULE),
  ctaLabel: r.ctaLabel,
  active: isTrue(r.active),
});
export const templatePatch = (p: Partial<JourneyTemplate>) => {
  const row = pick(templateToRow({ ...EMPTY_TEMPLATE, ...p }), p);
  delete (row as { sort?: number }).sort;
  return row;
};
const EMPTY_TEMPLATE = {
  id: "", name: "", description: "", allowedCategories: [], bookingMode: "none", schedule: "single", pricing: "free", ticketScope: null, steps: [],
  rules: {}, fees: {}, cancellation: {}, reschedule: DEFAULT_RESCHEDULE, ctaLabel: "", active: false,
} as unknown as JourneyTemplate;

// ---------- users ----------
export type UserCore = Omit<User, "saved" | "following">;
export const userToRow = (u: UserCore): T.UsersTable => ({
  id: u.id,
  phone: u.phone,
  name: u.name,
  gender: u.gender,
  dob: u.dob,
  cityId: u.cityId,
  interests: j(u.interests ?? []),
  role: u.role,
  avatar: u.avatar ?? null,
  notifications: u.notifications ? j(u.notifications) : null,
  createdAt: utc(u.createdAt),
});
export const userFromRow = (r: T.UsersTable, saved: string[], following: string[]): User => ({
  id: r.id,
  phone: r.phone,
  name: r.name,
  gender: r.gender as User["gender"],
  dob: r.dob,
  cityId: r.cityId,
  interests: pj(r.interests, []),
  role: r.role as User["role"],
  saved,
  following,
  ...(r.notifications ? { notifications: pj(r.notifications, undefined as unknown as NonNullable<User["notifications"]>) } : {}),
  avatar: r.avatar,
  createdAt: r.createdAt,
});
export const userPatch = (p: Partial<User>) => {
  const { saved: _s, following: _f, ...rest } = p;
  void _s;
  void _f;
  return pick(userToRow({ ...EMPTY_USER, ...rest }), rest);
};
const EMPTY_USER: UserCore = { id: "", phone: "", name: null, gender: null, dob: null, cityId: null, interests: [], role: "user", createdAt: "" };

// ---------- hosts ----------
export const hostToRow = (h: Host): T.HostsTable => {
  const { documents: _d, ...rest } = h;
  void _d;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { settings, claimed, rating: _r, ratingCount: _rc, publicPhone, links, ...row } = rest;
  // Missing `claimed` means claimed: only the places importer creates unclaimed brands.
  return {
    ...row,
    mode: h.mode ?? "marketplace",
    wantsPaid: b(h.wantsPaid),
    submittedAt: utc(rest.submittedAt),
    settings: settings == null ? null : j(settings),
    claimed: claimed === false ? 0 : 1,
    publicPhone: publicPhone ?? null,
    links: links && Object.values(links).some(Boolean) ? j(links) : null,
  };
};
export const hostDocToRow = (hostId: string, d: HostDocument, sort: number): T.HostDocumentsTable => ({
  id: d.id,
  kind: d.kind,
  fileName: d.fileName,
  mediaId: d.mediaId ?? null,
  status: d.status,
  hostId,
  sort,
});
// updatedAt (0010) is only read by repo.content.lastModified(), not part of the domain types.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const hostFromRow = ({ settings, claimed, updatedAt: _u, rating, ratingCount, publicPhone, links, ...r }: T.HostsTable, docs: T.HostDocumentsTable[]): Host => ({
  ...r,
  // Like settings: only present when set.
  ...(publicPhone ? { publicPhone } : {}),
  ...(links ? { links: pj<NonNullable<Host["links"]>>(links, {}) } : {}),
  ...ratingFromRow({ rating, ratingCount }),
  ...(settings ? { settings: pj<unknown>(settings, null) } : {}),
  // Always a boolean on read (optional only on input: a host built without it is claimed).
  claimed: claimed == null || isTrue(claimed),
  type: r.type as Host["type"],
  kycStatus: r.kycStatus as Host["kycStatus"],
  status: r.status as Host["status"],
  mode: r.mode as Host["mode"],
  wantsPaid: isTrue(r.wantsPaid),
  documents: docs
    .sort((a, b) => num(a.sort) - num(b.sort))
    .map((d) => ({ id: d.id, kind: d.kind as HostDocument["kind"], fileName: d.fileName, ...(d.mediaId ? { mediaId: d.mediaId } : {}), status: d.status as HostDocument["status"] })),
});
export const hostPatch = (p: Partial<Host>) => {
  const { documents: _d, ...rest } = p;
  void _d;
  return pick(hostToRow({ ...EMPTY_HOST, ...rest }), rest);
};
const EMPTY_HOST = {
  id: "", userId: null, type: "organiser", slug: "", brandName: "", cityId: "", bio: "", instagram: null, kycStatus: "none", status: "pending", since: "",
  contactName: "", contactPhone: "", email: null, website: null, gstin: null, expectedPerMonth: "", wantsPaid: false, documents: [], reviewNote: null, submittedAt: "",
  settings: null,
  mode: "marketplace",
} as Host;

export const memberToRow = (m: HostMember): T.HostMembersTable => ({ ...m, createdAt: utc(m.createdAt), scope: m.scope ? JSON.stringify(m.scope) : null, roleId: m.roleId ?? null });
export const memberFromRow = (r: T.HostMembersTable): HostMember => ({
  ...r,
  role: r.role as HostMember["role"],
  status: r.status as HostMember["status"],
  scope: r.scope ? (JSON.parse(r.scope) as string[]) : null,
  roleId: r.roleId ?? null,
});
export const teamRoleToRow = (r: TeamRole): T.HostRolesTable => ({ ...r, createdAt: utc(r.createdAt), permissions: JSON.stringify(r.permissions) });
/** Unknown permission names (from a newer build, or removed ones) are dropped rather than trusted. */
export const teamRoleFromRow = (r: T.HostRolesTable): TeamRole => ({
  ...r,
  permissions: (JSON.parse(r.permissions) as string[]).filter((p): p is HostPermission => (HOST_PERMISSIONS as readonly string[]).includes(p)),
});

// ---------- listings ----------
export const listingToRow = (l: Listing): T.ListingsTable => ({
  id: l.id,
  hostId: l.hostId,
  cityId: l.cityId,
  areaId: l.areaId,
  categoryId: l.categoryId,
  subcategoryId: l.subcategoryId,
  templateId: l.templateId,
  slug: l.slug,
  title: l.title,
  summary: l.summary,
  description: l.description,
  media: j(l.media),
  venueName: l.venueName,
  address: l.address,
  lat: l.lat,
  lng: l.lng,
  ageLimit: l.ageLimit,
  languages: j(l.languages),
  tags: j(l.tags),
  thingsToKnow: j(l.thingsToKnow),
  externalUrl: l.externalUrl,
  status: l.status,
  featuredRank: l.featuredRank,
  formFields: j(l.formFields),
  createdAt: utc(l.createdAt),
  reviewNote: l.reviewNote ?? null,
  visibility: l.visibility ?? "public",
  shareToken: l.shareToken ?? null,
  inviteOnly: l.inviteOnly ? 1 : 0,
  // `opsVersion` is deliberately not written here: only repo.listings.bumpOpsVersion changes it, so a
  // listing object read earlier can't put an old version back.
  festival: l.festival ? j(l.festival) : null,
  terms: l.terms ? j(l.terms) : null,
});
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const listingFromRow = ({ updatedAt: _u, rating, ratingCount, festival, opsVersion, terms, passwordHash, ...r }: T.ListingsTable): Listing => ({
  ...r,
  // The hash itself stays in the database; listings only say whether one is set.
  ...(passwordHash ? { hasPassword: true } : {}),
  // Only present once set, like `festival`.
  ...(terms ? { terms: pj<Listing["terms"]>(terms, null) } : {}),
  ...ratingFromRow({ rating, ratingCount }),
  // Like ratings: only present once set, so ordinary listings keep their old shape (readers use festivalOf() / `?? 0`).
  ...(festival ? { festival: pj<FestivalConfig | null>(festival, null) } : {}),
  ...(festival || num(opsVersion ?? 0) > 0 ? { opsVersion: num(opsVersion ?? 0) } : {}),
  media: pj(r.media, []),
  languages: pj(r.languages, []),
  tags: pj(r.tags, []),
  thingsToKnow: pj(r.thingsToKnow, []),
  status: r.status as Listing["status"],
  featuredRank: r.featuredRank == null ? null : num(r.featuredRank),
  formFields: pj(r.formFields, []),
  areaId: r.areaId ?? null,
  venueName: r.venueName ?? null,
  address: r.address ?? null,
  lat: r.lat == null ? null : num(r.lat),
  lng: r.lng == null ? null : num(r.lng),
  visibility: (r.visibility === "private" ? "private" : "public") as Listing["visibility"],
  shareToken: r.shareToken ?? null,
  inviteOnly: Boolean(r.inviteOnly),
});
export const listingPatch = (p: Partial<Listing>) => pick(listingToRow({ ...EMPTY_LISTING, ...p }), p);
const EMPTY_LISTING = {
  id: "", hostId: "", cityId: "", areaId: "", categoryId: "", subcategoryId: null, templateId: "", slug: "", title: "", summary: "", description: "",
  media: [], venueName: "", address: "", lat: 0, lng: 0, ageLimit: "", languages: [], tags: [], thingsToKnow: [], externalUrl: null, status: "draft",
  featuredRank: null, formFields: [], createdAt: "", reviewNote: null,
  visibility: "public", shareToken: null, inviteOnly: false, festival: null, terms: null,
} as Listing;

export const sessionToRow = (s: Session & { sold?: number }): T.ListingSessionsTable => ({
  id: s.id,
  listingId: s.listingId,
  startsAt: s.startsAt,
  endsAt: s.endsAt,
  capacity: s.capacity,
  sold: s.sold ?? 0,
  label: s.label,
});
export const sessionFromRow = (r: T.ListingSessionsTable): Session => ({
  id: r.id,
  listingId: r.listingId,
  startsAt: r.startsAt,
  endsAt: r.endsAt,
  capacity: num(r.capacity),
  sold: num(r.sold),
  label: r.label,
});

/**
 * Every column is written explicitly (never spread): fixture and imported tickets predate the festival
 * fields, and a multi-row insert needs the same keys on every row. A `pass` is always `isPass`.
 */
export const ticketToRow = (t: Omit<TicketType, "kind" | "itemKey" | "counterPrice" | "channel" | "includes"> & Partial<TicketType>, sort: number): T.TicketTypesTable => ({
  id: t.id,
  listingId: t.listingId,
  sessionId: t.sessionId,
  name: t.name,
  description: t.description,
  price: toPaise(t.price),
  qty: t.qty,
  sold: t.sold,
  perOrderMax: t.perOrderMax,
  isPass: b(t.isPass || t.kind === "pass"),
  gstRate: Math.round((t.gstPct ?? 0) * 100),
  gstInclusive: b(!!t.gstInclusive),
  sort,
  kind: t.kind ?? "standard",
  itemKey: t.itemKey ?? null,
  counterPrice: t.counterPrice == null ? null : toPaise(t.counterPrice),
  channel: t.channel ?? "both",
  includes: t.includes ? j(t.includes) : null,
  featured: t.featured ? 1 : 0,
  section: t.section?.trim() || null,
  dayTitle: t.dayTitle?.trim() || null,
});
/** Partial ticket (+ optional `sort`) → partial row; `id` and `listingId` are never patched. */
export const ticketPatch = (p: Partial<TicketType> & { sort?: number }): Partial<T.TicketTypesTable> => {
  const { sort, ...rest } = p;
  const row = pick(ticketToRow({ ...EMPTY_TICKET, ...rest }, 0), rest) as Partial<T.TicketTypesTable>;
  delete row.id;
  delete row.listingId;
  if (rest.kind === "pass") row.isPass = 1;
  if (sort !== undefined) row.sort = sort;
  return row;
};
const EMPTY_TICKET: TicketType = {
  id: "", listingId: "", sessionId: null, name: "", description: "", price: 0, qty: 0, sold: 0, perOrderMax: 1, isPass: false,
  kind: "standard", itemKey: null, counterPrice: null, channel: "both", includes: null,
};
export const ticketFromRow = (r: T.TicketTypesTable): TicketType => ({
  id: r.id,
  listingId: r.listingId,
  sessionId: r.sessionId,
  name: r.name,
  description: r.description,
  price: fromPaise(r.price),
  qty: num(r.qty),
  sold: num(r.sold),
  perOrderMax: num(r.perOrderMax),
  isPass: isTrue(r.isPass) || r.kind === "pass",
  gstPct: num(r.gstRate ?? 0) / 100,
  ...(isTrue(r.gstInclusive ?? 0) ? { gstInclusive: true } : {}),
  kind: (r.kind ?? "standard") as TicketType["kind"],
  itemKey: r.itemKey ?? null,
  counterPrice: r.counterPrice == null ? null : fromPaise(r.counterPrice),
  channel: (r.channel ?? "both") as TicketType["channel"],
  includes: r.includes ? pj<PassIncludes | null>(r.includes, null) : null,
  ...(num(r.featured ?? 0) ? { featured: true } : {}),
  ...(r.section ? { section: r.section } : {}),
  ...(r.dayTitle ? { dayTitle: r.dayTitle } : {}),
});

// ---------- venues ----------
export const venueToRow = (v: Venue): T.VenuesTable => ({
  id: v.id,
  hostId: v.hostId,
  cityId: v.cityId,
  areaId: v.areaId,
  templateId: v.templateId,
  slug: v.slug,
  name: v.name,
  summary: v.summary,
  description: v.description,
  media: j(v.media),
  address: v.address,
  lat: v.lat,
  lng: v.lng,
  amenities: j(v.amenities),
  hoursLabel: v.hoursLabel,
  sports: j(v.sports),
  thingsToKnow: j(v.thingsToKnow),
  featuredRank: v.featuredRank,
  status: v.status,
  reviewNote: v.reviewNote ?? null,
});
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const venueFromRow = ({ updatedAt: _u, rating, ratingCount, ...r }: T.VenuesTable): Venue => ({
  ...r,
  ...ratingFromRow({ rating, ratingCount }),
  media: pj(r.media, []),
  lat: num(r.lat),
  lng: num(r.lng),
  amenities: pj(r.amenities, []),
  sports: pj(r.sports, []),
  thingsToKnow: pj(r.thingsToKnow, []),
  featuredRank: r.featuredRank == null ? null : num(r.featuredRank),
  status: r.status as Venue["status"],
});
export const venuePatch = (p: Partial<Venue>) => pick(venueToRow({ ...EMPTY_VENUE, ...p }), p);
const EMPTY_VENUE = {
  id: "", hostId: "", cityId: "", areaId: "", templateId: "", slug: "", name: "", summary: "", description: "", media: [], address: "", lat: 0, lng: 0,
  amenities: [], hoursLabel: "", sports: [], thingsToKnow: [], featuredRank: null, status: "draft", reviewNote: null,
} as Venue;

export const resourceToRow = (r: Resource, sort: number): T.ResourcesTable => ({ ...r, indoor: b(r.indoor), sort });
export const resourceFromRow = (r: T.ResourcesTable): Resource => ({
  id: r.id,
  venueId: r.venueId,
  name: r.name,
  sport: r.sport,
  indoor: isTrue(r.indoor),
  surface: r.surface,
  slotLengthMins: num(r.slotLengthMins),
  capacity: num(r.capacity),
});

export const ruleToRow = (r: SlotRule): T.SlotRulesTable => ({ ...r, priceBase: toPaise(r.priceBase), pricePeak: toPaise(r.pricePeak), peak: j(r.peak) });
export const ruleFromRow = (r: T.SlotRulesTable): SlotRule => ({
  id: r.id,
  resourceId: r.resourceId,
  openMins: num(r.openMins),
  closeMins: num(r.closeMins),
  minMins: num(r.minMins),
  maxMins: num(r.maxMins),
  bufferMins: num(r.bufferMins),
  advanceDays: num(r.advanceDays),
  priceBase: fromPaise(r.priceBase),
  pricePeak: fromPaise(r.pricePeak),
  peak: pj(r.peak, []),
});

export const blockToRow = (x: Block): T.BlocksTable => ({ ...x });
export const blockFromRow = (r: T.BlocksTable): Block => ({ ...r });

export const couponToRow = (c: Coupon & { id: string; active?: boolean; createdAt?: string | null; updatedAt?: string | null }): T.CouponsTable => ({
  id: c.id,
  code: c.code.toUpperCase(),
  type: c.type,
  value: c.value,
  maxDiscount: c.maxDiscount,
  description: c.description,
  perUserLimit: c.perUserLimit ?? null,
  firstBookingOnly: b(c.firstBookingOnly),
  minSubtotal: toPaise(c.minSubtotal ?? 0),
  validUntil: c.validUntil ?? null,
  active: b(c.active ?? true),
  validFrom: c.validFrom ?? null,
  totalLimit: c.totalLimit ?? null,
  cityId: c.cityId ?? null,
  createdAt: c.createdAt ?? null,
  updatedAt: c.updatedAt ?? null,
});
export const couponFromRow = (r: T.CouponsTable): Coupon => ({
  code: r.code,
  type: r.type as Coupon["type"],
  value: num(r.value),
  maxDiscount: num(r.maxDiscount),
  description: r.description,
  perUserLimit: r.perUserLimit == null ? null : num(r.perUserLimit),
  firstBookingOnly: isTrue(r.firstBookingOnly),
  minSubtotal: fromPaise(r.minSubtotal),
  validUntil: r.validUntil,
  validFrom: r.validFrom ?? null,
  totalLimit: r.totalLimit == null ? null : num(r.totalLimit),
  cityId: r.cityId ?? null,
});
export const couponRecordFromRow = (r: T.CouponsTable) => ({
  ...couponFromRow(r),
  id: r.id,
  active: isTrue(r.active),
  createdAt: r.createdAt ?? null,
  updatedAt: r.updatedAt ?? null,
});

// ---------- bookings ----------
export const bookingToRow = (x: Booking): T.BookingsTable => ({
  id: x.id,
  code: x.code,
  userId: x.userId,
  kind: x.kind,
  listingId: x.listingId,
  venueId: x.venueId,
  cityId: x.cityId,
  title: x.title,
  venueName: x.venueName,
  status: x.status,
  subtotal: toPaise(x.price.subtotal),
  discount: toPaise(x.price.discount),
  convenienceFee: toPaise(x.price.convenienceFee),
  gstOnFee: toPaise(x.price.gstOnFee),
  gstOnTickets: toPaise(x.price.gstOnTickets ?? 0),
  gstInTickets: toPaise(x.price.gstInTickets ?? 0),
  total: toPaise(x.price.total),
  discountRule: x.price.discountRule ? j(x.price.discountRule) : null,
  couponCode: x.couponCode,
  attendee: x.attendee ? j(x.attendee) : null,
  startsAt: x.startsAt,
  endsAt: x.endsAt,
  // Always UTC so SQL can compare it as a string against now().
  holdExpiresAt: x.holdExpiresAt ? utc(x.holdExpiresAt) : null,
  createdAt: utc(x.createdAt),
  paymentRef: x.paymentRef,
  seeded: b(x.seeded),
  checkedInAt: x.checkedInAt ?? null,
  source: x.source ?? "online",
  paymentMethod: x.paymentMethod ?? null,
  cashPart: x.cashPart == null ? null : toPaise(x.cashPart),
  amountDue: toPaise(x.amountDue ?? 0),
  notes: x.notes ?? null,
  rescheduledCount: x.rescheduledCount ?? 0,
  rescheduledFrom: x.rescheduledFrom ?? null,
  createdBy: x.createdBy ?? null,
  groupId: x.groupId ?? null,
  termsAcceptedAt: x.termsAcceptedAt ? utc(x.termsAcceptedAt) : null,
  soldVia: x.soldVia ?? null,
  externalRef: x.externalRef ?? null,
  importId: x.importId ?? null,
  importRow: x.importRow ?? null,
});
export const itemToRow = (bookingId: string, it: BookingItem, line: number): T.BookingItemsTable => ({
  id: `${bookingId}_${line}`,
  bookingId,
  line,
  ticketTypeId: it.ticketTypeId,
  sessionId: it.sessionId,
  resourceId: it.resourceId,
  startsAt: it.startsAt,
  endsAt: it.endsAt,
  label: it.label,
  qty: it.qty,
  unitPrice: toPaise(it.unitPrice),
  gstRate: Math.round((it.gstPct ?? 0) * 100),
  gstInclusive: b(!!it.gstInclusive),
});
export const itemFromRow = (r: T.BookingItemsTable): BookingItem => ({
  ticketTypeId: r.ticketTypeId,
  sessionId: r.sessionId,
  resourceId: r.resourceId,
  startsAt: r.startsAt,
  endsAt: r.endsAt,
  label: r.label,
  qty: num(r.qty),
  unitPrice: fromPaise(r.unitPrice),
  ...(num(r.gstRate ?? 0) > 0 ? { gstPct: num(r.gstRate) / 100, ...(isTrue(r.gstInclusive ?? 0) ? { gstInclusive: true } : {}) } : {}),
});
export const bookingFromRow = (r: T.BookingsTable, items: T.BookingItemsTable[]): Booking => ({
  id: r.id,
  code: r.code,
  userId: r.userId,
  kind: r.kind as Booking["kind"],
  listingId: r.listingId,
  venueId: r.venueId,
  cityId: r.cityId,
  title: r.title,
  venueName: r.venueName,
  status: r.status as Booking["status"],
  items: items.sort((a, b) => num(a.line) - num(b.line)).map(itemFromRow),
  price: {
    subtotal: fromPaise(r.subtotal),
    discount: fromPaise(r.discount),
    convenienceFee: fromPaise(r.convenienceFee),
    gstOnFee: fromPaise(r.gstOnFee),
    ...(num(r.gstOnTickets ?? 0) > 0 ? { gstOnTickets: fromPaise(r.gstOnTickets!) } : {}),
    ...(num(r.gstInTickets ?? 0) > 0 ? { gstInTickets: fromPaise(r.gstInTickets!) } : {}),
    total: fromPaise(r.total),
    ...(r.discountRule ? { discountRule: pj<NonNullable<Booking["price"]["discountRule"]>>(r.discountRule, undefined as never) } : {}),
  },
  couponCode: r.couponCode,
  attendee: r.attendee ? pj(r.attendee, null) : null,
  startsAt: r.startsAt,
  endsAt: r.endsAt,
  holdExpiresAt: r.holdExpiresAt,
  createdAt: r.createdAt,
  paymentRef: r.paymentRef,
  seeded: isTrue(r.seeded),
  checkedInAt: r.checkedInAt,
  source: (r.source ?? "online") as Booking["source"],
  paymentMethod: (r.paymentMethod ?? null) as Booking["paymentMethod"],
  ...(r.cashPart == null ? {} : { cashPart: fromPaise(r.cashPart) }),
  amountDue: fromPaise(r.amountDue ?? 0),
  notes: r.notes ?? null,
  rescheduledCount: num(r.rescheduledCount ?? 0),
  rescheduledFrom: r.rescheduledFrom ?? null,
  createdBy: r.createdBy ?? null,
  groupId: r.groupId ?? null,
  ...(r.termsAcceptedAt ? { termsAcceptedAt: r.termsAcceptedAt } : {}),
  // Only on imported bookings, so every other booking reads exactly as before.
  ...(r.importId ? { soldVia: r.soldVia ?? null, externalRef: r.externalRef ?? null, importId: r.importId, importRow: r.importRow ?? null } : {}),
});
export const bookingPatch = (p: Partial<Booking>) => {
  const { items: _i, price, ...rest } = p;
  void _i;
  const full = bookingToRow({ ...EMPTY_BOOKING, ...rest, price: price ?? EMPTY_BOOKING.price });
  const out = pick(full, rest);
  if (price) Object.assign(out, { subtotal: full.subtotal, discount: full.discount, convenienceFee: full.convenienceFee, gstOnFee: full.gstOnFee, gstOnTickets: full.gstOnTickets, gstInTickets: full.gstInTickets, total: full.total, discountRule: full.discountRule });
  return out;
};
const EMPTY_BOOKING = {
  id: "", code: "", userId: "", kind: "listing", listingId: null, venueId: null, cityId: "", title: "", venueName: "", status: "held", items: [],
  price: { subtotal: 0, discount: 0, convenienceFee: 0, gstOnFee: 0, total: 0 }, couponCode: null, attendee: null, startsAt: "", endsAt: "",
  holdExpiresAt: null, createdAt: "", paymentRef: null, seeded: false, checkedInAt: null, source: "online", paymentMethod: null, amountDue: 0, notes: null,
  rescheduledCount: 0, rescheduledFrom: null, createdBy: null, groupId: null, termsAcceptedAt: null,
  soldVia: null, externalRef: null, importId: null, importRow: null,
} as Booking;

// ---------- guides ----------
export const guideToRow = (g: Guide): T.GuidesTable => ({
  id: g.id,
  cityId: g.cityId,
  slug: g.slug,
  title: g.title,
  intro: g.intro,
  categoryId: g.categoryId,
  status: g.status,
  authorName: g.authorName,
  coverMediaId: g.coverMediaId,
  faq: j(g.faq),
  publishedAt: g.publishedAt,
  updatedAt: g.updatedAt,
  createdAt: g.createdAt,
});
export const guideFromRow = (r: T.GuidesTable, items: T.GuideItemsTable[]): Guide => ({
  id: r.id,
  cityId: r.cityId,
  slug: r.slug,
  title: r.title,
  intro: r.intro,
  categoryId: r.categoryId ?? null,
  status: r.status === "published" ? "published" : "draft",
  authorName: r.authorName,
  coverMediaId: r.coverMediaId ?? null,
  faq: pj(r.faq, []),
  publishedAt: r.publishedAt ?? null,
  updatedAt: r.updatedAt,
  createdAt: r.createdAt,
  items: items.map(guideItemFromRow).sort((a, b) => a.position - b.position),
});
export const guideItemToRow = (it: GuideItem): T.GuideItemsTable => ({ ...it });
export const guideItemFromRow = (r: T.GuideItemsTable): GuideItem => ({
  id: r.id,
  guideId: r.guideId,
  position: num(r.position),
  kind: r.kind as GuideItem["kind"],
  listingId: r.listingId ?? null,
  venueId: r.venueId ?? null,
  name: r.name ?? null,
  areaId: r.areaId ?? null,
  address: r.address ?? null,
  lat: r.lat == null ? null : num(r.lat),
  lng: r.lng == null ? null : num(r.lng),
  mapsUrl: r.mapsUrl ?? null,
  blurb: r.blurb,
  imageMediaId: r.imageMediaId ?? null,
});

// ---------- places ----------
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const placeToRow = ({ rating: _r, ratingCount: _rc, ...p }: Place): T.PlacesTable => ({
  ...p,
  openingHours: p.openingHours == null ? null : j(p.openingHours),
  cuisines: j(p.cuisines),
  tags: j(p.tags),
  media: j(p.media),
  fsqCategories: j(p.fsqCategories),
  editorial: p.editorial ? j(p.editorial) : null,
});
export const placeFromRow = (r: T.PlacesTable): Place => ({
  id: r.id,
  hostId: r.hostId,
  cityId: r.cityId,
  areaId: r.areaId ?? null,
  slug: r.slug,
  name: r.name,
  type: r.type as Place["type"],
  address: r.address ?? null,
  postcode: r.postcode ?? null,
  lat: num(r.lat),
  lng: num(r.lng),
  phone: r.phone ?? null,
  website: r.website ?? null,
  email: r.email ?? null,
  instagram: r.instagram ?? null,
  openingHours: r.openingHours == null ? null : pj<Place["openingHours"]>(r.openingHours, null),
  priceRange: r.priceRange == null ? null : num(r.priceRange),
  cuisines: pj(r.cuisines, []),
  tags: pj(r.tags, []),
  media: pj(r.media, []),
  description: r.description ?? null,
  venueId: r.venueId ?? null,
  status: r.status as Place["status"],
  source: r.source as Place["source"],
  fsqPlaceId: r.fsqPlaceId ?? null,
  fsqCategories: pj(r.fsqCategories, []),
  fsqRefreshedAt: r.fsqRefreshedAt ?? null,
  googlePlaceId: r.googlePlaceId ?? null,
  googleBusinessStatus: (r.googleBusinessStatus ?? null) as Place["googleBusinessStatus"],
  googleCheckedAt: r.googleCheckedAt ?? null,
  editorial: r.editorial == null ? null : pj<Place["editorial"]>(r.editorial, null),
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
  ...ratingFromRow(r),
});
/** Partial place → partial row (JSON columns re-encoded); `id` is never patched. */
export const placePatch = (p: Partial<Place>): Partial<T.PlacesTable> => {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { id: _id, rating: _r, ratingCount: _rc, ...rest } = p;
  const out: Record<string, unknown> = { ...rest };
  if ("openingHours" in rest) out.openingHours = rest.openingHours == null ? null : j(rest.openingHours);
  if ("editorial" in rest) out.editorial = rest.editorial == null ? null : j(rest.editorial);
  for (const k of ["cuisines", "tags", "media", "fsqCategories"] as const) if (rest[k] !== undefined) out[k] = j(rest[k]);
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out as Partial<T.PlacesTable>;
};

// ---------- place claims ----------
export const claimToRow = (c: import("@/contracts").PlaceClaim): T.PlaceClaimsTable => ({ ...c, documents: j(c.documents) });
export const claimFromRow = (r: T.PlaceClaimsTable): import("@/contracts").PlaceClaim => ({
  id: r.id,
  hostId: r.hostId,
  userId: r.userId,
  placeId: r.placeId ?? null,
  method: r.method as import("@/contracts").ClaimMethod,
  phoneUsed: r.phoneUsed ?? null,
  status: r.status as import("@/contracts").ClaimStatus,
  message: r.message ?? null,
  notes: r.notes ?? null,
  documents: pj(r.documents, []),
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
  decidedAt: r.decidedAt ?? null,
  decidedBy: r.decidedBy ?? null,
});

// ---------- reviews / ratings ----------
export const reviewToRow = (r: import("@/contracts").Review): T.ReviewsTable => ({ ...r, published: b(r.published) });
export const reviewFromRow = (r: T.ReviewsTable): import("@/contracts").Review => ({
  id: r.id,
  targetKind: r.targetKind as import("@/contracts").ReviewTargetKind,
  targetId: r.targetId,
  resourceId: r.resourceId ?? null,
  source: r.source as import("@/contracts").ReviewSource,
  sourceUrl: r.sourceUrl ?? null,
  sourceRef: r.sourceRef ?? null,
  userId: r.userId ?? null,
  bookingId: r.bookingId ?? null,
  authorName: r.authorName,
  authorAvatar: r.authorAvatar ?? null,
  rating: num(r.rating),
  title: r.title ?? null,
  body: r.body ?? null,
  published: isTrue(r.published),
  publishedAt: r.publishedAt ?? null,
  moderationNote: r.moderationNote ?? null,
  reviewedAt: r.reviewedAt,
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
});
export const ratingSummaryFromRow = (r: T.RatingSummariesTable): import("@/contracts").RatingSummary => ({
  targetKind: r.targetKind as import("@/contracts").ReviewTargetKind,
  targetId: r.targetId,
  source: r.source as import("@/contracts").ReviewSource,
  rating: r.rating == null ? null : num(r.rating),
  ratingCount: num(r.ratingCount),
  sourceUrl: r.sourceUrl ?? null,
  fetchedAt: r.fetchedAt,
});

// ---------- festivals (0017_festival) ----------
/**
 * THE UNIT RULE for wallet balances and ledger amounts: the `cash` purse is money (rupees in the
 * domain, integer paise in the database); every other purse (`item:<key>[@<session>]`) counts whole
 * credits and is stored as it is. Item credits are never converted, so they can never become money.
 */
export const purseToDb = (purse: string, amount: number) => (purse === CASH_PURSE ? toPaise(amount) : Math.round(amount));
export const purseFromDb = (purse: string, stored: number) => (purse === CASH_PURSE ? fromPaise(stored) : num(stored));

export const entitlementToRow = (e: Entitlement): T.EntitlementsTable => ({
  id: e.id, listingId: e.listingId, bookingId: e.bookingId, userId: e.userId, kind: e.kind, itemKey: e.itemKey, label: e.label, sessionId: e.sessionId,
  qty: e.qty, used: e.used, source: e.source, createdAt: utc(e.createdAt),
});
export const entitlementFromRow = (r: T.EntitlementsTable): Entitlement => ({
  id: r.id, listingId: r.listingId, bookingId: r.bookingId, userId: r.userId, kind: r.kind as Entitlement["kind"], itemKey: r.itemKey, label: r.label,
  sessionId: r.sessionId ?? null, qty: num(r.qty), used: num(r.used), source: r.source as Entitlement["source"], createdAt: r.createdAt,
});

export const redemptionToRow = (r: Redemption): T.RedemptionsTable => ({
  id: r.id, entitlementId: r.entitlementId, bookingId: r.bookingId, listingId: r.listingId, kind: r.kind, qty: r.qty, boothId: r.boothId, operatorId: r.operatorId,
  cardId: r.cardId, day: r.day, requestId: r.requestId, createdAt: utc(r.createdAt),
});
export const redemptionFromRow = (r: T.RedemptionsTable): Redemption => ({
  id: r.id, entitlementId: r.entitlementId, bookingId: r.bookingId, listingId: r.listingId, kind: r.kind as Redemption["kind"], qty: num(r.qty),
  boothId: r.boothId ?? null, operatorId: r.operatorId, cardId: r.cardId ?? null, day: r.day, requestId: r.requestId, createdAt: r.createdAt,
});

export const boothToRow = (x: Booth): T.BoothsTable => ({
  id: x.id, listingId: x.listingId, name: x.name, type: x.type, itemKey: x.itemKey, allowCustomAmount: b(x.allowCustomAmount), active: b(x.active), sort: x.sort,
  gstRate: Math.round(x.gstRate * 100), gstInclusive: b(x.gstInclusive), vendor: x.vendor ? j(x.vendor) : null, kotMode: x.kotMode, kotCopies: x.kotCopies, lastOrderNo: 0,
  receiptMode: x.receiptMode, creditsPerTap: x.creditsPerTap, buyWhenShort: b(x.buyWhenShort),
});
export const boothFromRow = (r: T.BoothsTable): Booth => ({
  id: r.id, listingId: r.listingId, name: r.name, type: r.type as Booth["type"], itemKey: r.itemKey ?? null, allowCustomAmount: isTrue(r.allowCustomAmount),
  active: isTrue(r.active), sort: num(r.sort), gstRate: num(r.gstRate ?? 0) / 100, gstInclusive: r.gstInclusive == null ? true : isTrue(r.gstInclusive),
  vendor: pj<Booth["vendor"]>(r.vendor, null),
  kotMode: (KOT_MODES as readonly string[]).includes(r.kotMode) ? (r.kotMode as Booth["kotMode"]) : "off", kotCopies: Math.min(3, Math.max(1, num(r.kotCopies ?? 1))),
  receiptMode: (KOT_MODES as readonly string[]).includes(r.receiptMode ?? "") ? (r.receiptMode as Booth["receiptMode"]) : "off",
  creditsPerTap: Math.min(20, Math.max(1, num(r.creditsPerTap ?? 1))), buyWhenShort: r.buyWhenShort == null ? true : isTrue(r.buyWhenShort),
});
export const boothPatch = (p: Partial<Booth>) => {
  const row = pick(boothToRow({ ...EMPTY_BOOTH, ...p }), p);
  delete row.id;
  delete row.listingId;
  return row;
};
const EMPTY_BOOTH: Booth = { id: "", listingId: "", name: "", type: "fnb", itemKey: null, allowCustomAmount: false, active: true, sort: 0, gstRate: 0, gstInclusive: true, vendor: null, kotMode: "off", kotCopies: 1, receiptMode: "off", creditsPerTap: 1, buyWhenShort: true };

export const boothItemToRow = (x: BoothItem): T.BoothItemsTable => ({
  id: x.id, boothId: x.boothId, listingId: x.listingId, name: x.name, price: toPaise(x.price), active: b(x.active), sort: x.sort,
});
export const boothItemFromRow = (r: T.BoothItemsTable): BoothItem => ({
  id: r.id, boothId: r.boothId, listingId: r.listingId, name: r.name, price: fromPaise(r.price), active: isTrue(r.active), sort: num(r.sort),
});
export const boothItemPatch = (p: Partial<BoothItem>) => {
  const row = pick(boothItemToRow({ ...EMPTY_BOOTH_ITEM, ...p }), p);
  delete row.id;
  delete row.boothId;
  delete row.listingId;
  return row;
};
const EMPTY_BOOTH_ITEM: BoothItem = { id: "", boothId: "", listingId: "", name: "", price: 0, active: true, sort: 0 };

export const staffToRow = (s: EventStaff): T.EventStaffTable => ({
  id: s.id, listingId: s.listingId, phone: s.phone, userId: s.userId, name: s.name, boothIds: s.boothIds ? j(s.boothIds) : null, permissions: j(s.permissions),
  status: s.status, createdAt: utc(s.createdAt),
});
export const staffFromRow = (r: T.EventStaffTable): EventStaff => ({
  id: r.id, listingId: r.listingId, phone: r.phone, userId: r.userId ?? null, name: r.name ?? null, boothIds: r.boothIds ? pj<string[] | null>(r.boothIds, null) : null,
  permissions: pj<OpsPermission[]>(r.permissions, []), status: r.status as EventStaff["status"], createdAt: r.createdAt,
});
export const staffPatch = (p: Partial<EventStaff>) => {
  const row = pick(staffToRow({ ...EMPTY_STAFF, ...p }), p);
  delete row.id;
  delete row.listingId;
  return row;
};
const EMPTY_STAFF: EventStaff = { id: "", listingId: "", phone: "", userId: null, name: null, boothIds: null, permissions: [], status: "active", createdAt: "" };

export const cardToRow = (c: WalletCard): T.WalletCardsTable => ({
  id: c.id, listingId: c.listingId, uid: c.uid, userId: c.userId, bookingId: c.bookingId, holderName: c.holderName, holderPhone: c.holderPhone, status: c.status,
  issuedBy: c.issuedBy, issuedBoothId: c.issuedBoothId, issuedAt: utc(c.issuedAt), replacedById: c.replacedById,
});
export const cardFromRow = (r: T.WalletCardsTable): WalletCard => ({
  id: r.id, listingId: r.listingId, uid: r.uid, userId: r.userId ?? null, bookingId: r.bookingId ?? null, holderName: r.holderName ?? null,
  holderPhone: r.holderPhone ?? null, status: r.status as WalletCard["status"], issuedBy: r.issuedBy, issuedBoothId: r.issuedBoothId ?? null, issuedAt: r.issuedAt,
  replacedById: r.replacedById ?? null,
});
export const cardPatch = (p: Partial<WalletCard>) => {
  const row = pick(cardToRow({ ...EMPTY_CARD, ...p }), p);
  delete row.id;
  delete row.listingId;
  return row;
};
const EMPTY_CARD: WalletCard = {
  id: "", listingId: "", uid: "", userId: null, bookingId: null, holderName: null, holderPhone: null, status: "active", issuedBy: "", issuedBoothId: null, issuedAt: "",
  replacedById: null,
};

export const balanceFromRow = (r: T.WalletBalancesTable): WalletBalance => ({ cardId: r.cardId, purse: r.purse, balance: purseFromDb(r.purse, r.balance) });

/** `amount` / `balanceAfter` follow the unit rule above; `collected` is always money. Line items keep rupee prices inside the JSON. */
export const ledgerToRow = (e: LedgerEntry): T.WalletLedgerTable => ({
  id: e.id, listingId: e.listingId, cardId: e.cardId, purse: e.purse, type: e.type, amount: purseToDb(e.purse, e.amount), balanceAfter: purseToDb(e.purse, e.balanceAfter),
  collected: toPaise(e.collected), method: e.method, boothId: e.boothId, operatorId: e.operatorId, note: e.note, items: e.items ? j(e.items) : null, refId: e.refId,
  bookingId: e.bookingId, day: e.day, requestId: e.requestId, createdAt: utc(e.createdAt), tax: e.tax ? j(e.tax) : null, discount: e.discount ? j(e.discount) : null, orderNo: e.orderNo,
  cashPart: e.cashPart == null ? null : toPaise(e.cashPart),
});
export const ledgerFromRow = (r: T.WalletLedgerTable): LedgerEntry => ({
  id: r.id, listingId: r.listingId, cardId: r.cardId, purse: r.purse, type: r.type as LedgerEntry["type"], amount: purseFromDb(r.purse, r.amount),
  balanceAfter: purseFromDb(r.purse, r.balanceAfter), collected: fromPaise(r.collected), method: (r.method ?? null) as LedgerEntry["method"], boothId: r.boothId ?? null,
  operatorId: r.operatorId, note: r.note ?? null, items: r.items ? pj<LedgerLine[] | null>(r.items, null) : null, refId: r.refId ?? null, bookingId: r.bookingId ?? null,
  day: r.day, requestId: r.requestId, createdAt: r.createdAt, tax: r.tax ? pj<LedgerTax | null>(r.tax, null) : null,
  discount: r.discount ? pj<LedgerEntry["discount"]>(r.discount, null) : null,
  orderNo: r.orderNo == null ? null : num(r.orderNo),
  ...(r.cashPart == null ? {} : { cashPart: fromPaise(r.cashPart) }),
});

export const foodBillToRow = (x: FoodBill): T.FoodBillsTable => ({
  id: x.id, listingId: x.listingId, billNo: x.billNo, boothId: x.boothId, operatorId: x.operatorId, phone: x.phone, guestName: x.guestName, bookingId: x.bookingId,
  method: x.method, listed: toPaise(x.listed), discount: toPaise(x.discount), manual: x.manual ? j(x.manual) : null, total: toPaise(x.total), note: x.note, day: x.day,
  requestId: x.requestId, createdAt: utc(x.createdAt), refundedAt: x.refund ? utc(x.refund.at) : null, refundNote: x.refund?.note ?? null, refundedBy: x.refund?.operatorId ?? null, refundDay: x.refund?.day ?? null,
  cashPart: x.cashPart == null ? null : toPaise(x.cashPart),
});
export const foodBillPartToRow = (x: FoodBillPart, bill: Pick<FoodBill, "listingId" | "day" | "createdAt" | "refund">): T.FoodBillPartsTable => ({
  id: x.id, billId: x.billId, listingId: bill.listingId, boothId: x.boothId, boothName: x.boothName, orderNo: x.orderNo, items: j(x.items), listed: toPaise(x.listed),
  discount: x.discount ? j(x.discount) : null, tax: x.tax ? j(x.tax) : null, total: toPaise(x.total), day: bill.day, createdAt: utc(bill.createdAt), refunded: b(!!bill.refund),
});
export const foodBillPartFromRow = (r: T.FoodBillPartsTable): FoodBillPart => ({
  id: r.id, billId: r.billId, boothId: r.boothId, boothName: r.boothName, orderNo: num(r.orderNo), items: pj<LedgerLine[]>(r.items, []), listed: fromPaise(r.listed),
  discount: r.discount ? pj<FoodBillPart["discount"]>(r.discount, null) : null, tax: r.tax ? pj<LedgerTax | null>(r.tax, null) : null, total: fromPaise(r.total),
});
export const foodBillFromRow = (r: T.FoodBillsTable, parts: T.FoodBillPartsTable[]): FoodBill => ({
  id: r.id, listingId: r.listingId, billNo: num(r.billNo), boothId: r.boothId, operatorId: r.operatorId, phone: r.phone ?? null, guestName: r.guestName ?? null, bookingId: r.bookingId ?? null,
  method: r.method as FoodBill["method"], listed: fromPaise(r.listed), discount: fromPaise(r.discount), manual: r.manual ? pj<FoodBill["manual"]>(r.manual, null) : null, total: fromPaise(r.total),
  ...(r.cashPart == null ? {} : { cashPart: fromPaise(r.cashPart) }),
  note: r.note ?? null, day: r.day, requestId: r.requestId, createdAt: r.createdAt,
  refund: r.refundedAt ? { at: r.refundedAt, note: r.refundNote ?? null, operatorId: r.refundedBy ?? "", day: r.refundDay ?? r.day } : null,
  parts: parts.filter((p) => p.billId === r.id).sort((a, c) => (a.id < c.id ? -1 : 1)).map(foodBillPartFromRow),
});

export const opsEventToRow = (e: OpsEvent): T.OpsEventsTable => ({
  id: e.id, listingId: e.listingId, kind: e.kind, boothId: e.boothId, operatorId: e.operatorId, cardId: e.cardId, bookingId: e.bookingId,
  data: e.data ? j(e.data) : null, createdAt: utc(e.createdAt),
});
export const opsEventFromRow = (r: T.OpsEventsTable): OpsEvent => ({
  id: r.id, listingId: r.listingId, kind: r.kind, boothId: r.boothId ?? null, operatorId: r.operatorId, cardId: r.cardId ?? null, bookingId: r.bookingId ?? null,
  data: r.data ? pj<Record<string, unknown> | null>(r.data, null) : null, createdAt: r.createdAt,
});

// ---------- blog ----------
export const blogAuthorToRow = (a: import("@/contracts").BlogAuthor): T.BlogAuthorsTable => ({ ...a, links: j(a.links ?? {}) });
export const blogAuthorFromRow = (r: T.BlogAuthorsTable): import("@/contracts").BlogAuthor => ({
  id: r.id,
  slug: r.slug,
  name: r.name,
  role: r.role ?? null,
  bio: r.bio,
  avatarMediaId: r.avatarMediaId ?? null,
  links: pj(r.links, {}),
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
});
export const blogCategoryToRow = (c: import("@/contracts").BlogCategory): T.BlogCategoriesTable => ({ ...c });
export const blogCategoryFromRow = (r: T.BlogCategoriesTable): import("@/contracts").BlogCategory => ({
  id: r.id,
  slug: r.slug,
  name: r.name,
  description: r.description ?? null,
  sort: num(r.sort),
  createdAt: r.createdAt,
});
export const blogPostToRow = (p: import("@/contracts").BlogPost): T.BlogPostsTable => {
  const { tags: _tags, ...rest } = p;
  void _tags;
  return { ...rest, featured: b(p.featured), publishedAt: p.publishedAt ? utc(p.publishedAt) : null };
};
export const blogPostFromRow = (r: T.BlogPostsTable, tags: T.BlogPostTagsTable[]): import("@/contracts").BlogPost => ({
  id: r.id,
  slug: r.slug,
  title: r.title,
  excerpt: r.excerpt,
  body: r.body,
  coverMediaId: r.coverMediaId ?? null,
  coverAlt: r.coverAlt ?? null,
  authorId: r.authorId,
  categoryId: r.categoryId ?? null,
  tags: [...tags].sort((a, b) => num(a.position) - num(b.position)).map((t) => ({ name: t.tag, slug: t.tagSlug })),
  featured: isTrue(r.featured),
  seoTitle: r.seoTitle ?? null,
  seoDescription: r.seoDescription ?? null,
  status: r.status === "published" ? "published" : "draft",
  publishedAt: r.publishedAt ?? null,
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
});
