"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";
import { cn } from "@/lib/utils";

/**
 * Search box plus dropdown filters for an admin list. Put `Select`s (with `name`) in `children`.
 * Applies by itself: a dropdown pick at once, typing after a short pause. Nothing to press.
 * `keep` carries params the form must not lose (the tab); `page` and the open row are left out so a new search starts at page 1.
 */
export function FilterBar({
  action,
  q,
  placeholder,
  keep = {},
  filtered,
  children,
}: {
  action: string;
  q?: string;
  placeholder: string;
  keep?: Record<string, string | undefined>;
  /** Any search or filter is on: shows Clear. */
  filtered: boolean;
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const kept = Object.entries(keep).filter((e): e is [string, string] => !!e[1]);
  const clear = `${action}${kept.length ? `?${new URLSearchParams(kept)}` : ""}`;

  const apply = () => {
    clearTimeout(timer.current);
    if (!form.current) return;
    const params = new URLSearchParams();
    for (const [k, v] of new FormData(form.current)) if (typeof v === "string" && v.trim()) params.set(k, v.trim());
    const url = `${action}${params.size ? `?${params}` : ""}`;
    if (url !== window.location.pathname.replace(/^\/v2/, "") + window.location.search) start(() => router.replace(url, { scroll: false }));
  };
  const applyRef = useRef(apply);
  useEffect(() => {
    applyRef.current = apply;
  });

  // Our dropdowns post from a hidden input and fire `change` on it when the admin picks something.
  useEffect(() => {
    const el = form.current;
    const onChange = (e: Event) => {
      if (e.target !== input.current) applyRef.current();
    };
    el?.addEventListener("change", onChange);
    return () => {
      el?.removeEventListener("change", onChange);
      clearTimeout(timer.current);
    };
  }, []);

  // Clear, Back or a tab link changed the search from outside: show it, unless the admin is mid-word.
  useEffect(() => {
    if (input.current && document.activeElement !== input.current) input.current.value = q ?? "";
  }, [q]);

  return (
    <form
      ref={form}
      method="get"
      action={action}
      role="search"
      aria-busy={pending || undefined}
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        apply();
      }}
    >
      {kept.map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <input
        ref={input}
        type="search"
        name="q"
        defaultValue={q ?? ""}
        placeholder={placeholder}
        aria-label={placeholder}
        onInput={() => {
          clearTimeout(timer.current);
          timer.current = setTimeout(() => applyRef.current(), 300);
        }}
        className={cn("h-11 min-w-56 flex-1 rounded-xl border border-line-strong bg-surface px-3.5 text-[15px] outline-none focus:border-brand", pending && "border-brand/60")}
      />
      {children}
      {filtered && (
        <Link href={clear} scroll={false} className="px-2 text-sm font-semibold text-muted hover:text-ink">
          Clear
        </Link>
      )}
    </form>
  );
}
