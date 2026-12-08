import type {
  Area, Block, Booking, BookingItem, Category, City, Host, HostDocument, HostMember, JourneyTemplate, Listing, Resource, Session, SlotRule, TicketType, User, Venue,
} from "@/contracts";
import type { Guide, GuideItem, Place } from "@/contracts";
import { DEFAULT_RESCHEDULE } from "@/contracts";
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

export const memberToRow = (m: HostMember): T.HostMembersTable => ({ ...m, createdAt: utc(m.createdAt), scope: m.scope ? JSON.stringify(m.scope) : null });
export const memberFromRow = (r: T.HostMembersTable): HostMember => ({
  ...r,
  role: r.role as HostMember["role"],
  status: r.status as HostMember["status"],
  scope: r.scope ? (JSON.parse(r.scope) as string[]) : null,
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
});
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const listingFromRow = ({ updatedAt: _u, rating, ratingCount, ...r }: T.ListingsTable): Listing => ({
  ...r,
  ...ratingFromRow({ rating, ratingCount }),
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
  visibility: "public", shareToken: null, inviteOnly: false,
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

export const ticketToRow = (t: TicketType, sort: number): T.TicketTypesTable => ({ ...t, price: toPaise(t.price), isPass: b(t.isPass), sort });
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
  isPass: isTrue(r.isPass),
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
  total: toPaise(x.price.total),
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
  amountDue: toPaise(x.amountDue ?? 0),
  notes: x.notes ?? null,
  rescheduledCount: x.rescheduledCount ?? 0,
  rescheduledFrom: x.rescheduledFrom ?? null,
  createdBy: x.createdBy ?? null,
  groupId: x.groupId ?? null,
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
    total: fromPaise(r.total),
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
  amountDue: fromPaise(r.amountDue ?? 0),
  notes: r.notes ?? null,
  rescheduledCount: num(r.rescheduledCount ?? 0),
  rescheduledFrom: r.rescheduledFrom ?? null,
  createdBy: r.createdBy ?? null,
  groupId: r.groupId ?? null,
});
export const bookingPatch = (p: Partial<Booking>) => {
  const { items: _i, price, ...rest } = p;
  void _i;
  const full = bookingToRow({ ...EMPTY_BOOKING, ...rest, price: price ?? EMPTY_BOOKING.price });
  const out = pick(full, rest);
  if (price) Object.assign(out, { subtotal: full.subtotal, discount: full.discount, convenienceFee: full.convenienceFee, gstOnFee: full.gstOnFee, total: full.total });
  return out;
};
const EMPTY_BOOKING = {
  id: "", code: "", userId: "", kind: "listing", listingId: null, venueId: null, cityId: "", title: "", venueName: "", status: "held", items: [],
  price: { subtotal: 0, discount: 0, convenienceFee: 0, gstOnFee: 0, total: 0 }, couponCode: null, attendee: null, startsAt: "", endsAt: "",
  holdExpiresAt: null, createdAt: "", paymentRef: null, seeded: false, checkedInAt: null, source: "online", paymentMethod: null, amountDue: 0, notes: null,
  rescheduledCount: 0, rescheduledFrom: null, createdBy: null, groupId: null,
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
