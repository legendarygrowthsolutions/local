"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { Booth, BoothItem, OpsPermission, OpsState } from "@/contracts/festival";
import { OpsApiError, opsFetch, opsPath } from "./api";
import { usableBooths } from "./tabs";

/** Prices are polled this often; pay actions switch off when the last good poll is older than `STALE_AFTER_MS`. */
export const POLL_MS = 5_000;
export const STALE_AFTER_MS = 15_000;

export const stateKey = (listingId: string) => ["ops", "state", listingId] as const;

type OpsBooth = Booth & { items: BoothItem[] };

export interface OpsContextValue {
  listingId: string;
  state: OpsState;
  /** The booths this operator can do something at: what the counter picker offers. */
  booths: OpsBooth[];
  /** The booth this device is working (null when the event has none for this operator). */
  booth: OpsBooth | null;
  setBooth(id: string): void;
  can(p: OpsPermission): boolean;
  online: boolean;
  /** False while offline or when prices haven't refreshed for 15 s: nothing that takes money may be sent. */
  canPay: boolean;
  /** When the state last arrived from the server (ms). */
  updatedAt: number;
  /** Swap in a state the server handed us (409 `stale_catalog`). */
  replaceState(s: OpsState): void;
  refresh(): void;
  path(...parts: string[]): string;
  /** True while any confirmed action is pending or its outcome unknown: the portal must not navigate away from it. */
  locked: boolean;
  /** Hold the lock; returns the release. */
  holdLock(): () => void;
}

const Ctx = createContext<OpsContextValue | null>(null);
export function useOps() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useOps outside <OpsProvider>");
  return v;
}

// --- online / last booth: tiny external stores ---------------------------------------------------
const subscribeOnline = (cb: () => void) => {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
};
export const useOnline = () => useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);

const boothListeners = new Set<() => void>();
const boothKey = (listingId: string) => `ops:booth:${listingId}`;
function readBooth(listingId: string) {
  try {
    return window.localStorage.getItem(boothKey(listingId));
  } catch {
    return null;
  }
}
function writeBooth(listingId: string, id: string) {
  try {
    window.localStorage.setItem(boothKey(listingId), id);
  } catch {
    // Private mode: the choice just lasts until reload.
  }
  boothListeners.forEach((l) => l());
}
const subscribeBooth = (cb: () => void) => {
  boothListeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    boothListeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
};

export type OpsLoad = { status: "loading" } | { status: "error"; error: OpsApiError | Error; retry(): void };

/**
 * Holds the event's `OpsState` for every screen. Polls `/state` every 5 s and again on window focus,
 * tab becoming visible and reconnect; EVERY answer replaces the state (no "only if version changed").
 */
export function OpsProvider({ listingId, fallback, children }: { listingId: string; fallback: (load: OpsLoad) => React.ReactNode; children: React.ReactNode }) {
  const qc = useQueryClient();
  const key = useMemo(() => stateKey(listingId), [listingId]);
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => opsFetch<OpsState>(opsPath(listingId, "state"), { signal, timeoutMs: 8_000 }),
    refetchInterval: POLL_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
    refetchOnMount: "always",
    structuralSharing: false,
    staleTime: 0,
    retry: false,
  });
  const { refetch } = query;

  useEffect(() => {
    const kick = () => {
      if (document.visibilityState === "visible") void refetch({ cancelRefetch: false });
    };
    window.addEventListener("focus", kick);
    window.addEventListener("online", kick);
    document.addEventListener("visibilitychange", kick);
    return () => {
      window.removeEventListener("focus", kick);
      window.removeEventListener("online", kick);
      document.removeEventListener("visibilitychange", kick);
    };
  }, [refetch]);

  // A ticking clock, so "no good poll for 15 s" is noticed even when nothing else re-renders.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(t);
  }, []);

  const online = useOnline();
  const [locks, setLocks] = useState(0);
  const holdLock = useCallback(() => {
    setLocks((n) => n + 1);
    return () => setLocks((n) => Math.max(0, n - 1));
  }, []);
  const locked = locks > 0;
  const storedBooth = useSyncExternalStore(subscribeBooth, () => readBooth(listingId), () => null);
  // A device can still hold a state saved by an older version of the portal: fill in what it didn't have, so a
  // screen never breaks on a missing list. The next refresh brings the real values.
  const raw = query.data;
  const state = useMemo(() => (raw ? { ...raw, discounts: raw.discounts ?? [], ticketDiscounts: raw.ticketDiscounts ?? [], memberTags: raw.memberTags ?? [], hostId: raw.hostId ?? "" } : raw), [raw]);
  const updatedAt = query.dataUpdatedAt;

  const replaceState = useCallback(
    (s: OpsState) => {
      // Stop a poll that started before the 409 from overwriting the newer state it carried.
      void qc.cancelQueries({ queryKey: key }).then(() => qc.setQueryData(key, s));
    },
    [qc, key],
  );
  const setBooth = useCallback((id: string) => writeBooth(listingId, id), [listingId]);
  const refresh = useCallback(() => void refetch(), [refetch]);
  const path = useCallback((...parts: string[]) => opsPath(listingId, ...parts), [listingId]);

  // Reduced to a boolean here so the screens don't re-render on every tick of the clock.
  const canPay = online && now - updatedAt <= STALE_AFTER_MS;

  const value = useMemo<OpsContextValue | null>(() => {
    if (!state) return null;
    const booths = usableBooths(state.booths, state.me, { walletEnabled: state.wallet.enabled, entryMode: state.entryMode, cardsInUse: state.cardsInUse, foodCounter: state.hasFoodCounter });
    const booth = booths.find((b) => b.id === storedBooth) ?? booths[0] ?? null;
    return {
      listingId,
      state,
      booths,
      booth,
      setBooth,
      can: (p) => state.me.permissions.includes(p),
      online,
      canPay,
      updatedAt,
      replaceState,
      refresh,
      path,
      locked,
      holdLock,
    };
  }, [state, storedBooth, listingId, setBooth, online, canPay, updatedAt, replaceState, refresh, path, locked, holdLock]);

  if (!value) return <>{fallback(query.error ? { status: "error", error: query.error, retry: refresh } : { status: "loading" })}</>;
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
