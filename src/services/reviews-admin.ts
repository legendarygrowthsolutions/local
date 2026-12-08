import "server-only";
import { randomUUID } from "node:crypto";
import type {
  RatingSummary, RatingSummaryInput, Review, ReviewAdminInput, ReviewAdminPatch, ReviewAdminQuery, ReviewBulkInput, ReviewTargetKind, User,
} from "@/contracts";
import { repo } from "@/repositories";
import { badRequest, notFound } from "./errors";

/**
 * Managing reviews and ratings in the admin: the moderation queue (publish, unpublish, edit, delete),
 * adding reviews by hand (e.g. from another site, with its link), and per-source rating summaries
 * (KheloMore's numbers, a Google Business Profile link). Ratings on the entities are kept by the
 * repository on every write.
 */

export const ADMIN_REVIEWS_PAGE = 50;

export interface ReviewTargetInfo {
  kind: ReviewTargetKind;
  id: string;
  name: string;
  /** City, area or brand: whatever tells two same-named targets apart. */
  sub: string;
  /** Public page, when there is one. */
  href: string | null;
  rating: number | null;
  ratingCount: number;
  /** Courts, for venues (a review may name one). */
  courts?: { id: string; name: string }[];
}

export interface AdminReviewRow {
  review: Review;
  target: ReviewTargetInfo | null;
  court: string | null;
}

const key = (kind: ReviewTargetKind, id: string) => `${kind}:${id}`;

/** Names and links for review targets. Missing targets (deleted since) are left out. */
export async function resolveTargets(refs: { kind: ReviewTargetKind; id: string }[], withCourts = false): Promise<Map<string, ReviewTargetInfo>> {
  const out = new Map<string, ReviewTargetInfo>();
  if (!refs.length) return out;
  const cities = new Map((await repo.cities.listAll()).map((c) => [c.id, c]));
  const citySlug = (id: string) => cities.get(id)?.slug ?? "";
  const cityName = (id: string) => cities.get(id)?.name ?? "";
  const uniq = [...new Map(refs.map((r) => [key(r.kind, r.id), r])).values()];
  const venueIds = uniq.filter((r) => r.kind === "venue").map((r) => r.id);
  const courts = withCourts && venueIds.length ? await repo.venues.resources(venueIds) : [];
  for (const r of uniq) {
    if (r.kind === "listing") {
      const l = await repo.listings.byId(r.id);
      if (l) out.set(key(r.kind, r.id), { kind: r.kind, id: r.id, name: l.title, sub: [l.venueName, cityName(l.cityId)].filter(Boolean).join(" · "), href: `/${citySlug(l.cityId)}/e/${l.slug}`, rating: l.rating ?? null, ratingCount: l.ratingCount ?? 0 });
    } else if (r.kind === "venue") {
      const v = await repo.venues.byId(r.id);
      if (v)
        out.set(key(r.kind, r.id), {
          kind: r.kind, id: r.id, name: v.name, sub: cityName(v.cityId), href: `/${citySlug(v.cityId)}/v/${v.slug}`, rating: v.rating ?? null, ratingCount: v.ratingCount ?? 0,
          ...(withCourts ? { courts: courts.filter((c) => c.venueId === v.id).map((c) => ({ id: c.id, name: c.name })) } : {}),
        });
    } else if (r.kind === "host") {
      const h = await repo.hosts.byId(r.id);
      if (h) out.set(key(r.kind, r.id), { kind: r.kind, id: r.id, name: h.brandName, sub: [cityName(h.cityId), h.claimed === false ? "unclaimed" : ""].filter(Boolean).join(" · "), href: `/h/${h.slug}`, rating: h.rating ?? null, ratingCount: h.ratingCount ?? 0 });
    } else {
      const p = await repo.places.byId(r.id);
      if (p) out.set(key(r.kind, r.id), { kind: r.kind, id: r.id, name: p.name, sub: cityName(p.cityId), href: p.status === "hidden" ? null : `/${citySlug(p.cityId)}/p/${p.slug}`, rating: p.rating ?? null, ratingCount: p.ratingCount ?? 0 });
    }
  }
  return out;
}

