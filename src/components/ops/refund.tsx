"use client";

import { useState } from "react";
import { toast } from "sonner";
import type { OpsCardView } from "@/contracts/festival";
import { useOps } from "@/lib/ops/context";
import { useOpsAction } from "@/lib/ops/use-ops-action";
import { Card, clock, ErrorNote, Field, KeyButton, rupees, SectionTitle, signal, UnsureRetry } from "./ui";

/** What is being refunded: a charge or a used credit (`amount` null), by its ledger id. */
export interface RefundTarget { id: string; amount: number | null; summary: string; cardUid: string | null; at: string }

/**
 * The refund step, shared by "My shift" and a stall's bills: shows what goes back, asks for a reason
 * and sends it once. It takes over the screen while open (an unsure outcome keeps it there to retry).
 * `onDone` gets the card as it is after the refund.
 */
export function RefundForm({ target, onDone, onCancel }: { target: RefundTarget; onDone: (card: OpsCardView) => void; onCancel: () => void }) {
  const { path } = useOps();
  const [note, setNote] = useState("");
  const refund = useOpsAction<OpsCardView>();

  if (refund.unsure || (refund.state.status === "pending" && refund.state.attempts > 1)) return <div className="mx-auto max-w-md"><UnsureRetry action={refund} what="the refund" /></div>;

  return (
    <div className="mx-auto flex max-w-md flex-col gap-4">
      <Card>
        <SectionTitle>Refund to the card</SectionTitle>
        <p className="text-3xl font-semibold">{target.amount !== null ? rupees(Math.abs(target.amount)) : "Credit"}</p>
        <p className="text-base text-muted">{target.summary} · card <span className="font-mono">{target.cardUid ?? "?"}</span> · {clock(target.at)}</p>
        <p className="mt-2 text-base">It goes back onto the card. No cash is handed over.</p>
      </Card>
      <Field label="Reason (required)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} autoFocus placeholder="e.g. Wrong item charged" />
      {refund.error && <ErrorNote error={refund.error} permission="refund" />}
      <KeyButton
        size="lg"
        block
        className="h-16 text-xl"
        shortcut="Enter"
        loading={refund.pending}
        disabled={note.trim().length < 2}
        onClick={() =>
          refund.run(path("ledger", target.id, "refund"), { note: note.trim() }, {
            onSuccess: (c) => {
              signal("ok");
              toast.success(`Refunded. Card balance is now ${rupees(c.cash)}`);
              onDone(c);
            },
            onError: () => signal("bad"),
          })
        }
      >
        Refund
      </KeyButton>
      <KeyButton size="lg" block variant="secondary" shortcut="Escape" disabled={refund.pending} onClick={onCancel}>Cancel</KeyButton>
    </div>
  );
}
