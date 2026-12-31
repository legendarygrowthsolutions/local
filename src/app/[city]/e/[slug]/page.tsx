import type { Metadata } from "next";
import { EVENTS_SLUG, shownUnderEvents } from "@/lib/event-groups";
import { cache } from "react";
import { trackView } from "@/services/views";
import Link from "next/link";
import { CalendarDays, MapPin, Repeat, WalletCards } from "lucide-react";
import { getListingDetail } from "@/services/discover";
import { or404 } from "@/lib/or404";
import { SaveButton } from "@/components/listing/save-button";
import { ShareButton } from "@/components/listing/share-button";
import { venueTba } from "@/lib/source-terms";
import { About, directionsUrl, Fact, HostCard, MapCard, Pills, Section, ThingsToKnow } from "@/components/listing/detail-parts";
import { DetailHero } from "@/components/listing/detail-hero";
import { StickyCta } from "@/components/listing/sticky-cta";
import { ButtonKite, HeroKites, kiteSheet, KiteSky } from "@/components/kite/kite-art";
import { KiteFight } from "@/components/kite/kite-fight";
import { eventTheme } from "@/lib/event-theme";
import { Rail } from "@/components/listing/rail";
import { UrgencyTag } from "@/components/listing/listing-card";
import { abs, breadcrumbs, eventJsonLd, JsonLd } from "@/lib/seo";
import { placeForListing } from "@/services/places-seo";
import { formatDate, formatRange, fromISO } from "@/lib/time";
import { formatINR } from "@/lib/pricing";
import { externalBooking } from "@/lib/external-booking";
import { OtherPlatforms, PriceComparison } from "@/components/listing/platform-offers";
import { cn, SITE_NAME } from "@/lib/utils";
import { RichText } from "@/components/ui/rich-text";
import { richTextIsEmpty } from "@/contracts";
import { festivalOf } from "@/services/festival/config";
import { TicketList } from "@/components/listing/ticket-list";
import { urlId } from "@/lib/url-id";
import { permanentRedirect } from "next/navigation";
import { ServiceError } from "@/services/errors";
import { soldHereRedirectFor } from "@/services/sold-here";
import { directSeller } from "@/services/seller";
import { newYearEdition, newYearPath } from "@/services/time-pages";

type Params = Promise<{ city: string; slug: string }>;

// Shared by generateMetadata and the page, so the data loads once per request.
const loadDetail = cache(async (city: string, slug: string) => {
  try {
    return await getListingDetail(city, slug);
  } catch (e) {
    // An event imported from another platform that is now sold on tonite: its old address opens the organiser's listing.
    if (e instanceof ServiceError && e.status === 404) {
      const to = await soldHereRedirectFor(city, slug);
      if (to) permanentRedirect(to);
    }
    return or404(Promise.reject(e));
  }
});
async function load(params: Params) {
  const { city, slug } = await params;
  return loadDetail(city, slug);
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const d = await load(params);
  const place = [d.listing.venueName ?? "Venue to be shared", d.area?.name].filter(Boolean).join(", ");
  const title = `${d.listing.title} at ${place}`;
  return {
    title,
    description: `${d.listing.summary} ${d.card.whenLabel}. ${d.card.priceLabel}. Book on ${SITE_NAME}`,
    alternates: { canonical: abs(d.card.href) },
    openGraph: { title: d.listing.title, description: d.listing.summary, url: abs(d.card.href), type: "website" },
  };
}

