"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** The policies used to be sections of /legal. Old links like /legal#terms now go to their own page. */
const MOVED: Record<string, string> = { "#terms": "/legal/terms", "#privacy": "/legal/privacy", "#refunds": "/legal/refunds" };

export function LegacyHashRedirect() {
  const router = useRouter();
  useEffect(() => {
    const to = MOVED[window.location.hash];
    if (to) router.replace(to);
  }, [router]);
  return null;
}
