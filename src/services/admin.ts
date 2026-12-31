import "server-only";
import { revokeEntitlements } from "./festival/entitlements";
import { isFestival } from "./festival/config";
import { BookingStatusSchema, richTextToPlain } from "@/contracts";
import type {
  Booking, Category, CategoryInput, City, CityInput, Host, JourneyTemplate, Listing, TemplateInput, TicketType, User, Venue,
} from "@/contracts";
import { repo } from "@/repositories";
import { formatDate, formatWhen, fromISO, istParts } from "@/lib/time";
import { ServiceError, badRequest, conflict, notFound } from "./errors";
import { applyListing, listingInputFor, resolveHostContext } from "./host";
import { cancelWithRefund } from "./payments";
import { gatewayView } from "./gateway-accounts";
import { canListPublic, canOperate, isStandalone } from "./organiser";
import { queueNotification } from "./notifications";
import { queueHostDecision, queueListingDecision } from "./review-emails";
import { newId } from "@/lib/crypto";
import { needsKycToSell } from "@/lib/kyc";
import { ticketPriceLabel, ticketsPaid } from "@/lib/pricing";
import type { ListingInput } from "@/contracts";

export const forbidden = () => new ServiceError(403, "forbidden", "Superadmins only");
export function assertAdmin(u: User | null): asserts u is User {
  if (!u || u.role !== "admin") throw forbidden();
}

const COUNTED: Booking["status"][] = ["confirmed", "checked_in", "requested"];
const r2 = (n: number) => Math.round(n * 100) / 100;
const slugify = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

export const ADMIN_PAGE_SIZE = 30;
export interface PageOpts {
  page?: number;
  /** Open the page that holds this row (a link from an email or the overview), whatever `page` says. */
  focusId?: string;
}

/** One page of a list that is already filtered and sorted. A page past the end is pulled back to the last one. */
function pageOf<T extends { id: string }>(rows: T[], opts: PageOpts, size = ADMIN_PAGE_SIZE) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const at = opts.focusId ? rows.findIndex((r) => r.id === opts.focusId) : -1;
  const page = at >= 0 ? Math.floor(at / size) + 1 : Math.min(pages, Math.max(1, Math.floor(Number(opts.page) || 1)));
  return { items: rows.slice((page - 1) * size, page * size), total: rows.length, page, pages };
}

const needleOf = (q?: string) => q?.trim().toLowerCase().slice(0, 80) || undefined;
const has = (needle: string, ...fields: (string | null | undefined)[]) => fields.some((f) => f?.toLowerCase().includes(needle));

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

/** SQL narrows by created date with a day of margin (stored offsets vary); exact filtering happens here. */
const createdSince = (now: Date, days: number) => repo.bookings.listCreatedSince(new Date(now.getTime() - (days + 1) * 86_400_000).toISOString());

export async function adminOverview(now = new Date()) {
  const t = now.getTime();
  const ago30 = t - 30 * 86_400_000;
  const today = istParts(now).ymd;
  const [hosts, listings, venues, bookings, users, cities, bookingsToday] = await Promise.all([
    repo.hosts.list(),
    repo.listings.listAll(),
    repo.venues.listAll(),
    createdSince(now, 30),
    repo.users.count(),
    repo.cities.listAll(),
    repo.bookings.countStartingOn(today, COUNTED),
  ]);
  const counted = bookings.filter((b) => COUNTED.includes(b.status));
  const last30 = counted.filter((b) => new Date(b.createdAt).getTime() > ago30);
  const byCity = cities.map((c) => {
    const cb = last30.filter((b) => b.cityId === c.id);
    return { city: c.name, active: c.active, bookings: cb.length, gmv: r2(cb.reduce((s, b) => s + b.price.subtotal - b.price.discount, 0)) };
  });
  return {
    kpis: {
      gmv30: r2(last30.reduce((s, b) => s + b.price.subtotal - b.price.discount, 0)),
      fees30: r2(last30.reduce((s, b) => s + b.price.convenienceFee, 0)),
      bookings30: last30.length,
      bookingsToday,
      liveListings: listings.filter((l) => l.status === "live").length + venues.filter((v) => v.status === "live").length,
      approvedHosts: hosts.filter((h) => h.status === "approved").length,
      users,
    },
    queues: {
      applications: hosts.filter((h) => h.status === "pending").length,
      changes: hosts.filter((h) => h.status === "changes").length,
      listings: listings.filter((l) => l.status === "review").length + venues.filter((v) => v.status === "review").length,
      kyc: hosts.filter((h) => h.status === "approved" && h.kycStatus === "pending").length,
    },
    byCity,
    recentApplications: hosts
      .filter((h) => h.status === "pending")
      .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))
      .slice(0, 5)
      .map((h) => ({ id: h.id, brandName: h.brandName, type: h.type, city: cities.find((c) => c.id === h.cityId)?.name ?? "", submittedAt: h.submittedAt })),
  };
}

export async function adminBadges() {
  const [hosts, listings, venues, reviews] = await Promise.all([repo.hosts.list(), repo.listings.listAll(), repo.venues.listAll(), repo.reviews.counts()]);
  return {
    reviews: reviews.unpublished,
    hosts: hosts.filter((h) => h.status === "pending" || (h.status === "approved" && h.kycStatus === "pending")).length,
    listings: listings.filter((l) => l.status === "review").length + venues.filter((v) => v.status === "review").length,
  };
}

// ---------------------------------------------------------------------------
// Host applications
// ---------------------------------------------------------------------------

export type HostTab = "pending" | "changes" | "approved" | "rejected" | "kyc";

export const HOST_TYPES = ["organiser", "venue", "instructor", "community"] as const;

