import { Star, Store } from "lucide-react";
import { formatINR } from "@/lib/pricing";
import { cn } from "@/lib/utils";

/** `channel: "counter"` = sold only at the venue: listed with its price, bought there. */
interface Row { id: string; name: string; description: string; price: number; remaining: number; sessionId?: string | null; featured?: boolean; section?: string | null; channel?: string; counterPrice?: number | null }

/** What the guest pays: at the venue for venue-only items (what staff charge), else the booking price. */
const priceOf = (t: Row) => (t.channel === "counter" ? t.counterPrice ?? t.price : t.price);

/** Featured tickets first (in their own order), then the rest as they were. */
export function featuredFirst<T extends { featured?: boolean }>(tickets: T[]): T[] {
  return [...tickets.filter((t) => t.featured), ...tickets.filter((t) => !t.featured)];
}

/**
 * The list as guests read it: featured tickets on top, then the rest in the organiser's order, with tickets that
 * share a section gathered under its heading (placed where the section first appears). `title: null` = no heading.
 */
export function ticketSections<T extends { featured?: boolean; section?: string | null }>(tickets: T[]): { title: string | null; featured: boolean; tickets: T[] }[] {
  const out: { title: string | null; featured: boolean; tickets: T[] }[] = [];
  const featured = tickets.filter((t) => t.featured);
  if (featured.length) out.push({ title: null, featured: true, tickets: featured });
  for (const t of tickets) {
    if (t.featured) continue;
    const title = t.section?.trim() || null;
    const last = out[out.length - 1];
    // Loose tickets keep their place between sections; a section's tickets all join its first appearance.
    const home = title ? out.find((s) => !s.featured && s.title === title) : last && !last.featured && last.title === null ? last : undefined;
    if (home) home.tickets.push(t);
    else out.push({ title, featured: false, tickets: [t] });
  }
  return out;
}

/**
 * An event's tickets and prices. The ones the organiser marked as featured sit on top, highlighted; the ones filed
 * under a section sit together under its heading. `days` (session id → "Day 1") labels a ticket that is for one day.
 */
export function TicketList({ tickets, days = {} }: { tickets: Row[]; days?: Record<string, string> }) {
  const multiDay = Object.keys(days).length > 1;
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface">
      {ticketSections(tickets).map((s, i) => (
        <section key={`${s.title ?? "loose"}-${i}`} className={cn(i > 0 && "border-t border-line")} aria-label={s.title ?? undefined}>
          {s.title && (
            <h3 className="flex items-baseline justify-between gap-3 bg-field px-4 py-2 text-[13px] font-semibold text-ink-2">
              {s.title}
              <span className="font-normal text-muted">{fromLabel(s.tickets)}</span>
            </h3>
          )}
          <ul className="divide-y divide-line">
            {s.tickets.map((t) => {
              const day = multiDay && t.sessionId ? days[t.sessionId] : null;
              return (
                <li key={t.id} className={cn("flex items-center justify-between gap-3 px-4 py-3.5", t.featured && "bg-tint py-4 shadow-[inset_4px_0_0_var(--color-spark)]")}>
                  <div className="min-w-0">
                    {t.featured && (
                      <p className="mb-1 inline-flex items-center gap-1 rounded-md bg-spark px-2 py-0.5 text-[11px] font-semibold text-spark-ink">
                        <Star className="size-3 fill-current" aria-hidden /> Featured
                      </p>
                    )}
                    <p className={cn("font-semibold", t.featured ? "text-[17px]" : "text-[15px]")}>
                      {t.name}
                      {day && <span className="font-normal text-muted"> · {day}</span>}
                    </p>
                    {t.description && <p className={cn("text-[13px]", t.featured ? "text-ink-2" : "text-muted")}>{t.description}</p>}
                    {t.channel === "counter" && (
                      <p className="mt-1 inline-flex items-center gap-1 rounded-md bg-field px-2 py-0.5 text-[11px] font-semibold text-ink-2">
                        <Store className="size-3" aria-hidden /> At the venue: pay there
                      </p>
                    )}
                  </div>
                  <span className={cn("shrink-0 font-semibold", t.featured && "text-[17px]", t.remaining === 0 && "text-subtle line-through")}>{formatINR(priceOf(t), { free: "Free" })}</span>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** "4 options · from ₹150" beside a section heading. */
function fromLabel(tickets: Row[]) {
  const min = Math.min(...tickets.map(priceOf));
  const same = tickets.every((t) => priceOf(t) === min);
  const n = `${tickets.length} ${tickets.length === 1 ? "option" : "options"}`;
  return `${n} · ${same ? "" : "from "}${formatINR(min, { free: "Free" })}`;
}
