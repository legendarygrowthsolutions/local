import type { Metadata } from "next";
import { cache } from "react";
import { or404 } from "@/lib/or404";
import { getSessionUser } from "@/lib/session";
import { phoneKey } from "@/lib/discounts/engine";
import { publicWallet, publicWalletInfo, walletPageListing } from "@/services/festival/public-wallet";
import { WalletLookup } from "./wallet-lookup";

type Params = Promise<{ city: string; slug: string }>;

// Shared by generateMetadata and the page. 404 unless a public multi-day event with its wallet page switched on.
const load = cache((city: string, slug: string) => or404(walletPageListing(city, slug)));

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { city, slug } = await params;
  const listing = await load(city, slug);
  return { title: `Card balance · ${listing.title}`, robots: { index: false, follow: false } };
}

/** The event's "check my balance" page: a guest enters their number and sees their tap card money, credits and what's left to collect. */
export default async function WalletPage({ params }: { params: Params }) {
  const { city, slug } = await params;
  const listing = await load(city, slug);
  const info = publicWalletInfo(listing);
  const user = await getSessionUser();
  const mine = phoneKey(user?.phone);
  // Signed in: their own wallet is shown straight away (the full view, with transactions).
  const initial = mine ? await publicWallet(listing.id, mine, { verified: true }) : null;
  return <WalletLookup info={info} eventHref={`/${city}/e/${slug}`} myPhone={mine} initial={initial} />;
}
