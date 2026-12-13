"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { ExternalLink, MapPin, Pencil } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api/client";
import type { HostPlaceRow } from "@/services/places-admin";
import { PlaceForm, type PlaceFormPayload } from "@/components/places/place-form";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/states";

export function LocationsEditor({ rows }: { rows: HostPlaceRow[] }) {
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(rows.length === 1 ? rows[0].place.id : null);
  const save = useMutation({
    mutationFn: (v: { id: string; body: PlaceFormPayload }) => api(`/api/host/locations/${v.id}`, { method: "PATCH", body: v.body }),
    onSuccess: () => {
      toast.success("Saved");
      setOpen(null);
      router.refresh();
    },
    onError: (e) => toast.error(e.message),
  });
  if (!rows.length)
    return (
      <EmptyState
        icon={<MapPin className="size-8 text-brand" />}
        title="No locations yet"
        body="Locations come from claiming a business that's already listed on tonite. Search for yours and claim it, or ask us to add it."
      />
    );
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((r) => (
        <li key={r.place.id} className="rounded-[20px] border border-line bg-surface">
          <div className="flex items-start gap-3 p-4">
            {r.photos[0] ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={r.photos[0]} alt="" className="size-14 shrink-0 rounded-xl object-cover" />
            ) : (
              <span className="grid size-14 shrink-0 place-items-center rounded-xl bg-tint text-brand">
                <MapPin className="size-5" />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <b className="block">{r.place.name}</b>
              <span className="block text-xs text-muted">{[r.type, r.area, r.city].filter(Boolean).join(" · ")}</span>
              {r.place.status === "hidden" && <span className="mt-1 inline-block rounded-full bg-danger-tint px-2 py-0.5 text-[11px] font-semibold text-danger">Hidden by tonite</span>}
            </div>
            <div className="flex shrink-0 gap-1">
              {r.publicHref && (
                <Link href={r.publicHref} target="_blank" className="grid size-9 place-items-center rounded-full hover:bg-field" aria-label="View public page">
                  <ExternalLink className="size-4" />
                </Link>
              )}
              {open !== r.place.id && (
                <Button size="sm" variant="secondary" onClick={() => setOpen(r.place.id)}>
                  <Pencil className="size-4" /> Edit
                </Button>
              )}
            </div>
          </div>
          {open === r.place.id && (
            <div className="border-t border-line p-4">
              <PlaceForm
                key={r.place.updatedAt}
                place={r.place}
                photos={r.photos}
                saving={save.isPending}
                onCancel={rows.length > 1 ? () => setOpen(null) : undefined}
                onSave={(body) => save.mutate({ id: r.place.id, body })}
              />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
