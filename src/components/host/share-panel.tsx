"use client";

import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";

type PasswordResult = { hasPassword: boolean; error: string | null };

export function SharePanel({
  origin,
  shareToken,
  onRegenerateAction,
  hasPassword = false,
  onSetPasswordAction,
}: {
  origin: string;
  shareToken: string;
  onRegenerateAction?: () => Promise<string>;
  hasPassword?: boolean;
  /** Sets the link's password, or removes it with null. Without it the password section is hidden. */
  onSetPasswordAction?: (password: string | null) => Promise<PasswordResult>;
}) {
  const [token, setToken] = useState(shareToken);
  const [copied, setCopied] = useState(false);
  const url = `${origin}/x/${token}`;

  const copy = async () => {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const regenerate = async () => {
    if (!onRegenerateAction) return;
    setToken(await onRegenerateAction());
  };

  return (
    <section className="flex flex-col gap-4 rounded-[20px] border border-line bg-surface p-4 md:p-5">
      <h2 className="text-lg font-semibold">Share link</h2>
      <p className="break-all rounded-xl bg-field px-3.5 py-3 text-sm">{url}</p>
      <div className="flex flex-wrap items-center gap-4">
        <div className="rounded-xl bg-white p-3">
          <QRCodeSVG value={url} size={148} />
        </div>
        <div className="flex flex-col gap-2">
          <Button variant="secondary" size="sm" onClick={copy}>
            {copied ? "Copied" : "Copy link"}
          </Button>
          {onRegenerateAction && (
            <Button variant="ghost" size="sm" onClick={regenerate}>
              Regenerate link
            </Button>
          )}
        </div>
      </div>
      <p className="text-xs text-muted">
        {onSetPasswordAction ? "Only people with this link can see and book the event. It isn't listed or searchable." : "Anyone with this link can see and book the event."} Regenerating disables the old link.
      </p>
      {onSetPasswordAction && <PasswordSection initial={hasPassword} onSetPasswordAction={onSetPasswordAction} />}
    </section>
  );
}

function PasswordSection({ initial, onSetPasswordAction }: { initial: boolean; onSetPasswordAction: (password: string | null) => Promise<PasswordResult> }) {
  const [on, setOn] = useState(initial);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (password: string | null) => {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const r = await onSetPasswordAction(password);
      if (r.error) return setError(r.error);
      setOn(r.hasPassword);
      setEditing(false);
      setValue("");
      setNote(r.hasPassword ? "Password saved. Guests who already opened the link will be asked for it." : "Password removed.");
    } catch {
      setError("Couldn't save. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 border-t border-line pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid size-9 flex-none place-items-center rounded-xl bg-tint text-brand">
            <Lock className="size-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <h3 className="text-[15px] font-semibold">Password</h3>
            <p className="text-xs text-muted">{on ? "On. Guests enter it once before they see the event." : "Off. Add one so a forwarded link isn't enough."}</p>
          </div>
        </div>
        {!editing && (
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
              {on ? "Change" : "Add password"}
            </Button>
            {on && (
              <Button variant="ghost" size="sm" loading={busy} onClick={() => run(null)}>
                Remove
              </Button>
            )}
          </div>
        )}
      </div>
      {editing && (
        <form
          className="flex flex-wrap items-start gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run(value);
          }}
        >
          <label className="flex min-w-[200px] flex-1 flex-col gap-1">
            <span className="sr-only">{on ? "New password" : "Password"}</span>
            <input
              value={value}
              onChange={(e) => setValue(e.target.value)}
              minLength={4}
              maxLength={64}
              required
              autoFocus
              autoComplete="off"
              placeholder="4 or more characters"
              className="h-9 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm outline-none focus:border-brand focus:shadow-[0_0_0_4px_var(--color-tint)]"
            />
            <span className="text-xs text-muted">Shown as you type, so you can share it with guests. We can&apos;t show it again later.</span>
          </label>
          <Button type="submit" size="sm" loading={busy}>
            Save
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setEditing(false);
              setValue("");
              setError(null);
            }}
          >
            Cancel
          </Button>
        </form>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {note && !error && <p className="text-sm text-muted">{note}</p>}
    </div>
  );
}
