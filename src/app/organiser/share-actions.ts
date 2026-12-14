"use server";

import { getHostContext } from "@/lib/host-session";
import { regenerateShareToken } from "@/services/organiser";
import { ServiceError, unauthorized } from "@/services/errors";
import { setListingPassword } from "@/services/private-access";

export async function regenerateShareTokenAction(listingId: string): Promise<string> {
  const ctx = await getHostContext();
  if (!ctx) throw unauthorized();
  return regenerateShareToken(ctx, listingId);
}

/** Sets the share link's password, or removes it with null. Errors come back as text: thrown messages are hidden in production. */
export async function setSharePasswordAction(listingId: string, password: string | null): Promise<{ hasPassword: boolean; error: string | null }> {
  const ctx = await getHostContext();
  if (!ctx) throw unauthorized();
  try {
    return { ...(await setListingPassword(ctx, listingId, password)), error: null };
  } catch (e) {
    if (e instanceof ServiceError) return { hasPassword: password === null, error: e.message };
    throw e;
  }
}