export async function listApplications(tab: HostTab, opts: PageOpts & { q?: string; cityId?: string; type?: string } = {}) {
  const [hosts, cities, members, listings, venues, gateways] = await Promise.all([
    repo.hosts.list(),
    repo.cities.listAll(),
    Promise.all((await repo.hosts.list()).map((h) => repo.members.listByHost(h.id))),
    repo.listings.listAll(),
    repo.venues.listAll(),
    repo.gatewayAccounts.list(),
  ]);
  const needle = needleOf(opts.q);
  const cityName = (id: string) => cities.find((c) => c.id === id)?.name ?? "";
  const inTab = (h: Host, t: HostTab) => (t === "kyc" ? h.status === "approved" && h.kycStatus === "pending" : h.status === t);
  const found = hosts
    .map((h, i) => ({ id: h.id, h, members: members[i], owner: members[i].find((m) => m.role === "owner") ?? null }))
    .filter(({ h }) => (!opts.cityId || h.cityId === opts.cityId) && (!opts.type || h.type === opts.type))
    .filter(({ h, owner }) => !needle || has(needle, h.brandName, owner?.name, owner?.phone, cityName(h.cityId)))
    .sort((a, b) => b.h.submittedAt.localeCompare(a.h.submittedAt));
  const paged = pageOf(found.filter(({ h }) => inTab(h, tab)), opts);
  const tabs: HostTab[] = ["pending", "kyc", "changes", "approved", "rejected"];
  const counts = {
    pending: hosts.filter((h) => h.status === "pending").length,
    changes: hosts.filter((h) => h.status === "changes").length,
    approved: hosts.filter((h) => h.status === "approved").length,
    rejected: hosts.filter((h) => h.status === "rejected").length,
    kyc: hosts.filter((h) => h.status === "approved" && h.kycStatus === "pending").length,
  };
  return {
    counts,
    /** How many hosts match the search and filters in each tab, so a miss in one queue points at the others. */
    matches: Object.fromEntries(tabs.map((t) => [t, found.filter(({ h }) => inTab(h, t)).length])) as Record<HostTab, number>,
    cities: cities.map((c) => ({ id: c.id, name: c.name })),
    total: paged.total,
    page: paged.page,
    pages: paged.pages,
    items: paged.items.map(({ h, members, owner }) => ({
      ...h,
      cityName: cityName(h.cityId),
      owner,
      teamSize: members.length,
      listingCount: listings.filter((l) => l.hostId === h.id).length + venues.filter((v) => v.hostId === h.id).length,
      // Never a secret: only what the panel shows.
      gateway: gatewayView(gateways.find((g) => g.hostId === h.id) ?? null),
    })),
  };
}

function kycFrom(h: Host): Host["kycStatus"] {
  if (!h.wantsPaid && !h.documents.length) return "none";
  const ok = (k: string) => h.documents.some((d) => d.kind === k && d.status === "verified");
  return ok("pan") && ok("bank") ? "verified" : "pending";
}

export async function decideHost(hostId: string, decision: "approved" | "changes" | "rejected", note?: string) {
  const h = await repo.hosts.byId(hostId);
  if (!h) throw notFound("Host not found");
  if ((decision === "changes" || decision === "rejected") && !note) throw badRequest("Add a note so the applicant knows what to do");
  const patch: Partial<Host> = { status: decision, reviewNote: decision === "approved" ? null : note ?? null };
  if (decision === "approved") patch.kycStatus = kycFrom(h);
  // A standalone host approved for a public upgrade becomes a marketplace host; its type keeps its business meaning.
  if (isStandalone(h) && decision === "approved") patch.mode = "marketplace";
  // A standalone host declined or sent back for a public upgrade keeps private-event access (status approved,
  // mode standalone). The note stays on the host, and "Go public" shows it so the organiser can fix and resubmit.
  if (isStandalone(h) && decision !== "approved") patch.status = "approved";
  const updated = await repo.hosts.update(hostId, patch);
  void queueHostDecision(h.email, { brandName: h.brandName, decision, note, kycPending: decision === "approved" && h.wantsPaid && patch.kycStatus !== "verified", upgrade: isStandalone(h) });
  return updated;
}

export async function decideDocument(hostId: string, docId: string, status: "verified" | "rejected" | "uploaded") {
  const h = await repo.hosts.byId(hostId);
  if (!h) throw notFound("Host not found");
  if (!h.documents.some((d) => d.id === docId)) throw notFound("Document not found");
  const documents = h.documents.map((d) => (d.id === docId ? { ...d, status } : d));
  const next = { ...h, documents };
  return repo.hosts.update(hostId, { documents, kycStatus: h.status === "approved" || h.kycStatus !== "none" ? kycFrom(next) : h.kycStatus });
}

// ---------------------------------------------------------------------------
// Listing moderation & curation
// ---------------------------------------------------------------------------

export type ModerationTab = "review" | "live" | "rejected";

export interface ModerationRow {
  id: string;
  kind: "event" | "venue";
  title: string;
  hostName: string;
  hostId: string;
  /** Events with the staff portal switched on (festival tools): a superadmin can open it. */
  staffPortal: boolean;
  hostKyc: string;
  cityName: string;
  citySlug: string;
  areaName: string;
  categoryLabel: string;
  templateName: string;
  summary: string;
  description: string;
  whenLabel: string;
  priceLabel: string;
  media: string[];
  status: string;
  featured: boolean;
  reviewNote: string | null;
  createdAt: string;
  publicHref: string | null;
  checks: { label: string; ok: boolean }[];
  details: [string, string][];
  /** Ticket types, one entry per name: the same ticket sold on several dates is one group with a line per date. */
  tickets: ModerationTicket[];
  /** A host's pending edit to this live item: what would change. */
  revision: { submittedAt: string; changes: [string, string, string][] } | null;
}

export interface ModerationTicket {
  name: string;
  /** "Pass", "Add-on" or null for an ordinary ticket. */
  tag: string | null;
  /** `date` is null when the ticket is valid on any date; `qty` is null when there is no limit. */
  lines: { date: string | null; price: number; qty: number | null }[];
}

