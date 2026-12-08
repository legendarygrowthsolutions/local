import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getMonthPage, monthMetadata, MonthView } from "../../[category]/month-view";

type Params = Promise<{ city: string; month: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { city, month } = await params;
  const page = await getMonthPage(city, month);
  if (!page) notFound();
  return monthMetadata(page);
}

export default async function Page({ params }: { params: Params }) {
  const { city, month } = await params;
  const page = await getMonthPage(city, month);
  if (!page) notFound();
  return <MonthView page={page} />;
}
