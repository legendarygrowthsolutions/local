import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { getRewrittenUrl, isRewrite, unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { setupTestDb } from "@/test/db";
import { repo } from "@/repositories";
import { allCards } from "@/services/discover";
import { proxy, config } from "@/proxy";
import { GET as markdownGET } from "@/app/api/markdown/[[...path]]/route";
import { GET as llmsGET } from "@/app/llms.txt/route";
import { GET as eventsGET, OPTIONS as eventsOPTIONS } from "@/app/api/public/events/route";
import { GET as icsGET } from "@/app/api/public/events.ics/route";
import robots from "@/app/robots";
import { acceptsPage, isAiAgent, MARKDOWN_ROUTES, markdownHref, matchMarkdownRoute, pagePath, prefersMarkdown } from "./routes";
import { MARKDOWN_RENDERERS } from "./renderers";
import { buildLlmsTxt } from "./llms";

const BASE = "http://localhost:3000";

describe("content negotiation (pure)", () => {
  it.each([
    ["text/markdown", true],
    ["text/markdown, text/html;q=0.9", true],
    ["text/html;q=0.5, text/markdown", true],
    ["text/markdown, text/html, */*", true],
    ["text/html, text/markdown", false],
    ["text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8", false],
    ["*/*", false],
    ["text/*", false],
    ["text/markdown;q=0", false],
    ["", false],
  ])("Accept %j → markdown %s", (accept, want) => {
    expect(prefersMarkdown(accept)).toBe(want);
  });

  it.each([
    ["Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)", true],
    ["Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)", true],
    ["Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)", true],
    ["Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot", true],
    ["Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", false],
    ["Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)", false],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", false],
    ["", false],
  ])("User-Agent %j → AI agent %s", (ua, want) => {
    expect(isAiAgent(ua)).toBe(want);
  });

  it.each([
    [null, true],
    ["", true],
    ["*/*", true],
    ["text/*", true],
    ["text/markdown", true],
    ["text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8", true],
    ["application/json", false],
    ["image/png, application/pdf", false],
    ["text/html;q=0, application/json", false],
  ])("Accept %j → acceptable %s", (accept, want) => {
    expect(acceptsPage(accept)).toBe(want);
  });

  it("strips .md and trailing slashes", () => {
    expect(pagePath("/nagpur/e/foo.md")).toEqual({ path: "/nagpur/e/foo", suffix: true });
    expect(pagePath("/index.md")).toEqual({ path: "/", suffix: true });
    expect(pagePath("/nagpur/")).toEqual({ path: "/nagpur", suffix: false });
    expect(markdownHref("/")).toBe("/index.md");
    expect(markdownHref("/b/x")).toBe("/b/x.md");
  });

  it.each([
    ["/", "root"],
    ["/for-hosts", "for-hosts"],
    ["/for-hosts/features", "for-hosts-features"],
    ["/b/some-host", "brand"],
    ["/b/some-host/nagpur", "brand-city"],
    ["/nagpur/p/some-place", "place"],
    ["/nagpur/places", "places"],
    ["/nagpur/places/cafes", "place-type"],
    ["/nagpur", "city"],
    ["/nagpur/new-year", "new-year"],
    ["/nagpur/events", "category"],
    ["/nagpur/events/comedy", "subcategory"],
    ["/nagpur/e/some-event", "event"],
    ["/nagpur/v/some-venue", "venue"],
  ])("%s → %s", (path, id) => {
    expect(matchMarkdownRoute(path)?.id).toBe(id);
  });

  it.each(["/admin", "/login", "/me", "/host", "/legal/terms", "/nagpur/search", "/api/cities", "/media/x", "/icon", "/a/b/c/d", "/nagpur/e/bad slug", "/h/some-host", "/b/x/admin"])(
    "%s falls through to HTML",
    (path) => {
      expect(matchMarkdownRoute(path)).toBeNull();
    },
  );

  it("every route has a renderer", () => {
    for (const r of MARKDOWN_ROUTES) expect(typeof MARKDOWN_RENDERERS[r.id]).toBe("function");
  });
});

describe("proxy", () => {
  it.each([
    ["/nagpur", true],
    ["/", true],
    ["/nagpur/e/foo.md", true],
    ["/b/foo", true],
    ["/api/public/events", false],
    ["/api/markdown/nagpur", false],
    ["/_next/static/chunk.js", false],
    // Signed-in areas run through the proxy too: it re-issues the sign-in cookie there (no markdown twin).
    ["/admin/hosts", true],
    ["/host", true],
    ["/me", true],
    ["/book/e/l1", true],
    ["/login", true],
    ["/media/abc", false],
    ["/robots.txt", false],
    ["/llms.txt", false],
    ["/logo.png", false],
  ])("matcher %s → %s", (url, want) => {
    expect(unstable_doesMiddlewareMatch({ config, url })).toBe(want);
  });

  const run = (path: string, accept?: string, ua?: string) =>
    proxy(new NextRequest(BASE + path, { headers: { ...(accept ? { accept } : {}), ...(ua ? { "user-agent": ua } : {}) } }));
  const GPTBOT = "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)";

  it("rewrites markdown requests to the handler (Accept, ?format=md, .md)", () => {
    for (const r of [run("/nagpur/e/foo", "text/markdown"), run("/nagpur/e/foo?format=md"), run("/nagpur/e/foo.md")]) {
      expect(isRewrite(r)).toBe(true);
      expect(new URL(getRewrittenUrl(r)!).pathname).toBe("/api/markdown/nagpur/e/foo");
      expect(new URL(getRewrittenUrl(r)!).searchParams.has("format")).toBe(false);
    }
    expect(new URL(getRewrittenUrl(run("/", "text/markdown"))!).pathname).toBe("/api/markdown");
  });

  it("lets browsers through with Vary and a Link to the twin", () => {
    const r = run("/nagpur/events", "text/html,application/xhtml+xml,*/*;q=0.8");
    expect(isRewrite(r)).toBe(false);
    expect(r.headers.get("vary")).toBe("Accept, User-Agent");
    expect(r.headers.get("link")).toMatch(/<[^>]+\/nagpur\/events\.md>; rel="alternate"; type="text\/markdown"/);
  });

  it("re-issues the sign-in cookie on a visit, and sets none for a signed-out visitor", () => {
    const visit = (path: string, cookie?: string) => proxy(new NextRequest(BASE + path, { headers: cookie ? { cookie } : {} }));
    for (const path of ["/nagpur/events", "/me", "/book/e/l1"]) {
      const set = visit(path, "tonite_session=tok123").headers.get("set-cookie") ?? "";
      expect(set).toMatch(/^tonite_session=tok123;/);
      expect(set).toMatch(/Max-Age=7776000/);
      expect(set).toMatch(/HttpOnly/i);
    }
    expect(visit("/nagpur/events").headers.get("set-cookie")).toBeNull();
  });

  it("sends AI crawlers the markdown twin, unless they ask for ?format=html", () => {
    const r = run("/nagpur/events", "*/*", GPTBOT);
    expect(isRewrite(r)).toBe(true);
    expect(new URL(getRewrittenUrl(r)!).pathname).toBe("/api/markdown/nagpur/events");
    expect(isRewrite(run("/nagpur/events?format=html", "*/*", GPTBOT))).toBe(false);
    expect(isRewrite(run("/nagpur/events", "*/*", "Mozilla/5.0 (compatible; Googlebot/2.1)"))).toBe(false);
  });

  it("answers 406 when neither HTML nor markdown is acceptable", async () => {
    const r = run("/nagpur/events", "application/json");
    expect(r.status).toBe(406);
    expect(r.headers.get("vary")).toBe("Accept, User-Agent");
    // RSC navigations and paths without a twin are never refused.
    expect(proxy(new NextRequest(BASE + "/nagpur/events", { headers: { accept: "application/json", rsc: "1" } })).status).not.toBe(406);
    expect(run("/me", "application/json").status).not.toBe(406);
  });

  it("leaves unknown paths alone", () => {
    const r = run("/nagpur/search", "text/markdown");
    expect(isRewrite(r)).toBe(false);
    expect(r.headers.get("link")).toBeNull();
  });
});

describe("handlers", () => {
  setupTestDb();

  const md = async (path: string, query = "") => {
    const segs = path.split("/").filter(Boolean);
    const res = await markdownGET(new NextRequest(`${BASE}/api/markdown${path === "/" ? "" : path}${query}`), { params: Promise.resolve({ path: segs.length ? segs : undefined }) });
    return { res, text: await res.text() };
  };

  async function nagpurSamples() {
    const city = (await repo.cities.bySlug("nagpur"))!;
    const { entries } = await allCards(city);
    const ev = entries.find((e) => e.card.kind === "event")!.card;
    const venue = entries.find((e) => e.card.kind === "venue")!.card;
    return { ev, venue };
  }

  it("city page", async () => {
    const { res, text } = await md("/nagpur");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    expect(res.headers.get("vary")).toBe("Accept, User-Agent");
    expect(res.headers.get("x-robots-tag")).toBe("noindex");
    expect(res.headers.get("x-aeo-version")).toBe("1.0");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(Number(res.headers.get("x-markdown-tokens"))).toBeGreaterThan(0);
    expect(res.headers.get("link")).toMatch(/\/nagpur>; rel="canonical"/);
    expect(text).toMatch(/^# Things to do in Nagpur\n/);
    expect(text).toMatch(/## Categories/);
    expect(text).toMatch(/\]\(https?:\/\/[^)]+\/nagpur\/e\/[a-z0-9-]+\)/); // absolute item links
    expect(text).not.toMatch(/<script|<div/);
  });

  it("category and subcategory pages", async () => {
    const cat = await md("/nagpur/events");
    expect(cat.res.status).toBe(200);
    expect(cat.text).toMatch(/^# Events in Nagpur/);
    expect(cat.text).toMatch(/## Listings\n\n- \[/);
    expect(cat.text).toMatch(/Showing 1–\d+ of \d+\./);
    const sports = await md("/nagpur/sports");
    expect(sports.text).toMatch(/^# Sports courts & turfs in Nagpur/);
    expect((await md("/nagpur/not-a-category")).res.status).toBe(404);
  });

  it("event page has key facts and a booking link", async () => {
    const { ev } = await nagpurSamples();
    const { res, text } = await md(ev.href);
    expect(res.status).toBe(200);
    expect(text.split("\n")[0]).toMatch(/^# /);
    for (const k of ["When", "Starts", "Venue", "Address", "Area", "Price", "Host"]) expect(text).toContain(`- **${k}:**`);
    expect(text).toMatch(/\*\*(Book: https?:\/\/\S+\/book\/e\/\S+|Sold out|No booking needed)/);
    expect(text).toMatch(/\/b\/[a-z0-9-]+\)/);
  });

  it("a ticket sold only at the venue shows what staff charge there", async () => {
    const { ev } = await nagpurSamples();
    const [t] = await repo.listings.ticketTypes([ev.id]);
    await repo.listings.updateTicketType(t.id, { channel: "counter", counterPrice: 777 });
    const { text } = await md(ev.href);
    expect(text).toContain(`: ₹777 (at the venue only)`);
  });

  it("venue page", async () => {
    const { venue } = await nagpurSamples();
    const { res, text } = await md(venue.href);
    expect(res.status).toBe(200);
    expect(text).toContain("- **Hours:**");
    // Courts are booked on KheloMore for now (lib/sports-booking), so the link leaves the site.
    expect(text).toMatch(/\*\*Book a slot on KheloMore: https:\/\/www\.khelomore\.com\/sports-venues\//);
    expect(text).not.toContain("/book/v/");
    expect(text).toMatch(/## Sports\n\n- \[/);
  });

  it("brand page, root, for-hosts", async () => {
    const host = (await repo.hosts.list()).find((h) => h.status === "approved")!;
    const h = await md(`/b/${host.slug}`);
    expect(h.res.status).toBe(200);
    expect(h.text.startsWith(`# ${host.brandName.replace(/([\\`*_[\]<>])/g, "\\$1")}`)).toBe(true);
    expect((await md("/")).text).toMatch(/## Cities\n\n(- .+\n)*- \[Nagpur\]\(/);
    expect((await md("/for-hosts")).text).toMatch(/^# Host with us/);
    expect((await md("/for-hosts/features")).text).toMatch(/^# Event ticketing & court booking features for hosts\n[\s\S]*## Sports court and turf booking\n\n.+\n\n- \*\*Courts by the slot:\*\*/);
  });

  it("missing pages are markdown 404s", async () => {
    for (const p of ["/nagpur/e/no-such-event", "/atlantis", "/b/nobody-here", "/h/some-host", "/nagpur/p/no-such-place", "/nagpur/places/nope"]) {
      const { res, text } = await md(p);
      expect(res.status).toBe(404);
      expect(res.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
      expect(res.headers.get("x-robots-tag")).toBe("noindex");
      expect(res.headers.get("x-markdown-tokens")).toMatch(/^\d+$/);
      expect(text).toMatch(/^# Not found/);
    }
  });

  it("llms.txt lists indexable city pages, feeds and the markdown note", async () => {
    const res = await llmsGET();
    const text = await res.text();
    expect(res.headers.get("content-type")).toMatch(/^text\/plain/);
    expect(res.headers.get("cache-control")).toMatch(/max-age=3600/);
    expect(text).toMatch(/^# tonite\n\n> /);
    expect(text).toMatch(/## Nagpur\n\n- \[Things to do in Nagpur\]\(https?:\/\/[^)]+\/nagpur\)/);
    expect(text).toContain("Accept: text/markdown");
    expect(text).toContain("/api/public/events");
    // Only pages that clear MIN_INDEXABLE (each listed page reports ≥5 listings).
    for (const m of text.matchAll(/: (\d+) listings/g)) expect(Number(m[1])).toBeGreaterThanOrEqual(5);
    expect(await buildLlmsTxt(new Date(), { fresh: true })).toBe(text);
  });

  it("events feed: JSON shape, CORS, pagination", async () => {
    const res = await eventsGET(new NextRequest(`${BASE}/api/public/events?city=nagpur&limit=3`));
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    const body = await res.json();
    expect(body).toMatchObject({ page: 1, limit: 3, timezone: "Asia/Kolkata", currency: "INR" });
    expect(body.items.length).toBeGreaterThan(0);
    expect(body.items.length).toBeLessThanOrEqual(3);
    const it0 = body.items[0];
    expect(it0).toMatchObject({
      title: expect.any(String),
      url: expect.stringMatching(/^https?:\/\/.+\/nagpur\/e\//),
      start: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+05:30$/),
      end: expect.any(String),
      venue: { name: expect.any(String), address: expect.any(String) },
      area: { name: expect.any(String) },
      category: { slug: expect.any(String) },
      price: { currency: "INR" },
      host: { name: expect.any(String), url: expect.stringMatching(/\/b\//) },
      city: { slug: "nagpur" },
    });
    expect(body.items.map((i: { start: string }) => i.start)).toEqual([...body.items.map((i: { start: string }) => i.start)].sort());
    if (body.hasMore) {
      expect(body.next).toMatch(/page=2/);
      const p2 = await (await eventsGET(new NextRequest(`${BASE}/api/public/events?city=nagpur&limit=3&page=2`))).json();
      expect(p2.items[0].id).not.toBe(it0.id);
    }
  });

  it("events feed: filters and validation", async () => {
    const cat = await (await eventsGET(new NextRequest(`${BASE}/api/public/events?city=nagpur&category=events&limit=100`))).json();
    expect(cat.items.every((i: { category: { slug: string } }) => i.category.slug === "events")).toBe(true);
    const bad = await eventsGET(new NextRequest(`${BASE}/api/public/events?from=2026-13-01`));
    expect(bad.status).toBe(400);
    expect(bad.headers.get("access-control-allow-origin")).toBe("*");
    expect((await eventsGET(new NextRequest(`${BASE}/api/public/events?from=2026-01-01&to=2026-12-31`))).status).toBe(400);
    expect((await eventsGET(new NextRequest(`${BASE}/api/public/events?city=atlantis`))).status).toBe(404);
    const pre = eventsOPTIONS();
    expect(pre.status).toBe(204);
    expect(pre.headers.get("access-control-allow-methods")).toContain("GET");
  });

  it("iCal feed", async () => {
    const res = await icsGET(new NextRequest(`${BASE}/api/public/events.ics?city=nagpur`));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
    const text = await res.text();
    expect(text.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(text.trimEnd().endsWith("END:VCALENDAR")).toBe(true);
    expect(text).toMatch(/BEGIN:VEVENT\r\nUID:[^\r]+\r\nDTSTAMP:\d{8}T\d{6}Z\r\nDTSTART:\d{8}T\d{6}Z/);
    for (const line of text.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });
});

describe("robots.txt", () => {
  it("allows /api/public/ and AI crawlers, disallows the rest of /api/", () => {
    const r = robots();
    const rule = Array.isArray(r.rules) ? r.rules[0] : r.rules;
    expect(rule.userAgent).toBe("*");
    expect(rule.allow).toContain("/api/public/");
    expect(rule.disallow).toContain("/api/");
    expect(rule.other?.["Content-Signal"]).toMatch(/search=yes/);
  });
});
