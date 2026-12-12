"use client";

import { useCallback, useEffect, useState } from "react";

type Point = { lat: number; lng: number };
export type NearMe = { status: "idle" | "locating" | "denied" | "unavailable" } | { status: "found"; at: Point };

/**
 * The player's position, for sorting by distance. Asked for on a tap; read straight away only when
 * the browser has already been given permission, so nobody meets a permission prompt on page load.
 */
export function useNearMe() {
  const [state, setState] = useState<NearMe>({ status: "idle" });
  const locate = useCallback(() => {
    if (!("geolocation" in navigator)) return setState({ status: "unavailable" });
    setState({ status: "locating" });
    navigator.geolocation.getCurrentPosition(
      (pos) => setState({ status: "found", at: { lat: pos.coords.latitude, lng: pos.coords.longitude } }),
      (err) => setState({ status: err.code === err.PERMISSION_DENIED ? "denied" : "unavailable" }),
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 10 * 60_000 },
    );
  }, []);
  useEffect(() => {
    navigator.permissions
      ?.query({ name: "geolocation" })
      .then((p) => {
        if (p.state === "granted") locate();
      })
      .catch(() => {});
  }, [locate]);
  return { state, locate, at: state.status === "found" ? state.at : null };
}

/** "850 m", "2.4 km", "12 km" */
export function formatKm(km: number) {
  if (km < 1) return `${Math.max(50, Math.round(km * 20) * 50)} m`;
  return km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
}
