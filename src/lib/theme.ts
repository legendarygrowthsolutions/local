/**
 * Light is the cream theme, dark the plum one. A visitor who has never picked gets whatever their
 * device is set to; once they use the switch, the choice is stored in a cookie so the server can
 * render it.
 */
export type Theme = "light" | "dark";
export const THEME_COOKIE = "tonite_theme";

/** The theme the visitor picked with the switch, or null when they are following their device. */
export function savedTheme(value: string | undefined): Theme | null {
  return value === "light" || value === "dark" ? value : null;
}

export const THEME_COLOR: Record<Theme, string> = { light: "#FFF7EB", dark: "#470937" };

/** Fired on `window` when the theme changes without the switch (the device setting flipped). */
export const THEME_EVENT = "tonite:theme";

/**
 * Runs in <head> before anything is painted, only for visitors with no saved choice: sets the theme
 * from the device setting and keeps following it until they pick one themselves.
 */
export const FOLLOW_DEVICE_SCRIPT = `(function(){var m=matchMedia("(prefers-color-scheme: dark)"),d=document.documentElement;function a(){if(/(?:^|; )${THEME_COOKIE}=/.test(document.cookie))return;d.dataset.theme=m.matches?"dark":"light";window.dispatchEvent(new Event("${THEME_EVENT}"))}a();m.addEventListener("change",a)})()`;

/** Set once the first-visit intro has played, so it is shown once per browser. */
export const INTRO_COOKIE = "tonite_intro";
/** v2 preloader: a session cookie, so it plays on the first page of each visit. */
export const V2_INTRO_COOKIE = "tonite_v2_intro";
