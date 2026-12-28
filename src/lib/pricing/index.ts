import type { BookingItem, JourneyTemplate, PriceBreakdown, TicketDiscount } from "@/contracts";

export interface Coupon {
  code: string;
  type: "pct" | "flat";
  value: number;
  maxDiscount: number;
  description: string;
  /** Redemptions allowed per account (null = unlimited). */
  perUserLimit?: number | null;
  /** Only for accounts with no previous booking. */
  firstBookingOnly?: boolean;
  /** Minimum ticket value (rupees) before discount. */
  minSubtotal?: number;
  /** Last moment the code can be used (ISO), null = no expiry. */
  validUntil?: string | null;
  /** First moment the code can be used (ISO), null = straight away. */
  validFrom?: string | null;
  /** Redemptions allowed across all accounts (null = unlimited). */
  totalLimit?: number | null;
  /** Only for bookings in this city (null = every city). */
  cityId?: string | null;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** What a coupon takes off an order of `subtotal` rupees. */
export function couponAmount(subtotal: number, coupon: Coupon | null | undefined): number {
  if (!coupon || subtotal <= 0) return 0;
  return r2(Math.min(coupon.type === "pct" ? (subtotal * coupon.value) / 100 : coupon.value, coupon.maxDiscount, subtotal));
}

type GstLine = Pick<BookingItem, "qty" | "unitPrice" | "gstPct" | "gstInclusive">;

/**
 * The organiser's GST on the tickets: each line's own rate on its value, scaled down by the share of
 * the order the discount took off (GST is due on what was actually charged). `added` goes on top of
 * the ticket value; `included` is already inside it.
 */
export function ticketGst(items: GstLine[] | undefined, subtotal: number, discount: number): { added: number; included: number } {
  if (!items?.length || subtotal <= 0) return { added: 0, included: 0 };
  let added = 0;
  let included = 0;
  for (const i of items) {
    const pct = i.gstPct ?? 0;
    const value = i.qty * i.unitPrice;
    if (i.gstInclusive) included += (value * pct) / (100 + pct);
    else added += (value * pct) / 100;
  }
  const charged = (gst: number) => (gst > 0 ? r2((gst * Math.max(0, subtotal - discount)) / subtotal) : 0);
  return { added: charged(added), included: charged(included) };
}

/** Included GST for a sale priced without `computePrice` (cash, counter, host-added): `charged` is what the tickets came to. */
export function gstInside(items: GstLine[], charged: number): Pick<PriceBreakdown, "gstInTickets"> {
  const listed = items.reduce((s, i) => s + i.qty * i.unitPrice, 0);
  const { included } = ticketGst(items, listed, listed - charged);
  return included > 0 ? { gstInTickets: included } : {};
}

/** A ticket's price with how GST applies: "₹100 incl. 18% GST", "₹100 + 18% GST", "₹299", "Free". */
export function ticketPriceLabel(t: { price: number; gstPct?: number; gstInclusive?: boolean }): string {
  const price = formatINR(t.price, { free: "Free" });
  return t.price > 0 && (t.gstPct ?? 0) > 0 ? `${price} ${t.gstInclusive ? "incl." : "+"} ${t.gstPct}% GST` : price;
}

/** "3.75% + ₹5", or null when the template charges no fee. */
export function feeLabel(fees: Pick<JourneyTemplate["fees"], "convenienceFeePct" | "convenienceFeeFlat">): string | null {
  const parts = [fees.convenienceFeePct > 0 && `${fees.convenienceFeePct}%`, fees.convenienceFeeFlat > 0 && formatINR(fees.convenienceFeeFlat)].filter(Boolean);
  return parts.length ? parts.join(" + ") : null;
}

/**
 * Convenience fee is paid by the user (decision 2026-10-11), with GST on the fee.
 * Ticket GST (`items[].gstPct`) is added on top of the ticket value and shown as its own line, unless
 * the price already includes it (`gstInclusive`): then it is only recorded, as `gstInTickets`.
 *
 * `auto` is a discount rule that applies to this buyer. A coupon and a rule never add up: whichever
 * takes more off is used, and `discountRule` is set only when the rule won (the caller then leaves
 * `couponCode` empty, so the coupon isn't counted as used).
 */
export function computePrice(subtotal: number, fees: JourneyTemplate["fees"], coupon?: Coupon | null, auto?: TicketDiscount | null, items?: GstLine[]): PriceBreakdown {
  if (subtotal <= 0) return { subtotal: 0, discount: 0, convenienceFee: 0, gstOnFee: 0, total: 0 };
  let discount = couponAmount(subtotal, coupon);
  const rule = auto && auto.amount > 0 && auto.amount >= discount ? { ...auto, amount: Math.min(auto.amount, r2(subtotal)) } : null;
  if (rule) discount = rule.amount;
  const net = subtotal - discount;
  const convenienceFee = net > 0 ? r2((net * fees.convenienceFeePct) / 100 + fees.convenienceFeeFlat) : 0;
  const gstOnFee = r2((convenienceFee * fees.gstOnFeePct) / 100);
  const { added: gstOnTickets, included: gstInTickets } = ticketGst(items, subtotal, discount);
  return {
    subtotal: r2(subtotal), discount: r2(discount), ...(rule ? { discountRule: rule } : {}), convenienceFee, gstOnFee,
    ...(gstOnTickets > 0 ? { gstOnTickets } : {}),
    ...(gstInTickets > 0 ? { gstInTickets } : {}),
    total: r2(net + gstOnTickets + convenienceFee + gstOnFee),
  };
}

/** The part of a booking's discount that comes out of the organiser's payout (rupees): what their own rule gave. */
/** What the guest paid for the tickets themselves: value after discount, plus any GST added on top (fees excluded). */
export const ticketsPaid = (price: PriceBreakdown): number => r2(price.subtotal - price.discount + (price.gstOnTickets ?? 0));

export const hostFundedDiscount = (price: PriceBreakdown): number => (price.discountRule?.fundedBy === "host" ? price.discount : 0);

export function formatINR(amount: number, opts: { free?: string } = {}) {
  if (amount === 0 && opts.free) return opts.free;
  const hasPaise = Math.round(amount * 100) % 100 !== 0;
  return (
    "₹" +
    amount.toLocaleString("en-IN", { minimumFractionDigits: hasPaise ? 2 : 0, maximumFractionDigits: 2 })
  );
}
