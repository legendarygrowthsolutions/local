import { describe, expect, it } from "vitest";
import { FestivalItemInputSchema, FestivalPassInputSchema } from "./festival";
import { TicketInputSchema } from "./host";
import { TICKET_PRICE_MAX } from "./limits";

const long = "Entry every day, a Movie Night and a Go-Karting ride, 20% off tickets and 50% off food and drinks. ".repeat(10);

describe("ticket limits", () => {
  it("event tickets can cost more than ₹1 lakh and carry a long description", () => {
    const t = { name: "Event Membership", description: long, price: 150_000, qty: 10, perOrderMax: 2, isPass: true, sessionIndex: null };
    expect(TicketInputSchema.safeParse(t).success).toBe(true);
    expect(TicketInputSchema.safeParse({ ...t, price: TICKET_PRICE_MAX + 1 }).success).toBe(false);
  });

  it("festival passes and items take the same prices and descriptions", () => {
    const pass = { name: "Event Membership", description: long, price: 150_000, counterPrice: 150_000, qty: 0, perOrderMax: 4, channel: "both", includes: { entryAllDays: true, credits: [] } };
    expect(FestivalPassInputSchema.safeParse(pass).success).toBe(true);
    const item = { itemKey: "vip-table", name: "VIP table", description: long, kind: "addon", channel: "both", days: [{ sessionId: "s1", price: 250_000, counterPrice: null, qty: 0, perOrderMax: 1 }] };
    expect(FestivalItemInputSchema.safeParse(item).success).toBe(true);
  });
});
