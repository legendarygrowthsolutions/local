"use server";

import { getHostContext } from "@/lib/host-session";
import { regenerateShareToken } from "@/services/organiser";
import { unauthorized } from "@/services/errors";

export async function regenerateShareTokenAction(listingId: string): Promise<string> {
  const ctx = await getHostContext();
  if (!ctx) throw unauthorized();
  return regenerateShareToken(ctx, listingId);
}
