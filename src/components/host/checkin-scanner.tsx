"use client";

import { AnimatePresence, m } from "motion/react";
import Link from "next/link";
import { useState } from "react";
import { Camera, CameraOff, CircleAlert, CircleCheck, Clock, ScanLine, Users } from "lucide-react";
import { useCheckIn, type CheckInResult } from "@/lib/api/host-hooks";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { LOOKUP_HINT, readQuery } from "@/lib/ops/lookup";
import { formatRange } from "@/lib/time";
import { cn, SITE_NAME } from "@/lib/utils";
import { bookingCodeFromQr, useQrCamera, type CameraState } from "./use-qr-camera";


const CAMERA_HINT: Record<CameraState, string> = {
  idle: "Point the camera at the QR code on the guest's ticket",
  starting: "Starting the camera…",
  scanning: "Looking for a QR code…",
  unsupported: "This browser can't scan QR codes. Type the booking ID or mobile number below instead.",
  denied: "Camera access is blocked. Allow it in your browser settings, or type the booking ID or mobile number below.",
  error: "Couldn't start the camera. Type the booking ID or mobile number below instead.",
};

type Done = Exclude<CheckInResult, { result: "choose" }>;

const TONE: Record<Done["result"], { cls: string; icon: typeof CircleCheck; title: string }> = {
  ok: { cls: "border-free/30 bg-free-tint text-free", icon: CircleCheck, title: "Checked in" },
  already: { cls: "border-line bg-warn-tint text-warn", icon: CircleAlert, title: "Already checked in" },
  early: { cls: "border-line bg-warn-tint text-warn", icon: Clock, title: "Not today" },
  invalid: { cls: "border-danger-line bg-danger-tint text-danger", icon: CircleAlert, title: "Can't check in" },
};

/**
 * Check guests in by their ticket QR (camera or a handheld scanner typing into the box), their booking ID in any form,
 * or their mobile number (lib/ops/lookup.ts). A number with several bookings on lists them to pick from.
 * `listingId`: the event workspace's scanner, which only accepts that event's tickets.
 */
