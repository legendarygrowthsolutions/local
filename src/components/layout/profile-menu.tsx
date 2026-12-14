"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePagePath } from "@/lib/use-page-path";
import { useEffect, useRef, useState } from "react";
import { Bell, Heart, Inbox, LogOut, Ticket, UserRound } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { useLogout } from "@/lib/api/hooks";

const LINKS = [
  { href: "/me", label: "Profile", icon: UserRound },
  { href: "/me/bookings", label: "Bookings", icon: Ticket },
  { href: "/me/inbox", label: "Inbox", icon: Inbox },
  { href: "/me/saved", label: "Saved", icon: Heart },
  { href: "/me/notifications", label: "Notification settings", icon: Bell },
];

const ROW = "flex h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors hover:bg-field";

/** The avatar in the desktop header: opens the account links, the light/dark switch and log out. */
export function ProfileMenu({ name, avatar }: { name?: string | null; avatar?: string | null }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const pathname = usePagePath();
  const router = useRouter();
  const logout = useLogout();

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div ref={box} className="relative flex-none">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-label="Your account" aria-haspopup="menu" aria-expanded={open} className="block rounded-full">
        <Avatar name={name} src={avatar} className="size-[44px] text-sm" />
      </button>
      {open && (
        <div role="menu" aria-label="Your account" className="absolute right-0 top-[calc(100%+10px)] z-50 w-60 rounded-2xl border border-line bg-surface p-2 shadow-lift">
          {name && <p className="truncate px-3 pb-2 pt-1.5 text-sm font-semibold">{name}</p>}
          {LINKS.map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} role="menuitem" onClick={() => setOpen(false)} aria-current={pathname === href ? "page" : undefined} className={ROW}>
              <Icon className="size-[18px] text-muted" strokeWidth={1.8} aria-hidden /> {label}
            </Link>
          ))}
          <div className="my-2 border-t border-line" />
          <ThemeToggle withLabel className="h-11 w-full justify-start gap-3 rounded-xl px-3 text-sm font-medium [&>svg]:size-[18px] [&>svg]:text-muted" />
          <button
            type="button"
            role="menuitem"
            disabled={logout.isPending}
            onClick={() =>
              logout.mutate(undefined, {
                onSuccess: () => {
                  setOpen(false);
                  router.replace("/");
                  router.refresh();
                },
              })
            }
            className={ROW}
          >
            <LogOut className="size-[18px] text-muted" strokeWidth={1.8} aria-hidden /> {logout.isPending ? "Logging out…" : "Log out"}
          </button>
        </div>
      )}
    </div>
  );
}
