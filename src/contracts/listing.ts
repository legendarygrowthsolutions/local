import { z } from "zod";
import { FestivalConfigSchema, TicketFestivalFieldsSchema } from "./festival";
import { ListingTermsSchema } from "./rich-text";

export const SessionSchema = z.object({
  id: z.string(),
  listingId: z.string(),
  startsAt: z.string(), // ISO with +05:30
  endsAt: z.string(),
  capacity: z.number(),
  /** Seats sold outside this system (e.g. on another channel); bookings are counted separately. */
  sold: z.number().optional(),
  label: z.string(),
});
export type Session = z.infer<typeof SessionSchema>;

export const TicketTypeSchema = z.object({
  id: z.string(),
  listingId: z.string(),
  sessionId: z.string().nullable(), // null = valid for any session
  name: z.string(),
  description: z.string(),
  price: z.number(), // rupees
  qty: z.number(),
  sold: z.number(),
  perOrderMax: z.number(),
  /** Valid on every session. Always true when `kind` is `pass` (the mappers keep the two in step). */
  isPass: z.boolean(),
  /** GST on the ticket, in percent; missing or 0 = no GST. */
  gstPct: z.number().optional(),
  /** true = `price` already includes the GST; otherwise it is added at checkout and listing pages show `price` without it. */
  gstInclusive: z.boolean().optional(),
  /** Marked by the organiser: shown first and highlighted in the event's ticket list. */
  featured: z.boolean().optional(),
  /** The heading this ticket is filed under in the event's ticket list; left out = not in a section. */
  section: z.string().nullable().optional(),
  /** Multi-day add-ons: what this day of the item is ("Inception"), already part of `name` ("Movie Night: Inception"). */
  dayTitle: z.string().nullable().optional(),
  // Festival fields (contracts/festival): kind, itemKey, counterPrice, channel, includes. All default, so plain tickets are `standard`.
  ...TicketFestivalFieldsSchema.shape,
});
export type TicketType = z.infer<typeof TicketTypeSchema>;

export const FormFieldSchema = z.object({
  id: z.string(),
  label: z.string(),
  type: z.enum(["text", "select", "phone", "number"]),
  options: z.array(z.string()).optional(),
  required: z.boolean(),
});
export type FormField = z.infer<typeof FormFieldSchema>;

export const ListingSchema = z.object({
  id: z.string(),
  hostId: z.string(),
  cityId: z.string(),
  areaId: z.string().nullable(),
  categoryId: z.string(),
  subcategoryId: z.string().nullable(),
  templateId: z.string(),
  slug: z.string(),
  title: z.string(),
  summary: z.string(),
  description: z.string(),
  media: z.array(z.string()),
  venueName: z.string().nullable(),
  address: z.string().nullable(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  ageLimit: z.string(),
  languages: z.array(z.string()),
  tags: z.array(z.string()),
  thingsToKnow: z.array(z.string()),
  externalUrl: z.string().nullable(),
  status: z.enum(["draft", "review", "live", "ended", "rejected"]),
  featuredRank: z.number().nullable(),
  formFields: z.array(FormFieldSchema),
  createdAt: z.string(),
  reviewNote: z.string().nullable().optional(),
  visibility: z.enum(["public", "private"]),
  shareToken: z.string().nullable(),
  inviteOnly: z.boolean(),
  /** A private event whose share link also asks for a password. Read-only: set by repo.listings.setPasswordHash. */
  hasPassword: z.boolean().optional(),
  /** Blended rating from this entity's own rating summaries (see contracts/review). Read-only: set by repo.ratings. */
  rating: z.number().nullable().optional(),
  ratingCount: z.number().optional(),
  /** Multi-day event setup (contracts/festival). Absent / null / `enabled: false` = an ordinary listing. Use `festivalOf()`. */
  festival: FestivalConfigSchema.nullable().optional(),
  /** The organiser's terms & conditions (rich text), and whether guests must agree to them at checkout. Absent / null = none. */
  terms: ListingTermsSchema.nullable().optional(),
  /** Bumped whenever a price or option staff devices show changes (see "Stale prices" in contracts/festival). Read-only: set by repo.listings.bumpOpsVersion. */
  opsVersion: z.number().optional(),
});
export type Listing = z.infer<typeof ListingSchema>;

export const ResourceSchema = z.object({
  id: z.string(),
  venueId: z.string(),
  name: z.string(),
  sport: z.string(), // subcategory slug
  indoor: z.boolean(),
  surface: z.string(),
  slotLengthMins: z.number(),
  capacity: z.number(),
});
export type Resource = z.infer<typeof ResourceSchema>;

export const PeakWindowSchema = z.object({
  days: z.array(z.number()), // 0 = Sunday
  fromMins: z.number(),
  toMins: z.number(),
});

export const SlotRuleSchema = z.object({
  id: z.string(),
  resourceId: z.string(),
  openMins: z.number(), // minutes from midnight IST
  closeMins: z.number(),
  minMins: z.number(),
  maxMins: z.number(),
  bufferMins: z.number(),
  advanceDays: z.number(),
  priceBase: z.number(), // per hour
  pricePeak: z.number(), // per hour
  peak: z.array(PeakWindowSchema),
});
export type SlotRule = z.infer<typeof SlotRuleSchema>;

export const BlockSchema = z.object({
  id: z.string(),
  resourceId: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  reason: z.string(),
});
export type Block = z.infer<typeof BlockSchema>;

export const VenueSchema = z.object({
  id: z.string(),
  hostId: z.string(),
  cityId: z.string(),
  areaId: z.string(),
  templateId: z.string(),
  slug: z.string(),
  name: z.string(),
  summary: z.string(),
  description: z.string(),
  media: z.array(z.string()),
  address: z.string(),
  lat: z.number(),
  lng: z.number(),
  amenities: z.array(z.string()),
  hoursLabel: z.string(),
  sports: z.array(z.string()), // subcategory slugs
  thingsToKnow: z.array(z.string()),
  featuredRank: z.number().nullable(),
  status: z.enum(["draft", "review", "live", "rejected"]),
  reviewNote: z.string().nullable().optional(),  /** Blended rating from this entity's own rating summaries (see contracts/review). Read-only: set by repo.ratings. */
  rating: z.number().nullable().optional(),
  ratingCount: z.number().optional(),
});
export type Venue = z.infer<typeof VenueSchema>;
