import { beforeAll, describe, expect, it, vi } from "vitest";
import type { User } from "@/contracts";
import { rootDb } from "@/db/client";
import { FESTIVAL_DEMO as D, seedFestivalDemo } from "@/db/seed/festival-demo";
import { parseCsv } from "@/lib/imports/csv";
import { repo } from "@/repositories";
import { makeUser, setupTestDb } from "@/test/db";
import { attendee } from "@/test/fixtures";
import { checkImport, importBookings, importTemplate, type ImportDefaults, type ImportInput } from "./booking-import";
import { cancelBooking, cancelQuote, holdBooking, payBooking } from "./bookings";
import { ServiceError } from "./errors";
import { heldEntry } from "./festival";
import { festivalAudit, festivalExportCsv, festivalStats } from "./festival/stats";
import { cancelByHost, hostBookingDetail } from "./host-ops";
import { loadInventory } from "./inventory";
import { hostBookings, resolveHostContext } from "./host";
import { updateHostSettings } from "./host-settings";
import { flushNotifications } from "./notifications";
import { hostPayouts } from "./payouts";
import { hostReport, hostReportCsv } from "./reports";

// Two weeks before the event (23-26 Dec 2026).
const NOW = new Date("2026-12-10T12:00:00+05:30");
vi.setSystemTime(NOW);
setupTestDb(NOW);
process.env.DEV = "1";

const L = D.listingId;
const owner = async () => (await resolveHostContext((await repo.users.byId(D.ownerUserId)) as User))!;
const BMS: ImportDefaults = { source: "BookMyShow", payment: null };

async function err(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    if (e instanceof ServiceError) return { status: e.status, code: e.code, message: e.message };
    throw e;
  }
  return null;
}

/** A sheet with the template's headings and these rows (cells by heading). */
async function sheet(rows: Record<string, string | number>[]) {
  const head = parseCsv((await importTemplate(await owner(), L, NOW)).csv)[0];
  return [head.join(","), ...rows.map((r) => head.map((h) => String(r[h] ?? "")).join(","))].join("\n");
}

async function run(csv: string, extra: Partial<ImportInput> = {}, defaults = BMS) {
  const ctx = await owner();
  const plan = await checkImport(ctx, L, { csv, defaults }, NOW);
  const input: ImportInput = { csv, fileName: "bms.csv", defaults, importId: `imp_${Math.random().toString(36).slice(2, 10)}`, expect: { ready: plan.summary.ready, amount: plan.summary.amount }, acceptWarnings: false, notify: false, ...extra };
  return { plan, input, result: () => importBookings(ctx, L, input, NOW) };
}

beforeAll(async () => {
  await seedFestivalDemo(rootDb());
});

