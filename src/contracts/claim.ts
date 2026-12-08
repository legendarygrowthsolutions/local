import { z } from "zod";
import { PLACE_STATUSES, PLACE_TYPE_IDS } from "@/lib/places";

/**
 * Claims: a signed-in person takes over an unclaimed brand (a host imported from place data).
 *
 * States (see `src/services/claims.ts`):
 *   pending  — documents uploaded, waiting for an admin;
 *   verified — the OTP to a listed number was right, but the claim still needs an admin (the brand has
 *              more than 3 locations, or someone else has a claim open for it);
 *   approved — the brand is theirs (terminal);
 *   rejected — declined by an admin, or closed because another claim was approved (terminal).
 */
export const CLAIM_STATUSES = ["pending", "verified", "approved", "rejected"] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];
export const CLAIM_METHODS = ["otp", "documents"] as const;
export type ClaimMethod = (typeof CLAIM_METHODS)[number];

export const CLAIM_DOC_KINDS = ["gst", "fssai", "shop_licence", "utility_bill", "other"] as const;
export type ClaimDocKind = (typeof CLAIM_DOC_KINDS)[number];
export const CLAIM_DOC_LABELS: Record<ClaimDocKind, string> = {
  gst: "GST certificate",
  fssai: "FSSAI licence",
  shop_licence: "Shop & establishment licence",
  utility_bill: "Utility bill at the address",
  other: "Other proof",
};

export interface ClaimDocument {
  kind: ClaimDocKind;
  fileName: string;
  /** Private upload (`/api/documents/<id>`): the uploader and superadmins can open it. */
  mediaId: string;
}

export interface PlaceClaim {
  id: string;
  /** The brand being claimed. */
  hostId: string;
  userId: string;
  /** The location the person picked, if any. */
  placeId: string | null;
  method: ClaimMethod;
  /** E.164 listed number the OTP was sent to (OTP claims). */
  phoneUsed: string | null;
  status: ClaimStatus;
  /** The claimant's note to the reviewer. */
  message: string | null;
  /** Why it needs review, or the admin's decision note. */
  notes: string | null;
  documents: ClaimDocument[];
  createdAt: string;
  updatedAt: string;
  decidedAt: string | null;
  /** Admin user id, or "system" when approved automatically. */
  decidedBy: string | null;
}

/** POST /api/claims/otp/send */
export const ClaimOtpSendSchema = z.object({ brand: z.string().min(1).max(80), placeId: z.string().min(1).max(80) });
/** POST /api/claims/otp/verify */
export const ClaimOtpVerifySchema = ClaimOtpSendSchema.extend({ code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code") });

/** POST /api/claims/documents */
export const ClaimDocumentsSchema = z.object({
  brand: z.string().min(1).max(80),
  placeId: z.string().max(80).nullable().optional(),
  message: z.string().trim().max(1000).optional(),
  documents: z
    .array(
      z.object({
        kind: z.enum(CLAIM_DOC_KINDS),
        fileName: z.string().trim().min(1).max(120),
        /** Data URL (PDF, JPEG, PNG or WebP), at most 2 MB once decoded. */
        data: z.string().max(3_000_000),
      }),
    )
    .min(1, "Upload at least one document")
    .max(3, "Upload at most 3 documents"),
});
export type ClaimDocumentsInput = z.infer<typeof ClaimDocumentsSchema>;

/** POST /api/admin/claims/[id]/decision */
export const ClaimDecisionSchema = z.object({ decision: z.enum(["approve", "reject"]), note: z.string().trim().max(1000).optional() });

// ---------- Admin place management ----------

const ids = z.array(z.string().min(1).max(80)).min(1).max(500);

/** POST /api/admin/places/bulk */
export const PlaceBulkSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("hide"), ids }),
  z.object({ action: z.literal("unhide"), ids }),
  z.object({ action: z.literal("verify"), ids }),
  z.object({ action: z.literal("retype"), ids, type: z.enum(PLACE_TYPE_IDS) }),
]);
export type PlaceBulkInput = z.infer<typeof PlaceBulkSchema>;

/** POST /api/admin/places/[id]/move */
export const PlaceMoveSchema = z.object({ brand: z.string().min(1).max(80) });
/** POST /api/admin/places/merge — move every place of `from` into `into`, then retire `from`. */
export const BrandMergeSchema = z.object({ from: z.string().min(1).max(80), into: z.string().min(1).max(80) });

/** GET /api/admin/places query. */
export const PlaceAdminQuerySchema = z.object({
  city: z.string().max(80).optional(),
  type: z.enum(PLACE_TYPE_IDS).optional(),
  status: z.enum(PLACE_STATUSES).optional(),
  claimed: z.enum(["yes", "no"]).optional(),
  source: z.enum(["fsq", "manual", "khelomore"]).optional(),
  google: z.enum(["yes", "no"]).optional(),
  q: z.string().trim().max(80).optional(),
  brand: z.string().max(80).optional(),
  page: z.coerce.number().int().min(1).max(10_000).optional(),
});
export type PlaceAdminQuery = z.infer<typeof PlaceAdminQuerySchema>;
