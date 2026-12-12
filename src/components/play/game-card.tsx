"use client";

import { useState } from "react";
import Link from "next/link";
import { MapPin, MessageCircle, Phone } from "lucide-react";
import type { PlayPlayerView, PlaySessionView } from "@/contracts";
import { formatINR } from "@/lib/pricing";
import { formatDay, formatRange, fromISO } from "@/lib/time";
import { cn } from "@/lib/utils";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { formatKm } from "./use-near-me";

const spotsLabel = (n: number) => (n === 0 ? "Full" : `${n} ${n === 1 ? "spot" : "spots"} left`);

/** One open game. Outside it you see who's playing by first name; inside it you get numbers and your share. */
export function GameCard({
  game,
  km,
  sportName,
  busy,
  onJoin,
  onLeave,
  onCancel,
}: {
  game: PlaySessionView;
  km: number | null;
  sportName: string;
  busy: boolean;
  onJoin: () => void;
  onLeave: () => void;
  onCancel: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const inGame = game.role !== null;
  const people = game.joined + 1;
  const host = game.players[0];
  const exit = game.role === "host" ? { ask: "Cancel game", sure: "Yes, cancel it", run: onCancel } : { ask: "Leave game", sure: "Yes, leave", run: onLeave };

  return (
    <article className={cn("flex flex-col gap-3.5 rounded-[var(--radius-card)] border bg-surface p-4", inGame ? "border-brand/40 shadow-[0_0_0_3px_var(--color-tint)]" : "border-line")}>
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13px] font-bold text-brand-ink">
            {formatDay(fromISO(game.startsAt).ymd)} · {formatRange(game.startsAt, game.endsAt)}
          </p>
          <h3 className="mt-0.5 truncate font-display text-[17px] font-bold leading-snug">
            <Link href={game.venue.href} className="hover:underline">
              {game.venue.name}
            </Link>
          </h3>
          <p className="mt-0.5 flex items-center gap-1 text-[13px] text-muted">
            <MapPin className="size-3.5 flex-none" aria-hidden />
            <span className="truncate">
              {game.venue.area}
              {km != null && ` · ${formatKm(km)} away`}
            </span>
          </p>
        </div>
        {inGame ? (
          <span className="flex-none rounded-full bg-tint px-2.5 py-1 text-[12px] font-bold text-brand-ink">{game.role === "host" ? "Your game" : "You're in"}</span>
        ) : (
          <span className={cn("flex-none rounded-full px-2.5 py-1 text-[12px] font-bold", game.spotsLeft ? "bg-free-tint text-free" : "bg-field text-muted")}>{spotsLabel(game.spotsLeft)}</span>
        )}
      </header>

      {game.note && <p className="text-sm text-ink-2">{game.note}</p>}

      {inGame ? (
        <>
          <ul className="flex flex-col divide-y divide-line rounded-2xl border border-line" aria-label="Players">
            {game.players.map((p, i) => (
              <PlayerRow key={i} player={p} message={`Hi ${p.name}, I'm in the ${sportName.toLowerCase()} game at ${game.venue.name}, ${formatDay(fromISO(game.startsAt).ymd).toLowerCase()} ${formatRange(game.startsAt, game.endsAt)}.`} />
            ))}
            {game.spotsLeft > 0 && <li className="px-3.5 py-2.5 text-[13px] text-muted">{spotsLabel(game.spotsLeft)}</li>}
          </ul>
          {game.split && game.totalCost != null && (
            <div className="rounded-2xl bg-field px-3.5 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-[13px] font-semibold text-ink-2">{people === 1 ? "Each pays, if every spot fills" : game.role === "host" ? "Each of you pays" : `Your share, to ${host.name === "Player" ? "the host" : host.name}`}</span>
                <b className="font-display text-xl">{formatINR(people === 1 ? game.split.ifFull : game.split.now)}</b>
              </div>
              <p className="mt-0.5 text-[12px] text-muted">
                Court {game.perHour != null && `${formatINR(game.perHour)}/hr, `}
                {formatINR(game.totalCost)} for this game
                {people > 1 && `, split between ${people} players`}
                {people > 1 && game.spotsLeft > 0 && game.split.ifFull !== game.split.now && `. ${formatINR(game.split.ifFull)} each if every spot fills`}
              </p>
            </div>
          )}
          <div className="flex items-center justify-end gap-2">
            {confirming ? (
              <>
                <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
                  Keep it
                </Button>
                <Button variant="danger" size="sm" loading={busy} onClick={exit.run}>
                  {exit.sure}
                </Button>
              </>
            ) : (
              <Button variant="ghost" size="sm" className="text-muted" onClick={() => setConfirming(true)}>
                {exit.ask}
              </Button>
            )}
          </div>
        </>
      ) : (
        <footer className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex flex-none -space-x-2">
              {game.players.slice(0, 4).map((p, i) => (
                <Avatar key={i} name={p.name} src={p.avatar} className="size-8 text-[11px] ring-2 ring-surface" />
              ))}
            </span>
            <span className="min-w-0 text-[13px] leading-tight">
              <span className="block truncate font-semibold">
                {host.name}
                {game.joined > 0 && ` + ${game.joined}`}
              </span>
              {game.split && (
                <span className="block truncate text-muted">
                  About {formatINR(game.split.ifFull)} each{game.perHour != null && ` · court ${formatINR(game.perHour)}/hr`}
                </span>
              )}
            </span>
          </div>
          <Button size="md" className="flex-none px-6" disabled={!game.spotsLeft} onClick={onJoin}>
            {game.spotsLeft ? "Join" : "Full"}
          </Button>
        </footer>
      )}
    </article>
  );
}

function PlayerRow({ player, message }: { player: PlayPlayerView; message: string }) {
  const link = "grid size-9 place-items-center rounded-full bg-field text-ink hover:bg-line";
  return (
    <li className="flex items-center gap-3 px-3.5 py-2.5">
      <Avatar name={player.name} src={player.avatar} className="size-9 text-xs" />
      <div className="min-w-0 flex-1 leading-tight">
        <p className="truncate text-sm font-semibold">
          {player.you ? "You" : player.name}
          {player.host && <span className="ml-1.5 rounded-full bg-field px-1.5 py-0.5 text-[11px] font-bold text-muted">Host</span>}
        </p>
        {player.phone && !player.you && <p className="text-[13px] tabular-nums text-muted">+91 {player.phone.replace(/(\d{5})(\d{5})/, "$1 $2")}</p>}
      </div>
      {player.phone && !player.you && (
        <div className="flex flex-none gap-1.5">
          <a href={`https://wa.me/91${player.phone}?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer" className={link} aria-label={`WhatsApp ${player.name}`}>
            <MessageCircle className="size-4" />
          </a>
          <a href={`tel:+91${player.phone}`} className={link} aria-label={`Call ${player.name}`}>
            <Phone className="size-4" />
          </a>
        </div>
      )}
    </li>
  );
}
