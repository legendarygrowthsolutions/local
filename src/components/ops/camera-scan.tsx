"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Camera, X } from "lucide-react";
import { toast } from "sonner";
import { bookingCodeFromQr, useQrCamera, type CameraState } from "@/components/host/use-qr-camera";
import { cn } from "@/lib/utils";

const PROBLEM: Partial<Record<CameraState, string>> = {
  unsupported: "This browser can't use the camera. Type the booking ID or mobile number instead.",
  denied: "Camera access is blocked. Allow it in the browser settings, or type the booking ID or mobile number.",
  error: "Couldn't start the camera. Type the booking ID or mobile number instead.",
};

/**
 * "Scan QR with camera" for screens without a camera view of their own (box office, sell, card issue): staff on a phone
 * have no handheld scanner, so the phone's camera is how they read a ticket. Opens a full-screen viewfinder, hands the
 * booking ID over on the first good read and closes.
 */
export function CameraScanButton({ onCode, disabled, className, label = "Scan QR with camera" }: { onCode: (code: string) => void; disabled?: boolean; className?: string; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(true)}
        className={cn("flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface text-base font-semibold text-ink hover:border-brand disabled:opacity-50", className)}
      >
        <Camera className="size-5" aria-hidden /> {label}
      </button>
      {open && <Viewfinder onClose={() => setOpen(false)} onCode={(c) => (setOpen(false), onCode(c))} />}
    </>
  );
}

function Viewfinder({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  // The first good read wins; closing unmounts this, which stops the camera (useQrCamera's cleanup).
  const done = useRef(false);
  const { videoRef, state, start } = useQrCamera((value) => {
    const code = bookingCodeFromQr(value);
    if (!code) return void toast.error("That QR code isn't a ticket for this event");
    if (done.current) return;
    done.current = true;
    onCode(code);
  });
  useEffect(() => {
    void start();
  }, [start]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  const problem = PROBLEM[state];
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Scan the ticket QR" className="fixed inset-0 z-[80] flex flex-col bg-black text-white">
      <video ref={videoRef} muted playsInline className="absolute inset-0 size-full object-cover" aria-hidden />
      {!problem && <div className="pointer-events-none absolute left-1/2 top-1/2 aspect-square w-[min(70vw,320px)] -translate-x-1/2 -translate-y-1/2 rounded-3xl border-4 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,.45)]" aria-hidden />}
      <div className="relative flex items-center justify-between p-4 pt-[max(1rem,env(safe-area-inset-top))]">
        <p className="text-lg font-semibold [text-shadow:0_1px_4px_rgba(0,0,0,.6)]">Scan the ticket QR</p>
        <button type="button" onClick={onClose} className="grid size-12 place-items-center rounded-full bg-white/15" aria-label="Close the camera">
          <X className="size-6" />
        </button>
      </div>
      <div className="relative mt-auto p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-center">
        <p className="text-base [text-shadow:0_1px_4px_rgba(0,0,0,.6)]" aria-live="polite">{problem ?? (state === "scanning" ? "Hold the QR inside the square" : "Starting the camera…")}</p>
        {problem && (
          <button type="button" onClick={onClose} className="mt-3 h-12 w-full rounded-xl bg-white text-base font-semibold text-black">
            Type it instead
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
}
