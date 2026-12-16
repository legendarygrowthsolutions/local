import { describe, expect, it } from "vitest";
import { decodeCsv, parseCsv, toCsv } from "./csv";
import { readAmount, readBookingSheet, readMobile, readPayment, readSession, templateColumns, templateCsv, ticketColumns, type SheetCatalog } from "./booking-sheet";

const festival: SheetCatalog = {
  multiDay: true,
  needsDate: false,
  sessions: [
    { id: "s1", label: "Day 1", startsAt: "2026-12-23T16:00:00+05:30", endsAt: "2026-12-23T23:00:00+05:30", ymd: "2026-12-23", hm: "16:00" },
    { id: "s2", label: "Day 2", startsAt: "2026-12-24T16:00:00+05:30", endsAt: "2026-12-24T23:00:00+05:30", ymd: "2026-12-24", hm: "16:00" },
  ],
  tickets: [
    { id: "e1", column: "Entry · Day 1", name: "Entry", kind: "entry", sessionId: "s1", isPass: false, price: 100 },
    { id: "e2", column: "Entry · Day 2", name: "Entry", kind: "entry", sessionId: "s2", isPass: false, price: 100 },
    { id: "m1", column: "Movie Night · Day 1", name: "Movie Night", kind: "addon", sessionId: "s1", isPass: false, price: 250 },
    { id: "p", column: "Season Pass", name: "Season Pass", kind: "pass", sessionId: null, isPass: true, price: 500 },
  ],
};

const plain: SheetCatalog = {
  multiDay: false,
  needsDate: true,
  sessions: [
    { id: "a", label: "", startsAt: "2026-12-19T19:00:00+05:30", endsAt: "2026-12-19T22:00:00+05:30", ymd: "2026-12-19", hm: "19:00" },
    { id: "b", label: "", startsAt: "2026-12-20T19:00:00+05:30", endsAt: "2026-12-20T22:00:00+05:30", ymd: "2026-12-20", hm: "19:00" },
    { id: "c", label: "", startsAt: "2026-12-20T22:30:00+05:30", endsAt: "2026-12-21T00:30:00+05:30", ymd: "2026-12-20", hm: "22:30" },
  ],
  tickets: [
    { id: "ga", column: "General", name: "General", kind: "standard", sessionId: null, isPass: false, price: 499 },
    { id: "vip", column: "VIP", name: "VIP", kind: "standard", sessionId: null, isPass: false, price: 999 },
  ],
};

const head = templateColumns(festival).join(",");

describe("CSV", () => {
  it("decodes UTF-8, and Excel's Windows encoding when the file isn't UTF-8", () => {
    expect(decodeCsv(new TextEncoder().encode("\uFEFFName,Entry · Day 1\nJosé,1"))).toBe("Name,Entry · Day 1\nJosé,1");
    const ascii = (t: string) => [...t].map((c) => c.charCodeAt(0));
    // "·" is 0xB7 and "é" is 0xE9 in Windows-1252.
    expect(decodeCsv(Uint8Array.from([...ascii("Name,Entry "), 0xb7, ...ascii(" Day 1\nJos"), 0xe9, ...ascii(",1")]))).toBe("Name,Entry · Day 1\nJosé,1");
  });

  it("reads quotes, commas and line breaks inside quotes, CRLF and Excel's BOM", () => {
    expect(parseCsv('﻿Name,Notes\r\n"Shah, Riya","said ""hi""\nthen left"\r\nAmit,\r\n')).toEqual([
      ["Name", "Notes"],
      ["Shah, Riya", 'said "hi"\nthen left'],
      ["Amit", ""],
    ]);
  });
  it("reads semicolon and tab separated files", () => {
    expect(parseCsv("Name;Mobile\nRiya;9876543210")).toEqual([["Name", "Mobile"], ["Riya", "9876543210"]]);
    expect(parseCsv("Name\tMobile\nRiya\t9876543210")).toEqual([["Name", "Mobile"], ["Riya", "9876543210"]]);
  });
  it("writes cells a spreadsheet won't run as formulas", () => {
    expect(toCsv([["=HYPERLINK(1)", "-5", "a,b", "+91 98765"]])).toBe(`'=HYPERLINK(1),-5,"a,b",'+91 98765\r\n`);
  });
});