describe("importing bookings into a multi-day event", () => {
  it("the template has a column for every ticket of every day and each pass, and no rows", async () => {
    const t = await importTemplate(await owner(), L, NOW);
    const rows = parseCsv(t.csv);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual(expect.arrayContaining(["Name", "Mobile", "Email", "Entry · Day 1", "Entry · Day 4", "Movie Night · Day 2", "Go-Karting ride · Day 3", "Season Pass (first 100)", "Season Pass", "Amount paid", "Payment", "Source", "Reference", "Notes"]));
    expect(t.filename).toMatch(/\.csv$/);
  });

  it("checks every row, imports all of them or none, and the guests' tickets work like any booking", async () => {
    const csv = await sheet([
      { Name: "Entry Guest", Mobile: "+91 98200 00001", Email: "entry@example.test", "Entry · Day 1": 2, Reference: "BMS-1" },
      { Name: "Pass Holder", Mobile: "9820000002", "Season Pass (first 100)": 1, "Amount paid": 450, Payment: "UPI", Reference: "BMS-2" },
      // Sold only at the venue on the site, but this one was sold elsewhere: it imports.
      { Name: "Kart Rider", Mobile: "9820000003", "Entry · Day 1": 1, "Go-Karting ride · Day 1": 1, Source: "Box office", Payment: "cash" },
      { Name: "No Entry", Mobile: "9820000004", "Movie Night · Day 2": 1 },
    ]);
    const first = await run(csv);
    expect(first.plan.summary).toMatchObject({ rows: 4, ready: 3, errors: 1, skipped: 0 });
    expect(first.plan.rows[3]).toMatchObject({ line: 5, status: "error", errors: [expect.stringContaining("needs entry for Day 2")] });
    expect(first.plan.rows[0]).toMatchObject({ status: "ready", phone: "9820000001", amount: 200, payment: "online", source: "BookMyShow", lines: [{ label: "Entry · Day 1", qty: 2 }] });
    expect(first.plan.rows[2]).toMatchObject({ status: "ready", source: "Box office", payment: "cash", amount: 300 });
    // With an error left, nothing is imported.
    expect(await err(first.result())).toMatchObject({ status: 400, code: "import_errors" });
    expect((await repo.bookings.listForTargets([L], [])).filter((b) => b.importId)).toHaveLength(0);

    // The organiser fixes the row (adds Day 2 entry) and imports.
    const csv2 = await sheet([
      { Name: "Entry Guest", Mobile: "+91 98200 00001", Email: "entry@example.test", "Entry · Day 1": 2, Reference: "BMS-1" },
      { Name: "Pass Holder", Mobile: "9820000002", "Season Pass (first 100)": 1, "Amount paid": 450, Payment: "UPI", Reference: "BMS-2" },
      { Name: "Kart Rider", Mobile: "9820000003", "Entry · Day 1": 1, "Go-Karting ride · Day 1": 1, Source: "Box office", Payment: "cash" },
      { Name: "No Entry", Mobile: "9820000004", "Entry · Day 2": 1, "Movie Night · Day 2": 1 },
    ]);
    const ok = await run(csv2);
    expect(ok.plan.summary).toMatchObject({ rows: 4, ready: 4, errors: 0, tickets: 7, amount: 1300, newGuests: 4 });
    const res = await ok.result();
    expect(res).toMatchObject({ created: 4, skipped: 0, messaging: 0, repeated: false });
    expect(res.bookings.map((b) => [b.line, b.name, b.phone])).toEqual([
      [2, "Entry Guest", "9820000001"],
      [3, "Pass Holder", "9820000002"],
      [4, "Kart Rider", "9820000003"],
      [5, "No Entry", "9820000004"],
    ]);

    const [entry, pass, kart] = await Promise.all(res.bookings.slice(0, 3).map((b) => repo.bookings.byId(b.id)));
    expect(entry).toMatchObject({ status: "confirmed", source: "host", paymentMethod: "online", paymentRef: null, soldVia: "BookMyShow", externalRef: "BMS-1", importId: ok.input.importId, amountDue: 0 });
    expect(entry!.attendee).toMatchObject({ name: "Entry Guest", phone: "9820000001", email: "entry@example.test" });
    expect(entry!.price).toEqual({ subtotal: 200, discount: 0, convenienceFee: 0, gstOnFee: 0, total: 200 });
    expect(entry!.items.map((i) => [i.label, i.sessionId, i.qty, i.unitPrice])).toEqual([["Entry · Day 1", D.sessionIds[0], 2, 100]]);
    // The guest's account is their mobile number: the booking is theirs when they sign in.
    expect((await repo.users.byPhone("9820000001"))?.id).toBe(entry!.userId);
    expect(await heldEntry(L, entry!.userId)).toMatchObject({ pass: false, entryDays: [D.sessionIds[0]] });
    // Money: UPI and cash are in the ledger as paid at the venue; paid on the other site is not. None of it is in the payout.
    expect(await repo.payments.listByBooking(entry!.id)).toEqual([]);
    expect((await repo.payments.listByBooking(pass!.id))[0]).toMatchObject({ provider: "offline", method: "upi", amount: 450 });
    expect((await repo.payments.listByBooking(kart!.id))[0]).toMatchObject({ provider: "offline", method: "cash", amount: 300 });
    expect(JSON.stringify(await hostPayouts(await owner()))).not.toContain(pass!.id);
    // The pass's credits (a Go-Karting ride, a Movie Night) are granted now, so the stalls see them.
    expect((await repo.festival.entitlements.byBooking(pass!.id)).map((e) => e.itemKey)).toEqual(expect.arrayContaining(["go-karting", "movie-night"]));
    expect((await repo.bookingEvents.listByBooking(pass!.id))[0]).toMatchObject({ kind: "created", actorRole: "host", data: { source: "import", line: 3, soldVia: "BookMyShow", reference: "BMS-2" } });
    // The organiser's view says where it came from.
    const detail = await hostBookingDetail(await owner(), pass!.id, NOW);
    expect(detail.booking).toMatchObject({ imported: true, soldVia: "BookMyShow", source: "host" });
    expect(detail.events[0].summary).toBe("Imported from bms.csv (line 3) · sold on BookMyShow · ref BMS-2");

    // Reports: imports are a line of their own, by where they were sold, and "paid where sold" isn't counted as online.
    const span = { from: "2026-12-20", to: "2026-12-31", target: L };
    const report = await hostReport(await owner(), "custom", span, NOW);
    expect(report.sources.find((x) => x.source === "import")).toEqual({ source: "import", bookings: 4, gross: 1300 });
    expect(report.summary.importedGross).toBe(1300);
    expect(report.soldVia).toEqual([{ via: "BookMyShow", bookings: 3, gross: 1000 }, { via: "Box office", bookings: 1, gross: 300 }]);
    expect(report.methods.find((m) => m.method === "elsewhere")).toEqual({ method: "elsewhere", bookings: 2, gross: 550 });
    const csvOut = (await hostReportCsv(await owner(), "custom", span, NOW)).split("\n");
    expect(csvOut[0]).toContain('"Source","Sold via","Reference","Payment"');
    expect(csvOut.find((l) => l.includes(entry!.code))).toContain('"import","BookMyShow","BMS-1","elsewhere"');
    // The bookings list: an Imported filter, and imports aren't "recorded at the venue".
    const listed = async (source: "import" | "host") => (await hostBookings(await owner(), { when: "upcoming", target: L, source })).items;
    expect((await listed("import")).map((b) => b.id).sort()).toEqual(res.bookings.map((b) => b.id).sort());
    expect((await listed("host")).some((b) => b.imported)).toBe(false);

    // The same import sent again (a double click, a retry) does nothing new.
    const again = await importBookings(await owner(), L, ok.input, NOW);
    expect(again).toMatchObject({ created: 4, repeated: true });
    expect(again.bookings.map((b) => b.line)).toEqual([2, 3, 4, 5]);
    // The same file uploaded later: every row is recognised and skipped.
    const later = await run(csv2);
    expect(later.plan.summary).toMatchObject({ ready: 0, skipped: 4 });
    expect(later.plan.rows[0].skipped).toMatchObject({ code: entry!.code, why: expect.stringContaining("BMS-1") });
    expect(later.plan.rows[2].skipped?.why).toContain("imported before");
    expect(await err(later.result())).toMatchObject({ status: 400, message: "Every row in this file has already been imported." });
    expect((await repo.bookings.listForTargets([L], [])).filter((b) => b.importId)).toHaveLength(4);
  });

  it("stock counts the rows above; warnings must be accepted; a changed file is refused", async () => {
    const tier1 = await sheet([
      { Name: "Group A", Mobile: "9820000011", "Season Pass (first 100)": 60 },
      { Name: "Group B", Mobile: "9820000012", "Season Pass (first 100)": 60 },
    ]);
    const stock = await run(tier1);
    // 1 sold in the test above: 99 left, so the second row can't have 60.
    expect(stock.plan.rows[1].errors).toEqual(["Only 39 × Season Pass (first 100) left (counting the rows above)"]);

    // Someone who already booked on the site.
    const u = await makeUser({ phone: "9820000021" });
    const held = await holdBooking(u.id, { kind: "listing", targetId: L, tickets: [{ ticketTypeId: D.tickets.entry[1], qty: 1 }], attendee: { ...attendee("Online Guest"), phone: "9820000021" } }, NOW);
    await payBooking(u.id, held.id, { method: "upi", outcome: "success" }, NOW);
    // Their add-on needs no entry in the sheet: they hold Day 2 entry.
    const csv = await sheet([{ Name: "Online Guest", Mobile: "9820000021", "Movie Night · Day 2": 1, "Amount paid": "₹250" }]);
    const warn = await run(csv);
    expect(warn.plan.rows[0]).toMatchObject({ status: "ready", errors: [], warnings: [expect.stringContaining(`already has booking ${held.code}`)] });
    expect(await err(warn.result())).toMatchObject({ status: 400, message: expect.stringContaining("warnings") });
    // The numbers changed since the check: refused.
    expect(await err(importBookings(await owner(), L, { ...warn.input, acceptWarnings: true, expect: { ready: 1, amount: 999 } }, NOW))).toMatchObject({ status: 409, code: "import_changed" });
    expect(await importBookings(await owner(), L, { ...warn.input, acceptWarnings: true }, NOW)).toMatchObject({ created: 1 });
  });

  it("messages go to the guests only when ticked, never to the team", async () => {
    const quiet = await run(await sheet([{ Name: "Quiet", Mobile: "9820000031", "Entry · Day 3": 1 }]));
    const q = await quiet.result();
    await flushNotifications();
    expect(await repo.notifications.listByBooking(q.bookings[0].id)).toEqual([]);

    const loud = await run(await sheet([{ Name: "Told", Mobile: "9820000032", Email: "told@example.test", "Entry · Day 3": 1 }]), { notify: true });
    expect(loud.plan.messages).toMatchObject({ allowed: true, guests: 1, emails: 1 });
    const r = await loud.result();
    expect(r.messaging).toBe(1);
    await flushNotifications();
    const log = await repo.notifications.listByBooking(r.bookings[0].id);
    expect(log.filter((n) => n.audience === "guest").map((n) => n.recipient).sort()).toEqual(["9820000032", "told@example.test"]);
    expect(log.filter((n) => n.audience === "host")).toEqual([]);

    // Switched off in settings: the check says so and nothing is sent even when ticked.
    const ctx = await owner();
    await updateHostSettings(ctx, { guestMessages: { enabled: true, forHostBookings: false } });
    const off = await run(await sheet([{ Name: "Off", Mobile: "9820000033", "Entry · Day 3": 1 }]), { notify: true });
    expect(off.plan.messages).toMatchObject({ allowed: false, reason: expect.stringContaining("switched off") });
    const o = await off.result();
    expect(o.messaging).toBe(0);
    await flushNotifications();
    expect(await repo.notifications.listByBooking(o.bookings[0].id)).toEqual([]);
    await updateHostSettings(ctx, { guestMessages: { enabled: true, forHostBookings: true } });
  });
  it("the guest can't cancel an imported booking; the organiser can, and nothing is refunded", async () => {
    const entryLeft = async () => (await loadInventory([(await repo.listings.byId(L))!], NOW)).get(L)!.tickets.find((t) => t.id === D.tickets.entry[3])!.remaining;
    const before = await entryLeft();
    const r = await (await run(await sheet([
      { Name: "Sold Elsewhere", Mobile: "9820000041", "Entry · Day 4": 1, Reference: "BMS-41" },
      { Name: "Paid By UPI", Mobile: "9820000042", "Entry · Day 4": 1, "Go-Karting ride · Day 4": 1, Payment: "UPI", Source: "Box office" },
    ]))).result();
    const [elsewhere, upi] = await Promise.all(r.bookings.map((b) => repo.bookings.byId(b.id)));
    expect(await entryLeft()).toBe(before - 2);

    // The guest is sent to the organiser, and nothing changes.
    expect(await cancelQuote(elsewhere!, NOW)).toMatchObject({ allowed: false, refundAmount: 0, reason: "The organiser added this booking (sold via BookMyShow). To cancel it or ask for a refund, contact them." });
    expect(await err(cancelBooking(elsewhere!.userId!, elsewhere!.id, NOW))).toMatchObject({ status: 409, code: "cancel_not_allowed" });
    expect((await repo.bookings.byId(elsewhere!.id))?.status).toBe("confirmed");

    // The organiser cancels both: no refund (the money never came through tonite), credits go, the stock comes back.
    for (const b of [elsewhere!, upi!]) expect((await cancelByHost(await owner(), b.id, { notify: false }, NOW)).refundAmount).toBe(0);
    expect((await repo.bookings.byId(upi!.id))?.status).toBe("cancelled");
    expect((await repo.payments.listByBooking(upi!.id)).map((p) => p.status)).toEqual(["success"]);
    expect(await repo.payments.listByBooking(elsewhere!.id)).toEqual([]);
    expect(await repo.festival.entitlements.byBooking(upi!.id)).toEqual([]);
    expect(await heldEntry(L, upi!.userId!)).toEqual({ pass: false, entryDays: [] });
    expect(await entryLeft()).toBe(before);
    expect((await hostReport(await owner(), "custom", { from: "2026-12-20", to: "2026-12-31", target: L }, NOW)).summary.refunds).toBe(0);
  });

  it("Live stats keep imports apart: their own column, never counter sales or anyone's handover", async () => {
    const before = await festivalStats(L, {}, NOW);
    const r = await (await run(await sheet([
      { Name: "Stats Elsewhere", Mobile: "9820000051", "Entry · Day 3": 2 },
      { Name: "Stats By Upi", Mobile: "9820000052", "Entry · Day 3": 1, Payment: "UPI", Source: "Box office" },
    ]))).result();
    const made = await Promise.all(r.bookings.map(async (b) => (await repo.bookings.byId(b.id))!));
    const value = (b: (typeof made)[number]) => b.price.subtotal - b.price.discount;
    const after = await festivalStats(L, {}, NOW);
    expect(after.sales.imported).toBeCloseTo(before.sales.imported + value(made[0]) + value(made[1]), 2);
    expect(after.sales).toMatchObject({ online: before.sales.online, counter: before.sales.counter, orders: before.sales.orders + 2 });
    const method = (s: typeof after, m: string) => s.sales.byMethod.find((x) => x.method === m)?.amount ?? 0;
    expect(method(after, "elsewhere") - method(before, "elsewhere")).toBeCloseTo(value(made[0]), 2);
    expect(method(after, "upi") - method(before, "upi")).toBeCloseTo(value(made[1]), 2);
    // Nobody at the event took this money: the person who imported the sheet has nothing to hand over for it.
    expect(after.operators).toEqual(before.operators);
    const sales = await festivalAudit(L, { kind: "sale" });
    expect(sales.filter((row) => made.some((b) => b.id === row.id))).toEqual([]);
    const csv = await festivalExportCsv(L, "sales", { money: true }, NOW);
    const lineOf = (code: string) => csv.split("\n").find((l) => l.includes(code))!;
    expect(lineOf(made[0].code)).toContain('"Imported (BookMyShow)","Paid where sold"');
    expect(lineOf(made[1].code)).toContain('"Imported (Box office)","UPI"');
  });
});
