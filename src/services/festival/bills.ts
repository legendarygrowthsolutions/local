import "server-only";
import { CASH_PURSE, type BillStatus, type LedgerType, type OpsBillsPage, type OpsTransactionsPage, type TransactionKind } from "@/contracts";
import { repo } from "@/repositories";
import { badRequest } from "../errors";
import { assertOps, opsBooth, type OpsContext } from "./ops-context";
import { r2 } from "./state";
import { opsNames } from "./wallet";

export const BILLS_PAGE_SIZE = 20;

/**
 * A stall's bills (its charges), newest first, for the staff who bill there: needs the `charge`
 * permission at that booth. Search, status, day and paging are done in the database. The totals are
 * for the whole day (or every day) at the stall, not just the page or the search.
 * Refunding one is `refundEntry`: the same staff may, for bills of a booth they work.
 */
export async function boothBills(
  ctx: OpsContext,
  opts: { boothId?: string | null; day?: string | null; q?: string | null; status?: string | null; page?: number; pageSize?: number },
): Promise<OpsBillsPage> {
  if (!opts.boothId) throw badRequest("Choose a booth");
  const booth = await opsBooth(ctx, opts.boothId, "charge");
  if (opts.day && !/^\d{4}-\d{2}-\d{2}$/.test(opts.day)) throw badRequest("Use a date like 2026-12-23");
  const status: BillStatus = opts.status === "paid" || opts.status === "refunded" ? opts.status : "all";
  const pageSize = Math.min(50, Math.max(1, Math.floor(opts.pageSize || BILLS_PAGE_SIZE)));
  const page = Math.min(10_000, Math.max(1, Math.floor(opts.page || 1)));
  const { rows, total, stats } = await repo.festival.ledger.bills(ctx.listing.id, {
    boothId: booth.id, day: opts.day || undefined, q: opts.q?.trim().slice(0, 60) || undefined, status, limit: pageSize, offset: (page - 1) * pageSize,
  });
  const names = await opsNames(ctx, rows.flatMap((r) => [r.entry.operatorId, ...(r.refund ? [r.refund.operatorId] : [])]));
  return {
    bills: rows.map(({ entry: e, cardUid, refund }) => ({
      id: e.id, orderNo: e.orderNo, at: e.createdAt, day: e.day, amount: Math.abs(e.amount), items: e.items, note: e.note, tax: e.tax, discount: e.discount, cardUid,
      operatorName: names.operator(e.operatorId),
      refund: refund ? { at: refund.createdAt, note: refund.note, operatorName: names.operator(refund.operatorId) } : null,
    })),
    total, page, pageSize,
    stats: { ...stats, sales: r2(stats.gross - stats.refunded) },
  };
}

const KIND_TYPES: Record<TransactionKind, LedgerType[] | undefined> = { all: undefined, topup: ["topup", "comp_topup"], charge: ["charge", "credit_use"], refund: ["refund"] };

/**
 * Every card transaction of the event, newest first, for counters that add balance (the `topup`
 * permission): they answer for a guest's money, so they see where it went and can put a charge back.
 * Search, kind, day and paging are done in the database; the totals are for the whole day (or every day).
 */
export async function eventTransactions(
  ctx: OpsContext,
  opts: { day?: string | null; q?: string | null; kind?: string | null; page?: number; pageSize?: number },
): Promise<OpsTransactionsPage> {
  assertOps(ctx, "topup");
  if (opts.day && !/^\d{4}-\d{2}-\d{2}$/.test(opts.day)) throw badRequest("Use a date like 2026-12-23");
  const kind: TransactionKind = opts.kind === "topup" || opts.kind === "charge" || opts.kind === "refund" ? opts.kind : "all";
  const pageSize = Math.min(50, Math.max(1, Math.floor(opts.pageSize || BILLS_PAGE_SIZE)));
  const page = Math.min(10_000, Math.max(1, Math.floor(opts.page || 1)));
  const { rows, total, money } = await repo.festival.ledger.transactions(ctx.listing.id, {
    day: opts.day || undefined, types: KIND_TYPES[kind], q: opts.q?.trim().slice(0, 60) || undefined, limit: pageSize, offset: (page - 1) * pageSize,
  });
  const names = await opsNames(ctx, rows.flatMap((r) => [r.entry.operatorId, ...(r.refund ? [r.refund.operatorId] : [])]));
  const sum = (types: LedgerType[], k: "amount" | "collected") => r2(money.filter((m) => types.includes(m.type)).reduce((s, m) => s + Math.abs(m[k]), 0));
  return {
    rows: rows.map(({ entry: e, cardUid, refund }) => ({
      id: e.id, at: e.createdAt, day: e.day, type: e.type, money: e.purse === CASH_PURSE, amount: e.amount, collected: e.collected, method: e.method, cashPart: e.cashPart ?? null, orderNo: e.orderNo, items: e.items, note: e.note,
      cardUid, boothId: e.boothId, boothName: names.booth(e.boothId), operatorName: names.operator(e.operatorId),
      refund: refund ? { at: refund.createdAt, note: refund.note, operatorName: names.operator(refund.operatorId) } : null,
    })),
    total, page, pageSize,
    stats: {
      count: money.reduce((s, m) => s + m.count, 0),
      collected: r2(money.reduce((s, m) => s + m.collected, 0)),
      loaded: sum(["topup", "comp_topup"], "amount"),
      spent: sum(["charge"], "amount"),
      refunded: sum(["refund"], "amount"),
    },
  };
}
