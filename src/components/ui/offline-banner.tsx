"use client";

import { AnimatePresence, m } from "motion/react";
import { useEffect, useState } from "react";
import { WifiOff } from "lucide-react";

/** How often to look again while the banner is up. */
const RECHECK_MS = 10_000;

/**
 * Whether this site can actually be reached. The browser's own flag (`navigator.onLine`) only says whether the device
 * has a network interface it considers connected, and it is wrong often enough to matter: VPNs, some Wi-Fi setups,
 * in-app and embedded browsers report "offline" while pages load fine. So "offline" from the browser is only a hint;
 * a tiny request to our own server decides.
 */
async function reachable(): Promise<boolean> {
  try {
    await fetch("/robots.txt", { method: "HEAD", cache: "no-store" });
    return true; // any answer, even an error status, means the network works
  } catch {
    return false;
  }
}

/** PLAN §7 states: offline banner. Shown only when the browser says offline and our server really can't be reached. */
export function OfflineBanner() {
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let timer: number | undefined;
    let cancelled = false;
    const check = async () => {
      window.clearTimeout(timer);
      if (navigator.onLine) return setOffline(false);
      const ok = await reachable();
      if (cancelled) return;
      setOffline(!ok);
      if (!ok) timer = window.setTimeout(check, RECHECK_MS);
    };
    const goOnline = () => {
      window.clearTimeout(timer);
      setOffline(false);
    };
    if (!navigator.onLine) void check();
    window.addEventListener("offline", check);
    window.addEventListener("online", goOnline);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener("offline", check);
      window.removeEventListener("online", goOnline);
    };
  }, []);

  return (
    <AnimatePresence>
      {offline && (
        <m.div
          role="status"
          initial={{ y: -40, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: -40, opacity: 0 }}
          className="fixed inset-x-0 top-0 z-[60] flex items-center justify-center gap-2 bg-ink px-4 py-2 text-sm font-semibold text-surface"
        >
          <WifiOff className="size-4" /> You&apos;re offline. We&apos;ll reconnect automatically.
        </m.div>
      )}
    </AnimatePresence>
  );
}
