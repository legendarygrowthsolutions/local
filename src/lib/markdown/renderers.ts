import { SPORTS_BOOKING_PARTNER } from "@/lib/sports-booking";
import "server-only";
import { externalBooking } from "@/lib/external-booking";
import { richTextIsEmpty, richTextToPlain, type ListingCard } from "@/contracts";
import { getCategories, getCities, getCity, resolveCategory } from "@/services/catalog";
import { getHome, getListingDetail, getVenueDetail, searchListings } from "@/services/discover";
import { brandInCity, brandWithLocations, placeBySlug, placesByCity, placeTypeCounts, type PlaceView } from "@/services/places";
import { areaFacets, BRAND_CITY_MIN_PLACES, placeActivity, placeNeighbours, type NeighbourPlace } from "@/services/places-seo";
import { loadNewYearPage } from "@/services/time-pages";
import { formatKm } from "@/lib/places-nearby";
import { PLACE_TYPES, placeTypeBySlug, placeTypePath, type PlaceType } from "@/lib/places";
import { brandCityPath, brandPath, hoursRows, instagramUrl, placeMapUrl, placePath, placesIndexPath, priceRangeLabel, websiteUrl } from "@/lib/seo-places";
import { formatINR } from "@/lib/pricing";
import { formatSpan } from "@/lib/time";
import { SITE_NAME, SITE_TAGLINE } from "@/lib/utils";
import { absUrl, cardLine, doc, esc, facts, imageUrl, link, prose, section } from "./format";
import type { MarkdownParams, MarkdownRouteId } from "./routes";
import { sportBlurb, sportPlaces } from "@/lib/sport-words";
import { HOST_FEATURE_COUNT, HOST_FEATURE_GROUPS } from "@/lib/host-features";
import { urlId } from "@/lib/url-id";

export interface RenderContext {
  searchParams: URLSearchParams;
  now: Date;
}

/** Returns the page as markdown, or null when the page doesn't exist (→ 404). Service 404s are handled by the caller. */
export type MarkdownRenderer = (params: MarkdownParams, ctx: RenderContext) => Promise<string | null>;

const MAX_SESSIONS = 15;
const CATEGORY_PAGE_SIZE = 50;

const cards = (items: ListingCard[]) => items.map(cardLine).join("\n");

/** Footer every page shares: where the HTML lives and where to find more. */
function footer(htmlPath: string, extra: string[] = []) {
  return [
    "---",
    "",
    ...extra,
    `- Web page: ${absUrl(htmlPath)}`,
    `- Site index for agents: ${absUrl("/llms.txt")}`,
    `- Events feed (JSON): ${absUrl("/api/public/events")}`,
  ].join("\n");
}

function categoryTitle(name: string, sub: string | undefined, city: string, isSports: boolean) {
  if (isSports) return sub ? `${sportPlaces(sub)} in ${city}` : `Sports courts & turfs in ${city}`;
  return `${sub ?? name} in ${city}`;
}

const root: MarkdownRenderer = async () => {
  const cities = await getCities();
  return doc(
    `# ${SITE_NAME}: ${SITE_TAGLINE}`,
    "Events, shows, workshops, activities and sports courts in Indian cities, with dates, prices and online booking.",
    section("Cities", cities.map((c) => `- ${link(c.name, `/${c.slug}`)} (${esc(c.state)})${c.tagline ? ` — ${esc(c.tagline)}` : ""}`).join("\n")),
    footer("/", [`- For hosts: ${absUrl("/for-hosts")}`]),
  );
};

const forHosts: MarkdownRenderer = async () =>
  doc(
    "# Host with us: sell tickets, fill courts, get paid",
    `List events, workshops, meetups and sports courts on ${SITE_NAME}. Free to list; free events are free to run.`,
    section(
      "Who it's for",
      [
        "- **Event organisers:** gigs, comedy, festivals and screenings, single or multi-day, with ticket tiers and season passes.",
        "- **Workshops & classes:** one-off sessions or recurring batches with seats per batch.",
        "- **Communities & meetups:** free RSVPs and team registrations.",
        "- **Sports venues:** courts and turfs booked by the slot, with peak and off-peak prices.",
      ].join("\n"),
    ),
    section("What you get", [
      "- A public host page at /b/<your-name> listing everything you have on sale.",
      "- QR check-in, online payments or pay at the venue, and weekly payouts.",
    ].join("\n")),
    section("Get started", [`- ${link("Apply to host", "/host/apply")}`, `- ${link("See every feature", "/for-hosts/features")}`].join("\n")),
    footer("/for-hosts"),
  );

