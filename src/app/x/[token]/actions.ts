"use server";

import { revalidatePath } from "next/cache";
import { actionIp, storeUnlock } from "@/lib/private-unlock";
import { ServiceError } from "@/services/errors";
import { unlockWithPassword } from "@/services/private-access";

export type UnlockState = { error: string | null };

/** Checks the password for a private event's link and, when right, stores the unlock cookie. */
export async function unlockAction(token: string, _prev: UnlockState, formData: FormData): Promise<UnlockState> {
  const password = String(formData.get("password") ?? "");
  if (!password) return { error: "Enter the password" };
  try {
    const { listingId, proof } = await unlockWithPassword(token, password, await actionIp());
    if (proof) await storeUnlock(listingId, proof);
  } catch (e) {
    return { error: e instanceof ServiceError ? e.message : "Couldn't check the password. Try again." };
  }
  revalidatePath(`/x/${token}`);
  return { error: null };
}
