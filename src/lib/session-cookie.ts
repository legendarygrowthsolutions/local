/**
 * The sign-in cookie's name and lifetime, kept apart from the session code so the request proxy
 * (which must not load the database) can re-issue the cookie.
 *
 * People stay signed in for 90 days from their last visit. The database row slides (lib/session.ts)
 * and the cookie is re-issued on ordinary page visits (src/proxy.ts), so someone who keeps coming
 * back is never asked for a code again; 90 days away signs them out.
 */
export const SESSION_COOKIE = "tonite_session";
export const SESSION_DAYS = 90;

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === "1" : process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  };
}
