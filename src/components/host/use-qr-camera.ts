"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { bookingCodeOf } from "@/lib/ops/lookup";

type Detector = { detect(src: CanvasImageSource): Promise<{ rawValue: string }[]> };
type DetectorCtor = { new (o: { formats: string[] }): Detector; getSupportedFormats?: () => Promise<string[]> };

export type CameraState = "idle" | "starting" | "scanning" | "unsupported" | "denied" | "error";

/**
 * Scan QR codes with the device camera: the browser's built-in BarcodeDetector where it exists (Chrome, Edge,
 * Android), jsQR in the page everywhere else (Safari on iPhone and Mac, Firefox). Calls `onCode` with each new value; the same value is ignored for a few seconds
 * so a ticket held in front of the camera checks in once.
 */
export function useQrCamera(onCode: (value: string) => void) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const lastRef = useRef<{ value: string; at: number } | null>(null);
  const onCodeRef = useRef(onCode);
  const [state, setState] = useState<CameraState>("idle");

  useEffect(() => {
    onCodeRef.current = onCode;
  }, [onCode]);

  const stop = useCallback(() => {
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setState((s) => (s === "scanning" || s === "starting" ? "idle" : s));
  }, []);

  const start = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) return setState("unsupported");
    // The browser's own detector where there is one (Chrome and Edge on Android and desktop); elsewhere, Safari on
    // iPhone above all, frames are decoded in the page with jsQR, loaded only then.
    let read: ((video: HTMLVideoElement) => Promise<string | null>) | null = null;
    const Ctor = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
    if (Ctor) {
      try {
        const formats = (await Ctor.getSupportedFormats?.()) ?? ["qr_code"];
        if (formats.includes("qr_code")) {
          const detector = new Ctor({ formats: ["qr_code"] });
          read = async (video) => (await detector.detect(video))[0]?.rawValue ?? null;
        }
      } catch {
        read = null;
      }
    }
    setState("starting");
    try {
      if (!read) {
        const jsQR = (await import("jsqr")).default;
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return setState("unsupported");
        read = async (video) => {
          // Downscaled: a ticket QR fills much of the frame, and a smaller image decodes fast enough on older phones.
          const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
          canvas.width = Math.round(video.videoWidth * scale);
          canvas.height = Math.round(video.videoHeight * scale);
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          return jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" })?.data ?? null;
        };
      }
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      streamRef.current = stream;
      const video = videoRef.current!;
      video.srcObject = stream;
      await video.play();
      const decode = read;
      let busy = false;
      timerRef.current = window.setInterval(async () => {
        if (busy || video.readyState < 2 || !video.videoWidth) return;
        busy = true;
        try {
          const value = (await decode(video))?.trim();
          const now = Date.now();
          if (value && !(lastRef.current && lastRef.current.value === value && now - lastRef.current.at < 4000)) {
            lastRef.current = { value, at: now };
            onCodeRef.current(value);
          }
        } catch {
          // A frame that can't be read; try the next one.
        } finally {
          busy = false;
        }
      }, 250);
      setState("scanning");
    } catch (e) {
      stop();
      setState((e as Error).name === "NotAllowedError" ? "denied" : "error");
    }
  }, [stop]);

  useEffect(() => stop, [stop]);

  return { videoRef, state, start, stop };
}

/**
 * The booking ID in a scanned QR: ticket QR codes carry `LOCAL:{code}`; a bare code, the booking's id or a link to
 * a booking page work too (the shared reading, lib/ops/lookup.ts). Null for any other QR code.
 */
export const bookingCodeFromQr = (value: string): string | null => bookingCodeOf(value);
