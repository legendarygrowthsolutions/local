"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * Microsoft Clarity (session analytics), on production only: the project id comes from CLARITY_PROJECT_ID
 * (deploy/prod/compose.yml), so staging and local development aren't tracked.
 *
 * It isn't started on pages that show other people's personal data or a buyer's own account: the host console, the
 * superadmin, the staff portal and /me. Those layouts also carry `data-clarity-mask`, so if someone moves into them
 * from a public page in the same visit, Clarity masks what they show.
 */
const PRIVATE = /^\/(?:host|admin|ops|me)(?:[/?#]|$)/;

export function Clarity({ projectId }: { projectId: string | null }) {
  const pathname = usePathname();
  const skip = !projectId || PRIVATE.test(pathname);
  useEffect(() => {
    if (skip || document.getElementById("clarity-tag")) return;
    const w = window as unknown as { clarity?: ((...a: unknown[]) => void) & { q?: unknown[] } };
    w.clarity ??= Object.assign((...a: unknown[]) => void (w.clarity!.q ??= []).push(a), { q: [] as unknown[] });
    const s = document.createElement("script");
    s.id = "clarity-tag";
    s.async = true;
    s.src = `https://www.clarity.ms/tag/${encodeURIComponent(projectId!)}`;
    document.head.appendChild(s);
  }, [skip, projectId]);
  return null;
}
