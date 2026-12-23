import { describe, expect, it } from "vitest";
import { OPS_PERMISSIONS } from "@/contracts/festival";
import { tabsFor, usableBooths } from "./tabs";

describe("tabsFor", () => {
  const all = [...OPS_PERMISSIONS];
  it("follows the booth type", () => {
    expect(tabsFor("gate", all, true)).toEqual(["scan", "issue", "topup", "transactions", "lookup", "shift"]);
    expect(tabsFor("gate", ["scan", "lookup"], true)).toEqual(["scan", "lookup", "shift"]);
    expect(tabsFor("gate", ["scan", "issue_card", "topup", "lookup"], false)).toEqual(["scan", "transactions", "lookup", "shift"]);
    expect(tabsFor("desk", all, true)).toEqual(["boxoffice", "scan", "issue", "sell", "transactions", "lookup", "shift"]);
    // A gate follows how the event lets people in.
    expect(tabsFor("gate", ["scan", "lookup"], true, "card")).toEqual(["tap", "lookup", "shift"]);
    expect(tabsFor("gate", ["scan", "lookup"], true, "both")).toEqual(["tap", "scan", "lookup", "shift"]);
    expect(tabsFor("topup", all, true)).toEqual(["topup", "transactions", "lookup", "shift"]);
    expect(tabsFor("fnb", all, true)).toEqual(["charge", "menu", "bills", "lookup"]);
    expect(tabsFor("activity", all, true)).toEqual(["use", "lookup", "shift"]);
  });
  it("drops what the operator may not do", () => {
    expect(tabsFor("desk", ["scan", "sell"], true)).toEqual(["boxoffice", "scan", "sell", "shift"]);
    expect(tabsFor("fnb", ["scan"], true)).toEqual(["shift"]);
  });
  it("hides only issue and top-up when the wallet is switched off", () => {
    expect(tabsFor("desk", all, false)).toEqual(["boxoffice", "scan", "sell", "transactions", "lookup", "shift"]);
    expect(tabsFor("topup", all, false)).toEqual(["transactions", "lookup", "shift"]);
    expect(tabsFor("fnb", all, false)).toEqual(["charge", "menu", "bills", "lookup"]);
  });
  it("with no tap cards at the event, shows no card screens anywhere", () => {
    const off = { walletEnabled: false, entryMode: "qr" as const, cardsInUse: false, foodCounter: true };
    expect(tabsFor("gate", all, off)).toEqual(["scan", "shift"]);
    // A gate set to card entry still scans: there is no card to tap.
    expect(tabsFor("gate", all, { ...off, entryMode: "card" })).toEqual(["scan", "shift"]);
    expect(tabsFor("desk", all, off)).toEqual(["boxoffice", "scan", "sell", "shift"]);
    expect(tabsFor("fnb", all, off)).toEqual(["orders", "menu"]);
    expect(tabsFor("activity", all, off)).toEqual(["redeem", "shift"]);
  });
  it("the billing counter bills and lists its bills; stalls get counter orders only when there is a counter", () => {
    expect(tabsFor("billing", ["bill"], { walletEnabled: false, cardsInUse: false, foodCounter: true })).toEqual(["bill", "orders", "shift"]);
    expect(tabsFor("billing", ["charge", "refund"], { walletEnabled: true, foodCounter: true })).toEqual(["shift"]);
    expect(tabsFor("fnb", all, { walletEnabled: true, foodCounter: true })).toEqual(["charge", "orders", "menu", "bills", "lookup"]);
    expect(tabsFor("fnb", all, { walletEnabled: true })).toEqual(["charge", "menu", "bills", "lookup"]);
  });
});

describe("event stalls without tap cards", () => {
  it("use tickets by QR only when cards are off", () => {
    expect(tabsFor("activity", ["charge", "lookup"], { walletEnabled: false, cardsInUse: false })).toEqual(["redeem", "shift"]);
    expect(tabsFor("activity", ["charge", "lookup"], { walletEnabled: true, cardsInUse: true })).toEqual(["use", "lookup", "shift"]);
    expect(tabsFor("activity", ["menu"], { walletEnabled: false, cardsInUse: false })).toEqual(["shift"]);
  });
});

describe("usableBooths", () => {
  const booths = (["gate", "desk", "topup", "fnb", "activity", "billing"] as const).map((type) => ({ id: type, type }));
  const ids = (permissions: (typeof OPS_PERMISSIONS)[number][], boothIds: string[] | null = null) => usableBooths(booths, { permissions, boothIds }, { walletEnabled: true }).map((b) => b.id);
  it("offers someone allowed at every booth only those they can do something at", () => {
    expect(ids(["charge", "menu", "lookup"])).toEqual(["fnb", "activity"]);
    expect(ids([...OPS_PERMISSIONS])).toEqual(booths.map((b) => b.id));
  });
  it("offers every booth someone was assigned to, and never nothing", () => {
    expect(ids(["charge"], ["gate"])).toHaveLength(booths.length);
    expect(ids(["lookup"])).toHaveLength(booths.length);
  });
});
