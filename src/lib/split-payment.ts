/**
 * One payment made partly in cash and partly by UPI ("₹100 cash and ₹50 UPI").
 *
 * It is stored as method `split` plus `cashPart`, the rupees that came in as cash; the rest of the amount is UPI. Only
 * one number is kept, so the two parts always add up to what was collected. Handover, stats and reports never show
 * "split": they count each part under its own method (`moneyParts`).
 */
export const SPLIT = "split" as const;
export const SPLIT_LABEL = "Cash + UPI";

const paise = (n: number) => Math.round(n * 100);
const money = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;

/** What is wrong with the cash part of a split of `total`, or null. Both parts must be real money. */
export function splitProblem(cashPart: number | null | undefined, total: number): string | null {
  if (cashPart == null || !Number.isFinite(cashPart)) return "Enter how much was paid in cash";
  if (paise(cashPart) <= 0 || paise(cashPart) >= paise(total)) return `Paying by cash and UPI: each part must be more than ₹0, and together ${money(total)}`;
  return null;
}

/** An amount as the methods it came in by. A split bigger or smaller than when it was taken keeps its cash part (at most the amount). */
export function moneyParts<M extends string>(method: M, cashPart: number | null | undefined, amount: number): { method: Exclude<M, "split"> | "cash" | "upi"; amount: number }[] {
  if (method !== SPLIT) return [{ method: method as Exclude<M, "split">, amount }];
  const cash = Math.min(paise(cashPart ?? 0), paise(amount));
  const upi = paise(amount) - cash;
  return [
    ...(cash > 0 ? [{ method: "cash" as const, amount: cash / 100 }] : []),
    ...(upi > 0 ? [{ method: "upi" as const, amount: upi / 100 }] : []),
  ];
}

/** "₹100 cash + ₹50 UPI". Without an amount (someone who may not see money): "Cash + UPI". */
export function splitWords(cashPart: number | null | undefined, amount: number | null | undefined): string {
  if (cashPart == null || amount == null) return SPLIT_LABEL;
  return moneyParts(SPLIT, cashPart, amount).map((p) => `${money(p.amount)} ${p.method === "cash" ? "cash" : "UPI"}`).join(" + ");
}

/** The ways to pay on offer, with "Cash + UPI" wherever both cash and UPI are. */
export function withSplit<M extends string>(methods: readonly M[]): (M | "split")[] {
  const both = (methods as readonly string[]).includes("cash") && (methods as readonly string[]).includes("upi");
  return both ? [...methods.filter((m) => m !== SPLIT), SPLIT] : [...methods];
}
