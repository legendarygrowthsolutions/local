import { z } from "zod";

/** Joining tonite's free membership. `source`: where they tapped Join; `bookingId` when it was the booking confirmation page. */
export const ClubJoinSchema = z.object({
  source: z.enum(["join_page", "booking_done"]).default("join_page"),
  bookingId: z.string().min(1).max(80).nullable().default(null),
});
export type ClubJoinInput = z.infer<typeof ClubJoinSchema>;

export interface ClubStatus {
  member: boolean;
  joinedAt: string | null;
}
