import { beforeAll, describe, expect, it } from "vitest";
import type { City, GuideInput, ListingCard, User } from "@/contracts";
import { GuideInputSchema } from "@/contracts";
import { repo } from "@/repositories";
import { reference } from "@/db/seed/reference";
import { makeUser, setupTestDb } from "@/test/db";
import { allCards } from "./discover";
import { ServiceError } from "./errors";
import { deleteGuide, getGuideEditor, getPublicGuide, guideIndexablePaths, listCityGuides, listGuidesAdmin, MIN_GUIDE_ITEMS, saveGuide, searchGuideTargets, setGuideStatus } from "./guides";

const now = setupTestDb();

async function err(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    if (e instanceof ServiceError) return { status: e.status, code: e.code, message: e.message };
    throw e;
  }
  return null;
}

let admin: User;
let city: City;
let other: City;
let events: ListingCard[];
let venues: ListingCard[];
let n = 0;

const blurb = "A reliable pick for a first evening in the city.";
const input = (patch: Partial<GuideInput> = {}): GuideInput =>
  GuideInputSchema.parse({
    cityId: city.id,
    slug: `test-guide-${++n}`,
    title: "Test guide for the city",
    intro: "An intro long enough to pass validation, written only for the test suite.",
    categoryId: null,
    authorName: "Test Editor",
    cover: null,
    faq: [],
    items: [],
    ...patch,
  });
const eventItems = (k: number) => events.slice(0, k).map((c) => ({ kind: "listing" as const, listingId: c.id, blurb }));

beforeAll(async () => {
  admin = await makeUser({ role: "admin" });
  // The city with the most live cards, and a different one for cross-city checks.
  const cities = await repo.cities.list();
  const counts = await Promise.all(cities.map(async (c) => ({ c, cards: (await allCards(c, now)).entries.map((e) => e.card) })));
  counts.sort((a, b) => b.cards.length - a.cards.length);
  city = counts[0].c;
  other = counts.find((x) => x.c.id !== city.id)!.c;
  events = counts[0].cards.filter((c) => c.kind === "event");
  venues = counts[0].cards.filter((c) => c.kind === "venue");
  expect(events.length).toBeGreaterThanOrEqual(MIN_GUIDE_ITEMS + 1);
});

describe("guide validation", () => {
  it("rejects bad slugs, half coordinates, non-https map links and short blurbs", () => {
    const base = { ...input(), items: [] };
    expect(GuideInputSchema.safeParse({ ...base, slug: "Has Spaces" }).success).toBe(false);
    expect(GuideInputSchema.safeParse({ ...base, slug: "double--dash" }).success).toBe(false);
    expect(GuideInputSchema.safeParse({ ...base, items: [{ kind: "place", name: "Lake", blurb, lat: 21.1 }] }).success).toBe(false);
    expect(GuideInputSchema.safeParse({ ...base, items: [{ kind: "place", name: "Lake", blurb, mapsUrl: "http://maps.example.com/x" }] }).success).toBe(false);
    expect(GuideInputSchema.safeParse({ ...base, items: [{ kind: "place", name: "Lake", blurb, mapsUrl: "javascript:alert(1)" }] }).success).toBe(false);
    expect(GuideInputSchema.safeParse({ ...base, items: [{ kind: "listing", listingId: "x", blurb: "short" }] }).success).toBe(false);
    expect(GuideInputSchema.safeParse({ ...base, faq: [{ q: "Is it free?", a: "Mostly." }] }).success).toBe(true);
  });

  it("only superadmins can write", async () => {
    const user = await makeUser();
    expect(await err(saveGuide(user, input()))).toMatchObject({ status: 403 });
    const g = await saveGuide(admin, input());
    expect(await err(setGuideStatus(user, g.id, "published"))).toMatchObject({ status: 403 });
    expect(await err(deleteGuide(user, g.id))).toMatchObject({ status: 403 });
  });

  it("keeps items, areas and categories inside the guide's city and catalogue", async () => {
    const otherListing = (await repo.listings.listLive(other.id))[0];
    expect(await err(saveGuide(admin, input({ items: [{ kind: "listing", listingId: otherListing.id, blurb }] })))).toMatchObject({ status: 400, code: "guide_item_city" });
    expect(await err(saveGuide(admin, input({ items: [{ kind: "venue", venueId: "nope", blurb }] })))).toMatchObject({ status: 400, code: "guide_item_city" });
    const otherArea = (await repo.areas.listByCity(other.id))[0];
    expect(await err(saveGuide(admin, input({ items: [{ kind: "place", name: "Somewhere", areaId: otherArea.id, blurb }] })))).toMatchObject({ status: 400, code: "guide_item_area" });
    expect(await err(saveGuide(admin, input({ items: [...eventItems(1), ...eventItems(1)] })))).toMatchObject({ status: 400, code: "guide_item_duplicate" });
    const sub = (await repo.categories.list()).find((c) => c.parentId !== null)!;
    expect(await err(saveGuide(admin, input({ categoryId: sub.id })))).toMatchObject({ status: 400, code: "guide_category" });
  });

  it("refuses a slug another guide in the same city uses, but allows it in another city", async () => {
    await saveGuide(admin, input({ slug: "date-night" }));
    expect(await err(saveGuide(admin, input({ slug: "date-night" })))).toMatchObject({ status: 409, code: "guide_slug_taken" });
    expect(await saveGuide(admin, input({ slug: "date-night", cityId: other.id }))).toMatchObject({ slug: "date-night", cityId: other.id });
  });
});