function groupTickets(types: TicketType[], sessions: { id: string; startsAt: string }[]): ModerationTicket[] {
  const groups = new Map<string, ModerationTicket>();
  const startOf = (id: string | null) => sessions.find((s) => s.id === id)?.startsAt ?? "";
  for (const t of [...types].sort((a, b) => startOf(a.sessionId).localeCompare(startOf(b.sessionId)))) {
    const g = groups.get(t.name) ?? { name: t.name, tag: t.isPass ? "Pass" : t.kind === "addon" ? "Add-on" : null, lines: [] };
    const start = startOf(t.sessionId);
    g.lines.push({ date: start ? formatDate(fromISO(start).ymd) : null, price: t.price, qty: t.qty < 9999 ? t.qty : null });
    groups.set(t.name, g);
  }
  // Keep the host's order: a group sits where its first ticket type was.
  return [...new Set(types.map((t) => t.name))].map((n) => groups.get(n)!);
}

export type ModerationShow = "featured" | "attention" | "edits";
export interface ModerationOpts extends PageOpts {
  cityId?: string;
  q?: string;
  kind?: "event" | "venue";
  /** Narrow to featured items, items with a failed check, or edits to live items. */
  show?: ModerationShow;
}

export async function listModeration(tab: ModerationTab, opts: ModerationOpts = {}, now = new Date()) {
  const { cityId } = opts;
  const [listings, venues, hosts, cities, areas, cats, templates] = await Promise.all([
    repo.listings.listAll(),
    repo.venues.listAll(),
    repo.hosts.list(),
    repo.cities.listAll(),
    Promise.all((await repo.cities.listAll()).map((c) => repo.areas.listByCity(c.id))).then((x) => x.flat()),
    repo.categories.list(),
    repo.templates.list(),
  ]);
  const sessions = await repo.listings.sessions(listings.map((l) => l.id));
  const tickets = await repo.listings.ticketTypes(listings.map((l) => l.id));
  const resources = await repo.venues.resources(venues.map((v) => v.id));
  const rules = await repo.venues.slotRules(resources.map((r) => r.id));
  const city = (id: string) => cities.find((c) => c.id === id);
  const rows: ModerationRow[] = [];
  // Edits to live items wait in the review queue alongside new submissions.
  const pending = new Map((await repo.revisions.listPending()).map((r) => [r.targetId, r]));
  const match = (s: string, id: string) => (tab === "live" ? s === "live" : s === tab || (tab === "review" && s === "live" && pending.has(id)));

  for (const l of listings.filter((x) => match(x.status, x.id) && (!cityId || x.cityId === cityId))) {
    const host = hosts.find((h) => h.id === l.hostId)!;
    const tpl = templates.find((t) => t.id === l.templateId)!;
    const ls = sessions.filter((s) => s.listingId === l.id).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    const lt = tickets.filter((t) => t.listingId === l.id);
    const prices = lt.map((t) => t.price);
    const paid = prices.some((p) => p > 0);
    const cat = cats.find((c) => c.id === l.categoryId);
    const upcoming = ls.filter((s) => new Date(s.endsAt) > now);
    rows.push({
      id: l.id,
      kind: "event",
      title: l.title,
      hostName: host?.brandName ?? "-",
      hostId: l.hostId,
      staffPortal: isFestival(l),
      hostKyc: host?.kycStatus ?? "none",
      cityName: city(l.cityId)?.name ?? "",
      citySlug: city(l.cityId)?.slug ?? "",
      areaName: areas.find((a) => a.id === l.areaId)?.name ?? "",
      categoryLabel: [cat?.name, cats.find((c) => c.id === l.subcategoryId)?.name].filter(Boolean).join(" · "),
      templateName: tpl?.name ?? l.templateId,
      summary: l.summary,
      description: l.description,
      whenLabel: upcoming[0] ? `${formatWhen(upcoming[0].startsAt, now)}${ls.length > 1 ? ` · ${ls.length} dates` : ""}` : "No upcoming dates",
      priceLabel: !prices.length || !paid ? "Free" : `₹${Math.min(...prices)}–₹${Math.max(...prices)}`,
      media: l.media,
      status: l.status,
      featured: l.featuredRank !== null,
      reviewNote: l.reviewNote ?? null,
      createdAt: l.createdAt,
      publicHref: l.status === "live" ? (l.visibility === "private" ? (l.shareToken ? `/x/${l.shareToken}` : null) : city(l.cityId)?.active ? `/${city(l.cityId)!.slug}/e/${l.slug}` : null) : null,
      checks: [
        { label: "Host approved", ok: host?.status === "approved" },
        { label: paid ? "Paid tickets: host can sell" : "Free listing", ok: !paid || (!!host && !needsKycToSell(host)) },
        { label: "Has upcoming dates", ok: upcoming.length > 0 },
        { label: "Booking type allowed for category", ok: !!cat && !!tpl && tpl.allowedCategories.includes(cat.slug) },
        { label: "Description is detailed (100+ characters)", ok: l.description.length >= 100 },
        { label: "Has photos", ok: l.media.length > 0 },
      ],
      revision: null,
      details: [
        ["Venue", `${l.venueName ?? "Venue to be shared"}, ${areas.find((a) => a.id === l.areaId)?.name ?? ""}`],
        ["Address", l.address ?? "-"],
        ["Age · language", `${l.ageLimit} · ${l.languages.join(", ")}`],
        ["Questions", l.formFields.map((f) => f.label).join(", ") || "-"],
      ],
      tickets: groupTickets(lt, ls),
    });
  }
  for (const v of venues.filter((x) => match(x.status, x.id) && (!cityId || x.cityId === cityId))) {
    const host = hosts.find((h) => h.id === v.hostId)!;
    const vr = resources.filter((r) => r.venueId === v.id);
    const vrules = rules.filter((r) => vr.some((x) => x.id === r.resourceId));
    const prices = vrules.map((r) => r.priceBase);
    const paid = vrules.some((r) => r.priceBase > 0);
    rows.push({
      id: v.id,
      kind: "venue",
      title: v.name,
      hostName: host?.brandName ?? "-",
      hostId: v.hostId,
      staffPortal: false,
      hostKyc: host?.kycStatus ?? "none",
      cityName: city(v.cityId)?.name ?? "",
      citySlug: city(v.cityId)?.slug ?? "",
      areaName: areas.find((a) => a.id === v.areaId)?.name ?? "",
      categoryLabel: `Sports · ${v.sports.join(", ")}`,
      templateName: templates.find((t) => t.id === v.templateId)?.name ?? "Court slots",
      summary: v.summary,
      description: v.description,
      whenLabel: `${vr.length} courts · ${v.hoursLabel}`,
      priceLabel: prices.length ? `₹${Math.min(...prices)}+/hr` : "-",
      media: v.media,
      status: v.status,
      featured: v.featuredRank !== null,
      reviewNote: v.reviewNote ?? null,
      createdAt: "",
      publicHref: v.status === "live" && city(v.cityId)?.active ? `/${city(v.cityId)!.slug}/v/${v.slug}` : null,
      checks: [
        { label: "Host approved", ok: host?.status === "approved" },
        { label: paid ? "Paid slots: host can sell" : "Free courts", ok: !paid || (!!host && !needsKycToSell(host)) },
        { label: "At least one court", ok: vr.length > 0 },
        { label: "Description is detailed (100+ characters)", ok: v.description.length >= 100 },
        { label: "Has photos", ok: v.media.length > 0 },
      ],
      revision: null,
      details: [
        ["Address", v.address],
        ["Courts", vr.map((r) => `${r.name} (${r.sport}, ${r.slotLengthMins}m)`).join(", ")],
        ["Amenities", v.amenities.join(", ") || "-"],
      ],
      tickets: [],
    });
  }
  const needle = needleOf(opts.q);
  const found = rows.filter(
    (r) =>
      (!opts.kind || r.kind === opts.kind) &&
      (!needle || has(needle, r.title, r.hostName, r.areaName, r.categoryLabel)) &&
      (opts.show === "featured" ? r.featured : opts.show === "attention" ? r.checks.some((c) => !c.ok) : opts.show === "edits" ? tab === "review" && pending.has(r.id) : true),
  );
  // The date an edit was sent in decides where it sorts, so set it before sorting; the diff itself is only worked out for the page shown.
  for (const r of found) {
    const rev = tab === "review" ? pending.get(r.id) : undefined;
    if (rev) r.createdAt = rev.createdAt;
  }
  const order = (r: ModerationRow) => (tab === "live" ? (r.featured ? 0 : 1) : 0);
  found.sort((a, b) => order(a) - order(b) || b.createdAt.localeCompare(a.createdAt) || a.title.localeCompare(b.title));
  const paged = pageOf(found, opts);
  for (const r of paged.items) {
    const rev = tab === "review" ? pending.get(r.id) : undefined;
    r.revision = rev ? { submittedAt: rev.createdAt, changes: revisionChanges((await listingInputFor(r.id, rev.hostId)).input, rev.input, areas, cats) } : null;
  }
  const all = [...listings, ...venues];
  // The same search in the other tabs, without building their rows. `show` depends on the full row, so no numbers then.
  const hostName = (id: string) => hosts.find((h) => h.id === id)?.brandName;
  const names = (ids: (string | null | undefined)[]) => ids.map((id) => cats.find((c) => c.id === id)?.name).join(" ");
  const hit = [
    ...listings.filter(() => opts.kind !== "venue").map((l) => ({ x: l, text: [l.title, names([l.categoryId, l.subcategoryId])] })),
    ...venues.filter(() => opts.kind !== "event").map((v) => ({ x: v, text: [v.name, `Sports ${v.sports.join(", ")}`] })),
  ].filter(({ x, text }) => (!cityId || x.cityId === cityId) && (!needle || has(needle, ...text, hostName(x.hostId), areas.find((a) => a.id === x.areaId)?.name)));
  const matches = opts.show
    ? null
    : {
        review: hit.filter(({ x }) => x.status === "review" || (x.status === "live" && pending.has(x.id))).length,
        live: hit.filter(({ x }) => x.status === "live").length,
        rejected: hit.filter(({ x }) => x.status === "rejected").length,
      };
  return {
    matches,
    counts: { review: all.filter((x) => x.status === "review").length + pending.size, live: all.filter((x) => x.status === "live").length, rejected: all.filter((x) => x.status === "rejected").length },
    cities: cities.map((c) => ({ id: c.id, name: c.name })),
    ...paged,
  };
}

