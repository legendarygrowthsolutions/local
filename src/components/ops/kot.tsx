"use client";

import { useCallback, useRef, useState } from "react";
import { splitWords } from "@/lib/split-payment";
import { createPortal, flushSync } from "react-dom";
import type { Booth, LedgerEntry, OpsFoodBill } from "@/contracts/festival";
import { gstRateLabel } from "@/lib/festival/gst";
import { rupees } from "./ui";

/**
 * Kitchen order tickets (KOT) for food stalls. The ticket is ordinary HTML printed with the browser's
 * print dialog to the device's default printer; an 80 mm thermal printer (USB, Bluetooth via the
 * OS, or RawBT on Android) prints it as a receipt. With Chrome started with `--kiosk-printing` there is
 * no dialog at all, which is what "Print every order" is meant for.
 */

export interface KotJob {
  entry: Pick<LedgerEntry, "orderNo" | "items" | "amount" | "tax" | "discount" | "note" | "createdAt" | "type">;
  booth: Pick<Booth, "name" | "vendor" | "kotCopies">;
  eventTitle: string;
  staffName: string | null;
  /** How it was paid, when not by tap card: "Paid · Cash" (and "Cancelled · cash back" on a void). Left out = by card. */
  paidWords?: string;
  /** A second line under the order number: the counter's bill it belongs to ("Bill #12 · Rahul"). */
  ref?: string | null;
}
/** The customer's copy of a food-counter bill: every stall's part with its order number, then the money. */
export interface FoodBillJob {
  bill: OpsFoodBill;
  eventTitle: string;
  staffName: string | null;
}
type PrintJob = { kot: KotJob } | { bill: FoodBillJob };

const METHOD_WORDS: Record<string, string> = { cash: "Cash", upi: "UPI", card: "Card" };
const paidBy = (b: OpsFoodBill) => (b.method === "split" ? splitWords(b.cashPart, b.total) : METHOD_WORDS[b.method] ?? b.method);

/** One kitchen ticket per stall on a food-counter bill, each with that stall's own order number (and its own number of copies). */
export function kotJobsOf(bill: OpsFoodBill, stalls: Pick<Booth, "id" | "name" | "vendor" | "kotCopies">[], eventTitle: string, staffName: string | null): KotJob[] {
  return bill.parts.map((p) => ({
    entry: { orderNo: p.orderNo, items: p.items, amount: p.total, tax: p.tax, discount: p.discount, note: bill.note, createdAt: bill.createdAt, type: bill.refund ? "refund" : "charge" },
    booth: stalls.find((b) => b.id === p.boothId) ?? { name: p.boothName, vendor: null, kotCopies: 1 },
    eventTitle,
    staffName,
    paidWords: bill.refund ? `Cancelled · ${paidBy(bill)} back` : `Paid · ${paidBy(bill)}`,
    ref: `Bill #${bill.billNo}${bill.guestName ? ` · ${bill.guestName}` : ""}`,
  }));
}

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });

/** What a ticket says. Exported for tests and for the on-screen preview. */
export function kotLines(job: KotJob) {
  const { entry } = job;
  const items = (entry.items ?? []).map((i) => ({ name: i.name, qty: i.qty, unit: i.unitPrice, total: Math.round(i.qty * i.unitPrice * 100) / 100 }));
  const listed = Math.round(items.reduce((s, i) => s + i.total, 0) * 100) / 100;
  const tax = entry.tax && entry.tax.gst > 0 ? entry.tax : null;
  return {
    voided: entry.type === "refund",
    items,
    listed,
    discount: entry.discount && entry.discount.amount > 0 ? { name: entry.discount.name, amount: entry.discount.amount } : null,
    gst: tax ? { label: `${tax.inclusive ? "Incl. " : ""}GST ${gstRateLabel(tax.rate)}`, amount: tax.gst, added: !tax.inclusive } : null,
    total: Math.abs(entry.amount),
  };
}

/** The one line of branding at the bottom of every printed slip. */
const Powered = () => <p className="kot-c kot-s kot-by">Powered by tonite.in</p>;

