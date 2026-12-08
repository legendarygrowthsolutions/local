"use client";

import { useState } from "react";
import { Check, X } from "lucide-react";
import { useAdminAction } from "@/components/admin/use-admin-action";
import { Button } from "@/components/ui/button";

export function ClaimActions({ id, brandName }: { id: string; brandName: string }) {
  const [note, setNote] = useState("");
  const decide = useAdminAction<{ decision: "approve" | "reject" }>((v) => ({ url: `/api/admin/claims/${id}/decision`, body: { decision: v.decision, note: note || undefined } }), {
    success: (v) => (v.decision === "approve" ? `${brandName} handed over` : "Claim rejected"),
  });
  return (
    <div className="flex w-full flex-col gap-2 sm:w-80">
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={1000}
        placeholder="Note (needed to reject; the person sees it)"
        className="h-16 rounded-xl border border-line-strong px-3 py-2 text-[13px] outline-none focus:border-brand"
      />
      <div className="flex gap-2">
        <Button size="sm" className="flex-1" loading={decide.isPending && decide.variables?.decision === "approve"} disabled={decide.isPending} onClick={() => decide.mutate({ decision: "approve" })}>
          <Check className="size-4" /> Approve
        </Button>
        <Button size="sm" variant="danger" className="flex-1" loading={decide.isPending && decide.variables?.decision === "reject"} disabled={decide.isPending || !note.trim()} onClick={() => decide.mutate({ decision: "reject" })}>
          <X className="size-4" /> Reject
        </Button>
      </div>
    </div>
  );
}
