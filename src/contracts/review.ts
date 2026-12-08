import { z } from "zod";

/**
 * Reviews and ratings (see 0011_reviews). Venues, listings (events), hosts (brands) and places can be
 * reviewed; a venue review may name the court (`resourceId`). Each entity carries its own blended
 * `rating` / `ratingCount`: no roll-up across entities (a brand's rating is not its venues' ratings).
 */

export const REVIEW_TARGET_KINDS = ["venue", "listing", "host", "place"] as const;
export const ReviewTargetKindSchema = z.enum(REVIEW_TARGET_KINDS);
export type ReviewTargetKind = z.infer<typeof ReviewTargetKindSchema>;

/**
 * Where a review or rating came from. `internal` = written on this site. `google` rows hold a link
 * only (e.g. the Google Business Profile): Google's terms don't let us store its ratings or reviews.
 */
export const REVIEW_SOURCES = ["internal", "google", "khelomore", "district", "bookmyshow", "justdial", "other"] as const;
export const ReviewSourceSchema = z.enum(REVIEW_SOURCES);
export type ReviewSource = z.infer<typeof ReviewSourceSchema>;

export const ReviewSchema = z.object({
  id: z.string(),
  targetKind: ReviewTargetKindSchema,
  targetId: z.string(),
  /** The court, on a venue review. */
  resourceId: z.string().nullable(),
  source: ReviewSourceSchema,
  /** The review (or the profile it is on) at the source, e.g. a Google Business Profile link. */
  sourceUrl: z.string().nullable(),
  /** The source's own id for the review; (source, sourceRef) is unique, so re-imports update in place. */
  sourceRef: z.string().nullable(),
  /** Internal author. */
  userId: z.string().nullable(),
  /** The booking an internal review was written for: a verified visit. */
  bookingId: z.string().nullable(),
  authorName: z.string(),
  authorAvatar: z.string().nullable(),
  rating: z.number().int().min(1).max(5),
  title: z.string().nullable(),
  body: z.string().nullable(),
  /** Only published reviews are shown and counted in ratings. */
  published: z.boolean(),
  publishedAt: z.string().nullable(),
  moderationNote: z.string().nullable(),
  /** When the author wrote it (ISO). */
  reviewedAt: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Review = z.infer<typeof ReviewSchema>;

/** What one source says about one entity: its average and how many ratings. */
export const RatingSummarySchema = z.object({
  targetKind: ReviewTargetKindSchema,
  targetId: z.string(),
  source: ReviewSourceSchema,
  /** Null = we only link to the source (Google). */
  rating: z.number().min(0).max(5).nullable(),
  ratingCount: z.number().int().min(0),
  sourceUrl: z.string().nullable(),
  fetchedAt: z.string(),
});
export type RatingSummary = z.infer<typeof RatingSummarySchema>;

/** The blended rating kept on an entity. `rating` is null when nothing counts yet. */
export interface EntityRating {
  rating: number | null;
  ratingCount: number;
}

/** Count-weighted average of the summaries that have a rating, rounded to 2 dp. Google (link-only) never counts. */
export function blendRatings(summaries: Pick<RatingSummary, "source" | "rating" | "ratingCount">[]): EntityRating {
  let sum = 0;
  let count = 0;
  for (const s of summaries) {
    if (s.source === "google" || s.rating == null || s.ratingCount <= 0) continue;
    sum += s.rating * s.ratingCount;
    count += s.ratingCount;
  }
  return count ? { rating: Math.round((sum / count) * 100) / 100, ratingCount: count } : { rating: null, ratingCount: 0 };
}

// ---------- Admin (see src/services/reviews-admin.ts) ----------

const shortText = (max: number) => z.string().trim().max(max);

/** /admin/reviews filters (query string). `status` defaults to the unpublished queue. */
export const ReviewAdminQuerySchema = z.object({
  tab: z.enum(["unpublished", "published", "all", "sources"]).optional(),
  source: ReviewSourceSchema.optional(),
  kind: ReviewTargetKindSchema.optional(),
  target: z.string().max(80).optional(),
  rating: z.coerce.number().int().min(1).max(5).optional(),
  q: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).max(10_000).optional(),
});
export type ReviewAdminQuery = z.infer<typeof ReviewAdminQuerySchema>;

/** An admin adding or editing a review (e.g. copying one from a Google Business Profile, with its link). */
export const ReviewAdminInputSchema = z.object({
  targetKind: ReviewTargetKindSchema,
  targetId: z.string().min(1).max(80),
  resourceId: z.string().max(80).nullable().optional(),
  source: ReviewSourceSchema,
  sourceUrl: z.string().trim().url().max(1000).nullable().optional(),
  sourceRef: shortText(200).nullable().optional(),
  authorName: shortText(120).min(1, "Who wrote it?"),
  rating: z.number().int().min(1).max(5),
  title: shortText(200).nullable().optional(),
  body: shortText(5000).nullable().optional(),
  /** YYYY-MM-DD or ISO; defaults to now. */
  reviewedAt: z.string().max(40).optional(),
  published: z.boolean(),
  moderationNote: shortText(1000).nullable().optional(),
});
export type ReviewAdminInput = z.infer<typeof ReviewAdminInputSchema>;
export const ReviewAdminPatchSchema = ReviewAdminInputSchema.partial();
export type ReviewAdminPatch = z.infer<typeof ReviewAdminPatchSchema>;

export const ReviewBulkSchema = z.object({
  action: z.enum(["publish", "unpublish", "delete"]),
  ids: z.array(z.string().max(80)).min(1).max(200),
  note: shortText(1000).nullable().optional(),
});
export type ReviewBulkInput = z.infer<typeof ReviewBulkSchema>;

/** Set what an external source says about an entity. `internal` is computed from reviews and can't be set. */
export const RatingSummaryInputSchema = z
  .object({
    targetKind: ReviewTargetKindSchema,
    targetId: z.string().min(1).max(80),
    source: ReviewSourceSchema.exclude(["internal"]),
    rating: z.number().min(1).max(5).nullable(),
    ratingCount: z.number().int().min(0).max(100_000_000),
    sourceUrl: z.string().trim().url().max(1000).nullable(),
  })
  .refine((s) => s.source === "google" || (s.rating != null && s.ratingCount > 0), { message: "Give a rating and how many ratings it's from", path: ["rating"] })
  .refine((s) => s.source !== "google" || !!s.sourceUrl, { message: "Google keeps a link only: add the profile link", path: ["sourceUrl"] });
export type RatingSummaryInput = z.infer<typeof RatingSummaryInputSchema>;

export const RatingSummaryKeySchema = z.object({ targetKind: ReviewTargetKindSchema, targetId: z.string().min(1).max(80), source: ReviewSourceSchema.exclude(["internal"]) });

export const REVIEW_SOURCE_LABEL: Record<ReviewSource, string> = {
  internal: "On site",
  google: "Google",
  khelomore: "KheloMore",
  district: "District",
  bookmyshow: "BookMyShow",
  justdial: "Justdial",
  other: "Other",
};
export const REVIEW_TARGET_LABEL: Record<ReviewTargetKind, string> = { venue: "Venue", listing: "Event", host: "Brand", place: "Place" };
