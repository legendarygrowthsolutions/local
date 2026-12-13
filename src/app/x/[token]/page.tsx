
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getListingByToken } from "@/services/discover";

export const metadata: Metadata = { title: "Private event", robots: { index: false, follow: false } };

export default async function PrivateEventPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const detail = await getListingByToken(token);
  if (!detail) notFound();
  const { listing } = detail;
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4 px-4 py-10">
      <h1 className="text-[28px] font-semibold text-ink">{listing.title}</h1>
      <p className="text-[15px] text-muted">{listing.summary}</p>
      <Link href={`/book/e/${listing.id}?t=${token}`} className="w-fit rounded-full bg-action px-5 py-2.5 text-[15px] font-semibold text-on-action hover:bg-action-hover">
        Book
      </Link>
    </main>
  );
}
