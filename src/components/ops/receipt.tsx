"use client";

import { useCallback, useState } from "react";
import { splitWords } from "@/lib/split-payment";
import { createPortal, flushSync } from "react-dom";
import { rupees } from "./ui";

/**
 * Customer receipts for counters that take money: a top-up at the recharge counter, a sale at the box
 * office. Printed like a kitchen ticket (see ./kot): ordinary HTML through the browser's print dialog
 * to the device's default printer (a 58 / 80 mm thermal printer prints it as a receipt; Chrome started
 * with `--kiosk-printing` prints with no dialog, which is what a booth's "print every time" is for).
 *
 * A booth's `receiptMode` decides when: "off" = never offered, "manual" = a Print receipt button after
 * each one, "auto" = printed straight away (the button stays, to print again).
 */
export interface ReceiptJob {
  /** "Recharge receipt", "Box office receipt". */
  title: string;
  eventTitle: string;
  boothName: string | null;
  staffName: string | null;
  /** ISO time of the transaction. */
  at: string;
  /** A booking code or a transaction reference, when there is one. */
  ref?: string | null;
  guest?: { name?: string | null; phone?: string | null; cardUid?: string | null };
  /** What was paid for. A top-up is one line ("Added to card"). Credits that cost nothing here (already paid online) can be listed with unitPrice 0. */
  lines: { name: string; qty: number; unitPrice: number }[];
  discount?: { name: string; amount: number } | null;
  /** Money taken from the guest for this receipt. */
  total: number;
  /** "cash" | "upi" | "card" | "split" | "complimentary". */
  method?: string | null;
  /** Method "split": the cash part of `total`; the rest was UPI. */
  cashPart?: number | null;
  /** The card's money balance afterwards, when the receipt is about a card. */
  balanceAfter?: number | null;
  note?: string | null;
}

const METHOD: Record<string, string> = { cash: "Cash", upi: "UPI", card: "Card", complimentary: "Complimentary" };

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });

/** Only the last four digits of a number are printed: a receipt gets left on tables. */
const maskPhone = (p: string) => (p.length > 4 ? `${"•".repeat(p.length - 4)}${p.slice(-4)}` : p);

/** What a receipt says. Exported for tests and for an on-screen preview. */
export function receiptLines(job: ReceiptJob) {
  const lines = job.lines.map((l) => ({ ...l, total: Math.round(l.qty * l.unitPrice * 100) / 100 }));
  const listed = Math.round(lines.reduce((s, l) => s + l.total, 0) * 100) / 100;
  return {
    lines,
    listed,
    discount: job.discount && job.discount.amount > 0 ? job.discount : null,
    total: job.total,
    method: job.method === "split" ? splitWords(job.cashPart, job.total) : job.method ? METHOD[job.method] ?? job.method : null,
    guest: [job.guest?.name || null, job.guest?.phone ? maskPhone(job.guest.phone) : null].filter(Boolean).join(" · ") || null,
    card: job.guest?.cardUid ?? null,
  };
}

function Receipt({ job }: { job: ReceiptJob }) {
  const r = receiptLines(job);
  return (
    <section className="rc-ticket">
      <p className="rc-c rc-b">{job.eventTitle}</p>
      {job.boothName && <p className="rc-c rc-s">{job.boothName}</p>}
      <hr />
      <p className="rc-c rc-b">{job.title}</p>
      <p className="rc-c rc-s">{when(job.at)}{job.ref ? ` · ${job.ref}` : ""}</p>
      {r.guest && <p className="rc-c rc-s">{r.guest}</p>}
      {r.card && <p className="rc-c rc-s">Card {r.card}</p>}
      <hr />
      <table>
        <tbody>
          {r.lines.map((l, n) => (
            <tr key={n}>
              <td className="rc-qty">{l.qty} ×</td>
              <td>{l.name}{l.qty > 1 && l.unitPrice > 0 && <span className="rc-s"> @{rupees(l.unitPrice)}</span>}</td>
              <td className="rc-r">{l.total > 0 ? rupees(l.total) : "Included"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {job.note && <p className="rc-s">Note: {job.note}</p>}
      <hr />
      {r.discount && <p className="rc-row"><span>Subtotal</span><span>{rupees(r.listed)}</span></p>}
      {r.discount && <p className="rc-row"><span>{r.discount.name}</span><span>−{rupees(r.discount.amount)}</span></p>}
      <p className="rc-row rc-b rc-total"><span>{r.method ? `Paid (${r.method})` : "Paid"}</span><span>{rupees(r.total)}</span></p>
      {job.balanceAfter != null && <p className="rc-row"><span>Card balance</span><span>{rupees(job.balanceAfter)}</span></p>}
      {job.staffName && <p className="rc-c rc-s">Served by {job.staffName}</p>}
      <p className="rc-c rc-s">Thank you</p>
    </section>
  );
}

const PRINT_CSS = `
#receipt-print-root { display: none; }
@media print {
  @page { margin: 2mm; }
  body > *:not(#receipt-print-root) { display: none !important; }
  #receipt-print-root { display: block; color: #000; background: #fff; font: 12px/1.35 ui-monospace, Menlo, Consolas, monospace; width: 100%; max-width: 80mm; }
  #receipt-print-root .rc-ticket { padding: 1mm 0 3mm; }
  #receipt-print-root p { margin: 0; }
  #receipt-print-root hr { border: 0; border-top: 1px dashed #000; margin: 4px 0; }
  #receipt-print-root table { width: 100%; border-collapse: collapse; }
  #receipt-print-root td { vertical-align: top; padding: 1px 0; }
  #receipt-print-root .rc-qty { white-space: nowrap; padding-right: 4px; font-weight: 700; }
  #receipt-print-root .rc-r { text-align: right; white-space: nowrap; padding-left: 4px; }
  #receipt-print-root .rc-c { text-align: center; }
  #receipt-print-root .rc-b { font-weight: 700; }
  #receipt-print-root .rc-s { font-size: 10px; }
  #receipt-print-root .rc-row { display: flex; justify-content: space-between; gap: 6px; }
  #receipt-print-root .rc-total { font-size: 14px; margin-top: 2px; }
}`;

/**
 * `print(job)` renders the receipt into a print-only node and opens the print dialog; `node` must be
 * rendered somewhere by the screen using it. A screen that also prints kitchen tickets renders both nodes:
 * each hides everything but itself while printing, and only one has content at a time.
 */
export function useReceiptPrinter() {
  const [job, setJob] = useState<ReceiptJob | null>(null);
  const print = useCallback((next: ReceiptJob) => {
    flushSync(() => setJob(next));
    window.print();
    // Cleared afterwards so a kitchen ticket printed next on the same screen isn't hidden by this node's print rule.
    setJob(null);
  }, []);
  const node =
    job && typeof document !== "undefined"
      ? createPortal(
          <div id="receipt-print-root" aria-hidden>
            <style>{PRINT_CSS}</style>
            <Receipt job={job} />
          </div>,
          document.body,
        )
      : null;
  return { print, node };
}
