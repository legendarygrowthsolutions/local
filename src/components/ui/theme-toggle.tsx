"use client";

import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { THEME_COLOR, THEME_COOKIE, THEME_EVENT, type Theme } from "@/lib/theme";
import { cn } from "@/lib/utils";

const listeners = new Set<() => void>();
const read = (): Theme => (document.documentElement.dataset.theme === "light" ? "light" : "dark");

function subscribe(fn: () => void) {
  listeners.add(fn);
  // Also hear the device setting flipping while the visitor has no saved choice.
  window.addEventListener(THEME_EVENT, fn);
  return () => {
    listeners.delete(fn);
    window.removeEventListener(THEME_EVENT, fn);
  };
}

export function setTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.cookie = `${THEME_COOKIE}=${theme}; path=/; max-age=31536000; samesite=lax`;
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", THEME_COLOR[theme]));
  listeners.forEach((fn) => fn());
}

/** Switches between the light theme and the plum dark theme. `withLabel` shows the name of the theme you'd switch to. */
export function ThemeToggle({ className, withLabel }: { className?: string; withLabel?: boolean }) {
  // Server render can't know the theme here (it may follow the device), so it shows the dark state until hydration.
  const theme = useSyncExternalStore(subscribe, read, () => "dark" as Theme);
  const next: Theme = theme === "dark" ? "light" : "dark";
  const Icon = theme === "dark" ? Sun : Moon;
  const label = next === "dark" ? "Dark theme" : "Light theme";
  return (
    <button
      type="button"
      onClick={() => setTheme(next)}
      aria-label={`Switch to ${label.toLowerCase()}`}
      title={`Switch to ${label.toLowerCase()}`}
      suppressHydrationWarning
      className={cn(
        "inline-flex flex-none items-center justify-center gap-2 rounded-full text-ink transition-colors hover:bg-field",
        withLabel ? "h-11 px-4 text-sm font-semibold" : "size-11",
        className,
      )}
    >
      <Icon className="size-[20px]" aria-hidden suppressHydrationWarning />
      {withLabel && <span suppressHydrationWarning>{label}</span>}
    </button>
  );
}
