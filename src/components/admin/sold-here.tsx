"use client";

import { ExternalLink, Ticket } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ImportedCopy } from "@/services/sold-here";
import { useAdminAction } from "./use-admin-action";

/**
 * On an event that takes bookings here: the copies of it the event sync imported from other platforms. Replacing one
 * hides it, sends its old address here and stops the sync bringing it back, so buyers book on tonite.
 */
export function SoldHere({ listingId, copies }: { listingId: string; copies: ImportedCopy[] }) {
  const act = useAdminAction<{ importedId: string; undo?: boolean }>(
    (v) => ({ url: `/api/admin/listings/${listingId}/sold-here`, method: v.undo ? "DELETE" : "POST", body: { importedId: v.importedId } }),
    { success: (v) => (v.undo ? "The imported copy is back on discovery" : "Replaced: buyers now book here") },
  );
  return (
    <div className="flex flex-col gap-3 border-t border-line pt-5">
      <div className="flex flex-col gap-1">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <Ticket className="size-4 text-brand" /> Sold on tonite
        </p>
        <p className="text-sm text-muted">
          Also listed on District or another site? Replace the copy the event sync imported: it&apos;s hidden, its link opens this event, and the sync won&apos;t add it again.
        </p>
      </div>
      {copies.length === 0 ? (
        <p className="text-sm text-muted">No imported event within 3 days of this one.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line rounded-xl border border-line">
          {copies.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 px-3.5 py-2.5 text-sm">
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="font-medium">
                  {c.title}
                  {c.match && !c.linked && <span className="ml-2 rounded-full bg-tint px-2 py-0.5 text-xs font-semibold text-brand-ink">Likely the same event</span>}
                </span>
                <span className="text-muted">
                  {c.platform} · {c.whenLabel}
                  {c.url && (
                    <a href={c.url} target="_blank" rel="noopener noreferrer" className="ml-2 inline-flex items-center gap-0.5 font-semibold text-brand">
                      Open <ExternalLink className="size-3" />
                    </a>
                  )}
                </span>
              </div>
              {c.linked ? (
                <Button size="sm" variant="secondary" loading={act.isPending && act.variables?.importedId === c.id} disabled={act.isPending} onClick={() => act.mutate({ importedId: c.id, undo: true })}>
                  Undo
                </Button>
              ) : (
                <Button size="sm" variant="soft" loading={act.isPending && act.variables?.importedId === c.id} disabled={act.isPending} onClick={() => act.mutate({ importedId: c.id })}>
                  Replace with this event
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