/** The moderation table and its tab counts. */
export async function adminReviews(query: ReviewAdminQuery) {
  const tab = query.tab && query.tab !== "sources" ? query.tab : "unpublished";
  const page = query.page ?? 1;
  const { total, items } = await repo.reviews.adminSearch({
    published: tab === "all" ? undefined : tab === "published",
    source: query.source,
    targetKind: query.kind,
    targetId: query.target,
    rating: query.rating,
    q: query.q || undefined,
    offset: (page - 1) * ADMIN_REVIEWS_PAGE,
    limit: ADMIN_REVIEWS_PAGE,
  });
  const targets = await resolveTargets(items.map((r) => ({ kind: r.targetKind, id: r.targetId })), true);
  const rows: AdminReviewRow[] = items.map((r) => {
    const target = targets.get(key(r.targetKind, r.targetId)) ?? null;
    return { review: r, target, court: r.resourceId ? target?.courts?.find((c) => c.id === r.resourceId)?.name ?? null : null };
  });
  const focus = query.target && query.kind ? targets.get(key(query.kind, query.target)) ?? (await resolveTargets([{ kind: query.kind, id: query.target }])).get(key(query.kind, query.target)) ?? null : null;
  return { tab, rows, total, page, pages: Math.max(1, Math.ceil(total / ADMIN_REVIEWS_PAGE)), counts: await repo.reviews.counts(), focus };
}

/** Per-source rating summaries, newest first. */
export async function adminRatingSources(query: ReviewAdminQuery) {
  const page = query.page ?? 1;
  const { total, items } = await repo.ratings.search({
    source: query.source,
    targetKind: query.kind,
    targetId: query.target,
    offset: (page - 1) * ADMIN_REVIEWS_PAGE,
    limit: ADMIN_REVIEWS_PAGE,
  });
  const targets = await resolveTargets(items.map((s) => ({ kind: s.targetKind, id: s.targetId })));
  return {
    rows: items.map((s) => ({ summary: s, target: targets.get(key(s.targetKind, s.targetId)) ?? null })),
    total,
    page,
    pages: Math.max(1, Math.ceil(total / ADMIN_REVIEWS_PAGE)),
  };
}

/** Target picker: venues, events, brands and places whose name matches every word of `q`. */
export async function searchReviewTargets(q: string, kind?: ReviewTargetKind, limit = 20): Promise<ReviewTargetInfo[]> {
  const terms = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const hit = (text: string) => terms.every((w) => text.toLowerCase().includes(w));
  const refs: { kind: ReviewTargetKind; id: string }[] = [];
  if (!kind || kind === "venue") for (const v of await repo.venues.listAll()) if (hit(v.name)) refs.push({ kind: "venue", id: v.id });
  if (!kind || kind === "listing") for (const l of await repo.listings.listAll()) if (hit(`${l.title} ${l.venueName}`)) refs.push({ kind: "listing", id: l.id });
  if (!kind || kind === "host") for (const h of await repo.hosts.brandSummaries()) if (hit(`${h.brandName} ${h.slug}`)) refs.push({ kind: "host", id: h.id });
  if (!kind || kind === "place") {
    const { items } = await repo.places.adminSearch({ q: q.trim(), offset: 0, limit });
    for (const p of items) if (hit(p.name)) refs.push({ kind: "place", id: p.id });
  }
  const found = await resolveTargets(refs.slice(0, limit), true);
  return [...found.values()];
}

async function checkTarget(kind: ReviewTargetKind, targetId: string, resourceId: string | null | undefined) {
  const t = (await resolveTargets([{ kind, id: targetId }], true)).get(key(kind, targetId));
  if (!t) throw badRequest(`No ${kind} with that id`);
  if (resourceId) {
    if (kind !== "venue") throw badRequest("Only a venue review can name a court");
    if (!t.courts?.some((c) => c.id === resourceId)) throw badRequest("That court isn't at this venue");
  }
}