async function findTarget(id: string): Promise<{ kind: "event"; item: Listing } | { kind: "venue"; item: Venue }> {
  const l = await repo.listings.byId(id);
  if (l) return { kind: "event", item: l };
  const v = await repo.venues.byId(id);
  if (v) return { kind: "venue", item: v };
  throw notFound("Listing not found");
}

export async function decideListing(id: string, decision: "approve" | "reject", note?: string, opts: { revision?: boolean } = {}) {
  if (opts.revision) return decideRevision(id, decision, note);
  const t = await findTarget(id);
  if (decision === "reject" && !note) throw badRequest("Tell the host what to fix");
  if (decision === "approve") {
    const host = await repo.hosts.byId(t.item.hostId);
    const isPrivate = t.kind === "event" && t.item.visibility === "private";
    if (!host || !(isPrivate ? canOperate(host) : canListPublic(host))) throw conflict("The host isn't approved yet");
    const paid =
      t.kind === "event"
        ? (await repo.listings.ticketTypes([id])).some((x) => x.price > 0)
        : (await repo.venues.slotRules((await repo.venues.resources([id])).map((r) => r.id))).some((r) => r.priceBase > 0);
    if (paid && needsKycToSell(host)) throw conflict("This listing sells tickets but the host's KYC isn't verified");
  }
  const patch = { status: decision === "approve" ? ("live" as const) : ("rejected" as const), reviewNote: decision === "reject" ? note! : null };
  const updated = t.kind === "event" ? await repo.listings.update(id, patch) : await repo.venues.update(id, patch);
  await tellHost(id, t.item.hostId, decision, false, note);
  return updated;
}

