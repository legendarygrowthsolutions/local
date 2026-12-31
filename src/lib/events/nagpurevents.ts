/**
 * Reading nagpurevents.in, a listings site that links out to organisers. Facts (title, date, venue, price, organiser,
 * booking link) and the event's poster are taken; its write-ups stay there.
 */
export const NE_SITE = "https://www.nagpurevents.in";

export interface NePage {
  page: string;
  title: string;
  /** Category, area and title as shown, for picking our category. */
  hint: string;
  start: string;
  end: string | null;
  cancelled: boolean;
  venue: string;
  org: string;
  /** Lowest price in rupees; null when the page gives none. */
  price: number | null;
  soldOut: boolean;
  /** Where to book: a ticketing site or form, else the organiser's Instagram post, else the page itself. */
  link: string;
  mapLink: string | null;
  poster: string | null;
}

const decode = (s: string) =>
  s.replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&quot;/g, '"').replace(/&amp;/g, "&");

/** Event slugs on the home page, and whether that is all of them (it prints "Showing N events"). */
export function neList(html: string): { slugs: string[]; complete: boolean } {
  const slugs = [...new Set([...html.matchAll(/href="(?:https:\/\/www\.nagpurevents\.in)?\/events\/([a-z0-9-]+)"/g)].map((m) => m[1]))].filter((s) => s !== "this-weekend");
  const shown = Number(html.replace(/<!--.*?-->/g, "").match(/Showing\s+(\d+)\s+events?/)?.[1]);
  return { slugs, complete: slugs.length > 0 && shown === slugs.length };
}

// Their links come from public submissions, so only send people to sites we know.
const BOOKING = /^(www\.|in\.)?(ticketwings\.in|district\.in|bookmyshow\.com|sortmyscene\.com)$|^(docs\.google\.com|forms\.gle)$/;
const INSTAGRAM = /^(www\.)?instagram\.com$/;

export function neLink(hrefs: string[], page: string): string {
  const urls = hrefs.flatMap((h) => {
    try {
      const u = new URL(h);
      return u.protocol === "https:" ? [u] : [];
    } catch {
      return [];
    }
  });
  const hit = urls.find((u) => BOOKING.test(u.hostname) && u.pathname.length > 1) ?? urls.find((u) => INSTAGRAM.test(u.hostname) && u.pathname.length > 1);
  return hit ? hit.origin + hit.pathname : page; // tracking parameters dropped
}

export function nePage(slug: string, html: string): NePage | null {
  let e: Record<string, any> | null = null; // eslint-disable-line @typescript-eslint/no-explicit-any
  for (const m of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      const j = JSON.parse(m[1]);
      if (/Event$/.test(String(j?.["@type"]))) e = j;
    } catch {}
  }
  if (!e?.name || !e.startDate) return null;
  const page = `${NE_SITE}/events/${slug}`;
  const hrefs = [...html.matchAll(/<a[^>]*\shref="(https:\/\/[^"]+)"/g)].map((m) => decode(m[1]));
  const text = decode(html.replace(/<(script|style)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
  const image = Array.isArray(e.image) ? e.image[0] : e.image;
  const price = e.offers?.price ?? e.offers?.lowPrice;
  return {
    page,
    title: String(e.name),
    hint: `${e.name} ${text.match(/Events \/ (.{0,60})/)?.[1] ?? ""}`,
    start: String(e.startDate),
    end: e.endDate ? String(e.endDate) : null,
    cancelled: /Cancell?ed/i.test(String(e.eventStatus)),
    venue: String(e.location?.name ?? ""),
    org: String(e.organizer?.name ?? ""),
    price: price == null || !Number.isFinite(Number(price)) ? null : Number(price),
    soldOut: /SoldOut/i.test(String(e.offers?.availability)),
    link: neLink(hrefs, page),
    mapLink: hrefs.find((h) => h.startsWith("https://maps.app.goo.gl/")) ?? null,
    poster: typeof image === "string" && image ? image : null,
  };
}

/** The pin in a full Google Maps address: "…!3d21.14!4d79.08…". */
export function pinOf(url: string | null): { lat: number; lng: number } | null {
  const m = url?.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
  return m ? { lat: Number(m[1]), lng: Number(m[2]) } : null;
}
