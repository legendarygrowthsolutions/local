"use client";

import { leaveHostViewAction } from "@/app/admin/host-view-actions";
import { Select } from "@/components/ui/select";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePagePath } from "@/lib/use-page-path";
import { Fragment, useState } from "react";
import { m } from "motion/react";
import {
  ArrowUpRight, BadgePercent, BarChart3, CalendarRange, ExternalLink, LayoutDashboard, ListChecks, MapPin, Menu, PanelLeftClose, PanelLeftOpen, ScanLine, Settings, Ticket, Users, Wallet,
  type LucideIcon,
} from "lucide-react";
import { Sheet } from "@/components/ui/sheet";
import { useSwitchHost } from "@/lib/api/host-hooks";
import { Wordmark } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { HOST_NAV_COOKIE } from "@/lib/host-nav";
import { cn, SITE_NAME } from "@/lib/utils";
import type { HostPermission } from "@/contracts";

export interface ShellProps {
  host: { id: string; slug: string; brandName: string; type: string; kycStatus: string; mode: "marketplace" | "standalone" };
  role: "owner" | "manager";
  /** The role's name: "Owner", "Manager" or a custom role. */
  roleName: string;
  /** What this member may do; decides which pages the menu shows (each page checks again). */
  perms: HostPermission[];
  /** A manager limited to some of the host's venues and events. */
  scoped?: boolean;
  hasVenues: boolean;
  memberships: { id: string; brandName: string; role: string }[];
  userName: string;
  citySlug: string;
  /** A superadmin looking at a host they aren't on the team of. */
  adminView?: boolean;
  /** The desktop menu starts as the icon rail (the saved choice, read from HOST_NAV_COOKIE). */
  navCollapsed?: boolean;
  children: React.ReactNode;
}

/** `perm`: shown with any of these permissions; `owner`: the owner only (team and roles). */
type NavItem = { href: string; label: string; icon: LucideIcon; owner?: boolean; perm?: HostPermission[]; venue?: boolean; exact?: boolean; publicOnly?: boolean; group?: keyof typeof GROUPS };
/**
 * The sidebar's headings. An event's own bookings, check-in, reports and discounts are tabs inside that event
 * (see event-workspace-nav), so the menu leaves them out. A host with courts has no event tabs for those, so it
 * keeps the pages that cover every listing (`venue`). The pages stay reachable by link for everyone:
 * notifications open /host/bookings, and member tags live on /host/discounts.
 */
const GROUPS = { all: "Across all listings", account: "Account" } as const;
// Wireframe 19 order and labels ("Reviews" is out of scope for v1).
const NAV: NavItem[] = [
  { href: "/host", label: "Dashboard", icon: LayoutDashboard, exact: true },
  { href: "/host/listings", label: "Listings", icon: ListChecks },
  { href: "/host/bookings", label: "Bookings", icon: Ticket, perm: ["bookings"], venue: true, group: "all" },
  { href: "/host/slots", label: "Slots & calendar", icon: CalendarRange, venue: true, publicOnly: true, perm: ["slots", "bookings", "record"], group: "all" },
  { href: "/host/checkin", label: "Check-in scanner", icon: ScanLine, perm: ["checkin"], venue: true, group: "all" },
  { href: "/host/reports", label: "Reports", icon: BarChart3, perm: ["reports"], venue: true, group: "all" },
  { href: "/host/discounts", label: "Discounts", icon: BadgePercent, perm: ["discounts"], venue: true, group: "all" },
  { href: "/host/payouts", label: "Payouts", icon: Wallet, perm: ["payouts"], group: "account" },
  { href: "/host/locations", label: "Locations", icon: MapPin, perm: ["locations"], group: "account" },
  { href: "/host/team", label: "Team & roles", icon: Users, owner: true, group: "account" },
  { href: "/host/settings", label: "Settings", icon: Settings, perm: ["settings"], group: "account" },
];