describe("guide lifecycle", () => {
  it("creates a draft that 404s publicly until published, then 404s again when unpublished", async () => {
    const area = (await repo.areas.listByCity(city.id))[0];
    const g = await saveGuide(
      admin,
      input({
        slug: "lifecycle",
        faq: [{ q: "Do I need to book ahead?", a: "For ticketed events, yes." }],
        items: [...eventItems(2), { kind: "place", name: "Test Lake Promenade", areaId: area.id, blurb, mapsUrl: "https://maps.google.com/?q=test" }],
      }),
      undefined,
      now,
    );
    expect(g).toMatchObject({ status: "draft", publishedAt: null, authorName: "Test Editor" });
    expect(g.items.map((i) => [i.position, i.kind])).toEqual([[1, "listing"], [2, "listing"], [3, "place"]]);
    expect(await err(getPublicGuide(city.slug, "lifecycle", now))).toMatchObject({ status: 404 });

    const pub = await setGuideStatus(admin, g.id, "published", now);
    expect(pub.status).toBe("published");
    expect(pub.publishedAt).toBeTruthy();

    const page = await getPublicGuide(city.slug, "lifecycle", now);
    expect(page.items.map((i) => i.n)).toEqual([1, 2, 3]);
    expect(page.items[0]).toMatchObject({ kind: "listing", href: events[0].href });
    expect(page.items[2]).toMatchObject({ kind: "place", name: "Test Lake Promenade", areaName: area.name, mapsHref: "https://maps.google.com/?q=test" });
    expect(page.guide.faq).toHaveLength(1);
    // The rail never repeats an item.
    expect(page.related.map((c) => c.id)).not.toContain(events[0].id);
    expect(page.related.every((c) => c.kind === "event")).toBe(true);
    expect((await listCityGuides(city.slug, now)).guides.map((x) => x.href)).toContain(`/${city.slug}/guide/lifecycle`);

    await setGuideStatus(admin, g.id, "draft", now);
    expect(await err(getPublicGuide(city.slug, "lifecycle", now))).toMatchObject({ status: 404 });
    expect((await listCityGuides(city.slug, now)).guides.map((x) => x.href)).not.toContain(`/${city.slug}/guide/lifecycle`);
  });

  it("won't publish an empty guide", async () => {
    const g = await saveGuide(admin, input());
    expect(await err(setGuideStatus(admin, g.id, "published"))).toMatchObject({ status: 400, code: "guide_empty" });
  });

  it("updates replace the items in their new order and keep the status", async () => {
    const g = await saveGuide(admin, input({ slug: "reorder", items: eventItems(3) }));
    await setGuideStatus(admin, g.id, "published");
    const reversed = [...eventItems(3)].reverse();
    const later = new Date(now.getTime() + 60_000);
    const u = await saveGuide(admin, input({ slug: "reorder", title: "Renamed test guide", items: reversed }), g.id, later);
    expect(u).toMatchObject({ id: g.id, status: "published", title: "Renamed test guide", updatedAt: later.toISOString() });
    expect(u.items.map((i) => i.listingId)).toEqual(reversed.map((i) => i.listingId));
    expect((await repo.guides.byId(g.id))!.items).toHaveLength(3);

    const ed = await getGuideEditor(g.id);
    expect(Object.keys(ed.targets)).toHaveLength(3);
    expect((await listGuidesAdmin()).find((r) => r.id === g.id)).toMatchObject({ items: 3, status: "published", publicHref: `/${city.slug}/guide/reorder` });

    await deleteGuide(admin, g.id);
    expect(await repo.guides.byId(g.id)).toBeNull();
  });

  it("finds live listings and venues in the city for the picker", async () => {
    const word = events[0].title.split(/\s+/)[0];
    const found = await searchGuideTargets(city.id, word);
    expect(found.some((t) => t.id === events[0].id && t.kind === "listing")).toBe(true);
    if (venues.length) expect((await searchGuideTargets(city.id, venues[0].title)).some((t) => t.id === venues[0].id && t.kind === "venue")).toBe(true);
  });
});