/** Email the host the decision and what to do next. Never fails the decision itself. */
async function tellHost(id: string, hostId: string, decision: "approve" | "reject", edit: boolean, note: string | undefined) {
  try {
    const host = await repo.hosts.byId(hostId);
    if (!host?.email) return;
    const l = await repo.listings.byId(id);
    const v = l ? null : await repo.venues.byId(id);
    const item = l ?? v;
    if (!item) return;
    const city = (await repo.cities.list()).find((c) => c.id === item.cityId)?.slug;
    const live = item.status === "live";
    const publicPath = !live ? null : l ? (l.visibility === "private" ? (l.shareToken ? `/x/${l.shareToken}` : null) : city ? `/${city}/e/${l.slug}` : null) : city ? `/${city}/v/${v!.slug}` : null;
    const paid = l
      ? (await repo.listings.ticketTypes([id])).some((x) => x.price > 0)
      : (await repo.venues.slotRules((await repo.venues.resources([id])).map((r) => r.id))).some((r) => r.priceBase > 0);
    const title = l ? l.title : v!.name;
    void queueListingDecision(host.email, { id, kind: l ? "event" : "venue", title, decision: decision === "approve" ? "approved" : "rejected", edit, note, publicPath, paid });
  } catch (e) {
    console.error("[host-decision]", (e as Error).message);
  }
}

/**
 * Approve or decline a host's pending edit to a live item. Approval applies the edit's material
 * fields on top of the item's *current* operational fields (dates, capacity, hours), so anything
 * the host changed directly after submitting isn't rolled back.
 */
export async function decideRevision(id: string, decision: "approve" | "reject", note?: string, now = new Date()) {
  const rev = await repo.revisions.pendingFor(id);
  if (!rev) throw notFound("There's no pending edit for this listing");
  if (decision === "reject") {
    if (!note) throw badRequest("Tell the host what to fix");
    await repo.revisions.decide(rev.id, "rejected", note, now.toISOString());
    await tellHost(id, rev.hostId, "reject", true, note);
    return null;
  }
  const host = await repo.hosts.byId(rev.hostId);
  const listing = await repo.listings.byId(id);
  // An edit that turns a private listing public needs a host that may list publicly.
  const staysPrivate = listing?.visibility === "private" && (rev.input as { visibility?: string }).visibility !== "public";
  if (!host || !(staysPrivate ? canOperate(host) : canListPublic(host))) throw conflict("The host isn't approved");
  const members = await repo.members.listByHost(rev.hostId);
  const actor = members.find((m) => m.userId === rev.submittedBy && m.status === "active") ?? members.find((m) => m.role === "owner" && m.status === "active" && m.userId);
  const user = actor?.userId ? await repo.users.byId(actor.userId) : null;
  const ctx = user ? await resolveHostContext(user, rev.hostId) : null;
  if (!ctx || ctx.host.id !== rev.hostId) throw conflict("Nobody on the host's team can apply this edit");
  const current = (await listingInputFor(id, rev.hostId)).input;
  const merged = mergeOperational(rev.input, current);
  const saved = await repo.transaction(async () => {
    const saved = await applyListing(ctx, merged, false, id);
    await repo.revisions.decide(rev.id, "approved", note ?? null, now.toISOString());
    return saved;
  });
  await tellHost(id, rev.hostId, "approve", true, note);
  return saved;
}

function mergeOperational(rev: ListingInput, cur: ListingInput): ListingInput {
  if (rev.kind === "event" && cur.kind === "event") {
    const qty = new Map(cur.tickets.filter((t) => t.id).map((t) => [t.id!, t]));
    return {
      ...rev,
      sessions: cur.sessions,
      thingsToKnow: cur.thingsToKnow,
      tickets: rev.tickets.map((t) => {
        const c = t.id ? qty.get(t.id) : undefined;
        // Day-specific tickets keep pointing at the same date by id-stable index when possible.
        return c ? { ...t, qty: c.qty, perOrderMax: c.perOrderMax, sessionIndex: c.sessionIndex } : t;
      }),
    };
  }
  if (rev.kind === "venue" && cur.kind === "venue") {
    return { ...rev, openMins: cur.openMins, closeMins: cur.closeMins, advanceDays: cur.advanceDays, maxMins: cur.maxMins, bufferMins: cur.bufferMins, thingsToKnow: cur.thingsToKnow };
  }
  return rev;
}

/** Human-readable before → after for the fields an edit touches. */
type EventListingTerms = Extract<ListingInput, { kind: "event" }>["terms"];
const clip = (v: string) => (v.length > 140 ? v.slice(0, 140) + "…" : v);

