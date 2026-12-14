import { z } from "zod";
import { PLACE_STATUSES, PLACE_TYPE_IDS } from "@/lib/places";

/**
 * Places: physical locations of a brand (a host) in a city. Taxonomy, slugs and the indexability
 * rule live in `@/lib/places`; reads in `@/services/places`.
 */

export const PlaceTypeSchema = z.enum(PLACE_TYPE_IDS);
export const PlaceStatusSchema = z.enum(PLACE_STATUSES);

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM (24-hour)");

/**
 * One opening period. `day` 0 = Sunday … 6 = Saturday (Google's convention). A `closes` earlier than
 * `opens` runs past midnight. A place open 24 hours is one period 00:00–00:00 per day.
 */
export const OpeningPeriodSchema = z.object({ day: z.number().int().min(0).max(6), opens: hhmm, closes: hhmm });
export type OpeningPeriod = z.infer<typeof OpeningPeriodSchema>;
/** Weekly hours; null on a place = unknown. An empty list = we know it has no regular hours. */
export const OpeningHoursSchema = z.array(OpeningPeriodSchema).max(50);
export type OpeningHours = z.infer<typeof OpeningHoursSchema>;

export const GoogleBusinessStatusSchema = z.enum(["OPERATIONAL", "CLOSED_TEMPORARILY", "CLOSED_PERMANENTLY"]);
export type GoogleBusinessStatus = z.infer<typeof GoogleBusinessStatusSchema>;

const editText = (max: number) => z.string().trim().max(max);

/**
 * Optional editorial content on a place page, written by admins (never hosts, never imported). Every
 * part may be empty; the page shows only the parts that have something.
 * - `picks`: curated recommendations, ids of other places (any type, any live city), in order.
 * - `mustTry`: dishes, drinks or things to do, each with an optional one-line note.
 * - `notes`: general notes / tips, plain text (blank line = new paragraph).
 * - `testimonials`: quotes from guests or people we spoke to, with who said it.
 */
export const PlaceEditorialSchema = z.object({
  picks: z.array(z.string().max(80)).max(12),
  picksNote: editText(200).nullable().optional(),
  mustTry: z.array(z.object({ name: editText(80).min(1, "Name the dish or thing"), note: editText(200).nullable().optional() })).max(12),
  notes: editText(3000).nullable(),
  testimonials: z
    .array(z.object({ quote: editText(600).min(1, "Add the quote"), author: editText(80).min(1, "Who said it?"), context: editText(80).nullable().optional() }))
    .max(8),
});
export type PlaceEditorial = z.infer<typeof PlaceEditorialSchema>;

/** True when an editorial block has nothing to show. */
export const editorialIsEmpty = (e: PlaceEditorial | null | undefined) =>
  !e || (!e.picks.length && !e.mustTry.length && !e.notes?.trim() && !e.testimonials.length);

export const PlaceSchema = z.object({
  id: z.string(),
  /** The brand (a host, claimed or not). */
  hostId: z.string(),
  cityId: z.string(),
  areaId: z.string().nullable(),
  /** Unique per city. Never changes once published (claiming keeps it). */
  slug: z.string(),
  name: z.string(),
  type: PlaceTypeSchema,
  address: z.string().nullable(),
  postcode: z.string().nullable(),
  lat: z.number(),
  lng: z.number(),
  /** E.164, e.g. +917122345678. */
  phone: z.string().nullable(),
  website: z.string().nullable(),
  email: z.string().nullable(),
  instagram: z.string().nullable(),
  openingHours: OpeningHoursSchema.nullable(),
  /** 1 (₹) – 4 (₹₹₹₹); null = unknown. */
  priceRange: z.number().int().min(1).max(4).nullable(),
  cuisines: z.array(z.string()),
  tags: z.array(z.string()),
  /** Public media ids (`/media/<id>`), first = cover. */
  media: z.array(z.string()),
  /** Our own text. Null until someone writes it (imported data never fills it). */
  description: z.string().nullable(),
  /** The sports venue this place is, when it is one (courts bookable through the venue). */
  venueId: z.string().nullable(),
  /** unverified = imported, not checked; verified = checked by us; hidden = never shown. */
  status: PlaceStatusSchema,
  /**
   * Where the record came from: `fsq` (Foursquare OS Places, Apache 2.0), `manual`, or `khelomore` (a sports
   * venue imported from KheloMore through Superadmin → Imports; see src/services/importers/khelomore).
   */
  source: z.enum(["fsq", "manual", "khelomore"]),
  fsqPlaceId: z.string().nullable(),
  /** Raw Foursquare category labels ("Dining and Drinking > Restaurant > Indian Restaurant"). */
  fsqCategories: z.array(z.string()),
  fsqRefreshedAt: z.string().nullable(),
  googlePlaceId: z.string().nullable(),
  googleBusinessStatus: GoogleBusinessStatusSchema.nullable(),
  /** When Google Places was last asked about this place (ISO). */
  googleCheckedAt: z.string().nullable(),
  /** Admin-written page content (see PlaceEditorialSchema); null = none. */
  editorial: PlaceEditorialSchema.nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  /** Blended rating from this entity's own rating summaries (see contracts/review). Read-only: set by repo.ratings. */
  rating: z.number().nullable().optional(),
  ratingCount: z.number().optional(),
});
export type Place = z.infer<typeof PlaceSchema>;

/** What a public page may show about a brand (never contact or KYC details of the host account). */
export interface PublicBrand {
  id: string;
  slug: string;
  name: string;
  claimed: boolean;
  /** The brand's home city. */
  cityId: string;
  bio: string;
  instagram: string | null;
  website: string | null;
  /** Opt-in public number for calls/WhatsApp. */
  publicPhone?: string | null;
  links?: { youtube?: string; facebook?: string; x?: string } | null;
}

/** Attribution line to show wherever Foursquare-sourced data is displayed. */
export const FSQ_ATTRIBUTION = "Place data includes Foursquare Open Source Places (Apache 2.0).";

// ---------- Admin / claim edits ----------

const shortText = (max: number) => z.string().trim().max(max);

/** Fields an admin (or, after claiming, the brand) may change on a place. Slug and sources are not editable. */
export const PlacePatchSchema = z
  .object({
    name: shortText(120).min(2),
    type: PlaceTypeSchema,
    areaId: z.string().max(80).nullable(),
    address: shortText(300).nullable(),
    postcode: z.string().trim().regex(/^\d{6}$/, "Use a 6-digit PIN code").nullable(),
    lat: z.number().min(6).max(38),
    lng: z.number().min(68).max(98),
    phone: z.string().trim().regex(/^\+91[2-9]\d{9}$/, "Use +91 followed by 10 digits").nullable(),
    website: shortText(300).nullable(),
    email: z.string().trim().email().max(120).nullable(),
    instagram: shortText(60).nullable(),
    openingHours: OpeningHoursSchema.nullable(),
    priceRange: z.number().int().min(1).max(4).nullable(),
    cuisines: z.array(shortText(40).min(1)).max(10),
    tags: z.array(shortText(40).min(1)).max(20),
    media: z.array(z.string().max(80)).max(12),
    description: shortText(5000).nullable(),
    venueId: z.string().max(80).nullable(),
    status: PlaceStatusSchema,
    editorial: PlaceEditorialSchema.nullable(),
  })
  .partial();
export type PlacePatch = z.infer<typeof PlacePatchSchema>;
