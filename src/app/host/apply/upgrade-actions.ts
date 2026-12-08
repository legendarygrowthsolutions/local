"use server";

import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/session";
import { memberships } from "@/services/host";
import { isStandalone, requestPublicUpgrade } from "@/services/organiser";

export async function requestUpgradeAction(): Promise<void> {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=/host/apply");
  const owned = (await memberships(user.id)).find((m) => m.member.role === "owner" && isStandalone(m.host))?.host;
  if (!owned) redirect("/host/apply");
  await requestPublicUpgrade(owned.id);
  redirect("/host/apply");
}
