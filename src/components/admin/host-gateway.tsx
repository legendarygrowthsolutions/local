"use client";

import { useState } from "react";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatDate, fromISO } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useAdminAction } from "./use-admin-action";

/** What the server sends about a host's Razorpay account. Secrets never leave the server. */
export interface GatewayInfo {
  connected: boolean;
  enabled: boolean;
  keyId: string | null;
  mode: "test" | "live" | null;
  webhookUrl: string | null;
  updatedAt: string | null;
  inUse: boolean;
  notInUseReason: string | null;
  canConnect: boolean;
}

const field = "h-11 rounded-lg border-[1.5px] border-line-strong px-3 text-sm outline-none focus:border-brand";

/** Connect, replace or switch off a host's own Razorpay account. */
export function HostGateway({ hostId, brandName, gateway: g }: { hostId: string; brandName: string; gateway: GatewayInfo }) {
  const [editing, setEditing] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);
  const [form, setForm] = useState({ keyId: "", keySecret: "", webhookSecret: "" });
  const url = `/api/admin/hosts/${hostId}/gateway`;
  const connect = useAdminAction<typeof form>((v) => ({ url, body: v }), { success: `${brandName}'s Razorpay account is connected` });
  const toggle = useAdminAction<{ enabled: boolean }>((v) => ({ url, method: "PATCH", body: v }), {
    success: (v) => (v.enabled ? "Reconnected. New payments go to the host's account." : "Disconnected. New payments go to the tonite account."),
  });
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const ready = form.keyId.trim() && form.keySecret.trim() && form.webhookSecret.trim().length >= 8;
  const showForm = editing || !g.connected;

  const status = !g.connected
    ? { label: "tonite account", cls: "bg-field text-muted" }
    : g.inUse
      ? { label: "Host's own account", cls: "bg-free-tint text-free" }
      : g.enabled
        ? { label: "Connected, not in use", cls: "bg-warn-tint text-warn" }
        : { label: "Disconnected", cls: "bg-field text-muted" };

  return (
    <div className="flex flex-col gap-3 border-t border-line pt-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[13px] font-semibold">Online payments</p>
        <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", status.cls)}>{status.label}</span>
      </div>

      {!g.connected && (
        <p className="text-sm text-ink-2">
          Guests pay into the tonite Razorpay account and {brandName} is paid out weekly. Add the host&apos;s own Razorpay keys below to have guests pay them directly instead.
        </p>
      )}

      {g.connected && (
        <>
          <dl className="grid grid-cols-2 gap-3.5 sm:grid-cols-3">
            <div className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-xs text-muted">Key ID</dt>
              <dd className="truncate text-sm font-semibold">{g.keyId}</dd>
            </div>
            <div className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-xs text-muted">Mode</dt>
              <dd className="text-sm font-semibold">{g.mode === "live" ? "Live" : "Test"}</dd>
            </div>
            <div className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-xs text-muted">Last changed</dt>
              <dd className="text-sm font-semibold">{g.updatedAt ? formatDate(fromISO(g.updatedAt).ymd) : ""}</dd>
            </div>
          </dl>
          {g.notInUseReason && <p className="rounded-xl bg-warn-tint px-3 py-2.5 text-sm text-warn">{g.notInUseReason}</p>}
          {g.webhookUrl && (
            <div className="flex flex-col gap-1.5">
              <p className="text-xs text-muted">Webhook URL for the host&apos;s Razorpay dashboard</p>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-lg bg-field px-3 py-2.5 text-xs">{g.webhookUrl}</code>
                <button
                  type="button"
                  className="grid size-10 shrink-0 place-items-center rounded-lg border border-line-strong hover:border-ink/30"
                  aria-label="Copy webhook URL"
                  onClick={() => navigator.clipboard.writeText(g.webhookUrl!).then(() => toast.success("Webhook URL copied"))}
                >
                  <Copy className="size-4" />
                </button>
              </div>
              <p className="text-xs text-subtle">
                In Razorpay, go to Settings → Webhooks, add this URL with the same webhook secret entered here, and tick payment.captured, payment.failed and order.paid. Without it, a guest who closes the tab after paying isn&apos;t confirmed.
              </p>
            </div>
          )}
        </>
      )}

      {!g.canConnect ? (
        <p className="rounded-xl bg-warn-tint px-3 py-2.5 text-sm text-warn">Set GATEWAY_SECRETS_KEY on the server before connecting a host&apos;s Razorpay account.</p>
      ) : showForm ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            connect.mutate(form, {
              onSuccess: () => {
                setForm({ keyId: "", keySecret: "", webhookSecret: "" });
                setEditing(false);
              },
            });
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="text-[13px] font-semibold">Key ID</span>
              <input value={form.keyId} onChange={set("keyId")} placeholder="rzp_live_…" autoComplete="off" spellCheck={false} className={field} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-[13px] font-semibold">Key secret</span>
              <input value={form.keySecret} onChange={set("keySecret")} type="password" autoComplete="new-password" className={field} />
            </label>
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-semibold">Webhook secret</span>
            <input value={form.webhookSecret} onChange={set("webhookSecret")} type="password" autoComplete="new-password" className={field} />
            <span className="text-xs text-subtle">Any phrase of 8 or more characters. The host types the same one when adding the webhook in Razorpay.</span>
          </label>
          <p className="text-xs text-subtle">
            The keys are checked with Razorpay, then stored encrypted. They can&apos;t be viewed again. Once connected, {brandName} gets the full payment, refunds come out of their Razorpay balance, and tonite&apos;s fee has to be invoiced.
          </p>
          <div className="flex flex-wrap gap-2.5">
            <Button type="submit" loading={connect.isPending} disabled={!ready || connect.isPending}>
              {g.connected ? "Replace keys" : "Connect Razorpay account"}
            </Button>
            {g.connected && (
              <Button type="button" variant="secondary" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            )}
          </div>
        </form>
      ) : confirmOff ? (
        <div className="flex flex-col gap-2.5 rounded-xl bg-field p-3">
          <p className="text-sm">
            New payments for {brandName} will go to the tonite account. The keys stay on file so earlier payments can still be refunded.
          </p>
          <div className="flex flex-wrap gap-2.5">
            <Button variant="danger" loading={toggle.isPending} onClick={() => toggle.mutate({ enabled: false }, { onSuccess: () => setConfirmOff(false) })}>
              Disconnect
            </Button>
            <Button variant="secondary" onClick={() => setConfirmOff(false)}>
              Keep connected
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2.5">
          <Button variant="secondary" onClick={() => setEditing(true)}>
            Replace keys
          </Button>
          {g.enabled ? (
            <Button variant="secondary" onClick={() => setConfirmOff(true)}>
              Disconnect
            </Button>
          ) : (
            <Button variant="secondary" loading={toggle.isPending} onClick={() => toggle.mutate({ enabled: true })}>
              Reconnect
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