const forHostsFeatures: MarkdownRenderer = async () =>
  doc(
    "# Event ticketing & court booking features for hosts",
    `All ${HOST_FEATURE_COUNT} features for event organisers and sports venues on ${SITE_NAME}. Free to list; free events are free to run.`,
    ...HOST_FEATURE_GROUPS.map((g) => section(g.title, [esc(g.lede), "", ...g.features.map((f) => `- **${esc(f.title)}:** ${esc(f.body)}`)].join("\n"))),
    section("Get started", [`- ${link("Apply to host", "/host/apply")}`, `- ${link("How hosting works", "/for-hosts")}`].join("\n")),
    footer("/for-hosts/features"),
  );

const city: MarkdownRenderer = async ({ city: slug }, { now }) => {
  const home = await getHome(slug, null, now);
  const c = home.city;
  const seen = new Set<string>();
  const rails = home.rails.map((r) => {
    const items = r.items.filter((i) => !seen.has(i.id));
    items.forEach((i) => seen.add(i.id));
    if (!items.length) return "";
    const more = r.href && !r.href.includes("/search") ? `\n\nSee all: ${absUrl(r.href)}` : "";
    return section(r.title, `${r.subtitle ? `${esc(r.subtitle)}\n\n` : ""}${cards(items)}${more}`);
  });
  return doc(
    `# Things to do in ${esc(c.name)}`,
    esc(c.tagline) || null,
    facts([
      ["City", `${esc(c.name)}, ${esc(c.state)}, India`],
      ["Timezone", "Asia/Kolkata (IST, UTC+05:30)"],
      ["Currency", "INR (₹)"],
    ]),
    section("Categories", home.categories.map((cat) => `- ${link(cat.name, `/${c.slug}/${cat.slug}`)}${cat.blurb ? ` — ${esc(cat.blurb)}` : ""}`).join("\n")),
    home.featured.length ? section("Featured", cards(home.featured)) : "",
    ...rails,
    footer(`/${c.slug}`, [`- Events feed for ${esc(c.name)}: ${absUrl(`/api/public/events?city=${c.slug}`)}`, `- Calendar (iCal): ${absUrl(`/api/public/events.ics?city=${c.slug}`)}`]),
  );
};

const newYear: MarkdownRenderer = async ({ city }, { now }) => {
  const p = await loadNewYearPage(city, now);
  if (!p) return null;
  return doc(
    `# ${esc(p.title)}`,
    esc(p.intro),
    section("Listings", p.items.length ? cards(p.items) : "Nothing listed yet."),
    p.faq.length ? section("Questions people ask", p.faq.map((f) => `**${esc(f.q)}**\n\n${esc(f.a)}`).join("\n\n")) : "",
    footer(p.path, [`- Events feed: ${absUrl(`/api/public/events?city=${p.city.slug}&from=${p.eve}&to=${p.eve}`)}`]),
  );
};

