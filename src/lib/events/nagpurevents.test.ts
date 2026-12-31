import { describe, expect, it } from "vitest";
import { alreadyListed, type PartyCand } from "./match";
import { neLink, neList, nePage, pinOf } from "./nagpurevents";

describe("reading nagpurevents.in", () => {
  it("lists every event and knows when the list is cut short", () => {
    const html = (n: number) => `<p>Showing <!-- -->${n}<!-- --> <!-- -->events</p><a href="/events/a-1">A</a><a href="/events/a-1">A</a><a href="https://www.nagpurevents.in/events/b">B</a><a href="/events/this-weekend">W</a>`;
    expect(neList(html(2))).toEqual({ slugs: ["a-1", "b"], complete: true });
    expect(neList(html(30)).complete).toBe(false);
    expect(neList("").complete).toBe(false);
  });

  it("links to a ticket page or form first, then Instagram, and never to a site we don't know", () => {
    const page = "https://www.nagpurevents.in/events/x";
    const insta = "https://www.instagram.com/p/abc/?utm_source=ig";
    expect(neLink([insta, "https://ticketwings.in/event/1900/kite-carnival-2-0?utm_source=ig"], page)).toBe("https://ticketwings.in/event/1900/kite-carnival-2-0");
    expect(neLink([insta, "https://docs.google.com/forms/d/e/1F/viewform"], page)).toBe("https://docs.google.com/forms/d/e/1F/viewform");
    expect(neLink(["https://evil.example/pay", insta], page)).toBe("https://www.instagram.com/p/abc/");
    expect(neLink(["https://evil.example/pay", "https://ticketwings.in.evil.example/event/1"], page)).toBe(page);
  });

  it("reads the facts of an event, and no price as unknown rather than free", () => {
    const ev = { "@type": "Event", name: "Heritage Run", image: ["https://assets.nagpurevents.in/events/run/poster.webp"], description: "their words", startDate: "2027-01-02T13:30:00+00:00", eventStatus: "https://schema.org/EventScheduled", location: { name: "Mahdibagh Colony" }, offers: { price: 199, availability: "https://schema.org/InStock" }, organizer: { name: "Daud Le Run Club" } };
    const html = (e: object) => `<script type="application/ld+json">${JSON.stringify(e)}</script><p>Events / <b>Art &amp; Craft</b></p><a class="x" href="https://maps.app.goo.gl/Mks">Map</a>`;
    const p = nePage("heritage-run", html(ev))!;
    expect(p).toMatchObject({ title: "Heritage Run", price: 199, soldOut: false, cancelled: false, venue: "Mahdibagh Colony", org: "Daud Le Run Club", mapLink: "https://maps.app.goo.gl/Mks", link: "https://www.nagpurevents.in/events/heritage-run", poster: "https://assets.nagpurevents.in/events/run/poster.webp" });
    expect(nePage("x", html({ ...ev, image: undefined }))!.poster).toBeNull();
    expect(p.hint).toContain("Art & Craft");
    expect(JSON.stringify(p)).not.toContain("their words");
    expect(nePage("x", html({ ...ev, offers: undefined }))!.price).toBeNull();
    expect(nePage("x", "<p>nothing</p>")).toBeNull();
    expect(pinOf("https://www.google.com/maps/place/X/@21.1,79.1,17z/data=!8m2!3d21.1366475!4d79.146034!16s")).toEqual({ lat: 21.1366475, lng: 79.146034 });
  });
});

// Real pairs, 28 December 2026.
describe("alreadyListed", () => {
  const e = (title: string, venue: string, hm: string, patch: Partial<PartyCand & { url: string }> = {}) => ({ src: "x", url: `https://x/${title}`, title, venue, address: "", host: venue, price: null, kind: "music", start: `2026-12-31T${hm}:00+05:30`, lat: 21.14, lng: 79.08, geo: true, ...patch });
  it("spots the same party despite another title and hour", () => {
    for (const [a, b] of [
      [e("Dooms Day - The Final Night", "Ranwara Virly Lake Side", "16:00"), e("Doomsday: The Final Night", "Ranwara Virly Lake Side", "19:00")],
      [e("The End Game 2027", "Dhundh Club and Kitchen", "20:00"), e("Endgame 2026 • Nye Edition", "Dhundh club and kitchen", "20:00")],
      [e("The Final Legacy - New Year’s Eve celebration", "Romeo Lane", "20:00"), e("The Final Countdown @Romeolane Nagpur", "Romeo Lane Nagpur", "21:00")],
      [e("The Studs NYE 2026 Ball Drop Celebration", "The Studs Sports Bar & Grill", "20:00"), e("Nagpur’s Ball Drop NYE 2027 | The Studs, Civil Lines", "The Studs - Sports Bar & Grill", "21:00")],
    ])
      expect(alreadyListed(a, b), a.title).toBe(true);
    const tw = "https://ticketwings.in/event/2007/31st-blast-under-the-sky-new-year-blast";
    expect(alreadyListed(e("A", "B", "20:00", { url: `${tw}or` }), e("C", "D", "10:00", { url: tw }))).toBe(true);
  });
  it("keeps other venues, other days and other events at the venue", () => {
    const hitchki = e("New Year Eve Showdown", "Hitchki", "20:00");
    expect(alreadyListed(hitchki, e("Filmy Finale Nye2027", "BellaVista Cafe & Skybar", "21:00"))).toBe(false);
    expect(alreadyListed(hitchki, { ...hitchki, url: "https://y", start: "2027-01-02T20:00:00+05:30" })).toBe(false);
    const quiz = e("Pub Quiz", "The Studs", "20:00", { start: "2027-01-08T20:00:00+05:30" });
    expect(alreadyListed(quiz, { ...quiz, url: "https://y", title: "Screening of Leeds vs Fulham", kind: "screenings" })).toBe(false);
  });
});
