import { redirect } from "next/navigation";
import { currentMonthSlug, MONTH_PREFIX } from "@/services/time-pages";

/** "/{city}/whats-on" → this month's page (temporary: the target changes every month). */
export default async function Page({ params }: { params: Promise<{ city: string }> }) {
  const { city } = await params;
  redirect(`/${city}/${MONTH_PREFIX}/${currentMonthSlug()}`);
}
