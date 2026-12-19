/** Only same-site paths: rejects `//host`, `/\\host` and anything that parses to another origin. */
export function safeNext(next: string | null | undefined, fallback = "/") {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return fallback;
  try {
    const u = new URL(next, "https://local.invalid");
    return u.origin === "https://local.invalid" ? u.pathname + u.search + u.hash : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Who a sign-in is for, from where they were going. Guests book tickets (`/login`). Everyone who works an event
 * (organisers, their teams, event staff) and tonite's own team share one sign-in, `/host/login`, which works out
 * where each person goes (`workLanding` in lib/host-session.ts). Applying to host is still a guest's step, so
 * `/host/apply` stays on the guest login.
 */
export type LoginArea = "guest" | "staff" | "host";
export function loginArea(next: string): LoginArea {
  if (/^\/ops(?:[/?#]|$)/.test(next)) return "staff";
  if (/^\/host\/apply(?:[/?#]|$)/.test(next)) return "guest";
  if (/^\/(?:host|admin)(?:[/?#]|$)/.test(next)) return "host";
  return "guest";
}

const PAGE: Record<LoginArea, string> = { guest: "/login", staff: "/host/login", host: "/host/login" };
/** Where someone landing signed out on `next` goes: /ops and /host are also what their logins open by default. */
const HOME: Record<LoginArea, string> = { guest: "/", staff: "/ops", host: "/host" };

/** The login page for someone who was going to `next` (and back there afterwards). */
export function loginPath(next: string): string {
  const area = loginArea(next);
  return next === HOME[area] && area !== "guest" ? PAGE[area] : `${PAGE[area]}?next=${encodeURIComponent(next)}`;
}
