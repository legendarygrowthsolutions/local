import { beforeAll, describe, expect, it } from "vitest";
import type { User } from "@/contracts";
import { RatingSummaryInputSchema } from "@/contracts";
import { repo } from "@/repositories";
import { makeUser, setupTestDb } from "@/test/db";
import { adminBadges } from "./admin";
import { ServiceError } from "./errors";
import {
  adminBulkReviews, adminCreateReview, adminEditReview, adminPutRatingSource, adminRatingSources, adminRemoveRatingSource, adminReviews, searchReviewTargets,
} from "./reviews-admin";

const now = setupTestDb();

// A seeded KheloMore venue: 4.52 from 90 on KheloMore.
const VENUE = "v_ngp_km2013";

async function err(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    if (e instanceof ServiceError) return { status: e.status, code: e.code, message: e.message };
    throw e;
  }
  return null;
}

let admin: User;
beforeAll(async () => {
  admin = await makeUser({ role: "admin", name: "Asha Admin" });
});

const base = { targetKind: "venue" as const, targetId: VENUE, source: "internal" as const, authorName: "Ravi", rating: 5, published: false };

describe("admin reviews", () => {
  it("unpublished reviews wait in the queue and don't count until published", async () => {
    const before = await adminBadges();
    const r = await adminCreateReview(admin, { ...base, body: "Great lights", reviewedAt: "2026-11-30" }, now);
    expect(r).toMatchObject({ published: false, publishedAt: null, moderationNote: "Added by Asha Admin" });
    expect(r.reviewedAt).toBe("2026-11-30T06:30:00.000Z");
    expect((await adminBadges()).reviews).toBe((before.reviews ?? 0) + 1);

    const queue = await adminReviews({});
    expect(queue.tab).toBe("unpublished");
    const row = queue.rows.find((x) => x.review.id === r.id)!;
    expect(row.target).toMatchObject({ kind: "venue", name: expect.any(String), href: expect.stringMatching(/^\/nagpur\/v\//) });
    expect(await repo.venues.byId(VENUE)).toMatchObject({ rating: 4.52, ratingCount: 90 });

    expect(await adminBulkReviews({ action: "publish", ids: [r.id] }, now)).toBe(1);
    expect(await repo.reviews.byId(r.id)).toMatchObject({ published: true, publishedAt: now.toISOString() });
    expect(await repo.venues.byId(VENUE)).toMatchObject({ rating: 4.53, ratingCount: 91 });
    expect((await adminReviews({ tab: "published", kind: "venue", target: VENUE })).focus).toMatchObject({ id: VENUE, ratingCount: 91 });

    // Publishing again changes nothing.
    expect(await adminBulkReviews({ action: "publish", ids: [r.id] }, now)).toBe(0);
    expect(await adminBulkReviews({ action: "unpublish", ids: [r.id], note: "Spam" }, now)).toBe(1);
    expect(await repo.reviews.byId(r.id)).toMatchObject({ published: false, publishedAt: null, moderationNote: "Spam" });
    expect(await repo.venues.byId(VENUE)).toMatchObject({ rating: 4.52, ratingCount: 90 });

    expect(await adminBulkReviews({ action: "delete", ids: [r.id, "rv_nope"] }, now)).toBe(1);
    expect(await repo.reviews.byId(r.id)).toBeNull();
  });

  it("edits: courts must belong to the venue, moving a review re-rates both targets, source ids stay unique", async () => {
    const venue = (await repo.venues.byId(VENUE))!;
    const [court] = await repo.venues.resources([VENUE]);
    expect(await err(adminCreateReview(admin, { ...base, resourceId: "r_elsewhere" }, now))).toMatchObject({ status: 400 });
    expect(await err(adminCreateReview(admin, { ...base, targetKind: "listing", targetId: "nope" }, now))).toMatchObject({ status: 400 });

    const r = await adminCreateReview(admin, { ...base, resourceId: court.id, published: true, source: "justdial", sourceRef: "jd-42", sourceUrl: "https://www.justdial.com/x" }, now);
    expect(await err(adminCreateReview(admin, { ...base, source: "justdial", sourceRef: "jd-42" }, now))).toMatchObject({ code: "duplicate" });
    expect((await adminReviews({ tab: "all", target: VENUE, kind: "venue" })).rows.find((x) => x.review.id === r.id)?.court).toBe(court.name);
    // External reviews don't feed the on-site rating.
    expect(await repo.venues.byId(VENUE)).toMatchObject({ rating: 4.52, ratingCount: 90 });

    const internal = await adminCreateReview(admin, { ...base, published: true, rating: 2 }, now);
    expect(await repo.venues.byId(VENUE)).toMatchObject({ ratingCount: 91 });
    const moved = await adminEditReview(internal.id, { targetKind: "host", targetId: venue.hostId }, now);
    expect(moved).toMatchObject({ targetKind: "host", resourceId: null });
    expect(await repo.venues.byId(VENUE)).toMatchObject({ rating: 4.52, ratingCount: 90 });
    expect(await repo.hosts.byId(venue.hostId)).toMatchObject({ rating: 2, ratingCount: 1 });
    expect(await adminEditReview(internal.id, { rating: 4, title: "  ", body: "Better now" }, now)).toMatchObject({ rating: 4, title: null, body: "Better now" });
    expect(await repo.hosts.byId(venue.hostId)).toMatchObject({ rating: 4 });

    expect(await err(adminEditReview("rv_nope", { rating: 3 }))).toMatchObject({ status: 404 });
    await adminBulkReviews({ action: "delete", ids: [r.id, internal.id] }, now);
  });

  it("rating sources: Google is a link only; others blend into the entity's rating", async () => {
    const venue = (await repo.venues.byId(VENUE))!;
    expect(RatingSummaryInputSchema.safeParse({ targetKind: "venue", targetId: VENUE, source: "google", rating: null, ratingCount: 0, sourceUrl: null }).success).toBe(false);
    expect(RatingSummaryInputSchema.safeParse({ targetKind: "venue", targetId: VENUE, source: "district", rating: null, ratingCount: 0, sourceUrl: null }).success).toBe(false);
    expect(RatingSummaryInputSchema.safeParse({ targetKind: "venue", targetId: VENUE, source: "internal", rating: 5, ratingCount: 1, sourceUrl: null }).success).toBe(false);

    const g = await adminPutRatingSource({ targetKind: "venue", targetId: VENUE, source: "google", rating: 4.9, ratingCount: 999, sourceUrl: "https://maps.google.com/?cid=7" }, now);
    expect(g).toMatchObject({ rating: null, ratingCount: 0 });
    await adminPutRatingSource({ targetKind: "venue", targetId: VENUE, source: "district", rating: 3, ratingCount: 10, sourceUrl: null }, now);
    // (4.52 × 90 + 3 × 10) / 100
    expect(await repo.venues.byId(VENUE)).toMatchObject({ rating: 4.37, ratingCount: 100 });

    const list = await adminRatingSources({ tab: "sources", kind: "venue", target: VENUE });
    expect(list.rows.map((r) => r.summary.source).sort()).toEqual(["district", "google", "khelomore"]);
    expect(list.rows[0].target).toMatchObject({ name: venue.name, rating: 4.37 });

    await adminRemoveRatingSource("venue", VENUE, "district");
    await adminRemoveRatingSource("venue", VENUE, "google");
    expect(await repo.venues.byId(VENUE)).toMatchObject({ rating: 4.52, ratingCount: 90 });
    expect(await err(adminRemoveRatingSource("venue", VENUE, "internal"))).toMatchObject({ status: 400 });
    expect(await err(adminPutRatingSource({ targetKind: "place", targetId: "nope", source: "district", rating: 4, ratingCount: 1, sourceUrl: null }, now))).toMatchObject({ status: 400 });
  });

  it("the target picker finds venues by name, with their courts", async () => {
    const venue = (await repo.venues.byId(VENUE))!;
    const hits = await searchReviewTargets(venue.name.split(" ")[0], "venue");
    expect(hits.find((t) => t.id === VENUE)?.courts?.length).toBeGreaterThan(0);
    expect(await searchReviewTargets(" ")).toEqual([]);
  });
});
