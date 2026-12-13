import Link from "next/link";
import type { PlatformOffer } from "@/lib/events/offers";
import { formatINR } from "@/lib/pricing";
import { formatDate, fromISO } from "@/lib/time";
import { cn } from "@/lib/utils";

const price = (o: PlatformOffer) => (o.priceFrom === null ? "Free" : formatINR(o.priceFrom, { free: "Free" }));
/** "11 Dec" from an ISO time. */
const shortDay = (iso: string) => formatDate(fromISO(iso).ymd).split(", ")[1];
const out = { target: "_blank", rel: "noopener noreferrer" } as const;

/**
 * Where to book an event that is sold on more than one platform: one row per platform with its
 * lowest listed price, cheapest first, each with its own button. Prices are what the platform
 * lists before its own booking fees, so the table never names a "cheapest".
 */
export function PriceComparison({ offers }: { offers: PlatformOffer[] }) {
  if (offers.length < 2) return null;
  return (
    <div className="flex flex-col gap-2">
      <table className="w-full overflow-hidden rounded-2xl border border-line bg-surface text-left">
        <caption className="sr-only">Ticket prices by platform, lowest first</caption>
        <thead>
          <tr className="border-b border-line text-xs text-muted">
            <th scope="col" className="px-4 py-2.5 font-semibold">Platform</th>
            <th scope="col" className="px-2 py-2.5 text-right font-semibold">Tickets from</th>
            <th scope="col" className="px-4 py-2.5"><span className="sr-only">Book</span></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {offers.map((o) => (
            <tr key={o.platform}>
              <th scope="row" className="px-4 py-3 font-normal">
                <span className="block text-[15px] font-semibold">{o.platform}</span>
                <span className="block text-xs text-muted">{o.soldOut ? "Sold out" : o.checkedAt ? `Checked ${shortDay(o.checkedAt)}` : "Price as listed"}</span>
              </th>
              <td className={cn("px-2 py-3 text-right text-[15px] font-semibold tabular-nums", o.soldOut && "font-medium text-subtle line-through")}>{price(o)}</td>
              <td className="w-px whitespace-nowrap px-4 py-3 text-right">
                <Link
                  href={o.url}
                  {...out}
                  aria-label={`${o.soldOut ? "View" : o.priceFrom === null ? "Reserve" : "Book"} on ${o.platform}`}
                  className={cn("inline-flex h-10 items-center justify-center rounded-xl px-4 text-sm font-semibold", o.soldOut ? "border border-line-strong text-muted hover:bg-field" : "bg-brand text-on-brand hover:bg-brand-hover")}
                >
                  {o.soldOut ? "View" : o.priceFrom === null ? "Reserve" : "Book"}
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-muted">Lowest ticket price each platform lists. Booking fees and offers differ by platform and are added at checkout, so the final amount can be higher.</p>
    </div>
  );
}

/** The other platforms, under the main button in the desktop price card. */
export function OtherPlatforms({ offers }: { offers: PlatformOffer[] }) {
  if (!offers.length) return null;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs font-medium text-muted">Also on</p>
      {offers.map((o) => (
        <Link key={o.platform} href={o.url} {...out} className="flex h-12 items-center justify-between gap-3 rounded-2xl border border-line-strong px-4 text-sm font-semibold hover:bg-field">
          <span>{o.platform}</span>
          <span className={cn("tabular-nums", o.soldOut && "font-medium text-muted")}>{o.soldOut ? "Sold out" : o.priceFrom === null ? "Free" : `from ${price(o)}`}</span>
        </Link>
      ))}
    </div>
  );
}