export default async function EventPage({ params }: { params: Params }) {
  const d = await load(params);
  await trackView(d.listing.id);
  const { listing, template, sessions, card } = d;
  const first = sessions[0];
  const f = fromISO(first.startsAt);
  const durMins = Math.round((new Date(first.endsAt).getTime() - new Date(first.startsAt).getTime()) / 60000);
  const bookable = template.bookingMode !== "none";
  // Sold on other platforms: the main button goes to the lowest listed price that still has tickets (offers come sorted).
  const best = d.offers[0] ?? null;
  const multiPlatform = d.offers.length > 1;
  const soldOut = d.offers.length ? d.offers.every((o) => o.soldOut) : card.urgency === "Sold out";
  const fromPrice = best && !best.soldOut ? best.priceFrom : card.priceFrom;
  // Listing-only events with a ticketing page elsewhere send people there; without one the CTA is directions.
  const external = bookable ? null : externalBooking(best?.url ?? listing.externalUrl, fromPrice === null);
  const ctaHref = bookable ? `/book/e/${urlId(listing.id)}` : (external?.href ?? `https://www.google.com/maps/search/?api=1&query=${listing.lat},${listing.lng}`);
  const ctaLabel = external?.label ?? card.ctaLabel;
  // A host whose own Razorpay account takes the payment is the seller, and says so next to the button.
  const soldBy = bookable ? await directSeller(listing.hostId) : null;
  const soldByLine = soldBy ? `Tickets sold by ${soldBy}. You pay ${soldBy} through Razorpay; booking on ${SITE_NAME}.` : null;
  // The ticket list below is the one the listing was imported from, which may not be the cheapest platform.
  const primaryPlatform = externalBooking(listing.externalUrl, false)?.platform ?? null;
  const multi = sessions.length > 1;
  // On New Year's Eve: a way to the rest of the night's parties (the New Year page leaves sports out).
  const eve = newYearEdition();
  const onNewYearsEve = d.category.slug !== "sports" && sessions.some((s) => fromISO(s.startsAt).ymd === eve.eve);
  const tba = venueTba(listing.venueName);
  // Workshops run in batches; shows, garba nights and day passes just have dates.
  const batches = d.category.slug === "workshops";
  const dateFact =
    template.schedule === "recurring"
      ? { icon: <Repeat />, title: card.whenLabel, sub: `${sessions.length} upcoming ${batches ? "batches" : "dates"} · next ${formatDate(f.ymd)}` }
      : template.schedule === "date_range"
        ? { icon: <CalendarDays />, title: card.whenLabel, sub: "Closed Mondays · pick an entry window" }
        : template.schedule === "multi_day"
          ? { icon: <CalendarDays />, title: card.whenLabel, sub: `${sessions.length} days · day tickets or a season pass` }
          : { icon: <CalendarDays />, title: formatDate(f.ymd), sub: formatRange(first.startsAt, first.endsAt) };
  // The listing's template sets the convenience fee; some (DECFY's) charge none.
  const noFee = template.fees.convenienceFeePct === 0 && template.fees.convenienceFeeFlat === 0;
  const priceSub = template.bookingMode === "rsvp" ? "RSVP to save a spot" : template.bookingMode === "none" ? (multiPlatform ? `Lowest listed price, on ${best!.platform}` : (external?.note ?? (card.priceFrom === null ? "Free entry" : "Pay at the venue"))) : card.urgency ?? (noFee ? "Inclusive of taxes, no booking fee" : "Inclusive of taxes, fees extra");

  const durLabel = durMins > 0 && durMins < 1440 ? (durMins >= 60 ? `${Math.floor(durMins / 60)} h${durMins % 60 ? ` ${durMins % 60} min` : ""}` : `${durMins} min`) : null;
  const pills = [d.category.singular, d.subcategory?.name, listing.ageLimit !== "All ages" ? listing.ageLimit : null, listing.languages.join(" · ")].filter((x): x is string => !!x);
  const priceShort = fromPrice === null ? "Free" : formatINR(fromPrice);
  const priceTitle = template.bookingMode === "registration" ? "Entry from" : fromPrice === null ? "Entry" : "Starts from";
  // What the share button sends (WhatsApp-friendly lines), followed by the canonical link.
  const share = {
    url: abs(card.href),
    text: [
      listing.title,
      `📅 ${template.schedule === "single" ? `${formatDate(f.ymd)} · ${formatRange(first.startsAt, first.endsAt)}` : card.whenLabel}`,
      `📍 ${listing.venueName}, ${d.area.name}, ${d.city.name}`,
      `🎟️ ${fromPrice === null ? "Free" : `From ${priceShort}`}`,
    ].join("\n"),
  };

  const kite = eventTheme(d.city.slug, listing.slug) === "kite";

  return (
    <main className={cn("pb-28 md:pb-10", kite && "relative isolate")}>
      {kite && <KiteSky />}
      <JsonLd data={[...eventJsonLd(d, { placeId: await placeForListing(listing, d.city) }), breadcrumbs([{ name: d.city.name, path: `/${d.city.slug}` }, ...(shownUnderEvents(d.category.slug) ? [{ name: "Events", path: `/${d.city.slug}/${EVENTS_SLUG}` }] : []), { name: d.category.name, path: `/${d.city.slug}/${d.category.slug}` }, { name: listing.title, path: card.href }])]} />

      <div className="mx-auto grid max-w-[1280px] md:grid-cols-[minmax(0,1fr)_380px] md:gap-10 md:px-8 md:pt-8">
        <div className="flex min-w-0 flex-col">
          <div className="relative">
            <DetailHero id={listing.id} title={listing.title} media={listing.media} tone={card.tone} icon={card.icon} fallback={`/${d.city.slug}`} share={share} />
            {kite && <HeroKites />}
          </div>

          {/* Content sheet: overlaps the hero on phones */}
          <div className={cn("relative -mt-7 flex flex-col gap-[20px] rounded-t-[28px] bg-ground px-5 md:bg-transparent pt-[24px] md:mt-6 md:gap-7 md:rounded-none md:px-0 md:pt-0", kite && kiteSheet)}>
            <header className="flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <Pills items={pills} />
                {card.urgency && <UrgencyTag label={card.urgency} className="h-[32px] rounded-lg" />}
              </div>
              <h1 className="font-display text-[28px] font-medium leading-[1.08] md:text-[44px]">{listing.title}</h1>
              <p className="text-[15px] text-muted max-md:hidden">{listing.summary}</p>
            </header>

            <ul className="flex flex-col gap-3">
              <Fact {...dateFact} sub={[durLabel && template.schedule !== "date_range" ? durLabel : null, dateFact.sub].filter(Boolean).join(" · ")} />
              <Fact
                icon={<MapPin />}
                title={listing.venueName ?? listing.address ?? d.city.name}
                sub={[d.area?.name, d.city.name].filter(Boolean).join(", ")}
                action={
                  listing.lat != null && listing.lng != null && !tba ? (
                  <Link href={directionsUrl(listing.lat, listing.lng)} target="_blank" rel="noopener noreferrer" className="flex-none text-[13px] font-semibold text-brand hover:underline">
                    Directions
                  </Link>
                  ) : null
                }
              />
            </ul>
            {soldByLine && <p className="-mt-1 text-[13px] text-muted md:hidden">{soldByLine}</p>}

            {festivalOf(listing)?.walletPage.enabled && (
              <Link href={`/${d.city.slug}/e/${listing.slug}/wallet`} className="-mt-1 flex min-h-9 items-center gap-2 self-start text-[13px] font-semibold text-brand hover:underline">
                <WalletCards className="size-4" aria-hidden />
                Check your card balance
              </Link>
            )}

            <HostCard host={d.host} />

            <Section title="About">
              <About text={listing.description} />
            </Section>

            {multi && template.schedule !== "multi_day" && (
              <Section title={template.schedule === "recurring" && batches ? "Upcoming batches" : "Upcoming dates"}>
                <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 md:mx-0 md:flex-wrap md:px-0">
                  {[...new Map(sessions.map((s) => [fromISO(s.startsAt).ymd, s])).values()].slice(0, 10).map((s) => (
                    <span key={s.id} className={cn("shrink-0 rounded-xl border border-line bg-surface px-3 py-2 text-sm", s.remaining === 0 && "text-subtle line-through")}>
                      {formatDate(fromISO(s.startsAt).ymd)}
                    </span>
                  ))}
                </div>
              </Section>
            )}

            {multiPlatform && (
              <Section title="Where to book">
                <PriceComparison offers={d.offers} />
              </Section>
            )}

            {d.ticketTypes.length > 0 && template.bookingMode !== "rsvp" && (
              <Section title={template.bookingMode === "registration" ? "Divisions" : multiPlatform && primaryPlatform ? `Tickets on ${primaryPlatform}` : "Tickets"}>
                <TicketList tickets={d.ticketTypes} days={Object.fromEntries(sessions.map((x) => [x.id, x.label ?? ""]))} />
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

            <Section title="Location">
              {tba ? (
                <p className="text-sm text-muted">The organiser hasn&apos;t announced the venue yet. It will show here, and on your ticket, once they do.</p>
              ) : listing.lat != null && listing.lng != null ? (
                <MapCard lat={listing.lat} lng={listing.lng} label={listing.venueName ?? listing.address ?? ""} address={listing.address ?? ""} />
              ) : (
                <p className="text-sm text-muted">{listing.address ?? "Location shared on booking"}</p>
              )}
            </Section>
            {kite && <KiteFight className="h-[300px] md:hidden" />}
          </div>
        </div>

        <aside className="hidden md:block">
          <div className="sticky top-24">
            <div className="flex flex-col gap-4 rounded-3xl border border-line bg-surface p-6">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs text-muted">{priceTitle}</p>
                  <p className="text-3xl font-semibold">{priceShort}</p>
                </div>
                <div className="flex gap-2">
                  <ShareButton title={listing.title} text={share.text} url={share.url} />
                  <SaveButton id={listing.id} title={listing.title} size="md" />
                </div>
              </div>
              <p className="text-sm text-muted">{card.whenLabel}</p>
              <Link
                href={ctaHref}
                target={bookable ? undefined : "_blank"}
                rel={bookable ? undefined : "noopener noreferrer"}
                className={cn("relative inline-flex h-[56px] items-center justify-center rounded-2xl bg-action text-base font-semibold text-on-action hover:bg-action-hover", soldOut && "pointer-events-none bg-line-strong text-muted")}
              >
                {soldOut ? "Sold out" : ctaLabel}
                {kite && !soldOut && <ButtonKite />}
              </Link>
              <p className="text-center text-xs text-muted">{priceSub}</p>
              {soldByLine && <p className="text-center text-xs text-muted">{soldByLine}</p>}
              {multiPlatform && <OtherPlatforms offers={d.offers.slice(1)} />}
            </div>
            {/* Only where the window is tall enough to show it under the booking card. */}
            {kite && <KiteFight className="mt-4 h-[min(380px,calc(100dvh-26rem))] [@media(max-height:660px)]:hidden" />}
          </div>
        </aside>
      </div>

      {onNewYearsEve && (
        <div className="mx-auto mt-10 max-w-[1280px] px-5 md:px-8">
          <Link href={newYearPath(d.city.slug)} className="inline-flex min-h-11 items-center text-[15px] font-semibold text-brand hover:underline">
            All New Year {eve.year} parties in {d.city.name} →
          </Link>
        </div>
      )}

      {d.similar.length > 1 && (
        <div className="mx-auto mt-12 max-w-[1280px] md:px-8">
          <Rail rail={{ id: "similar", title: `More ${d.category.name.toLowerCase()} in ${d.city.name}`, href: `/${d.city.slug}/${d.category.slug}`, layout: "carousel", items: d.similar }} />
        </div>
      )}

      <StickyCta title={priceTitle} price={priceShort} href={ctaHref} label={soldOut ? "Sold out" : ctaLabel} disabled={soldOut} external={!bookable} />
    </main>
  );
}