function revisionChanges(cur: ListingInput, next: ListingInput, areas: { id: string; name: string }[], cats: { id: string; name: string }[]): [string, string, string][] {
  const out: [string, string, string][] = [];
  const add = (label: string, a: unknown, b: unknown, fmt: (v: never) => string = (v) => String(v ?? "-")) => {
    if (JSON.stringify(a) !== JSON.stringify(b)) out.push([label, fmt(a as never), fmt(b as never)]);
  };
  const area = (id: string) => areas.find((a) => a.id === id)?.name ?? id;
  const cat = (id: string | null) => (id ? (cats.find((c) => c.id === id)?.name ?? id) : "-");
  if (cur.kind === "event" && next.kind === "event") {
    add("Title", cur.title, next.title);
    add("Summary", cur.summary, next.summary);
    add("Description", cur.description, next.description, (v: string) => (v.length > 140 ? v.slice(0, 140) + "…" : v));
    add("Category", [cur.categoryId, cur.subcategoryId], [next.categoryId, next.subcategoryId], (v: [string, string | null]) => [cat(v[0]), cat(v[1])].filter((x) => x !== "-").join(" · "));
    add("Booking type", cur.templateId, next.templateId);
    add("Venue", cur.venueName, next.venueName);
    add("Area", cur.areaId, next.areaId, area);
    add("Address", cur.address, next.address);
    add("Photos", cur.media, next.media, (v: string[]) => `${v.length} photo${v.length === 1 ? "" : "s"}`);
    const ticket = (t: (typeof cur.tickets)[number]) => [t.name, ticketPriceLabel(t), t.isPass, t.description];
    add("Tickets", cur.tickets.map(ticket), next.tickets.map(ticket), (v: [string, string][]) => v.map(([n, p]) => `${n} ${p}`).join(", ") || "-");
    add("Age · languages", [cur.ageLimit, cur.languages], [next.ageLimit, next.languages], (v: [string, string[]]) => `${v[0]} · ${v[1].join(", ")}`);
    add("Questions", cur.formFields.map((f) => f.label), next.formFields.map((f) => f.label), (v: string[]) => v.join(", ") || "-");
    add("External link", cur.externalUrl, next.externalUrl);
    add("Terms & conditions", cur.terms ?? null, next.terms ?? null, (v: EventListingTerms) =>
      v ? `${v.requireAccept ? "Must agree · " : ""}${clip(richTextToPlain(v.doc).replace(/\n/g, " "))}` : "-",
    );
  } else if (cur.kind === "venue" && next.kind === "venue") {
    add("Name", cur.name, next.name);
    add("Summary", cur.summary, next.summary);
    add("Description", cur.description, next.description, (v: string) => (v.length > 140 ? v.slice(0, 140) + "…" : v));
    add("Area", cur.areaId, next.areaId, area);
    add("Address", cur.address, next.address);
    add("Photos", cur.media, next.media, (v: string[]) => `${v.length} photo${v.length === 1 ? "" : "s"}`);
    add("Amenities", cur.amenities, next.amenities, (v: string[]) => v.join(", ") || "-");
    add("Booking type", cur.templateId, next.templateId);
    add("Courts", cur.courts.map((c) => [c.name, c.sport, c.priceBase, c.pricePeak]), next.courts.map((c) => [c.name, c.sport, c.priceBase, c.pricePeak]), (v: [string, string, number, number][]) =>
      v.map(([n, s, b, p]) => `${n} (${s}) ₹${b}/₹${p}`).join(", "),
    );
  }
  return out;
}

/** Homepage curation: featured items get ranks in their city, newest feature last. */
export async function setFeatured(id: string, featured: boolean) {
  const t = await findTarget(id);
  if (t.item.status !== "live") throw conflict("Only live listings can be featured");
  if (!featured) return t.kind === "event" ? repo.listings.update(id, { featuredRank: null }) : repo.venues.update(id, { featuredRank: null });
  const peers = t.kind === "event" ? (await repo.listings.listAll()).filter((l) => l.cityId === t.item.cityId) : (await repo.venues.listAll()).filter((v) => v.cityId === t.item.cityId);
  const max = Math.max(0, ...peers.map((p) => p.featuredRank ?? 0));
  if (t.kind === "event" && peers.filter((p) => p.featuredRank !== null).length >= 8) throw conflict("A city can feature up to 8 events. Unfeature one first.");
  return t.kind === "event" ? repo.listings.update(id, { featuredRank: max + 1 }) : repo.venues.update(id, { featuredRank: max + 1 });
}

// ---------------------------------------------------------------------------
// Journey templates
// ---------------------------------------------------------------------------

import { templateErrors } from "@/lib/journey-rules";
export { templateErrors };

export async function listTemplates() {
  const [templates, listings, venues] = await Promise.all([repo.templates.list(), repo.listings.listAll(), repo.venues.listAll()]);
  return templates.map((t) => ({
    ...t,
    usage: listings.filter((l) => l.templateId === t.id).length + venues.filter((v) => v.templateId === t.id).length,
    liveUsage: listings.filter((l) => l.templateId === t.id && l.status === "live").length + venues.filter((v) => v.templateId === t.id && v.status === "live").length,
  }));
}

export async function saveTemplate(input: TemplateInput, id?: string) {
  const errs = templateErrors(input);
  if (errs.length) throw new ServiceError(422, "invalid_template", errs[0]);
  if (id) {
    const existing = await repo.templates.byId(id);
    if (!existing) throw notFound("Template not found");
    if (existing.bookingMode !== input.bookingMode) {
      const used = (await listTemplates()).find((t) => t.id === id)!.usage;
      if (used) throw conflict(`Booking mode can't change while ${used} listings use this template. Create a new template instead.`);
    }
    return repo.templates.update(id, input);
  }
  const t: JourneyTemplate = { ...input, id: `tpl_${slugify(input.name).slice(0, 24)}_${Math.random().toString(36).slice(2, 5)}` };
  return repo.templates.insert(t);
}

// ---------------------------------------------------------------------------
// Categories, cities, areas
// ---------------------------------------------------------------------------

export async function categoryTreeWithUsage() {
  const [cats, listings, venues] = await Promise.all([repo.categories.list(), repo.listings.listAll(), repo.venues.listAll()]);
  const usage = (c: Category) =>
    c.parentId === null
      ? listings.filter((l) => l.categoryId === c.id).length + (c.slug === "sports" ? venues.length : 0)
      : listings.filter((l) => l.subcategoryId === c.id).length + (c.parentId === "cat_sports" ? venues.filter((v) => v.sports.includes(c.slug)).length : 0);
  return cats.filter((c) => c.parentId === null).map((c) => ({ ...c, usage: usage(c), children: cats.filter((s) => s.parentId === c.id).map((s) => ({ ...s, usage: usage(s) })) }));
}

