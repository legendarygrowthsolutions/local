"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BadgeCheck } from "lucide-react";
import { api, qs } from "@/lib/api/client";

/**
 * Host apply form: when the brand name matches an unclaimed business already listed in that city,
 * suggest claiming it (keeps its places, slugs and history) instead of creating a duplicate brand.
 */
export function ClaimSuggestion({ name, cityId }: { name: string; cityId: string }) {
  const [debounced, setDebounced] = useState({ name: "", cityId });
  useEffect(() => {
    const t = setTimeout(() => setDebounced({ name: name.trim(), cityId }), 400);
    return () => clearTimeout(t);
  }, [name, cityId]);
  const { data } = useQuery({
    queryKey: ["claim-suggest", debounced.name.toLowerCase(), debounced.cityId],
    queryFn: ({ signal }) => api<{ match: { slug: string; name: string; locations: number } | null }>(`/api/claims/suggest${qs(debounced)}`, { signal }).then((r) => r.match),
    enabled: debounced.name.length >= 3 && !!debounced.cityId,
    staleTime: 60_000,
  });
  if (!data) return null;
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-brand/40 bg-tint p-3.5 text-sm">
      <BadgeCheck className="mt-0.5 size-5 shrink-0 text-brand" />
      <div className="min-w-0 flex-1">
        <b className="block">Is this your business? {data.name} is already on tonite.</b>
        <span className="block text-[13px] text-muted">
          {data.locations} {data.locations === 1 ? "location" : "locations"} listed. Claim it to manage {data.locations === 1 ? "it" : "them"} instead of starting a new brand. It&apos;s free.
        </span>
        <Link href={`/claim/${data.slug}`} className="mt-1.5 inline-block font-semibold text-brand hover:underline">
          Claim {data.name} →
        </Link>
      </div>
    </div>
  );
}