async function categoryPage(params: MarkdownParams, { searchParams, now }: RenderContext) {
  const [c, resolved] = await Promise.all([getCity(params.city), resolveCategory(params.category, params.sub)]);
  if (!c || !resolved) return null;
  const { category, sub } = resolved;
  const page = Math.max(1, Math.floor(Number(searchParams.get("page")) || 1));
  const result = await searchListings({ city: c.slug, category: category.slug, sub: sub?.slug, page, pageSize: CATEGORY_PAGE_SIZE }, now);
  const isSports = category.slug === "sports";
  const path = `/${c.slug}/${category.slug}${sub ? `/${sub.slug}` : ""}`;
  const subs = sub ? [] : (await getCategories()).filter((x) => x.parentId === category.id).sort((a, b) => a.sort - b.sort);
  const from = (page - 1) * CATEGORY_PAGE_SIZE;
  const paging = [
    `Showing ${result.total ? `${from + 1}–${from + result.items.length}` : "0"} of ${result.total}.`,
    page > 1 ? `Previous page: ${absUrl(`${path}.md${page - 1 > 1 ? `?page=${page - 1}` : ""}`)}` : "",
    result.hasMore ? `Next page: ${absUrl(`${path}.md?page=${page + 1}`)}` : "",
  ].filter(Boolean).join("\n");
  return doc(
    `# ${esc(categoryTitle(category.name, sub?.name, c.name, isSports))}`,
    esc(isSports ? sportBlurb(sub?.name) : sub?.blurb ?? category.blurb) || null,
    facts([
      ["City", link(c.name, `/${c.slug}`)],
      ["Category", sub ? `${link(category.name, `/${c.slug}/${category.slug}`)} › ${esc(sub.name)}` : esc(category.name)],
    ]),
    subs.length ? section(isSports ? "Sports" : "Subcategories", subs.map((s) => `- ${link(s.name, `/${c.slug}/${category.slug}/${s.slug}`)}`).join("\n")) : "",
    section(isSports ? "Venues" : "Listings", result.items.length ? `${cards(result.items)}\n\n${paging}` : "Nothing listed here right now."),
    footer(path, isSports ? [] : [`- Events feed: ${absUrl(`/api/public/events?city=${c.slug}&category=${category.slug}`)}`]),
  );
}

const event: MarkdownRenderer = async ({ city: citySlug, slug }, { now }) => {
  const d = await getListingDetail(citySlug, slug, now);
  const { listing, card, host, category, subcategory, area, city: c, template, sessions, ticketTypes } = d;
  const bookable = template.bookingMode !== "none";
  const soldOut = card.urgency === "Sold out";
  const shown = sessions.slice(0, MAX_SESSIONS);
  const when =
    sessions.length === 1
      ? formatSpan(sessions[0].startsAt, sessions[0].endsAt)
      : `${esc(card.whenLabel)} (${sessions.length} upcoming dates)`;
  const map = `https://www.google.com/maps/search/?api=1&query=${listing.lat},${listing.lng}`;
  const external = bookable ? null : externalBooking(listing.externalUrl, card.priceFrom === null);
  const book = bookable
    ? soldOut
      ? "Sold out for all upcoming dates."
      : `Book: ${absUrl(`/book/e/${urlId(listing.id)}`)}`
    : external
      ? soldOut
        ? `Sold out on ${external.platform ?? "the organiser's site"}: ${external.href}`
        : `${external.note}: ${external.href}`
      : card.priceFrom === null
        ? "Free entry: no booking needed."
        : "Tickets at the venue.";
  return doc(
    `# ${esc(listing.title)}`,
    esc(listing.summary) || null,
    facts([
      ["When", when],
      ["Starts", sessions[0]?.startsAt],
      ["Ends", sessions[sessions.length - 1]?.endsAt],
      ["Venue", esc(listing.venueName)],
      ["Address", esc(listing.address)],
      ["Area", `${esc(area.name)}, ${link(c.name, `/${c.slug}`)}`],
      ["Map", map],
      ["Price", `${esc(card.priceLabel)}${card.urgency ? ` (${esc(card.urgency)})` : ""}`],
      ["Category", subcategory ? `${link(category.name, `/${c.slug}/${category.slug}`)} › ${link(subcategory.name, `/${c.slug}/${category.slug}/${subcategory.slug}`)}` : link(category.name, `/${c.slug}/${category.slug}`)],
      ["Host", link(host.brandName, brandPath(host.slug))],
      ["Age", esc(listing.ageLimit)],
      ["Languages", listing.languages.map(esc).join(", ")],
      ["Image", imageUrl(listing.media[0])],
    ]),
    `**${book}**`,
    sessions.length > 1
      ? section(
          "Dates",
          shown.map((s) => `- ${formatSpan(s.startsAt, s.endsAt)}${s.label ? ` — ${esc(s.label)}` : ""}${bookable && s.remaining === 0 ? " (sold out)" : ""}`).join("\n") +
            (sessions.length > shown.length ? `\n- …and ${sessions.length - shown.length} more` : ""),
        )
      : "",
    ticketTypes.length && template.pricing !== "free"
      ? section(
          "Tickets",
          ticketTypes
            .map((t) => `- ${esc(t.name)}: ${formatINR(t.channel === "counter" ? t.counterPrice ?? t.price : t.price, { free: "Free" })}${t.isPass ? " (pass)" : ""}${t.channel === "counter" ? " (at the venue only)" : ""}${bookable && t.remaining === 0 ? " (sold out)" : ""}${t.description ? ` — ${esc(t.description)}` : ""}`)
            .join("\n"),
        )
      : "",
    section("About", prose(listing.description)),
    section("Things to know", listing.thingsToKnow.map((t) => `- ${esc(t)}`).join("\n")),
    listing.terms && !richTextIsEmpty(listing.terms.doc)
      ? section(
          "Terms & conditions",
          [listing.terms.requireAccept ? "_Guests must agree to these terms when booking._" : "", richTextToPlain(listing.terms.doc, { bullets: true }).split("\n").map(esc).join("\n")].filter(Boolean).join("\n\n"),
        )
      : "",
    d.similar.length ? section("Similar", cards(d.similar)) : "",
    footer(card.href),
  );
};

