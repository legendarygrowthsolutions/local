import { describe, expect, it } from "vitest";
import { OPS_PERMISSIONS } from "@/contracts/festival";
import { tabsFor } from "./tabs";

describe("tabsFor", () => {
  const all = [...OPS_PERMISSIONS];
  it("follows the booth type", () => {
    expect(tabsFor("gate", all, true)).toEqual(["scan", "issue", "topup", "lookup", "shift"]);
    expect(tabsFor("gate", ["scan", "lookup"], true)).toEqual(["scan", "lookup", "shift"]);
    expect(tabsFor("gate", ["scan", "issue_card", "topup", "lookup"], false)).toEqual(["scan", "lookup", "shift"]);
    expect(tabsFor("desk", all, true)).toEqual(["scan", "issue", "sell", "lookup", "shift"]);
    expect(tabsFor("topup", all, true)).toEqual(["topup", "lookup", "shift"]);
    expect(tabsFor("fnb", all, true)).toEqual(["charge", "menu", "lookup", "shift"]);
    expect(tabsFor("activity", all, true)).toEqual(["use", "lookup", "shift"]);
  });
  it("drops what the operator may not do", () => {
    expect(tabsFor("desk", ["scan", "sell"], true)).toEqual(["scan", "sell", "shift"]);
    expect(tabsFor("fnb", ["scan"], true)).toEqual(["shift"]);
  });
  it("hides only issue and top-up when the wallet is switched off", () => {
    expect(tabsFor("desk", all, false)).toEqual(["scan", "sell", "lookup", "shift"]);
    expect(tabsFor("topup", all, false)).toEqual(["lookup", "shift"]);
    expect(tabsFor("fnb", all, false)).toEqual(["charge", "menu", "lookup", "shift"]);
  });
});