function whenIso(v: string | undefined, now: Date) {
  if (!v) return now.toISOString();
  const t = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T12:00:00+05:30` : v);
  if (Number.isNaN(t)) throw badRequest("Use a valid date for when it was written");
  if (t > now.getTime() + 86_400_000) throw badRequest("A review can't be written in the future");
  return new Date(t).toISOString();
}

const blankToNull = (v: string | null | undefined) => (v == null || v.trim() === "" ? null : v.trim());

export async function adminCreateReview(admin: User, input: ReviewAdminInput, now = new Date()): Promise<Review> {
  await checkTarget(input.targetKind, input.targetId, input.resourceId);
  const at = now.toISOString();
  const r: Review = {
    id: `rv_${randomUUID()}`,
    targetKind: input.targetKind,
    targetId: input.targetId,
    resourceId: input.resourceId || null,
    source: input.source,
    sourceUrl: blankToNull(input.sourceUrl),
    sourceRef: blankToNull(input.sourceRef),
    // An admin typing in a review isn't its author; internal reviews written here have no user.
    userId: null,
    bookingId: null,
    authorName: input.authorName.trim(),
    authorAvatar: null,
    rating: input.rating,
    title: blankToNull(input.title),
    body: blankToNull(input.body),
    published: input.published,
    publishedAt: input.published ? at : null,
    moderationNote: blankToNull(input.moderationNote) ?? `Added by ${admin.name ?? admin.phone}`,
    reviewedAt: whenIso(input.reviewedAt, now),
    createdAt: at,
    updatedAt: at,
  };
  if (r.sourceRef && (await repo.reviews.bySourceRef(r.source, r.sourceRef))) throw badRequest("A review with that source id already exists", "duplicate");
  return repo.reviews.insert(r);
}

export async function adminEditReview(id: string, patch: ReviewAdminPatch, now = new Date()): Promise<Review> {
  const before = await repo.reviews.byId(id);
  if (!before) throw notFound("Review not found");
  const kind = patch.targetKind ?? before.targetKind;
  const targetId = patch.targetId ?? before.targetId;
  const resourceId = patch.resourceId !== undefined ? patch.resourceId || null : kind === before.targetKind && targetId === before.targetId ? before.resourceId : null;
  if (patch.targetKind || patch.targetId || patch.resourceId) await checkTarget(kind, targetId, resourceId);
  const sourceRef = patch.sourceRef !== undefined ? blankToNull(patch.sourceRef) : before.sourceRef;
  const source = patch.source ?? before.source;
  if (sourceRef && (sourceRef !== before.sourceRef || source !== before.source)) {
    const dupe = await repo.reviews.bySourceRef(source, sourceRef);
    if (dupe && dupe.id !== id) throw badRequest("A review with that source id already exists", "duplicate");
  }
  const out: Partial<Review> = { targetKind: kind, targetId, resourceId, source, sourceRef, updatedAt: now.toISOString() };
  if (patch.sourceUrl !== undefined) out.sourceUrl = blankToNull(patch.sourceUrl);
  if (patch.authorName !== undefined) out.authorName = patch.authorName.trim();
  if (patch.rating !== undefined) out.rating = patch.rating;
  if (patch.title !== undefined) out.title = blankToNull(patch.title);
  if (patch.body !== undefined) out.body = blankToNull(patch.body);
  if (patch.moderationNote !== undefined) out.moderationNote = blankToNull(patch.moderationNote);
  if (patch.reviewedAt !== undefined) out.reviewedAt = whenIso(patch.reviewedAt, now);
  if (patch.published !== undefined && patch.published !== before.published) {
    out.published = patch.published;
    out.publishedAt = patch.published ? now.toISOString() : null;
  }
  return (await repo.reviews.update(id, out))!;
}

/** Publish, unpublish or delete several reviews at once (one transaction). Returns how many changed. */
export async function adminBulkReviews(input: ReviewBulkInput, now = new Date()): Promise<number> {
  return repo.transaction(async () => {
    let n = 0;
    for (const id of new Set(input.ids)) {
      const r = await repo.reviews.byId(id);
      if (!r) continue;
      if (input.action === "delete") {
        await repo.reviews.remove(id);
        n++;
        continue;
      }
      const published = input.action === "publish";
      const note = input.note !== undefined ? blankToNull(input.note) : r.moderationNote;
      if (r.published === published && note === r.moderationNote) continue;
      await repo.reviews.update(id, {
        published,
        publishedAt: r.published === published ? r.publishedAt : published ? now.toISOString() : null,
        moderationNote: note,
        updatedAt: now.toISOString(),
      });
      n++;
    }
    return n;
  });
}

export async function adminPutRatingSource(input: RatingSummaryInput, now = new Date()): Promise<RatingSummary> {
  await checkTarget(input.targetKind, input.targetId, null);
  const s: RatingSummary = {
    targetKind: input.targetKind,
    targetId: input.targetId,
    source: input.source,
    // Google: link only (its terms don't allow storing its ratings). The repository enforces this too.
    rating: input.source === "google" ? null : input.rating,
    ratingCount: input.source === "google" ? 0 : input.ratingCount,
    sourceUrl: blankToNull(input.sourceUrl),
    fetchedAt: now.toISOString(),
  };
  await repo.ratings.upsertSummary(s);
  return s;
}

export async function adminRemoveRatingSource(kind: ReviewTargetKind, targetId: string, source: RatingSummary["source"]) {
  if (source === "internal") throw badRequest("The on-site rating comes from published reviews");
  await repo.ratings.removeSummary(kind, targetId, source);
}
