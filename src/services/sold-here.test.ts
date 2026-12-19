import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { rootDb } from "@/db/client";
import { repo } from "@/repositories";
import { setupTestDb } from "@/test/db";
import { syncEvents } from "./events-sync";
import { importedCopiesFor, markSoldHere, soldHereRedirect, unmarkSoldHere } from "./sold-here";

/**
 * An event imported from another platform that the organiser now sells on tonite (DecFY: on District, ticketed here).
 * Once an admin links the imported copy to the organiser's listing, buyers must never be sent to the other platform:
 * the copy is out of discovery, its address redirects, and the sync doesn't bring the event back from any platform.
 */
setupTestDb();
const dir = mkdtempSync(join(tmpdir(), "tonite-soldhere-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const DAY = 86_400_000;
const ymd = (d: Date) => new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10);
const from = ymd(new Date());
const to = ymd(new Date(Date.now() + 30 * DAY));
const start = `${ymd(new Date(Date.now() + 10 * DAY))}T19:00:00+05:30`;
const HALL = { lat: 21.1391, lng: 79.0622 };
const BMS = {
  url: "https://in.bookmyshow.com/events/decfy/ET1",
  events: [{ name: "DecFY Winter Fest", start, end: start.replace("T19", "T23"), loc: { name: "Deshpande Hall", addr: "Civil Lines, Nagpur", ...HALL }, offers: [["Entry", 799, "InStock"]], org: "Test Org" }],
};
const SMS = {
  url: "https://sortmyscene.com/event/decfy-winter-fest",
  priceFrom: 699,
  ld: { name: "DecFY Winter Fest | Nagpur", startDate: start, location: { name: "Deshpande Hall, Nagpur", address: "Civil Lines", geo: { latitude: HALL.lat + 0.0002, longitude: HALL.lng } } },
};
const write = (name: "bookmyshow" | "sortmyscene", events: unknown[]) => writeFileSync(join(dir, `${name}.json`), JSON.stringify({ source: name, events }));
const sync = (only: ("bookmyshow" | "sortmyscene")[]) => syncEvents(rootDb(), { from, to, dry: false, prune: true, only, dir });
const imported = () => rootDb().selectFrom("listings").select(["id", "title", "status"]).where("id", "like", "l_imp1_%").execute();

/** A live Nagpur listing that takes bookings here, moved to the imported event's date so it's offered as a match. */
async function ourListing() {
  const tpls = new Map((await repo.templates.list()).map((t) => [t.id, t]));
  const l = (await repo.listings.listLive("c_nagpur")).find((x) => !x.id.startsWith("l_imp1_") && tpls.get(x.templateId)?.bookingMode !== "none" && x.visibility === "public")!;
  const [s] = await repo.listings.sessions([l.id]);
  await rootDb().updateTable("listingSessions").set({ startsAt: start, endsAt: start.replace("T19", "T23") }).where("id", "=", s.id).execute();
  return l;
}

describe("an imported event sold on tonite", () => {
  it("hides the imported copy, redirects it, and keeps the sync from bringing it back", async () => {
    write("bookmyshow", [BMS]);
    await sync(["bookmyshow"]);
    const copy = (await imported()).find((l) => l.title.startsWith("DecFY"))!;
    expect(copy.status).toBe("live");

    const ours = await ourListing();
    const admin = (await repo.users.byId("u_admin"))!;
    expect((await importedCopiesFor(ours.id))!.map((c) => c.id)).toContain(copy.id);

    await expect(markSoldHere(admin, ours.id, copy.id)).rejects.toMatchObject({ status: 400 });
    await markSoldHere(admin, copy.id, ours.id);
    expect((await repo.listings.byId(copy.id))!.status).toBe("draft");
    expect(await soldHereRedirect(copy.id)).toBe(`/nagpur/e/${ours.slug}`);
    expect((await importedCopiesFor(ours.id))![0]).toMatchObject({ id: copy.id, linked: true });

    // The same platform again, and another platform's copy of the same event: neither comes back, nothing is pruned.
    write("sortmyscene", [SMS]);
    const report = await sync(["bookmyshow", "sortmyscene"]);
    expect(report.added).toEqual([]);
    expect(report.notes.join(" ")).toContain("sold on tonite");
    const after = await imported();
    expect(after.filter((l) => l.title.startsWith("DecFY"))).toEqual([{ id: copy.id, title: copy.title, status: "draft" }]);

    await unmarkSoldHere(copy.id);
    expect((await repo.listings.byId(copy.id))!.status).toBe("live");
    expect(await soldHereRedirect(copy.id)).toBeNull();
  });
});
