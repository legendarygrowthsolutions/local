import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarDays, Lock, MapPin } from "lucide-react";
import { resolveShareLink } from "@/services/discover";
import { readUnlock } from "@/lib/private-unlock";
import { richTextIsEmpty } from "@/contracts";
import { About, directionsUrl, Fact, HostCard, MapCard, Pills, Section, ThingsToKnow } from "@/components/listing/detail-parts";
import { StickyCta } from "@/components/listing/sticky-cta";
import { Cover } from "@/components/ui/cover";
import { RichText } from "@/components/ui/rich-text";
import { formatINR } from "@/lib/pricing";
import { formatDate, formatRange, fromISO } from "@/lib/time";
import { cn } from "@/lib/utils";
import { UnlockForm } from "./unlock-form";

// Never indexed, and the title never names the event: the link may be previewed by people who weren't invited.
export const metadata: Metadata = { title: "Private event", robots: { index: false, follow: false } };

export default async function PrivateEventPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const link = await resolveShareLink(token, readUnlock);
  if (link.state === "missing") notFound();
  if (link.state === "locked") {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-10">
        <UnlockForm token={token} />
      </main>
    );
  }

  const { listing, template, sessions, card, ticketTypes, host, area, city } = link.detail;
  const first = sessions[0];
  const when = first ? fromISO(first.startsAt) : null;
  const soldOut = card.urgency === "Sold out";
  const rsvp = template.bookingMode === "rsvp";
  const priceShort = card.priceFrom === null ? "Free" : formatINR(card.priceFrom);
  const priceTitle = card.priceFrom === null ? "Entry" : "Starts from";
  const href = `/book/e/${listing.id}?t=${token}`;
  const label = soldOut ? (rsvp ? "Full" : "Sold out") : card.ctaLabel;
  const hasPlace = !!(listing.venueName || listing.address);
  const pills = ["Private event", listing.ageLimit !== "All ages" ? listing.ageLimit : null, listing.languages.join(" · ")].filter((x): x is string => !!x);

  return (
    <main className="pb-28 md:pb-10">
      <div className="mx-auto grid max-w-[1120px] md:grid-cols-[minmax(0,1fr)_360px] md:gap-10 md:px-8 md:pt-8">
        <div className="flex min-w-0 flex-col">
          {listing.media.length > 0 && <Cover media={listing.media} tone={card.tone} icon={card.icon} alt={listing.title} priority fit="contain" className="h-[260px] w-full md:aspect-[16/8] md:h-auto md:rounded-[28px]" sizes="(max-width: 768px) 100vw, 720px" />}

          <div className={cn("relative flex flex-col gap-5 px-5 pt-6 md:gap-7 md:px-0", listing.media.length > 0 ? "-mt-7 rounded-t-[28px] bg-ground md:mt-6 md:bg-transparent md:pt-0" : "md:pt-0")}>
            <header className="flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <Pills items={pills} />
              </div>
              <h1 className="font-display text-[28px] font-medium leading-[1.08] md:text-[44px]">{listing.title}</h1>
              <p className="text-[15px] text-muted">{listing.summary}</p>
            </header>

            <ul className="flex flex-col gap-3">
              {when && first && <Fact icon={<CalendarDays />} title={formatDate(when.ymd)} sub={formatRange(first.startsAt, first.endsAt)} />}
              <Fact
                icon={<MapPin />}
                title={listing.venueName ?? listing.address ?? "Place shared by the organiser"}
                sub={hasPlace ? [area?.name, city.name].filter(Boolean).join(", ") : city.name}
                action={
                  listing.lat != null && listing.lng != null && hasPlace ? (
                    <Link href={directionsUrl(listing.lat, listing.lng)} target="_blank" rel="noopener noreferrer" className="flex-none text-[13px] font-semibold text-brand hover:underline">
                      Directions
                    </Link>
                  ) : null
                }
              />
              <Fact icon={<Lock />} title="Invite only" sub="Only people with this link can see and book it" />
            </ul>

            <HostCard host={host} />

            <Section title="About">
              <About text={listing.description} />
            </Section>

            {ticketTypes.length > 0 && !rsvp && (
              <Section title="Tickets">
                <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
                  {ticketTypes.map((t) => (
                    <li key={t.id} className="flex items-center justify-between gap-3 px-4 py-3.5">
                      <div className="min-w-0">
                        <p className="text-[15px] font-semibold">{t.name}</p>
                        {t.description && <p className="text-[13px] text-muted">{t.description}</p>}
                      </div>
                      <span className={cn("shrink-0 font-semibold", t.remaining === 0 && "text-subtle line-through")}>{formatINR(t.price, { free: "Free" })}</span>
                    </li>
                  ))}
                </ul>
              </Section>
            )}

            {listing.thingsToKnow.length > 0 && (
              <Section title="Things to know">
                <ThingsToKnow items={listing.thingsToKnow} />
              </Section>
            )}

            {listing.terms && !richTextIsEmpty(listing.terms.doc) && (
              <Section title="Terms & conditions">
                <div id="terms" className="scroll-mt-24 rounded-2xl border border-line bg-surface px-4 py-3.5">
                  <RichText doc={listing.terms.doc} />
                </div>
              </Section>
            )}

            {listing.address && (
              <Section title="Location">
                {listing.lat != null && listing.lng != null ? (
                  <MapCard lat={listing.lat} lng={listing.lng} label={listing.venueName ?? listing.address} address={listing.address} />
                ) : (
                  <p className="text-sm text-muted">{listing.address}</p>
                )}
              </Section>
            )}
          </div>
        </div>

        <aside className="hidden md:block">
          <div className="sticky top-24 flex flex-col gap-4 rounded-3xl border border-line bg-surface p-6">
            <div>
              <p className="text-xs text-muted">{priceTitle}</p>
              <p className="text-3xl font-semibold">{priceShort}</p>
            </div>
            <p className="text-sm text-muted">{card.whenLabel}</p>
            <Link href={href} className={cn("inline-flex h-[56px] items-center justify-center rounded-2xl bg-action text-base font-semibold text-on-action hover:bg-action-hover", soldOut && "pointer-events-none bg-line-strong text-muted")}>
              {label}
            </Link>
            <p className="text-center text-xs text-muted">{rsvp ? "RSVP to save a spot" : "Inclusive of taxes, fees extra"}</p>
          </div>
        </aside>
      </div>

      <StickyCta title={priceTitle} price={priceShort} href={href} label={label} disabled={soldOut} />
    </main>
  );
}