export function HostShell({ host, role, roleName, perms, scoped, hasVenues, memberships, userName, citySlug, adminView, navCollapsed, children }: ShellProps) {
  const pathname = usePagePath();
  const router = useRouter();
  const [more, setMore] = useState(false);
  const [collapsed, setCollapsed] = useState(!!navCollapsed);
  const setNav = (to: boolean) => {
    setCollapsed(to);
    document.cookie = `${HOST_NAV_COOKIE}=${to ? "1" : "0"}; path=/; max-age=31536000; samesite=lax`;
  };
  const switchHost = useSwitchHost();
  const isOrganiser = host.mode === "standalone";
  const items = NAV.filter((n) => (!n.owner || role === "owner") && (!n.perm || n.perm.some((p) => perms.includes(p))) && (!n.venue || hasVenues) && !(n.publicOnly && isOrganiser));
  const active = (n: NavItem) => (n.exact ? pathname === n.href : pathname.startsWith(n.href));
  const primary = items.filter((n) => ["/host", "/host/listings", "/host/bookings", "/host/checkin"].includes(n.href));
  const rest = items.filter((n) => !primary.includes(n));
  // The listing editor runs full width with its own top bar (wireframe 20).
  // A superadmin looking at someone else's console leaves to that host's public page, not the city home
  // (organisers with private events only have no public page).
  const toHost = !!adminView && host.mode !== "standalone";
  const exitHref = toHost ? `/b/${host.slug}` : `/${citySlug}`;
  const exitLabel = toHost ? `${host.brandName}'s page` : `Back to ${SITE_NAME}`;
  const AdminBar = adminView ? (
    <form action={leaveHostViewAction} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 bg-ink px-4 py-2 text-sm text-surface md:px-8">
      <span>
        Superadmin view of <b>{host.brandName}</b>. You have the owner&apos;s access, and what you change here is real.
      </span>
      <button type="submit" className="font-semibold underline underline-offset-2">
        Back to superadmin
      </button>
    </form>
  ) : null;
  if (/^\/host\/listings\/(new|[^/]+\/edit)/.test(pathname))
    return (
      <div className="min-h-dvh bg-ground">
        {AdminBar}
        {children}
      </div>
    );

  const RoleCard = (
    <div className="flex flex-col gap-1.5 rounded-xl bg-tint p-3 text-[13px]">
      <b className="truncate">{host.brandName}</b>
      {/* Everyone in the console is an approved host. KYC is only about paid ticketing, so "none" is not a warning. */}
      <span className={cn("font-semibold", host.kycStatus === "pending" ? "text-warn" : "text-free")}>
        {host.kycStatus === "verified" ? "Verified host" : host.kycStatus === "pending" ? "Approved · KYC in review" : "Approved host"}
      </span>
      <span className="flex items-center gap-1.5">
        <span className={cn("rounded-md px-2 py-0.5 text-[11px] font-semibold", role === "owner" ? "bg-brand text-on-brand" : "bg-ink text-surface")}>{roleName.toUpperCase()}</span>
        <span className="truncate text-xs text-brand-ink">{userName}</span>
      </span>
      <span className="text-[11px] leading-[1.35] text-brand-ink">
        {role === "owner"
          ? "You decide what each team member can do: Team & roles."
          : `${perms.includes("money") ? "Your role includes money." : "Your role doesn't show money."}${scoped ? " You see the venues and events you've been given." : ""}`}
      </span>
    </div>
  );

  const HostSwitcher =
    memberships.length > 1 ? (
      <Select
        aria-label="Switch host"
        value={host.id}
        onChange={(val) => switchHost.mutate(val, { onSuccess: () => router.refresh() })}
        className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink outline-none"
      >
        {memberships.map((m) => (
          <option key={m.id} value={m.id} className="text-ink">
            {m.brandName} ({m.role})
          </option>
        ))}
      </Select>
    ) : null;

  return (
    <div className={cn("min-h-dvh bg-ground md:grid", collapsed ? "md:grid-cols-[68px_1fr]" : "md:grid-cols-[250px_1fr]")}>
      {/* Desktop sidebar (wireframe 19) */}
      <aside className={cn("sticky top-0 hidden h-dvh flex-col border-r border-line bg-surface py-5 md:flex", collapsed ? "items-center px-3" : "px-3.5")}>
        {collapsed ? (
          <>
            <Link href="/host" className="grid size-11 place-items-center text-logo" aria-label="Host console home">
              {/* The app icon: a filled tile, so it is painted as a picture and not as a text-coloured mask like the wordmark. */}
              <span aria-hidden className="size-9 rounded-[7px] bg-cover" style={{ backgroundImage: "url(/brand/tonite-icon-tn.svg)" }} />
            </Link>
            <button type="button" onClick={() => setNav(false)} aria-label="Expand menu" title="Expand menu" className="mt-1 mb-2 grid size-11 place-items-center rounded-lg text-muted hover:bg-field hover:text-ink">
              <PanelLeftOpen className="size-5" />
            </button>
          </>
        ) : (
          <>
            <div className="flex items-center justify-between pl-3">
              <Link href="/host" className="text-logo">
                <Wordmark />
              </Link>
              <button type="button" onClick={() => setNav(true)} aria-label="Collapse menu" title="Collapse menu" className="grid size-11 place-items-center rounded-lg text-muted hover:bg-field hover:text-ink">
                <PanelLeftClose className="size-5" />
              </button>
            </div>
            <p className="px-3 pb-3.5 text-[11px] font-medium text-muted">Host console</p>
            {memberships.length > 1 && <div className="mx-1 mb-3">{HostSwitcher}</div>}
          </>
        )}
        {/* Only the menu scrolls; the block under it stays at the bottom of the screen. */}
        <nav aria-label="Host" className={cn("no-scrollbar flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto", !collapsed && "self-stretch")}>
          {items.map((n, i) => {
            const on = active(n);
            const newGroup = n.group && n.group !== items[i - 1]?.group;
            return (
              <Fragment key={n.href}>
                {newGroup && (collapsed ? <hr className="my-2 w-full shrink-0 border-line" /> : <p className="px-3 pt-4 pb-1 text-[11px] font-medium text-muted">{GROUPS[n.group!]}</p>)}
                <Link
                  href={n.href}
                  aria-current={on ? "page" : undefined}
                  aria-label={collapsed ? n.label : undefined}
                  title={collapsed ? n.label : undefined}
                  className={cn(
                    "relative flex h-[44px] shrink-0 items-center rounded-lg text-sm font-medium transition-colors",
                    collapsed ? "w-11 justify-center" : "px-3",
                    on ? "text-on-brand" : "text-ink-2 hover:bg-field",
                  )}
                >
                  {on && <m.span layoutId="host-nav" className="absolute inset-0 rounded-lg bg-brand" />}
                  {collapsed ? <n.icon className="relative size-5" /> : <span className="relative">{n.label}</span>}
                </Link>
              </Fragment>
            );
          })}
        </nav>
        {collapsed ? (
          <div className="flex shrink-0 flex-col items-center gap-1 border-t border-line pt-3">
            {isOrganiser && role === "owner" && (
              <Link href="/host/apply" aria-label="List publicly" title="List publicly" className="grid size-11 place-items-center rounded-lg text-brand hover:bg-tint">
                <ArrowUpRight className="size-5" />
              </Link>
            )}
            <Link href={exitHref} aria-label={exitLabel} title={exitLabel} className="grid size-11 place-items-center rounded-lg text-muted hover:bg-field hover:text-ink">
              <ExternalLink className="size-5" />
            </Link>
            <ThemeToggle className="rounded-lg text-muted hover:text-ink" />
          </div>
        ) : (
          <div className="flex shrink-0 flex-col gap-3 border-t border-line pt-4">
            {isOrganiser && role === "owner" && (
              <Link href="/host/apply" className="flex h-10 items-center justify-center rounded-lg border border-brand px-3 text-sm font-semibold text-brand-ink hover:bg-tint">
                List publicly
              </Link>
            )}
            {RoleCard}
            <Link href={exitHref} className="flex items-center gap-2 px-3 text-sm text-muted hover:text-ink">
              <ExternalLink className="size-4 shrink-0" /> <span className="truncate">{exitLabel}</span>
            </Link>
            <ThemeToggle withLabel className="h-9 justify-start self-start px-3 text-muted hover:text-ink" />
          </div>
        )}
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-ground/90 px-4 backdrop-blur-md md:hidden">
        <Link href="/host" className="flex-none text-logo">
          <Wordmark />
        </Link>
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-muted">{host.brandName}</span>
        <span className={cn("rounded-md px-1.5 py-0.5 text-[11px] font-semibold", role === "owner" ? "bg-tint text-brand-ink" : "bg-field text-muted")}>{roleName.toUpperCase()}</span>
      </header>

      <main className="min-w-0 pb-24 md:pb-10">
        {AdminBar}
        {children}
      </main>

      {/* Mobile bottom nav */}
      <nav aria-label="Host" className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 backdrop-blur-md md:hidden">
        <ul className="flex justify-around px-2 pt-1.5 pb-1.5">
          {[...primary, { href: "#more", label: "More", icon: Menu } as NavItem].map((n) => {
            const Icon = n.icon;
            const on = n.href === "#more" ? rest.some(active) : active(n);
            const inner = (
              <>
                <span className="relative grid h-8 w-14 place-items-center">
                  {on && <m.span layoutId="host-tab" className="absolute inset-0 rounded-full bg-tint" />}
                  <Icon className={cn("relative size-[24px]", on ? "text-brand" : "text-muted")} />
                </span>
                <span className={cn("text-[11px] font-semibold", on ? "text-brand-ink" : "text-muted")}>{n.label}</span>
              </>
            );
            return (
              <li key={n.href} className="flex-1">
                {n.href === "#more" ? (
                  <button type="button" onClick={() => setMore(true)} className="flex w-full flex-col items-center gap-0.5 py-1">
                    {inner}
                  </button>
                ) : (
                  <Link href={n.href} className="flex flex-col items-center gap-0.5 py-1">
                    {inner}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      </nav>
      <Sheet open={more} onOpenChange={setMore} title={host.brandName} description={roleName}>
        <div className="flex flex-col gap-1 pb-4">
          {rest.map((n) => (
            <Link key={n.href} href={n.href} onClick={() => setMore(false)} className="flex h-12 items-center gap-3 rounded-xl px-3 font-semibold hover:bg-field">
              <n.icon className="size-5 text-brand" /> {n.label}
            </Link>
          ))}
          <Link href={exitHref} onClick={() => setMore(false)} className="flex h-12 items-center gap-3 rounded-xl px-3 font-medium text-muted hover:bg-field">
            <ExternalLink className="size-5 shrink-0" /> <span className="truncate">{exitLabel}</span>
          </Link>
          <ThemeToggle withLabel className="h-12 w-full justify-start gap-3 rounded-xl px-3 text-base text-muted" />
          {isOrganiser && role === "owner" && (
            <Link href="/host/apply" onClick={() => setMore(false)} className="flex h-12 items-center gap-3 rounded-xl px-3 font-semibold text-brand-ink hover:bg-field">
              <ArrowUpRight className="size-5 text-brand" /> List publicly
            </Link>
          )}
          {memberships.length > 1 && (
            <div className="mt-2 rounded-xl bg-feature p-3">
              <p className="mb-1 text-xs font-medium text-feature-muted">Switch host</p>
              {HostSwitcher}
            </div>
          )}
        </div>
      </Sheet>
    </div>
  );
}

export function PageHead({ title, sub, action }: { title: string; sub?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-display text-[28px] font-medium leading-tight md:text-[32px]">{title}</h1>
        {sub && <p className="mt-0.5 text-sm text-muted">{sub}</p>}
      </div>
      {action}
    </div>
  );
}
