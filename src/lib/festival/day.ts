import { addDays, fromISO, istParts } from "@/lib/time";

/**
 * Which event day an instant belongs to. An event evening runs past midnight, so the small hours
 * count as the day that just ended: a bill at 00:15 is last night's, not the next date's. Until when is the
 * event's own setting (`dayEndsMins` in its festival setup, 6 AM unless changed; 0 = midnight, plain dates).
 * No server imports: the staff device and the server must agree on what can still be sold.
 */

/** A day starting this soon takes over from last night's, so a sunrise event can open its gates early. */
const OPENS_EARLY_MS = 3 * 3_600_000;
const DAY_MS = 86_400_000;

type Times = { startsAt: string; endsAt: string };
const ms = (iso: string) => new Date(iso).getTime();

/** The IST date (YYYY-MM-DD) a session is on: the date it starts. This is the `day` on ledger and redemption rows. */
export const sessionDay = (session: Pick<Times, "startsAt">): string => fromISO(session.startsAt).ymd;

/**
 * The session "today" means at the venue: the one running right now if any; else, before `dayEndsMins`, the one
 * that was on last night (unless today's is about to start); else the one whose IST date is today; else
 * null (outside the event days).
 */
export function todaySession<S extends Times>(sessions: S[], now: Date, dayEndsMins: number): S | null {
  const t = now.getTime();
  const running = sessions.find((s) => ms(s.startsAt) <= t && t < ms(s.endsAt));
  if (running) return running;
  const { ymd, mins } = istParts(now);
  const today = sessions.find((s) => sessionDay(s) === ymd) ?? null;
  if (mins < dayEndsMins && !(today && ms(today.startsAt) - t <= OPENS_EARLY_MS)) {
    const lastNight = sessions.find((s) => sessionDay(s) === addDays(ymd, -1));
    if (lastNight) return lastNight;
  }
  return today;
}

/** The `day` to record something under: the event day it is part of (see `todaySession`), else the IST date. */
export function eventDay(sessions: Times[], now: Date, dayEndsMins: number): string {
  if (dayEndsMins <= 0) return istParts(now).ymd;
  const s = todaySession(sessions, now, dayEndsMins);
  // One session spanning several dates isn't one day: its rows keep their own dates.
  return s && ms(s.endsAt) - ms(s.startsAt) <= DAY_MS ? sessionDay(s) : istParts(now).ymd;
}

/** Whether staff can still sell for a day that ends at `endsAt`: through that IST date, and until `dayEndsMins` after that night. */
export function counterOpen(endsAt: string, now: Date, dayEndsMins: number): boolean {
  if (istParts(new Date(endsAt)).ymd >= istParts(now).ymd) return true;
  const back = dayEndsMins * 60_000;
  return istParts(new Date(ms(endsAt) - back)).ymd >= istParts(new Date(now.getTime() - back)).ymd;
}
