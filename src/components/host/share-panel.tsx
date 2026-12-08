"use client";

import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Button } from "@/components/ui/button";

export function SharePanel({ origin, shareToken, onRegenerateAction }: { origin: string; shareToken: string; onRegenerateAction?: () => Promise<string> }) {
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
      <h2 className="font-display text-lg font-bold">Share link</h2>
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
      <p className="text-xs text-muted">Anyone with this link can see and book the event. Regenerating disables the old link.</p>
    </section>
  );
}