export async function saveCategory(input: CategoryInput, id?: string) {
  const cats = await repo.categories.list();
  const clash = cats.find((c) => c.slug === input.slug && c.parentId === input.parentId && c.id !== id);
  if (clash) throw conflict("That slug is already used at this level");
  // Top-level category slugs share /<city>/<slug> with fixed pages; subcategory slugs share
  // /<city>/<category>/<slug> with month pages (e.g. december-2026).
  const reservedTop = ["e", "v", "search", "today", "tomorrow", "this-weekend", "this-week", "new-year", "whats-on", "guide", "guides", "p", "places"];
  if (!input.parentId && reservedTop.includes(input.slug)) throw badRequest("That slug is reserved for a site page");
  if (input.parentId && /^[a-z]+-\d{4}$/.test(input.slug)) throw badRequest("Subcategory slugs can't look like a month (e.g. december-2026)");
  if (input.parentId && !cats.some((c) => c.id === input.parentId && c.parentId === null)) throw badRequest("Parent must be a top-level category");
  if (id) {
    const c = cats.find((x) => x.id === id);
    if (!c) throw notFound("Category not found");
    if (c.slug !== input.slug && ["sports"].includes(c.slug)) throw conflict("The sports category slug is used by the slot engine and can't change");
    return repo.categories.update(id, { ...input, singular: input.singular || input.name });
  }
  const siblings = cats.filter((c) => c.parentId === input.parentId);
  return repo.categories.insert({
    id: input.parentId ? `${input.parentId}_${input.slug}` : `cat_${input.slug}`,
    slug: input.slug,
    name: input.name,
    singular: input.singular || input.name,
    parentId: input.parentId,
    icon: input.icon,
    sort: input.sort ?? siblings.length,
    blurb: input.blurb,
  });
}

export async function deleteCategory(id: string) {
  const tree = await categoryTreeWithUsage();
  const flat = tree.flatMap((c) => [c, ...c.children]);
  const c = flat.find((x) => x.id === id);
  if (!c) throw notFound("Category not found");
  if (c.usage > 0) throw conflict(`${c.usage} listings use “${c.name}”. Move them first.`);
  if (c.parentId === null && (c as (typeof tree)[number]).children?.length) throw conflict("Delete its sub-categories first");
  await repo.categories.remove(id);
}

export async function citiesWithStats() {
  const [cities, listings, venues, hosts] = await Promise.all([repo.cities.listAll(), repo.listings.listAll(), repo.venues.listAll(), repo.hosts.list()]);
  return Promise.all(
    cities.map(async (c) => {
      const areas = await repo.areas.listByCity(c.id);
      return {
        ...c,
        listings: listings.filter((l) => l.cityId === c.id && l.status === "live").length + venues.filter((v) => v.cityId === c.id && v.status === "live").length,
        hosts: hosts.filter((h) => h.cityId === c.id && h.status === "approved").length,
        areas: areas.map((a) => ({ ...a, usage: listings.filter((l) => l.areaId === a.id).length + venues.filter((v) => v.areaId === a.id).length })),
      };
    }),
  );
}

export async function saveCity(input: CityInput, id?: string): Promise<City | null> {
  const all = await repo.cities.listAll();
  if (all.some((c) => c.slug === input.slug && c.id !== id)) throw conflict("Another city uses that slug");
  const reserved = ["login", "onboarding", "city", "me", "book", "host", "admin", "api", "search", "claim", "blog"];
  if (reserved.includes(input.slug)) throw badRequest("That slug is reserved");
  if (id) {
    const c = all.find((x) => x.id === id);
    if (!c) throw notFound("City not found");
    if (c.slug !== input.slug && c.active) throw conflict("Deactivate the city before changing its URL slug");
    if (!input.active && all.filter((x) => x.active && x.id !== id).length === 0) throw conflict("At least one city must stay active");
    return repo.cities.update(id, input);
  }
  return repo.cities.insert({ ...input, id: `c_${input.slug}` });
}

export async function saveArea(input: { cityId: string; name: string; lat: number; lng: number }, id?: string) {
  const city = await repo.cities.byId(input.cityId);
  if (!city) throw notFound("City not found");
  const slug = slugify(input.name);
  const areas = await repo.areas.listByCity(input.cityId);
  if (areas.some((a) => a.slug === slug && a.id !== id)) throw conflict("That area already exists");
  if (id) return repo.areas.update(id, { name: input.name, slug, lat: input.lat, lng: input.lng });
  return repo.areas.insert({ id: `a_${city.slug}_${slug}`, cityId: city.id, slug, name: input.name, lat: input.lat, lng: input.lng });
}

export async function deleteArea(id: string) {
  const [listings, venues] = await Promise.all([repo.listings.listAll(), repo.venues.listAll()]);
  const used = listings.filter((l) => l.areaId === id).length + venues.filter((v) => v.areaId === id).length;
  if (used) throw conflict(`${used} listings are in this area`);
  await repo.areas.remove(id);
}

// ---------------------------------------------------------------------------
// Bookings & refunds
// ---------------------------------------------------------------------------

const UNPAID: Booking["status"][] = ["held", "pending_payment", "expired", "failed"];

