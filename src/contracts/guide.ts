import { z } from "zod";

/**
 * City guides: an editorial page ("Top 15 things to do in Nagpur") built around an ordered list of
 * items. Listing and venue items render live from the catalogue; a place is something that isn't
 * on the platform (a lake, a street, a temple) with just enough to find it.
 */

export const GUIDE_STATUSES = ["draft", "published"] as const;
export type GuideStatus = (typeof GUIDE_STATUSES)[number];

export const GuideFaqSchema = z.object({
  q: z.string().trim().min(5, "Write the question").max(200),
  a: z.string().trim().min(2, "Answer the question").max(2000),
});
export type GuideFaq = z.infer<typeof GuideFaqSchema>;

/** One entry in a guide, as stored. Place fields are null for listing/venue items. */
export interface GuideItem {
  id: string;
  guideId: string;
  position: number;
  kind: "listing" | "venue" | "place";
  listingId: string | null;
  venueId: string | null;
  name: string | null;
  areaId: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  mapsUrl: string | null;
  /** Why it's on the list. */
  blurb: string;
  imageMediaId: string | null;
}

export interface Guide {
  id: string;
  cityId: string;
  slug: string;
  title: string;
  intro: string;
  categoryId: string | null;
  status: GuideStatus;
  authorName: string;
  coverMediaId: string | null;
  faq: GuideFaq[];
  publishedAt: string | null;
  updatedAt: string;
  createdAt: string;
  items: GuideItem[];
}

// ---------- Admin input ----------

const id = z.string().trim().min(1).max(80);
const blurb = z.string().trim().min(10, "Say why it's on the list (a sentence or two)").max(1000);
/** An image: an already-stored `/media/<id>` URL, or a new upload as a data URL. */
const image = z.string().max(1_000_000).nullable().optional();
const httpsUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => {
    try {
      return new URL(v).protocol === "https:";
    } catch {
      return false;
    }
  }, "Use a full https:// link");

export const GuideItemInputSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("listing"), listingId: id, blurb }),
  z.object({ kind: z.literal("venue"), venueId: id, blurb }),
  z
    .object({
      kind: z.literal("place"),
      name: z.string().trim().min(2, "Name the place").max(120),
      areaId: id.nullable().optional(),
      address: z.string().trim().max(300).nullable().optional(),
      lat: z.number().min(6).max(38).nullable().optional(),
      lng: z.number().min(68).max(98).nullable().optional(),
      mapsUrl: httpsUrl.nullable().optional(),
      blurb,
      image,
    })
    .superRefine((v, ctx) => {
      if ((v.lat == null) !== (v.lng == null)) ctx.addIssue({ code: "custom", path: ["lat"], message: "Give both latitude and longitude, or neither" });
    }),
]);
export type GuideItemInput = z.infer<typeof GuideItemInputSchema>;

export const GuideInputSchema = z.object({
  cityId: id,
  slug: z
    .string()
    .trim()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Lowercase letters, numbers and single dashes only")
    .min(3)
    .max(80),
  title: z.string().trim().min(8, "Give the guide a title").max(120),
  intro: z.string().trim().min(40, "Write an intro of at least a couple of sentences").max(5000),
  categoryId: id.nullable(),
  authorName: z.string().trim().min(2, "Who wrote it?").max(80),
  cover: image,
  faq: z.array(GuideFaqSchema).max(20),
  items: z.array(GuideItemInputSchema).max(50),
});
export type GuideInput = z.infer<typeof GuideInputSchema>;

export const GuideStatusInputSchema = z.object({ status: z.enum(GUIDE_STATUSES) });
