import "server-only";
import { CASH_PURSE, type Booth, type LedgerLine, type OpsBoothStats } from "@/contracts";
import { seesBoothStats } from "@/lib/ops/tabs";
import { moneyParts } from "@/lib/split-payment";
import { formatDate, fromISO } from "@/lib/time";
import { repo } from "@/repositories";
import { badRequest, forbidden } from "../errors";
import { eventDay, sessionDay } from "./config";
import { managerSeesMoney, opsBooth, type OpsContext } from "./ops-context";

/**
 * One counter's own stats, for the staff who work it: no `stats` permission needed, and nothing about any other booth.
 * Read from the same rows as the counter's screens, with the same rules, so the figures agree with Orders and Bills:
 * a cancelled bill or refunded charge comes off the day it was made. (The organiser's event stats take it off the
 * day it was cancelled, so a single day can differ there; the whole event can't.)
 */

const MONEY = ["cash", "upi", "card"] as const;
type Money = (typeof MONEY)[number];
const P = (rupees: number) => Math.round(rupees * 100);
const R = (paise: number) => paise / 100;
const HOUR_ORDER = (h: number) => (h + 18) % 24;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** One thing that happened at the booth. Amounts are paise. */
interface Row {
  day: string;
  at: string;
  order?: { total: number; gst: number; discount: number; items: Pick<LedgerLine, "name" | "qty" | "unitPrice">[]; cancelled: boolean };
  topup?: number;
  admits?: number;
  paid?: { method: string | null; cashPart?: number | null; amount: number };
}

async function boothRows(listingId: string, booth: Booth, dayAt: (at: Date) => string): Promise<Row[]> {
  const stall = booth.type === "fnb";
  const [ledger, refunds, redemptions, saleEvents, food] = await Promise.all([
    repo.festival.ledger.listByListing(listingId, { boothId: booth.id }),
    // A refund can be made at another counter: it still belongs to the booth that made the charge.
    repo.festival.ledger.listByListing(listingId, { types: ["refund"] }),
    repo.festival.redemptions.listByListing(listingId, { boothId: booth.id }),
    stall ? [] : repo.festival.opsEvents.listByListing(listingId, { kind: "sale" }),
    stall || booth.type === "billing" ? repo.festival.foodBills.page(listingId, { ...(stall ? { stallId: booth.id } : { counterId: booth.id }), limit: 1, offset: 0 }) : { all: [] },
  ]);
  const refunded = new Set(refunds.map((r) => r.refId));
  const rows: Row[] = [];

  for (const l of ledger) {
    const base = { day: l.day, at: l.createdAt };
    const paid = l.collected > 0 ? { method: l.method, cashPart: l.cashPart, amount: P(l.collected) } : undefined;
    if (l.purse !== CASH_PURSE) {
      if (l.type === "credit_use" && !refunded.has(l.id)) rows.push({ ...base, admits: -l.amount });
    } else if (l.type === "charge") {
      const total = Math.abs(P(l.amount));
      const items = l.items?.length ? l.items : [{ name: "Custom amount", qty: 1, unitPrice: R(total) }];
      rows.push({ ...base, paid, order: { total, gst: P(l.tax?.gst ?? 0), discount: P(l.discount?.amount ?? 0), items, cancelled: refunded.has(l.id) } });
    } else if (l.type === "topup" && l.method !== "complimentary") rows.push({ ...base, paid, topup: P(l.amount) });
    else if (paid) rows.push({ ...base, paid });
  }
  for (const r of redemptions) if (r.kind !== "load_card") rows.push({ day: r.day, at: r.createdAt, admits: r.qty });
  for (const e of saleEvents) {
    if (e.boothId !== booth.id) continue;
    const d = (e.data ?? {}) as Record<string, unknown>;
    const total = P(num(d.total));
    rows.push({
      day: typeof d.day === "string" && d.day ? d.day : dayAt(new Date(e.createdAt)),
      at: e.createdAt,
      order: { total, gst: 0, discount: P(num((d.discount as { amount?: unknown } | null)?.amount)), items: Array.isArray(d.items) ? (d.items as Pick<LedgerLine, "name" | "qty" | "unitPrice">[]) : [], cancelled: false },
      paid: { method: typeof d.method === "string" ? d.method : null, cashPart: num(d.cashPart), amount: total },
    });
  }
  for (const b of food.all) {
    const parts = stall ? b.parts.filter((p) => p.boothId === booth.id) : b.parts;
    const sum = (f: (p: (typeof parts)[number]) => number) => parts.reduce((s, p) => s + P(f(p)), 0);
    rows.push({
      day: b.day,
      at: b.createdAt,
      order: { total: stall ? sum((p) => p.total) : P(b.total), gst: sum((p) => p.tax?.gst ?? 0), discount: sum((p) => p.discount?.amount ?? 0), items: parts.flatMap((p) => p.items), cancelled: !!b.refund },
      // A cancelled bill's money was handed back.
      paid: b.refund ? undefined : { method: b.method, cashPart: b.cashPart, amount: P(b.total) },
    });
  }
  return rows;
}