describe("the template", () => {
  it("has the guest's details, one column per ticket and day, then payment and source; no example rows", () => {
    expect(templateColumns(festival)).toEqual(["Name", "Mobile", "Email", "Entry · Day 1", "Entry · Day 2", "Movie Night · Day 1", "Season Pass", "Amount paid", "Payment", "Source", "Reference", "Notes"]);
    expect(templateColumns(plain)).toContain("Date");
    expect(parseCsv(templateCsv(festival))).toHaveLength(1);
  });
  it("tells apart two tickets with the same name", () => {
    expect(ticketColumns([{ name: "Entry", dayLabel: null }, { name: "Entry", dayLabel: null }, { name: "Entry", dayLabel: "Day 1" }])).toEqual(["Entry", "Entry (2)", "Entry · Day 1"]);
  });
});

describe("cells", () => {
  it("mobile numbers as people and spreadsheets write them", () => {
    for (const v of ["9876543210", "+91 98765 43210", "919876543210", "09876543210", "98765-43210", "9876543210.0"]) expect(readMobile(v)).toEqual({ phone: "9876543210" });
    expect(readMobile("")).toBeNull();
    expect(readMobile("9.87654E+09")).toMatchObject({ error: expect.stringContaining("Format the Mobile column as Text") });
    expect(readMobile("12345")).toMatchObject({ error: expect.stringContaining("10-digit") });
    expect(readMobile("5876543210")).toMatchObject({ error: expect.any(String) });
  });
  it("amounts and payment words", () => {
    expect(readAmount("₹1,200")).toBe(1200);
    expect(readAmount("Rs. 499.50")).toBe(499.5);
    expect(readAmount("")).toBeNull();
    expect(readAmount("abc")).toMatchObject({ error: expect.any(String) });
    expect([readPayment("GPay"), readPayment("Cash"), readPayment("Paid online"), readPayment("comp"), readPayment("")]).toEqual(["upi", "cash", "online", "complimentary", null]);
    expect(readPayment("cheque")).toMatchObject({ error: expect.stringContaining("online, cash, UPI, card, free") });
  });
  it("dates: day first, ISO, month names, and a time when one date has two shows", () => {
    expect(readSession("19/12/2026", plain.sessions)).toEqual({ sessionId: "a" });
    expect(readSession("2026-12-19", plain.sessions)).toEqual({ sessionId: "a" });
    expect(readSession("19 Dec", plain.sessions)).toEqual({ sessionId: "a" });
    expect(readSession("Dec 19, 2026", plain.sessions)).toEqual({ sessionId: "a" });
    expect(readSession("20/12/2026", plain.sessions)).toMatchObject({ error: expect.stringContaining("2 shows") });
    expect(readSession("20/12/2026 10:30 pm", plain.sessions)).toEqual({ sessionId: "c" });
    expect(readSession("20 Dec 19:00", plain.sessions)).toEqual({ sessionId: "b" });
    expect(readSession("25/12/2026", plain.sessions)).toMatchObject({ error: expect.stringContaining("isn't one of this event's dates") });
    expect(readSession("Day 2", festival.sessions)).toEqual({ sessionId: "s2" });
  });
});