const venue: MarkdownRenderer = async ({ city: citySlug, slug }, { now }) => {
  const d = await getVenueDetail(citySlug, slug, now);
  const { venue: v, card, host, area, city: c, sportSummaries } = d;
  return doc(
    `# ${esc(v.name)}`,
    esc(v.summary) || null,
    facts([
      ["Type", "Sports venue (book courts by the slot)"],
      ["Hours", esc(v.hoursLabel)],
      ["Price", `From ${formatINR(d.priceFrom)} per hour`],
      ["Address", esc(v.address)],
      ["Area", `${esc(area.name)}, ${link(c.name, `/${c.slug}`)}`],
      ["Map", `https://www.google.com/maps/search/?api=1&query=${v.lat},${v.lng}`],
      ["Host", link(host.brandName, brandPath(host.slug))],
      ["Amenities", v.amenities.map(esc).join(", ")],
      ["Image", imageUrl(v.media[0])],
    ]),
    d.bookingUrl ? `**Book a slot on ${SPORTS_BOOKING_PARTNER}: ${d.bookingUrl}**` : `**Book a slot: ${absUrl(`/book/v/${urlId(v.id)}`)}**`,
    section(
      "Sports",
      sportSummaries
        .map((s) => `- ${link(s.name, `/${c.slug}/sports/${s.slug}`)}: ${s.courts} ${s.courts === 1 ? "court" : "courts"}, from ${formatINR(s.priceFrom)}/hour`)
        .join("\n"),
    ),
    section("About", prose(v.description)),
    section("Things to know", v.thingsToKnow.map((t) => `- ${esc(t)}`).join("\n")),
    d.similar.length ? section("Similar", cards(d.similar)) : "",
    footer(card.href),
  );
};

/** Facts every place-ish page shares. */
function placeFacts(v: PlaceView, citySlug: string) {
  const p = v.place;
  return facts([
    ["Type", link(v.type.label, placeTypePath(citySlug, p.type))],
    ["Brand", link(v.brand.name, brandPath(v.brand.slug))],
    ["Area", v.area ? esc(v.area.name) : null],
    ["Address", [p.address, p.postcode].filter(Boolean).map(esc).join(", ") || null],
    ["Map", placeMapUrl(p)],
    ["Phone", p.phone],
    ["Website", websiteUrl(p.website)],
    ["Instagram", instagramUrl(p.instagram)],
    ["Price range", priceRangeLabel(p.priceRange)],
    ["Cuisines", p.cuisines.map(esc).join(", ") || null],
    ["Tags", p.tags.map(esc).join(", ") || null],
  ]);
}

