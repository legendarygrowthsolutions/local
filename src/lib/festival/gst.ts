/**
 * GST at a food stall. Each stall has a rate (percent, 0 = no GST) and says whether its menu
 * prices already include it or it is added on top of the bill.
 *
 * `priceWithGst` is the ONE place the split is worked out: the charge screen uses it for the total
 * it shows and sends, and the server uses it for the total it takes. All sums are done in paise so
 * the two can never differ by rounding.
 */

export const GST_RATE_MAX = 40;

export interface GstSetting {
  /** Percent, e.g. 5 or 18. 0 = no GST. */
  gstRate: number;
  /** true = menu prices include GST; false = GST is added on top. */
  gstInclusive: boolean;
}

export interface GstPrice {
  /** Sum of the lines at menu prices. */
  subtotal: number;
  /** The bill before GST. */
  taxable: number;
  gst: number;
  /** What comes off the card. */
  total: number;
}

export function priceWithGst(subtotal: number, s: GstSetting): GstPrice {
  const subP = Math.round(subtotal * 100);
  const bp = Math.round((s.gstRate || 0) * 100); // hundredths of a percent
  if (bp <= 0 || subP <= 0) return { subtotal: subP / 100, taxable: subP / 100, gst: 0, total: subP / 100 };
  if (s.gstInclusive) {
    const taxableP = Math.round((subP * 10000) / (10000 + bp));
    return { subtotal: subP / 100, taxable: taxableP / 100, gst: (subP - taxableP) / 100, total: subP / 100 };
  }
  const gstP = Math.round((subP * bp) / 10000);
  return { subtotal: subP / 100, taxable: subP / 100, gst: gstP / 100, total: (subP + gstP) / 100 };
}

/** "5%" / "2.5%": the rate without trailing zeros. */
export const gstRateLabel = (rate: number) => `${Number(rate.toFixed(2))}%`;

/** One line for screens: "No GST", "Prices include 5% GST", "5% GST added to the bill". */
export function gstSummary(s: GstSetting): string {
  if (!(s.gstRate > 0)) return "No GST";
  return s.gstInclusive ? `Prices include ${gstRateLabel(s.gstRate)} GST` : `${gstRateLabel(s.gstRate)} GST added to the bill`;
}