describe("guide indexability", () => {
  it(`noindexes and leaves out of the sitemap guides with fewer than ${MIN_GUIDE_ITEMS} items showing`, async () => {
    const thin = await saveGuide(admin, input({ slug: "thin", items: eventItems(MIN_GUIDE_ITEMS - 1) }));
    await setGuideStatus(admin, thin.id, "published");
    const full = await saveGuide(admin, input({ slug: "full", items: eventItems(MIN_GUIDE_ITEMS) }));
    await setGuideStatus(admin, full.id, "published");
    const draft = await saveGuide(admin, input({ slug: "full-draft", items: eventItems(MIN_GUIDE_ITEMS) }));

    expect((await getPublicGuide(city.slug, "thin", now)).indexable).toBe(false);
    expect((await getPublicGuide(city.slug, "full", now)).indexable).toBe(true);

    const paths = (await guideIndexablePaths(now)).map((p) => p.path);
    expect(paths).toContain(`/${city.slug}/guide/full`);
    expect(paths).toContain(`/${city.slug}/guides`);
    expect(paths).not.toContain(`/${city.slug}/guide/thin`);
    expect(paths).not.toContain(`/${city.slug}/guide/${draft.slug}`);
  });

  it("counts only items that are showing: a listing that's no longer live drops out", async () => {
    const g = await saveGuide(admin, input({ slug: "fading", items: eventItems(MIN_GUIDE_ITEMS) }));
    await setGuideStatus(admin, g.id, "published");
    expect((await getPublicGuide(city.slug, "fading", now)).indexable).toBe(true);
    await repo.listings.update(events[0].id, { status: "ended" });
    try {
      const page = await getPublicGuide(city.slug, "fading", now);
      expect(page.items).toHaveLength(MIN_GUIDE_ITEMS - 1);
      expect(page.items.map((i) => i.n)).toEqual([1, 2, 3, 4]);
      expect(page.indexable).toBe(false);
      expect((await guideIndexablePaths(now)).map((p) => p.path)).not.toContain(`/${city.slug}/guide/fading`);
    } finally {
      await repo.listings.update(events[0].id, { status: "live" });
    }
  });

  it("hides every guide in a city that's switched off", async () => {
    const g = await saveGuide(admin, input({ slug: "hidden-city", items: eventItems(MIN_GUIDE_ITEMS) }));
    await setGuideStatus(admin, g.id, "published");
    await repo.cities.update(city.id, { active: false });
    try {
      expect(await err(getPublicGuide(city.slug, "hidden-city", now))).toMatchObject({ status: 404 });
      expect((await guideIndexablePaths(now)).some((p) => p.path.startsWith(`/${city.slug}/`))).toBe(false);
    } finally {
      await repo.cities.update(city.id, { active: true });
    }
  });
});

describe("demo seed", () => {
  it("adds one published sample guide, labelled as demo, in a launch city", async () => {
    const g = await repo.guides.byId("guide_demo_sample");
    expect(g).toMatchObject({ status: "published", authorName: "Demo editor" });
    expect(g!.title).toMatch(/^Demo guide/);
    expect(g!.items.every((it) => it.kind !== "place")).toBe(true);
    // In a city that's on at launch (setupTestDb switches the hidden demo cities back on).
    expect(reference.cities.find((c) => c.id === g!.cityId)?.active).toBe(true);
    const c = (await repo.cities.byId(g!.cityId))!;
    expect((await getPublicGuide(c.slug, g!.slug, now)).items.length).toBeGreaterThanOrEqual(MIN_GUIDE_ITEMS);
  });
});