function Ticket({ job, copy }: { job: KotJob; copy: number }) {
  const t = kotLines(job);
  const copies = job.booth.kotCopies;
  const vendor = job.booth.vendor;
  return (
    <section className="kot-ticket">
      <p className="kot-c kot-b">{job.booth.name}</p>
      {vendor?.businessName && <p className="kot-c kot-s">{vendor.businessName}</p>}
      {vendor?.gstin && <p className="kot-c kot-s">GSTIN {vendor.gstin}</p>}
      <p className="kot-c kot-s">{job.eventTitle}</p>
      <hr />
      {t.voided && <p className="kot-c kot-big">*** VOID ***</p>}
      <p className="kot-c kot-s">{t.voided ? "Refunded order" : "Order"}</p>
      <p className="kot-c kot-no">#{job.entry.orderNo}</p>
      {job.ref && <p className="kot-c kot-s">{job.ref}</p>}
      <p className="kot-c kot-s">{when(job.entry.createdAt)}{copies > 1 ? ` · ${copy === 1 ? "Kitchen" : copy === 2 ? "Customer" : `Copy ${copy}`}` : ""}</p>
      <hr />
      <table>
        <tbody>
          {t.items.map((i, n) => (
            <tr key={n}>
              <td className="kot-qty">{i.qty} ×</td>
              <td>{i.name}{i.qty > 1 && <span className="kot-s"> @{rupees(i.unit)}</span>}</td>
              <td className="kot-r">{rupees(i.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {job.entry.note && <p className="kot-b">Note: {job.entry.note}</p>}
      <hr />
      {(t.discount || t.gst) && <p className="kot-row"><span>Subtotal</span><span>{rupees(t.listed)}</span></p>}
      {t.discount && <p className="kot-row"><span>{t.discount.name}</span><span>−{rupees(t.discount.amount)}</span></p>}
      {t.gst && <p className="kot-row"><span>{t.gst.label}{t.gst.added ? "" : " (in total)"}</span><span>{t.gst.added ? "+" : ""}{rupees(t.gst.amount)}</span></p>}
      <p className="kot-row kot-b kot-total"><span>{job.paidWords ?? (t.voided ? "Refunded to card" : "Paid by card")}</span><span>{rupees(t.total)}</span></p>
      {job.staffName && <p className="kot-c kot-s">Served by {job.staffName}</p>}
      <Powered />
    </section>
  );
}

function BillTicket({ job }: { job: FoodBillJob }) {
  const { bill } = job;
  const gst = Math.round(bill.parts.reduce((s, p) => s + (p.tax?.gst ?? 0), 0) * 100) / 100;
  const added = bill.parts.some((p) => p.tax && p.tax.gst > 0 && !p.tax.inclusive);
  const discounts = [...new Set(bill.parts.map((p) => p.discount?.name).filter(Boolean))];
  return (
    <section className="kot-ticket">
      <p className="kot-c kot-b">{job.eventTitle}</p>
      <p className="kot-c kot-s">{bill.boothName ?? "Food counter"} · customer copy</p>
      <hr />
      {bill.refund && <p className="kot-c kot-big">*** CANCELLED ***</p>}
      <p className="kot-c kot-s">Bill</p>
      <p className="kot-c kot-no">#{bill.billNo}</p>
      <p className="kot-c kot-s">{when(bill.createdAt)}{bill.guestName ? ` · ${bill.guestName}` : ""}</p>
      {bill.parts.map((p) => (
        <div key={p.id}>
          <hr />
          <p className="kot-row kot-b"><span>{p.boothName}</span><span>Order #{p.orderNo}</span></p>
          <table>
            <tbody>
              {p.items.map((i, n) => (
                <tr key={n}>
                  <td className="kot-qty">{i.qty} ×</td>
                  <td>{i.name}</td>
                  <td className="kot-r">{rupees(Math.round(i.qty * i.unitPrice * 100) / 100)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      {bill.note && <p className="kot-b">Note: {bill.note}</p>}
      <hr />
      {(bill.discount > 0 || added) && <p className="kot-row"><span>Items</span><span>{rupees(bill.listed)}</span></p>}
      {bill.discount > 0 && <p className="kot-row"><span>{discounts.length === 1 ? discounts[0] : "Discount"}</span><span>−{rupees(bill.discount)}</span></p>}
      {gst > 0 && <p className="kot-row"><span>GST{added ? "" : " (in total)"}</span><span>{added ? "+" : ""}{rupees(gst)}</span></p>}
      <p className="kot-row kot-b kot-total"><span>{bill.refund ? `Cancelled · ${paidBy(bill)} back` : `Paid · ${paidBy(bill)}`}</span><span>{rupees(bill.total)}</span></p>
      <p className="kot-c kot-s">Collect each order from its stall with this bill.</p>
      {job.staffName && <p className="kot-c kot-s">Billed by {job.staffName}</p>}
      <Powered />
    </section>
  );
}

/** The paper tickets are made for: an 80 mm roll, whose print head covers the middle 72 mm. */
const PAPER_MM = 80;
const SIDE_MM = 4;
const END_MM = 2;

/**
 * The page to ask the printer for. Without a size the browser uses the device's own default (often A4), which a
 * receipt printer may refuse. CSS has no "as long as it needs", so the length is the tallest ticket's; never
 * shorter than the width, or the browser would treat the page as landscape and turn it.
 */
export function kotPageCss(tallestPx: number) {
  const length = Math.max(PAPER_MM + 1, Math.ceil((tallestPx * 25.4) / 96) + 2 * END_MM + 1);
  return `@page { size: ${PAPER_MM}mm ${length}mm; margin: ${END_MM}mm ${SIDE_MM}mm; }`;
}

const PRINT_CSS = `
/* On screen: out of sight, but laid out at the printed width so its height can be measured. */
#kot-print-root { position: fixed; top: 0; left: -10000px; visibility: hidden; pointer-events: none; }
@media print {
  body > *:not(#kot-print-root) { display: none !important; }
  #kot-print-root { position: static; visibility: visible; }
  #kot-print-root .kot-ticket { break-after: page; page-break-after: always; }
  #kot-print-root .kot-ticket:last-child { break-after: auto; page-break-after: auto; }
}
#kot-print-root { color: #000; background: #fff; font: 12px/1.35 ui-monospace, Menlo, Consolas, monospace; width: ${PAPER_MM - 2 * SIDE_MM}mm; max-width: 100%; }
#kot-print-root .kot-ticket { padding: 1mm 0 3mm; }
#kot-print-root p { margin: 0; }
#kot-print-root hr { border: 0; border-top: 1px dashed #000; margin: 4px 0; }
#kot-print-root table { width: 100%; border-collapse: collapse; }
#kot-print-root td { vertical-align: top; padding: 1px 0; }
#kot-print-root .kot-qty { white-space: nowrap; padding-right: 4px; font-weight: 700; }
#kot-print-root .kot-r { text-align: right; white-space: nowrap; padding-left: 4px; }
#kot-print-root .kot-c { text-align: center; }
#kot-print-root .kot-b { font-weight: 700; }
#kot-print-root .kot-s { font-size: 10px; }
#kot-print-root .kot-no { font-size: 32px; font-weight: 800; line-height: 1.1; }
#kot-print-root .kot-big { font-size: 18px; font-weight: 800; }
#kot-print-root .kot-row { display: flex; justify-content: space-between; gap: 6px; }
#kot-print-root .kot-total { font-size: 14px; margin-top: 2px; }
#kot-print-root .kot-by { margin-top: 6px; padding-top: 3px; border-top: 1px dashed #000; }
`;

/**
 * `print(job)` renders the ticket(s) into a print-only node and opens the print dialog; `node` must be
 * rendered somewhere by the screen using it. Copies print as separate tickets (one cut each).
 * `printAll` sends several tickets in ONE print job (a food-counter bill: the customer's copy, then a
 * kitchen ticket per stall), because browsers drop print dialogs opened one after another.
 */
export function useKotPrinter() {
  const [jobs, setJobs] = useState<PrintJob[] | null>(null);
  const page = useRef<HTMLStyleElement>(null);
  const printAll = useCallback((next: PrintJob[]) => {
    if (!next.length) return;
    flushSync(() => setJobs(next));
    if (page.current) {
      const tickets = page.current.parentElement!.querySelectorAll(".kot-ticket");
      page.current.textContent = kotPageCss(Math.max(...Array.from(tickets, (t) => t.getBoundingClientRect().height)));
    }
    window.print();
  }, []);
  const print = useCallback((next: KotJob) => printAll([{ kot: next }]), [printAll]);
  const node =
    jobs && typeof document !== "undefined"
      ? createPortal(
          <div id="kot-print-root" aria-hidden>
            <style>{PRINT_CSS}</style>
            <style ref={page} />
            {jobs.flatMap((j, n) => ("bill" in j ? [<BillTicket key={`b${n}`} job={j.bill} />] : Array.from({ length: Math.max(1, j.kot.booth.kotCopies) }, (_, i) => <Ticket key={`${n}-${i}`} job={j.kot} copy={i + 1} />)))}
          </div>,
          document.body,
        )
      : null;
  return { print, printAll, node };
}
