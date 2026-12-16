"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, FileUp, Info, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Select } from "@/components/ui/select";
import { Sheet } from "@/components/ui/sheet";
import { api, ApiError } from "@/lib/api/client";
import { IMPORT_PAYMENT_LABEL, MAX_IMPORT_BYTES, MAX_IMPORT_ROWS, type ImportPayment } from "@/lib/imports/booking-sheet";
import { decodeCsv, toCsv } from "@/lib/imports/csv";
import { formatINR } from "@/lib/pricing";
import { cn } from "@/lib/utils";
import type { ImportPlan, ImportResult, PlannedRow } from "@/services/booking-import";

/** Common places tickets are sold, one tap to fill in. */
const SOURCES = ["BookMyShow", "District", "Paytm Insider", "Instagram", "WhatsApp", "Box office", "Guest list"];
const PAYMENTS: [ImportPayment | "", string][] = [
  ["", "Paid where they were sold (or free when the amount is ₹0)"],
  ["cash", "Cash"],
  ["upi", "UPI"],
  ["card", "Card"],
  ["complimentary", "Free (guest list, invites)"],
];
const SHOWN = 200;

type Filter = "all" | "error" | "warning" | "skip";
const newImportId = () => `imp_${Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b % 36).toString(36)).join("")}`;

function download(name: string, csv: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function BookingImport({ listingId, title, bookingsHref, canChangeSettings }: { listingId: string; title: string; bookingsHref: string; canChangeSettings: boolean }) {
  const [source, setSource] = useState("");
  const [payment, setPayment] = useState<ImportPayment | "">("");
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [fileProblem, setFileProblem] = useState<string | null>(null);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [importId, setImportId] = useState(newImportId);
  const [acceptWarnings, setAcceptWarnings] = useState(false);
  const [notify, setNotify] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const inputRef = useRef<HTMLInputElement>(null);
  const defaults = { source: source.trim() || null, payment: payment || null };

  const check = useCallback(
    async (f: { name: string; text: string }, d: { source: string | null; payment: ImportPayment | null }, signal?: AbortSignal) => {
      setChecking(true);
      setCheckError(null);
      try {
        const r = await api<{ plan: ImportPlan }>(`/api/host/listings/${listingId}/import`, { body: { action: "check", csv: f.text, defaults: d }, signal });
        setPlan(r.plan);
        // A new check is a new import: what the organiser approves next is this file as checked now.
        setImportId(newImportId());
        setAcceptWarnings(false);
        setImportError(null);
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        setPlan(null);
        setCheckError(e instanceof ApiError ? e.message : "Couldn't check the file. Try again.");
      } finally {
        if (!signal?.aborted) setChecking(false);
      }
    },
    [listingId],
  );

  // Check again when the defaults change (rows without their own Source or Payment use them).
  const dSource = defaults.source;
  const dPayment = defaults.payment;
  useEffect(() => {
    if (!file || result) return;
    const ctl = new AbortController();
    const t = setTimeout(() => void check(file, { source: dSource, payment: dPayment }, ctl.signal), 400);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [file, dSource, dPayment, check, result]);

  async function pick(f: File | undefined) {
    setFileProblem(null);
    setPlan(null);
    setResult(null);
    setFilter("all");
    if (!f) return;
    if (/\.(xlsx|xls|numbers|ods)$/i.test(f.name)) {
      setFile(null);
      setFileProblem("That's a spreadsheet file. Save it as CSV first: in Excel, File → Save As → “CSV UTF-8”; in Google Sheets, File → Download → CSV.");
      return;
    }
    if (f.size > MAX_IMPORT_BYTES) {
      setFile(null);
      setFileProblem(`The file is ${(f.size / 1024 / 1024).toFixed(1)} MB; one import takes up to 2 MB (${MAX_IMPORT_ROWS} rows). Split it into smaller files.`);
      return;
    }
    const text = decodeCsv(await f.arrayBuffer());
    if (text.includes("\u0000")) {
      setFile(null);
      setFileProblem("That doesn't look like a CSV file. Save the sheet as CSV and upload that.");
      return;
    }
    setFile({ name: f.name, text });
  }

  function reset() {
    setFile(null);
    setPlan(null);
    setResult(null);
    setNotify(false);
    setAcceptWarnings(false);
    setImportError(null);
    setFilter("all");
    if (inputRef.current) inputRef.current.value = "";
  }

  async function runImport() {
    if (!file || !plan) return;
    setImporting(true);
    setImportError(null);
    try {
      const r = await api<{ result: ImportResult }>(`/api/host/listings/${listingId}/import`, {
        body: { action: "import", csv: file.text, fileName: file.name, defaults, importId, expect: { ready: plan.summary.ready, amount: plan.summary.amount }, acceptWarnings, notify },
      });
      setResult(r.result);
      setConfirming(false);
    } catch (e) {
      setConfirming(false);
      setImportError(e instanceof ApiError ? e.message : "Couldn't import. Nothing was imported; try again.");
      // Stock or earlier imports changed: show the file as it checks now.
      if (e instanceof ApiError && (e.code === "import_changed" || e.code === "import_errors")) void check(file, defaults);
    } finally {
      setImporting(false);
    }
  }

  const s = plan?.summary;
  const blocked = !plan || plan.fileErrors.length > 0 || (s?.errors ?? 0) > 0 || (s?.ready ?? 0) === 0;
  const needsAck = (s?.warnings ?? 0) > 0;
  const canImport = !blocked && (!needsAck || acceptWarnings) && !checking;
  const rows = plan?.rows.filter((r) => filter === "all" || (filter === "warning" ? r.status === "ready" && r.warnings.length > 0 : r.status === filter)) ?? [];

  const errorsCsv = () =>
    download(
      `${file?.name.replace(/\.csv$/i, "") ?? "bookings"}-errors.csv`,
      toCsv([["Line", "Name", "Mobile", "What to fix"], ...(plan?.rows ?? []).filter((r) => r.status === "error").map((r) => [r.line, r.name, r.phone ?? "", r.errors.join("; ")])]),
    );
  const resultsCsv = () => {
    if (!plan || !result) return;
    const byLine = new Map(result.bookings.map((b) => [b.line, b]));
    download(
      `${file?.name.replace(/\.csv$/i, "") ?? "bookings"}-imported.csv`,
      toCsv([
        ["Line", "Name", "Mobile", "Booking ID", "Result"],
        ...plan.rows.map((r) => {
          const b = byLine.get(r.line);
          return [r.line, r.name, r.phone ?? "", b?.code ?? r.skipped?.code ?? "", b ? "Imported" : r.skipped ? "Already imported: skipped" : "Not imported"];
        }),
      ]),
    );
  };

  if (result) {
    return (
      <div className="flex flex-col gap-5">
        <Header title={title} bookingsHref={bookingsHref} />
        <section className="flex flex-col gap-4 rounded-[20px] border border-line bg-surface p-5 md:p-6">
          <p className="flex items-center gap-2 text-lg font-semibold">
            <CheckCircle2 className="size-6 text-free" aria-hidden /> {result.repeated ? "Already imported" : "Imported"}: {result.created} {result.created === 1 ? "booking" : "bookings"}
          </p>
          <ul className="flex flex-col gap-1 text-sm text-ink-2">
            {result.skipped > 0 && <li>{result.skipped} {result.skipped === 1 ? "row was" : "rows were"} already imported earlier and skipped.</li>}
            <li>{result.messaging > 0 ? `Booking confirmations are being sent to ${result.messaging} ${result.messaging === 1 ? "guest" : "guests"}.` : "No messages were sent to guests."}</li>
            <li>Guests can sign in with their mobile number to see their tickets. At the gate, staff find them by mobile number or booking ID.</li>
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button onClick={resultsCsv} variant="secondary" size="sm">
              <Download className="size-4" /> Download booking IDs (CSV)
            </Button>
            <Button asChild size="sm">
              <Link href={bookingsHref}>See bookings</Link>
            </Button>
            <Button onClick={reset} variant="ghost" size="sm">
              Import another file
            </Button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <Header title={title} bookingsHref={bookingsHref} />

      <Step n={1} title="Download the sheet for this event">
        <p className="text-sm text-ink-2">One row per booking: the guest&apos;s name and mobile number, and how many of each ticket. Amount paid, Payment, Source, Reference (that site&apos;s order number) and Notes are optional.</p>
        <ul className="list-disc pl-5 text-[13px] text-muted">
          <li>Keep the headings as they are. Blank rows and rows starting with # are ignored.</li>
          <li>In Excel, format the Mobile and Reference columns as Text before pasting, or long numbers get shortened.</li>
          <li>Without an amount, a row is priced at the ticket prices. Add-ons need entry for the same day (in that row, another row for the same mobile, or a booking they already have).</li>
        </ul>
        <div>
          <Button asChild variant="secondary" size="sm">
            <a href={`/api/host/listings/${listingId}/import/template`} download>
              <FileSpreadsheet className="size-4" /> Download template (CSV)
            </a>
          </Button>
        </div>
      </Step>

      <Step n={2} title="Where were they sold, and how were they paid?">
        <label className="flex max-w-md flex-col gap-1">
          <span className="text-xs text-muted">Source (for rows without their own)</span>
          <input value={source} onChange={(e) => setSource(e.target.value.slice(0, 60))} placeholder="e.g. BookMyShow" className="h-10 rounded-xl border border-line-strong bg-surface px-3 text-sm outline-none focus:border-brand" />
        </label>
        <div className="flex flex-wrap gap-1.5">
          {SOURCES.map((x) => (
            <Chip key={x} active={source === x} onClick={() => setSource(source === x ? "" : x)} className="h-8 text-[13px]">
              {x}
            </Chip>
          ))}
        </div>
        <label className="flex max-w-md flex-col gap-1">
          <span className="text-xs text-muted">Payment (for rows without their own)</span>
          <Select value={payment} onChange={(v) => setPayment(v as ImportPayment | "")} className="h-10 rounded-xl border border-line-strong bg-surface px-3 text-sm" aria-label="Payment">
            {PAYMENTS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
        </label>
        <p className="text-[13px] text-muted">Imported bookings are never part of your tonite payouts or a staff member&apos;s handover. Reports and Live stats list them as Imported, by where they were sold and how they were paid.</p>
      </Step>

      <Step n={3} title="Upload the filled-in sheet">
        <label
          className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-line-strong px-4 py-8 text-center hover:border-brand"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void pick(e.dataTransfer.files[0]);
          }}
        >
          <FileUp className="size-6 text-muted" aria-hidden />
          <span className="text-sm font-semibold">{file ? file.name : "Choose a CSV file, or drop it here"}</span>
          <span className="text-xs text-muted">Up to {MAX_IMPORT_ROWS} rows (2 MB)</span>
          <input ref={inputRef} type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} />
        </label>
        {fileProblem && <Problem>{fileProblem}</Problem>}
        {checkError && <Problem>{checkError}</Problem>}
        {checking && <p className="text-sm text-muted" aria-live="polite">Checking every row…</p>}
      </Step>

      {plan && (
        <Step n={4} title="Check what will be imported">
          {plan.fileErrors.map((e) => (
            <Problem key={e}>{e}</Problem>
          ))}
          {plan.fileWarnings.map((w) => (
            <Warning key={w}>{w}</Warning>
          ))}
          {s && !plan.fileErrors.length && (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                <Tile label="Rows" value={s.rows} />
                <Tile label="Ready" value={s.ready} tone="good" />
                <Tile label="With errors" value={s.errors} tone={s.errors ? "bad" : undefined} />
                <Tile label="Already imported" value={s.skipped} />
                <Tile label="Tickets" value={s.tickets} />
                <Tile label="Amount" value={formatINR(s.amount, { free: "₹0" })} />
              </div>
              {s.errors > 0 && (
                <div className="flex flex-col gap-3 rounded-2xl bg-urgent-tint p-3 text-sm text-urgent sm:flex-row sm:items-center">
                  <p className="flex flex-1 items-start gap-2">
                    <XCircle className="size-5 shrink-0" aria-hidden />
                    <span>
                      {s.errors} {s.errors === 1 ? "row has" : "rows have"} errors. Nothing is imported until every row is right: fix them in your sheet and upload it again.
                    </span>
                  </p>
                  <Button variant="secondary" size="sm" onClick={errorsCsv} className="self-start sm:self-auto">
                    <Download className="size-4" /> Rows to fix (CSV)
                  </Button>
                </div>
              )}
              <div className="flex flex-wrap gap-1.5">
                <Chip active={filter === "all"} onClick={() => setFilter("all")} className="h-8 text-[13px]">All {s.rows}</Chip>
                {s.errors > 0 && <Chip active={filter === "error"} onClick={() => setFilter("error")} className="h-8 text-[13px]">Errors {s.errors}</Chip>}
                {s.warnings > 0 && <Chip active={filter === "warning"} onClick={() => setFilter("warning")} className="h-8 text-[13px]">Warnings {s.warnings}</Chip>}
                {s.skipped > 0 && <Chip active={filter === "skip"} onClick={() => setFilter("skip")} className="h-8 text-[13px]">Already imported {s.skipped}</Chip>}
              </div>
              <RowsTable rows={rows.slice(0, SHOWN)} />
              {rows.length > SHOWN && <p className="text-xs text-muted">Showing the first {SHOWN} of {rows.length}.</p>}
            </>
          )}
        </Step>
      )}

      {plan && s && !plan.fileErrors.length && s.errors === 0 && (
        <Step n={5} title="Import">
          {s.ready === 0 ? (
            <p className="text-sm text-ink-2">{s.skipped ? "Every row in this file has already been imported. Nothing to do." : "There are no rows to import."}</p>
          ) : (
            <>
              {needsAck && (
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" checked={acceptWarnings} onChange={(e) => setAcceptWarnings(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-brand" />
                  <span>
                    I&apos;ve read the {s.warnings} {s.warnings === 1 ? "warning" : "warnings"} above. Import {s.warnings === 1 ? "that row" : "those rows"} anyway.
                  </span>
                </label>
              )}
              <label className={cn("flex items-start gap-2 text-sm", !plan.messages.allowed && "opacity-60")}>
                <input type="checkbox" checked={notify && plan.messages.allowed} disabled={!plan.messages.allowed} onChange={(e) => setNotify(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-brand" />
                <span className="flex flex-col gap-0.5">
                  <span className="font-semibold">Send booking confirmations to guests</span>
                  {plan.messages.allowed ? (
                    <span className="text-[13px] text-muted">
                      {plan.messages.guests} {plan.messages.guests === 1 ? "guest gets" : "guests get"} their booking and ticket QR by SMS or WhatsApp
                      {plan.messages.emails ? `, and ${plan.messages.emails} by email too` : ""}. Leave it off if they already have tickets from where they bought.
                    </span>
                  ) : (
                    <span className="text-[13px] text-muted">
                      {plan.messages.reason}{" "}
                      {canChangeSettings && (
                        <Link href="/host/settings" className="font-semibold text-brand underline-offset-4 hover:underline">
                          Settings
                        </Link>
                      )}
                    </span>
                  )}
                </span>
              </label>
              {importError && <Problem>{importError}</Problem>}
              <div>
                <Button onClick={() => setConfirming(true)} disabled={!canImport}>
                  Import {s.ready} {s.ready === 1 ? "booking" : "bookings"}
                </Button>
              </div>
            </>
          )}
        </Step>
      )}

      <Sheet open={confirming} onOpenChange={(o) => !importing && setConfirming(o)} title={`Import ${s?.ready ?? 0} ${s?.ready === 1 ? "booking" : "bookings"}?`} description={title}>
        {s && (
          <div className="flex flex-col gap-4 pb-2">
            <ul className="flex flex-col gap-1.5 text-sm text-ink-2">
              <li>
                {s.tickets} {s.tickets === 1 ? "ticket" : "tickets"}, {formatINR(s.amount, { free: "₹0" })} in all, as confirmed bookings{defaults.source ? ` (source: ${defaults.source} unless a row says otherwise)` : ""}.
              </li>
              {s.skipped > 0 && <li>{s.skipped} already imported {s.skipped === 1 ? "row is" : "rows are"} skipped.</li>}
              <li className="font-semibold">{notify && plan?.messages.allowed ? `Confirmations will be sent to ${plan.messages.guests} ${plan.messages.guests === 1 ? "guest" : "guests"}.` : "No messages will be sent to guests."}</li>
              <li>To undo, cancel the bookings one by one from Bookings.</li>
            </ul>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" onClick={() => setConfirming(false)} disabled={importing}>
                Back
              </Button>
              <Button onClick={() => void runImport()} loading={importing}>
                Yes, import {s.ready}
              </Button>
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
}

function Header({ title, bookingsHref }: { title: string; bookingsHref: string }) {
  return (
    <div className="flex flex-col gap-1">
      <Link href={bookingsHref} className="text-sm font-semibold text-muted hover:text-ink">
        ← Bookings
      </Link>
      <h1 className="text-2xl font-bold tracking-tight">Import bookings</h1>
      <p className="max-w-2xl text-sm text-ink-2">
        Bring in tickets for {title} sold elsewhere: another ticketing site, the box office, a guest list. Each row becomes a confirmed booking under the guest&apos;s mobile number, checked in at the gate like any other.
      </p>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-[20px] border border-line bg-surface p-5 md:p-6">
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <span className="grid size-6 place-items-center rounded-full bg-tint text-xs font-bold text-brand-ink">{n}</span>
        {title}
      </h2>
      {children}
    </section>
  );
}

function Problem({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="flex items-start gap-2 rounded-xl bg-urgent-tint px-3 py-2 text-sm text-urgent">
      <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden /> <span>{children}</span>
    </p>
  );
}
function Warning({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-xl bg-warn-tint px-3 py-2 text-sm text-warn">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> <span>{children}</span>
    </p>
  );
}

function Tile({ label, value, tone }: { label: string; value: number | string; tone?: "good" | "bad" }) {
  return (
    <div className={cn("rounded-2xl border border-line px-3 py-2", tone === "bad" && "border-transparent bg-urgent-tint text-urgent", tone === "good" && "border-transparent bg-free-tint text-free")}>
      <p className="text-xs font-semibold opacity-80">{label}</p>
      <p className="text-lg font-bold tabular-nums">{value}</p>
    </div>
  );
}

const PAY_SHORT: Record<ImportPayment, string> = { ...IMPORT_PAYMENT_LABEL, online: "Paid where sold" };

function RowsTable({ rows }: { rows: PlannedRow[] }) {
  if (!rows.length) return <p className="text-sm text-muted">No rows here.</p>;
  const contact = (r: PlannedRow) => [r.phone, r.email].filter(Boolean).join(" · ") || "—";
  const tickets = (r: PlannedRow) => (
    <>
      {r.lines.length ? r.lines.map((l) => <p key={l.ticketTypeId}>{`${l.qty} × ${l.label}`}</p>) : "—"}
      {r.date && <p className="text-xs text-muted">{r.date}</p>}
    </>
  );
  const tone = (r: PlannedRow) => cn(r.status === "error" && "bg-urgent-tint/40", r.status === "skip" && "text-muted");
  return (
    <>
      {/* Phones: one card per row, what's wrong right under the guest. */}
      <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line md:hidden">
        {rows.map((r) => (
          <li key={r.line} className={cn("flex flex-col gap-1.5 px-3 py-2.5 text-sm", tone(r))}>
            <div className="flex items-baseline justify-between gap-3">
              <p className="min-w-0 break-words font-semibold">{r.name || "—"}</p>
              <span className="shrink-0 text-xs tabular-nums text-muted">Line {r.line}</span>
            </div>
            <p className="-mt-1 break-all text-xs text-muted">{contact(r)}</p>
            <Check r={r} />
            <div>{tickets(r)}</div>
            <p className="break-words text-xs text-muted">
              <span className="font-semibold tabular-nums text-ink">{formatINR(r.amount, { free: "₹0" })}</span> · {PAY_SHORT[r.payment]} · {r.source ?? "No source"}
              {r.reference && <span className="font-mono"> · {r.reference}</span>}
            </p>
          </li>
        ))}
      </ul>
      <div className="hidden overflow-x-auto rounded-2xl border border-line md:block">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="bg-field/60 text-xs text-muted">
            <tr>
              <th className="px-3 py-2 font-semibold">Line</th>
              <th className="px-3 py-2 font-semibold">Guest</th>
              <th className="px-3 py-2 font-semibold">Tickets</th>
              <th className="px-3 py-2 font-semibold">Paid</th>
              <th className="px-3 py-2 font-semibold">Source</th>
              <th className="px-3 py-2 font-semibold">Check</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.line} className={cn("align-top", tone(r))}>
                <td className="px-3 py-2 tabular-nums text-muted">{r.line}</td>
                <td className="px-3 py-2">
                  <p className="font-semibold">{r.name || "—"}</p>
                  <p className="text-xs text-muted">{contact(r)}</p>
                </td>
                <td className="px-3 py-2">{tickets(r)}</td>
                <td className="whitespace-nowrap px-3 py-2">
                  <p className="tabular-nums">{formatINR(r.amount, { free: "₹0" })}</p>
                  <p className="text-xs text-muted">{PAY_SHORT[r.payment]}</p>
                </td>
                <td className="px-3 py-2">
                  <p>{r.source ?? "—"}</p>
                  {r.reference && <p className="font-mono text-xs text-muted">{r.reference}</p>}
                </td>
                <td className="px-3 py-2">
                  <Check r={r} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** Whether a row will be imported: skipped, its errors, or ready (with any warnings). */
function Check({ r }: { r: PlannedRow }) {
  const warnings = r.warnings.map((w) => (
    <p key={w} className="flex items-start gap-1.5 text-xs text-warn">
      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {w}
    </p>
  ));
  if (r.status === "skip")
    return (
      <p className="flex items-start gap-1.5 text-xs">
        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden /> Skipped: {r.skipped?.why}
      </p>
    );
  if (r.status === "error")
    return (
      <div>
        {r.errors.map((e) => (
          <p key={e} className="flex items-start gap-1.5 text-xs font-semibold text-urgent">
            <XCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {e}
          </p>
        ))}
        {warnings}
      </div>
    );
  return (
    <div>
      <p className="flex items-center gap-1.5 text-xs font-semibold text-free">
        <CheckCircle2 className="size-3.5" aria-hidden /> Ready
      </p>
      {warnings}
    </div>
  );
}
