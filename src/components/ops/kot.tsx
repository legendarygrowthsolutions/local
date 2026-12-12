"use client";

import { useCallback, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import type { Booth, LedgerEntry } from "@/contracts/festival";
import { gstRateLabel } from "@/lib/festival/gst";
import { rupees } from "./ui";

/**
 * Kitchen order tickets (KOT) for food stalls. The ticket is ordinary HTML printed with the browser's
 * print dialog to the device's default printer; a 58 / 80 mm thermal printer (USB, Bluetooth via the
 * OS, or RawBT on Android) prints it as a receipt. With Chrome started with `--kiosk-printing` there is
 * no dialog at all, which is what "Print every order" is meant for.
 */

export interface KotJob {
  entry: Pick<LedgerEntry, "orderNo" | "items" | "amount" | "tax" | "discount" | "note" | "createdAt" | "type">;
  booth: Pick<Booth, "name" | "vendor" | "kotCopies">;
  eventTitle: string;
  staffName: string | null;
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
      <p className="kot-row kot-b kot-total"><span>{t.voided ? "Refunded to card" : "Paid by card"}</span><span>{rupees(t.total)}</span></p>
      {job.staffName && <p className="kot-c kot-s">Served by {job.staffName}</p>}
    </section>
  );
}

const PRINT_CSS = `
#kot-print-root { display: none; }
@media print {
  @page { margin: 2mm; }
  body > *:not(#kot-print-root) { display: none !important; }
  #kot-print-root { display: block; color: #000; background: #fff; font: 12px/1.35 ui-monospace, Menlo, Consolas, monospace; width: 100%; max-width: 80mm; }
  #kot-print-root .kot-ticket { break-after: page; page-break-after: always; padding: 1mm 0 3mm; }
  #kot-print-root .kot-ticket:last-child { break-after: auto; page-break-after: auto; }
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
}`;

/**
 * `print(job)` renders the ticket(s) into a print-only node and opens the print dialog; `node` must be
 * rendered somewhere by the screen using it. Copies print as separate tickets (one cut each).
 */
export function useKotPrinter() {
  const [job, setJob] = useState<KotJob | null>(null);
  const print = useCallback((next: KotJob) => {
    flushSync(() => setJob(next));
    window.print();
  }, []);
  const node =
    job && typeof document !== "undefined"
      ? createPortal(
          <div id="kot-print-root" aria-hidden>
            <style>{PRINT_CSS}</style>
            {Array.from({ length: Math.max(1, job.booth.kotCopies) }, (_, i) => <Ticket key={i} job={job} copy={i + 1} />)}
          </div>,
          document.body,
        )
      : null;
  return { print, node };
}