const placeLine = (citySlug: string, v: PlaceView) =>
  `- ${link(v.place.name, placePath(citySlug, v.place.slug))} (${esc(v.type.label)}${v.area ? `, ${esc(v.area.name)}` : ""})${v.place.address ? ` — ${esc(v.place.address)}` : ""}`;


const brand: MarkdownRenderer = async ({ brand: slug }, { now }) => {
  const p = await brandWithLocations(slug, now);
  const b = p.brand;
  const all = p.cities.flatMap((c) => c.places);
  return doc(
    `# ${esc(b.name)}`,
    prose(b.bio) || null,
    facts([
      ["Cities", p.cities.map((c) => link(c.city.name, `/${c.city.slug}`)).join(", ") || null],
      ["Locations", all.length ? String(all.length) : null],
      ["Followers", b.claimed ? String(p.followers) : null],
      ["Instagram", b.claimed ? instagramUrl(b.instagram) : null],
      ["Website", b.claimed ? websiteUrl(b.website) : null],
      ["Claimed", b.claimed ? "Yes (run by the business)" : `No. Own it? Claim it: ${absUrl(`/claim/${b.slug}`)}`],
    ]),
    p.events.length ? section("Upcoming events", cards(p.events)) : "",
    p.venues.length ? section("Venues", cards(p.venues)) : "",
    ...p.cities.map((c) =>
      section(
        `Locations in ${esc(c.city.name)}`,
        c.places.map((v) => placeLine(c.city.slug, v)).join("\n") +
          (c.places.length >= BRAND_CITY_MIN_PLACES ? `\n\nAll in ${esc(c.city.name)}: ${absUrl(brandCityPath(b.slug, c.city.slug))}` : ""),
      ),
    ),
    !p.events.length && !p.venues.length && !all.length ? "Nothing on sale right now." : "",
    footer(brandPath(b.slug)),
  );
};

const brandCity: MarkdownRenderer = async ({ brand: slug, city: citySlug }, { now }) => {
  const d = await brandInCity(slug, citySlug, now);
  if (d.places.length < BRAND_CITY_MIN_PLACES) return null;
  return doc(
    `# ${esc(d.brand.name)} in ${esc(d.city.name)} (${d.places.length} locations)`,
    facts([
      ["Brand", link(d.brand.name, brandPath(d.brand.slug))],
      ["City", link(d.city.name, `/${d.city.slug}`)],
    ]),
    section("Locations", d.places.map((v) => placeLine(d.city.slug, v)).join("\n")),
    d.events.length ? section(`Upcoming in ${esc(d.city.name)}`, cards(d.events)) : "",
    d.venues.length ? section("Venues", cards(d.venues)) : "",
    footer(brandCityPath(d.brand.slug, d.city.slug)),
  );
};