export function CheckInScanner({ listingId }: { listingId?: string } = {}) {
  const [code, setCode] = useState("");
  const [unread, setUnread] = useState(false);
  const [history, setHistory] = useState<Done[]>([]);
  const checkIn = useCheckIn(listingId);
  const last = checkIn.data;

  /** A booking ID or a 10-digit number, as the server reads it. */
  const send = (value: string) =>
    checkIn.mutate(value, {
      onSuccess: (r) => {
        setCode("");
        if (r.result === "choose") return;
        setHistory((h) => [r, ...h].slice(0, 8));
        if ("vibrate" in navigator) navigator.vibrate(r.result === "ok" ? 60 : [40, 60, 40]);
      },
    });
  /** What was typed or scanned: sent once it reads as a booking ID or a mobile number, else what to type is shown. */
  const run = (typed: string) => {
    if (!typed.trim()) return;
    const q = readQuery(typed);
    setUnread(!q);
    if (q) send(q.value);
  };

  const { videoRef, state: cameraState, start: startCamera, stop: stopCamera } = useQrCamera((value) => {
    const c = bookingCodeFromQr(value);
    if (c) run(c);
    else toast.error(`That QR code isn't a ${SITE_NAME} ticket`);
  });
  const live = cameraState === "scanning" || cameraState === "starting";

  return (
    <div className="flex flex-col gap-5">
      <div className="relative aspect-square overflow-hidden rounded-[28px] bg-feature">
        <video ref={videoRef} muted playsInline className={cn("absolute inset-0 size-full object-cover transition-opacity", live ? "opacity-100" : "opacity-0")} aria-hidden />
        <div className="absolute inset-[18%] rounded-3xl" aria-hidden>
          {["left-0 top-0 border-l-4 border-t-4 rounded-tl-3xl", "right-0 top-0 border-r-4 border-t-4 rounded-tr-3xl", "left-0 bottom-0 border-l-4 border-b-4 rounded-bl-3xl", "right-0 bottom-0 border-r-4 border-b-4 rounded-br-3xl"].map((c) => (
            <span key={c} className={cn("absolute size-12 border-white", c)} />
          ))}
          <AnimatePresence>
            {cameraState === "scanning" && (
              <m.span
                initial={{ top: "5%", opacity: 0 }}
                animate={{ top: ["5%", "92%", "5%"], opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
                className="absolute inset-x-3 h-0.5 rounded-full bg-brand-soft shadow-[0_0_16px_4px_rgb(255_138_51/0.6)]"
              />
            )}
          </AnimatePresence>
        </div>
        <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-3 p-5 text-center text-white">
          <p className="text-sm text-feature-muted [text-shadow:0_1px_4px_rgba(0,0,0,.5)]" aria-live="polite">
            {CAMERA_HINT[cameraState]}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {live ? (
              <Button variant="onDark" onClick={stopCamera}>
                <CameraOff className="size-4" /> Stop camera
              </Button>
            ) : (
              <Button variant="onDark" onClick={startCamera} disabled={cameraState === "unsupported"}>
                <Camera className="size-4" /> Scan with camera
              </Button>
            )}
          </div>
        </div>
        {!live && <ScanLine className="absolute left-1/2 top-1/2 size-14 -translate-x-1/2 -translate-y-1/2 text-white/15" aria-hidden />}
      </div>

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(code);
        }}
      >
        <label className="flex-1">
          <span className="sr-only">Booking ID or mobile number</span>
          <input
            value={code}
            onChange={(e) => {
              setCode(e.target.value.toUpperCase());
              setUnread(false);
            }}
            placeholder="Booking ID (LCL…) or mobile number"
            className="h-14 w-full rounded-2xl border border-line-strong bg-surface px-4 font-mono text-lg uppercase tracking-wider outline-none placeholder:font-sans placeholder:text-base placeholder:normal-case placeholder:tracking-normal focus:border-brand focus:shadow-[0_0_0_4px_var(--color-tint)]"
            autoCapitalize="characters"
            autoComplete="off"
          />
        </label>
        <Button type="submit" size="lg" loading={checkIn.isPending} disabled={!code.trim()}>
          Check in
        </Button>
      </form>
      {unread ? <p className="text-sm text-danger">{LOOKUP_HINT}.</p> : checkIn.error && <p className="text-sm text-danger">{checkIn.error.message}</p>}

      {last?.result === "choose" && (
        <section className="rounded-2xl border border-line bg-surface p-4" role="status">
          <p className="flex items-center gap-2 font-semibold">
            <Users className="size-5 shrink-0 text-brand" aria-hidden /> {last.message}
          </p>
          <ul className="mt-3 divide-y divide-line">
            {last.choices.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0 text-sm">
                  <p className="truncate font-semibold">
                    {c.customer} · <span className="font-mono text-muted">{c.code}</span>
                  </p>
                  <p className="truncate text-ink-2">
                    {c.label} · {c.title}
                  </p>
                  <p className="text-muted">
                    {c.whenLabel.split(" · ")[0]} · {formatRange(c.startsAt, c.endsAt)}
                    {c.status === "checked_in" && " · already checked in"}
                  </p>
                </div>
                <Button size="sm" variant={c.status === "checked_in" ? "secondary" : "primary"} loading={checkIn.isPending && checkIn.variables === c.code} onClick={() => send(c.code)}>
                  {c.status === "checked_in" ? "Show" : "Check in"}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <AnimatePresence mode="wait">
        {last && last.result !== "choose" && (
          <m.div key={last.booking.id + last.result + history.length} initial={{ opacity: 0, scale: 0.97, y: 8 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0 }} className={cn("flex gap-3 rounded-2xl border p-4", TONE[last.result].cls)} role="status">
            {(() => {
              const I = TONE[last.result].icon;
              return <I className="mt-0.5 size-6 shrink-0" />;
            })()}
            <div className="min-w-0 text-ink">
              <p className={cn("text-lg font-semibold", TONE[last.result].cls.split(" ").pop())}>{TONE[last.result].title}</p>
              <p className="font-semibold">{last.booking.customer}</p>
              <p className="text-sm text-ink-2">
                {last.booking.label} · {last.booking.title}
              </p>
              <p className="text-sm text-muted">
                {last.booking.whenLabel.split(" · ")[0]} · {formatRange(last.booking.startsAt, last.booking.endsAt)} · <span className="font-mono">{last.booking.code}</span>
              </p>
              <p className="mt-1 text-sm font-semibold">{last.message}</p>
            </div>
          </m.div>
        )}
      </AnimatePresence>

      {history.length > 1 && (
        <section>
          <p className="mb-2 text-xs font-medium text-muted">This session</p>
          <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
            {history.slice(1).map((h, i) => (
              <li key={i} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <span className="truncate">
                  {h.booking.customer} · <span className="font-mono text-muted">{h.booking.code}</span>
                </span>
                <span className={cn("shrink-0 font-semibold", h.result === "ok" ? "text-free" : "text-warn")}>{TONE[h.result].title}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <Link href="/host/bookings?when=today" className="text-sm font-semibold text-brand">
        See today&apos;s full list →
      </Link>
    </div>
  );
}