/** `money: false` (a host manager whose role doesn't see money): the rupee figures are zeroed, and the screen must not draw them. */
export async function boothStats(ctx: OpsContext, opts: { boothId?: string | null; day?: string | null }, now = new Date()): Promise<{ stats: OpsBoothStats; money: boolean }> {
  if (!opts.boothId) throw badRequest("Choose a booth");
  if (opts.day && !/^\d{4}-\d{2}-\d{2}$/.test(opts.day)) throw badRequest("Use a date like 2026-12-23");
  const booth = await opsBooth(ctx, opts.boothId);
  if (!seesBoothStats(booth.type, ctx.permissions)) throw forbidden("You don't have permission to do that at this event");
  const money = !ctx.isManager || (await managerSeesMoney(ctx.user, ctx.listing));
  const day = opts.day || null;
  const sessions = await repo.listings.sessions([ctx.listing.id]);
  const dayAt = (at: Date) => eventDay(sessions, at, ctx.festival.dayEndsMins);
  const all = await boothRows(ctx.listing.id, booth, dayAt);

  const days = new Map<string, string>();
  for (const s of sessions) if (!days.has(sessionDay(s))) days.set(sessionDay(s), s.label || formatDate(sessionDay(s)));
  for (const { day: d } of all) if (!days.has(d)) days.set(d, formatDate(d));
  const dayRows = [...days].sort(([a], [b]) => a.localeCompare(b)).map(([d, label]) => ({ day: d, label }));

  const fold = (rows: Row[]) => {
    const t = { orders: 0, sales: 0, gst: 0, discounts: 0, cancelled: 0, cancelledP: 0, topups: 0, topupsP: 0, admits: 0 };
    for (const r of rows) {
      if (r.order?.cancelled) {
        t.cancelled++;
        t.cancelledP += r.order.total;
      } else if (r.order) {
        t.orders++;
        t.sales += r.order.total;
        t.gst += r.order.gst;
        t.discounts += r.order.discount;
      }
      if (r.topup !== undefined) {
        t.topups++;
        t.topupsP += r.topup;
      }
      t.admits += r.admits ?? 0;
    }
    return t;
  };
  const shown = day ? all.filter((r) => r.day === day) : all;
  const t = fold(shown);
  const rupees = (paise: number) => (money ? R(paise) : 0);

  const items = new Map<string, { qty: number; p: number }>();
  const taken = new Map<Money, number>();
  const hours = new Map<number, Row[]>();
  for (const r of shown) {
    if (r.order && !r.order.cancelled)
      for (const i of r.order.items) {
        const cur = items.get(i.name) ?? { qty: 0, p: 0 };
        items.set(i.name, { qty: cur.qty + i.qty, p: cur.p + P(i.unitPrice * i.qty) });
      }
    if (r.paid?.method)
      for (const part of moneyParts(r.paid.method, r.paid.cashPart, R(r.paid.amount)))
        if ((MONEY as readonly string[]).includes(part.method)) taken.set(part.method as Money, (taken.get(part.method as Money) ?? 0) + P(part.amount));
    const h = Math.floor(fromISO(r.at).mins / 60);
    hours.set(h, [...(hours.get(h) ?? []), r]);
  }
  const span = [...hours.keys()].map(HOUR_ORDER).sort((a, b) => a - b);
  const byHour: OpsBoothStats["byHour"] = [];
  if (span.length)
    for (let i = span[0]; i <= span[span.length - 1]; i++) {
      const h = fold(hours.get((i + 6) % 24) ?? []);
      byHour.push({ hour: (i + 6) % 24, orders: h.orders, topups: h.topups, admits: h.admits });
    }

  return {
    money,
    stats: {
      generatedAt: now.toISOString(),
      day,
      days: dayRows,
      today: dayAt(now),
      booth: { id: booth.id, name: booth.name, type: booth.type },
      orders: t.orders,
      sales: rupees(t.sales),
      gst: rupees(t.gst),
      discounts: rupees(t.discounts),
      cancelled: { orders: t.cancelled, amount: rupees(t.cancelledP) },
      topups: { count: t.topups, amount: rupees(t.topupsP) },
      admits: t.admits,
      collected: booth.type === "fnb" || !money ? null : MONEY.filter((m) => taken.get(m)).map((method) => ({ method, amount: R(taken.get(method)!) })),
      items: [...items].map(([name, v]) => ({ name, qty: v.qty, amount: rupees(v.p) })).sort((a, b) => b.qty - a.qty || b.amount - a.amount || a.name.localeCompare(b.name)),
      byDay: dayRows.map((d) => {
        const x = fold(all.filter((r) => r.day === d.day));
        return { ...d, sales: rupees(x.sales), orders: x.orders, topups: rupees(x.topupsP), admits: x.admits };
      }),
      byHour,
    },
  };
}