const place: MarkdownRenderer = async ({ city: citySlug, slug }, { now }) => {
  const p = await placeBySlug(citySlug, slug, now);
  const [{ events, venue }, n] = await Promise.all([placeActivity(p, now), placeNeighbours(p, now)]);
  const hours = p.place.openingHours;
  const ed = p.place.editorial;
  const neighbour = (x: NeighbourPlace) =>
    `- ${link(x.view.place.name, placePath(x.citySlug, x.view.place.slug))} (${esc(x.view.type.label)}${x.view.area ? `, ${esc(x.view.area.name)}` : ""}${x.km != null && x.citySlug === p.city.slug ? `, ${formatKm(x.km)}` : ""})`;
  return doc(
    `# ${esc(p.place.name)}`,
    `${esc(p.type.label)} in ${p.area ? `${esc(p.area.name)}, ` : ""}${link(p.city.name, `/${p.city.slug}`)}.`,
    placeFacts(p, p.city.slug),
    hours ? section("Opening hours", hours.length ? hoursRows(hours).map((r) => `- ${r.days}: ${r.hours}`).join("\n") : "No regular opening hours.") : "",
    p.place.description ? section("About", prose(p.place.description)) : "",
    ed?.mustTry.length ? section("Must try", ed.mustTry.map((m) => `- ${esc(m.name)}${m.note ? ` — ${esc(m.note)}` : ""}`).join("\n")) : "",
    ed?.notes ? section("Good to know", prose(ed.notes)) : "",
    ed?.testimonials.length ? section("What people say", ed.testimonials.map((t) => `> ${esc(t.quote)}\n>\n> — ${esc(t.author)}${t.context ? `, ${esc(t.context)}` : ""}`).join("\n\n")) : "",
    venue ? section("Book a court here", cardLine(venue)) : "",
    events.length ? section("Upcoming here", cards(events)) : "",
    p.otherLocations.length
      ? section(
          `Other ${esc(p.brand.name)} locations`,
          p.otherLocations.map((o) => `- ${link(o.place.name, placePath(o.city.slug, o.place.slug))} (${esc(o.city.name)})${o.place.address ? ` — ${esc(o.place.address)}` : ""}`).join("\n"),
        )
      : "",
    n.picks.length ? section("Recommended", n.picks.map(neighbour).join("\n")) : "",
    n.similar.length ? section(`Similar ${esc(p.type.plural.toLowerCase())} nearby`, n.similar.map(neighbour).join("\n")) : "",
    n.nearby.length ? section("Also nearby", n.nearby.map(neighbour).join("\n")) : "",
    p.brand.claimed ? "" : `Own or run this place? Claim it: ${absUrl(`/claim/${p.brand.slug}`)}`,
    footer(placePath(p.city.slug, p.place.slug)),
  );
};

const placesIndex: MarkdownRenderer = async ({ city: citySlug }, { now }) => {
  const { city: c, counts } = await placeTypeCounts(citySlug, now);
  const types = (Object.keys(PLACE_TYPES) as PlaceType[]).filter((t) => counts.has(t));
  return doc(
    `# Places in ${esc(c.name)}`,
    "Restaurants, cafes, hotels, gyms and more, with addresses, maps and hours.",
    section("By type", types.length ? types.map((t) => `- ${link(PLACE_TYPES[t].plural, placeTypePath(c.slug, t))}: ${counts.get(t)!.total}`).join("\n") : "No places listed yet."),
    footer(placesIndexPath(c.slug)),
  );
};

const placeType: MarkdownRenderer = async ({ city: citySlug, type: typeSlug }, { searchParams, now }) => {
  const type = placeTypeBySlug(typeSlug);
  if (!type) return null;
  const { city: c, places } = await placesByCity(citySlug, { type: type.id }, now);
  const areaSlug = searchParams.get("area");
  const area = areaSlug ? (areaFacets(places).find((a) => a.slug === areaSlug) ?? null) : null;
  if (areaSlug && !area) return null;
  const shown = area ? places.filter((v) => v.area?.slug === area.slug) : places;
  const areas = areaFacets(places);
  return doc(
    `# ${esc(type.plural)} in ${area ? `${esc(area.name)}, ` : ""}${esc(c.name)}`,
    facts([
      ["City", link(c.name, `/${c.slug}`)],
      ["All places", link(`Places in ${c.name}`, placesIndexPath(c.slug))],
    ]),
    section(type.plural, shown.length ? shown.map((v) => placeLine(c.slug, v)).join("\n") : "Nothing listed here yet."),
    !area && areas.length > 1 ? section("By area", areas.map((a) => `- ${esc(a.name)} (${a.count}): ${absUrl(`${placeTypePath(c.slug, type.id)}.md?area=${a.slug}`)}`).join("\n")) : "",
    footer(placeTypePath(c.slug, type.id)),
  );
};

/** One renderer per route id in MARKDOWN_ROUTES (routes.ts). */
export const MARKDOWN_RENDERERS: Record<MarkdownRouteId, MarkdownRenderer> = {
  root,
  "for-hosts": forHosts,
  "for-hosts-features": forHostsFeatures,
  brand,
  "brand-city": brandCity,
  event,
  venue,
  place,
  places: placesIndex,
  "place-type": placeType,
  "new-year": newYear,
  city,
  category: categoryPage,
  subcategory: categoryPage,
};
