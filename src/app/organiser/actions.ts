"use server";

import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/session";
import { startOrganiser } from "@/services/organiser";
import { ServiceError } from "@/services/errors";

export type StartOrganiserState = { error: string | null };

export async function startOrganiserAction(_prev: StartOrganiserState, formData: FormData): Promise<StartOrganiserState> {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=/organiser/start");

  const brandName = String(formData.get("brandName") ?? "").trim();
  const cityId = String(formData.get("cityId") ?? "").trim();
  if (brandName.length < 2) return { error: "Add a name for your group (2+ characters)" };

  try {
    await startOrganiser(user.id, { brandName, ...(cityId ? { cityId } : {}) });
  } catch (e) {
    return { error: e instanceof ServiceError ? e.message : "Couldn't set you up. Try again." };
  }
  redirect("/host");
}
