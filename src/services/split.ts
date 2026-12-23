import "server-only";
import { SPLIT, splitProblem } from "@/lib/split-payment";
import { badRequest } from "./errors";

/** The cash part to store for a payment of `total`: checked for a split one, null for every other method. 400 when it doesn't add up. */
export function checkedCash(method: string | null | undefined, cashPart: number | null | undefined, total: number): number | null {
  if (method !== SPLIT) return null;
  const problem = splitProblem(cashPart, total);
  if (problem) throw badRequest(problem);
  return Math.round(cashPart! * 100) / 100;
}
