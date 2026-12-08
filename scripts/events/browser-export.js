// Export Nagpur events from BookMyShow or SortMyScene for `npm run events:sync`.
//
// Both sites sit behind Cloudflare, which blocks plain HTTP and automated browsers, so this runs in an
// ordinary browser tab, once per site:
//   1. Open https://in.bookmyshow.com/explore/events-nagpur (or https://sortmyscene.com/nagpur/events).
//   2. DevTools → Console, paste this whole file, press Enter. BookMyShow takes 1–3 minutes, SortMyScene less.
//   3. It downloads bookmyshow.json (or sortmyscene.json). Move it to data/events/ in this repo.
// Set `window.__crawlNoDownload = true` first to keep the result in `window.__crawlResult` instead of downloading.
//
// The output stays close to what the sites publish (schema.org JSON-LD plus a few page fields). sync.ts turns it
// into listings, so the export never needs to change when the import rules do.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const ldOf = (doc) => {
    const out = [];
    for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const j = JSON.parse(s.textContent);
        out.push(...(Array.isArray(j) ? j : [j]));
      } catch {}
    }
    return out;
  };
  const page = async (path) => {
    const r = await fetch(path);
    return r.status === 200 ? r.text() : null;
  };
  const parse = (html) => new DOMParser().parseFromString(html, "text/html");

  async function bookmyshow() {
    // Explore pages: event links, and the portrait posters (event pages only carry the landscape banner).
    const EXPLORE = [
      "events-nagpur", "plays-nagpur", "comedy-shows-nagpur", "music-shows-nagpur", "kids-nagpur", "performances-nagpur",
      "events-today-nagpur", "events-tomorrow-nagpur", "events-this-weekend-nagpur", "open-mic-nagpur", "marathi-plays-nagpur",
      "hindi-plays-nagpur", "business-meetups-nagpur", "workshops-nagpur", "activities-nagpur", "award-shows-nagpur",
      "new-year-parties-nagpur", "storytelling-nagpur", "poetry-storytelling-meetups-nagpur", "conferences-nagpur",
      "films-screening-nagpur", "festivals-nagpur", "exhibitions-nagpur", "sports-nagpur",
    ];
    const links = new Set();
    const portraits = {};
    for (const u of EXPLORE) {
      const t = await page("/explore/" + u).catch(() => null);
      if (t) {
        for (const m of t.matchAll(/\/(events|plays|activities|sports)\/([a-z0-9-]+)\/(ET\d{8}|et[a-z0-9]{8})/g)) links.add(`${m[1]}/${m[2]}/${m[3]}`);
        for (const m of t.matchAll(/((?:et\d{8}|et[a-z0-9]{8}))-[a-z0-9]+-portrait\.(?:jpg|png|webp)/gi))
          portraits[m[1].toLowerCase()] = "https://assets-in.bmscdn.com/discovery-catalog/events/" + m[0];
      }
      await wait(250);
    }
    console.log(`${links.size} event links, ${Object.keys(portraits).length} portraits`);
    const events = [];
    for (const k of links) {
      await wait(250); // bursts get rate-limited
      const t = await page("/" + k).catch(() => null);
      if (!t) continue;
      const evs = ldOf(parse(t)).filter((x) => x && x.location && x.startDate);
      if (!evs.some((e) => /nagpur/i.test(JSON.stringify(e.location)))) continue;
      const st = t.match(/"category":"([^"]*)","genre":"([^"]*)","tags":"([^"]*)","type":"([^"]*)","language":"([^"]*)"/);
      const code = k.split("/")[2].toLowerCase();
      events.push({
        url: "https://in.bookmyshow.com/" + k,
        portrait: portraits[code] ?? null,
        meta: st ? { category: st[1], genre: st[2], tags: st[3], type: st[4], language: st[5] } : null,
        events: evs.map((e) => ({
          name: e.name, start: e.startDate, end: e.endDate, lang: e.inLanguage, age: e.typicalAgeRange, img: e.image,
          status: String(e.eventStatus ?? "").split("/").pop(),
          loc: { name: e.location?.name, addr: e.location?.address?.streetAddress ?? e.location?.address, lat: e.location?.geo?.latitude, lng: e.location?.geo?.longitude },
          org: e.organizer?.name ?? null,
          performer: (Array.isArray(e.performer) ? e.performer : e.performer ? [e.performer] : []).map((p) => p.name),
          offers: (e.offers?.offers ?? (e.offers ? [e.offers] : [])).map((f) => [f.name ?? "Entry", +f.price, String(f.availability ?? "").split("/").pop()]),
        })),
      });
    }
    return { source: "bookmyshow", file: "bookmyshow.json", events };
  }

  async function sortmyscene() {
    const t = await page("/nagpur/events");
    if (!t) throw new Error("Could not load /nagpur/events");
    const links = new Set([...t.matchAll(/\/event\/([a-z0-9-]+)/g)].map((m) => m[1]));
    console.log(`${links.size} event links`);
    const events = [];
    for (const slug of links) {
      await wait(250);
      const h = await page("/event/" + slug).catch(() => null);
      if (!h) continue;
      const doc = parse(h);
      const ev = ldOf(doc).find((x) => x && /Event$/.test(String(x["@type"])) && x.startDate);
      if (!ev || !/nagpur/i.test(JSON.stringify(ev.location ?? ""))) continue;
      // JSON-LD carries no prices; the page shows "Tickets from ₹X", "Free tickets" or "Sold out".
      const text = doc.body?.textContent?.replace(/\s+/g, " ") ?? "";
      const from = text.match(/Tickets? from\s*₹\s*([\d,]+)/i);
      events.push({
        url: "https://sortmyscene.com/event/" + slug,
        ld: ev,
        priceFrom: from ? Number(from[1].replace(/,/g, "")) : /free (tickets?|entry)/i.test(text) ? 0 : null,
        soldOut: /sold out/i.test(text),
      });
    }
    return { source: "sortmyscene", file: "sortmyscene.json", events };
  }

  const host = location.hostname;
  const run = host.endsWith("bookmyshow.com") ? bookmyshow : host.endsWith("sortmyscene.com") ? sortmyscene : null;
  if (!run) throw new Error("Run this on an in.bookmyshow.com or sortmyscene.com tab");
  const { file, ...data } = await run();
  const out = { ...data, crawledAt: new Date().toISOString() };
  console.log(`${out.events.length} Nagpur events from ${out.source}`);
  if (window.__crawlNoDownload) {
    window.__crawlResult = out;
    return;
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 1) + "\n"], { type: "application/json" }));
  a.download = file;
  a.click();
})();
