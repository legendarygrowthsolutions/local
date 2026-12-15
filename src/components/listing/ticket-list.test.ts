import { describe, expect, it } from "vitest";
import { ticketSections } from "./ticket-list";

const t = (id: string, section?: string, featured?: boolean) => ({ id, section, featured });
const shape = (list: ReturnType<typeof t>[]) => ticketSections(list).map((s) => [s.featured ? "featured" : s.title, s.tickets.map((x) => x.id).join(",")]);

describe("ticket list sections", () => {
  it("leaves a list with no sections and nothing featured as one plain block", () => {
    expect(shape([t("a"), t("b")])).toEqual([[null, "a,b"]]);
  });
  it("puts featured tickets on top and gathers each section where it first appears", () => {
    expect(shape([t("e1"), t("k1", "Rides"), t("e2"), t("k2", "Rides"), t("p", "Passes", true), t("m", " Rides ")])).toEqual([
      ["featured", "p"],
      [null, "e1"],
      ["Rides", "k1,k2,m"],
      [null, "e2"],
    ]);
  });
});