export async function adminBookings(opts: { q?: string; status?: string; cityId?: string; page?: number }) {
  const size = 40;
  const page = Math.max(1, Math.floor(opts.page ?? 1));
  const status = BookingStatusSchema.safeParse(opts.status);
  const [{ total, items }, cities] = await Promise.all([
    repo.bookings.search({
      q: opts.q?.slice(0, 80),
      statuses: status.success ? [status.data] : undefined,
      excludeStatuses: UNPAID,
      cityId: opts.cityId || undefined,
      offset: (page - 1) * size,
      limit: size,
    }),
    repo.cities.listAll(),
  ]);
  const users = new Map((await Promise.all([...new Set(items.map((b) => b.userId))].map((id) => repo.users.byId(id)))).filter((u) => !!u).map((u) => [u!.id, u!]));
  return {
    total,
    page,
    pages: Math.max(1, Math.ceil(total / size)),
    cities: cities.map((c) => ({ id: c.id, name: c.name })),
    items: items.map((b) => ({
      id: b.id,
      code: b.code,
      title: b.title,
      venueName: b.venueName,
      customer: b.attendee?.name ?? users.get(b.userId)?.name ?? "Guest",
      phone: b.attendee?.phone ?? users.get(b.userId)?.phone ?? "",
      city: cities.find((c) => c.id === b.cityId)?.name ?? "",
      startsAt: b.startsAt,
      createdAt: b.createdAt,
      status: b.status,
      qty: b.items.reduce((s, i) => s + i.qty, 0),
      total: b.price.total,
      ticketValue: r2(b.price.subtotal - b.price.discount),
      fees: r2(b.price.convenienceFee + b.price.gstOnFee),
      paymentRef: b.paymentRef,
      seeded: !!b.seeded,
    })),
  };
}

/** Support override: cancel any confirmed booking with a chosen refund of the ticket value. */
export async function adminRefund(id: string, refundPct: 0 | 50 | 100) {
  const b = await repo.bookings.byId(id);
  if (!b) throw notFound("Booking not found");
  if (!["confirmed", "requested", "checked_in"].includes(b.status)) throw conflict("Only confirmed bookings can be cancelled");
  const amount = r2((ticketsPaid(b.price) * refundPct) / 100);
  await cancelWithRefund(id, [b.status], amount, "support_refund");
  // Multi-day event bookings: take back whatever hasn't been used (no-op for other bookings).
  await revokeEntitlements(id).catch(() => undefined);
  await repo.bookingEvents.insert({ id: newId("be"), bookingId: id, kind: "cancelled", actorUserId: null, actorRole: "admin", data: { refundAmount: amount, refundPct }, createdAt: new Date().toISOString() });
  queueNotification(id, "cancelled", { actor: "admin", refundAmount: amount });
  return { refundAmount: amount };
}

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------

export async function adminUsers(opts: PageOpts & { q?: string; role?: string; cityId?: string } = {}) {
  const [users, counts, noShows, cities] = await Promise.all([repo.users.list(), repo.bookings.countByUser(UNPAID), repo.bookings.noShowCounts(null), repo.cities.listAll()]);
  const needle = needleOf(opts.q);
  const found = users
    .filter((u) => !needle || has(needle, u.name, u.phone))
    .filter((u) => (!opts.role || u.role === opts.role) && (!opts.cityId || u.cityId === opts.cityId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const paged = pageOf(found, opts, 50);
  const items = await Promise.all(
    paged.items.map(async (u) => {
        const ms = await repo.members.listByUser(u.id);
        const hosts = await Promise.all(ms.map((m) => repo.hosts.byId(m.hostId)));
        return {
          id: u.id,
          name: u.name,
          phone: u.phone,
          role: u.role,
          city: cities.find((c) => c.id === u.cityId)?.name ?? "-",
          createdAt: u.createdAt,
          bookings: counts.get(u.id) ?? 0,
          noShows: noShows.get(u.id) ?? 0,
          hostRoles: ms.map((m, i) => `${hosts[i]?.brandName ?? "?"} (${m.role})`),
        };
    }),
  );
  return { ...paged, items, cities: cities.map((c) => ({ id: c.id, name: c.name })) };
}

export async function setUserRole(actor: User, id: string, role: "user" | "admin") {
  if (actor.id === id && role !== "admin") throw conflict("You can't remove your own admin access");
  const u = await repo.users.byId(id);
  if (!u) throw notFound("User not found");
  return repo.users.update(id, { role });
}

// ---------------------------------------------------------------------------
// Payouts & fees (platform view of the weekly host payout cycle, same rules as the host console)
// ---------------------------------------------------------------------------


// ---------------------------------------------------------------------------
// Homepage & banners: what each city's home leads with
// ---------------------------------------------------------------------------

export async function homepageCuration(cityId: string, now = new Date()) {
  const [listings, venues, cats] = await Promise.all([repo.listings.listAll(), repo.venues.listAll(), repo.categories.list()]);
  const live = listings.filter((l) => l.cityId === cityId && l.status === "live");
  const sessions = await repo.listings.sessions(live.map((l) => l.id));
  const upcoming = live.filter((l) => sessions.some((s) => s.listingId === l.id && new Date(s.endsAt) > now));
  const toRow = (l: Listing) => {
    const next = sessions.filter((s) => s.listingId === l.id && new Date(s.endsAt) > now).sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
    return { id: l.id, title: l.title, category: cats.find((c) => c.id === l.categoryId)?.name ?? "", when: next ? formatWhen(next.startsAt, now) : "", rank: l.featuredRank, media: l.media };
  };
  return {
    featured: upcoming.filter((l) => l.featuredRank !== null).sort((a, b) => a.featuredRank! - b.featuredRank!).map(toRow),
    candidates: upcoming.filter((l) => l.featuredRank === null).map(toRow),
    venues: venues.filter((v) => v.cityId === cityId && v.status === "live").map((v) => ({ id: v.id, name: v.name, rank: v.featuredRank })),
  };
}

/** Move a featured event up or down within its city. */
export async function moveFeatured(id: string, dir: -1 | 1) {
  const l = await repo.listings.byId(id);
  if (!l || l.featuredRank === null) throw notFound("Not featured");
  const peers = (await repo.listings.listAll()).filter((x) => x.cityId === l.cityId && x.featuredRank !== null).sort((a, b) => a.featuredRank! - b.featuredRank!);
  const i = peers.findIndex((x) => x.id === id);
  const j = i + dir;
  if (j < 0 || j >= peers.length) return l;
  const order = [...peers];
  [order[i], order[j]] = [order[j], order[i]];
  await Promise.all(order.map((x, k) => repo.listings.update(x.id, { featuredRank: k + 1 })));
  return repo.listings.byId(id);
}