describe("reading a filled-in sheet", () => {
  it("one booking per row, with its tickets; blank and # rows skipped; headings matched loosely", () => {
    const csv = [
      "name,MOBILE NUMBER,e-mail,entry - day 1,Entry · Day 2,Movie Night | Day 1,Season Pass,Amount,Paid by,Sold via,Order ID,Remarks",
      "# a note the organiser left",
      "Riya Shah,+91 98765 43210,RIYA@Example.com,2,,2,,,UPI,BookMyShow,BMS-1,",
      "",
      "Amit,9123456780,,,,,1,500,,Instagram,,VIP guest",
    ].join("\n");
    const r = readBookingSheet(csv, festival);
    expect(r.fileErrors).toEqual([]);
    expect(r.rows.map((x) => [x.line, x.name, x.phone, x.email, x.tickets, x.amount, x.payment, x.source, x.reference, x.notes, x.errors])).toEqual([
      [3, "Riya Shah", "9876543210", "riya@example.com", [{ ticketTypeId: "e1", qty: 2 }, { ticketTypeId: "m1", qty: 2 }], null, "upi", "BookMyShow", "BMS-1", null, []],
      [5, "Amit", "9123456780", null, [{ ticketTypeId: "p", qty: 1 }], 500, null, "Instagram", null, "VIP guest", []],
    ]);
  });

  it("headings still match after a spreadsheet re-save mangles the dot; names in other scripts stay apart", () => {
    // Excel's plain "CSV" save writes "·" in Windows encoding (read back as U+FFFD), or "Â·" after a wrong-encoding open.
    const mangled = readBookingSheet("Name,Mobile,Entry \uFFFD Day 1,Movie Night Â· Day 1,Entry - Day 2\nRiya,9876543210,1,1,1", festival);
    expect(mangled.fileErrors).toEqual([]);
    expect(mangled.ignoredColumns).toEqual([]);
    expect(mangled.rows[0].tickets).toEqual([{ ticketTypeId: "e1", qty: 1 }, { ticketTypeId: "m1", qty: 1 }, { ticketTypeId: "e2", qty: 1 }]);
    const hindi: SheetCatalog = {
      ...festival,
      tickets: [
        { id: "h1", column: "प्रवेश · Day 1", name: "प्रवेश", kind: "entry", sessionId: "s1", isPass: false, price: 100 },
        { id: "h2", column: "पास · Day 1", name: "पास", kind: "addon", sessionId: "s1", isPass: false, price: 200 },
      ],
    };
    const r = readBookingSheet("Name,Mobile,प्रवेश · Day 1,पास · Day 1\nRiya,9876543210,1,2", hindi);
    expect(r.fileErrors).toEqual([]);
    expect(r.rows[0].tickets).toEqual([{ ticketTypeId: "h1", qty: 1 }, { ticketTypeId: "h2", qty: 2 }]);
  });

  it("whole-file problems: no rows, missing columns, unknown columns, too many rows", () => {
    expect(readBookingSheet("", festival).fileErrors[0]).toContain("empty");
    expect(readBookingSheet(head, festival).fileErrors[0]).toContain("no rows");
    expect(readBookingSheet("Name,Entry · Day 1\nRiya,1", festival).fileErrors).toEqual([expect.stringContaining("no “Mobile” column")]);
    expect(readBookingSheet("Name,Mobile,Tickets\nRiya,9876543210,1", festival).fileErrors).toEqual([expect.stringContaining("None of the columns is one of this event's tickets")]);
    const renamed = readBookingSheet("Name,Mobile,Entry · Day 1,Entry Day 9\nRiya,9876543210,1,1", festival);
    expect(renamed.fileErrors).toEqual([]);
    expect(renamed.ignoredColumns).toEqual(["Entry Day 9"]);
    expect(renamed.fileWarnings[0]).toContain("won't be imported");
    const many = [head, ...Array.from({ length: 1001 }, (_, i) => `G${i},98765${String(i).padStart(5, "0")},,1`)].join("\n");
    expect(readBookingSheet(many, festival).fileErrors[0]).toContain("up to 1000");
    expect(readBookingSheet("Name,Mobile,Mobile,Entry · Day 1\nA,9876543210,9876543210,1", festival).fileErrors[0]).toContain("Two columns");
  });

  it("row errors say what to fix", () => {
    const csv = [
      head,
      ",9876543210,,1",
      "No Number,,,1",
      "Bad Number,9.87654E+09,,1",
      "Bad Email,9876543211,riya@,1",
      "No Tickets,9876543212,,,,,,,",
      "Bad Qty,9876543213,,two",
      "Free But Paid,9876543214,,1,,,,200,free",
      "Bad Payment,9876543215,,1,,,,,cheque",
    ].join("\n");
    const errs = readBookingSheet(csv, festival).rows.map((r) => r.errors.join(" | "));
    expect(errs).toEqual([
      "Name is missing",
      "Mobile number is missing",
      expect.stringContaining("Excel shortened the mobile number"),
      "“riya@” isn't an email address",
      "No tickets: put how many under at least one ticket column",
      "Entry · Day 1: “two” isn't a number of tickets",
      "Payment says free but the amount is ₹200",
      expect.stringContaining("Payment “cheque”"),
    ]);
  });

  it("the same order twice is an error; the same mobile twice is a warning", () => {
    const csv = [head, "A,9876543210,,1,,,,,,BMS,R1", "B,9876543211,,1,,,,,,bms,r1", "C,9876543210,,,1"].join("\n");
    const rows = readBookingSheet(csv, festival).rows;
    expect(rows[1].errors).toEqual(["Same reference as line 2"]);
    expect(rows[2].warnings).toEqual(["Same mobile number as line 2: this becomes a second booking"]);
  });

  it("a plain event with several dates needs the date, and only one per row", () => {
    const cols = templateColumns(plain).join(",");
    const rows = readBookingSheet([cols, "A,9876543210,,19/12/2026,2", "B,9876543211,,,1", "C,9876543212,,31/12/2026,1"].join("\n"), plain).rows;
    expect(rows[0]).toMatchObject({ sessionId: "a", errors: [] });
    expect(rows[1].errors).toEqual(["Date is missing"]);
    expect(rows[2].errors[0]).toContain("isn't one of this event's dates");
    expect(readBookingSheet("Name,Mobile,General\nA,9876543210,1", plain).fileErrors[0]).toContain("no “Date” column");
  });
});
