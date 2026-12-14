import type { Metadata } from "next";
import { BadgePercent, MapPin, Ticket } from "lucide-react";
import { AppChrome } from "@/components/layout/app-chrome";
import { JoinPanel } from "@/components/club/join-club";
import { JoinBackdrop, Sparkle } from "@/components/club/backdrop";
import { getSessionUser } from "@/lib/session";
import { clubStatus } from "@/services/club";
import { CLUB_NAME, CLUB_PERKS, CLUB_PITCH } from "@/lib/club";

export const metadata: Metadata = {
  title: `Join ${CLUB_NAME}`,
  description: `Free membership. ${CLUB_PITCH}`,
  alternates: { canonical: "/join" },
};

const ICONS = [Ticket, BadgePercent, MapPin];

const FAQ: { q: string; a: string }[] = [
  { q: "Is it really free?", a: "Yes. There's nothing to pay, now or later." },
  {
    q: "What will you send me?",
    a: "A few messages a month at most: big events before they're announced, member prices, and the week's best picks in Nagpur. No spam, and we never share your number.",
  },
  {
    q: "How do I leave?",
    a: "Tap Leave membership on this page, from your profile, whenever you like. You'll still get messages about tickets you've booked.",
  },
];

export default async function JoinPage() {
  const user = await getSessionUser();
  const member = user ? (await clubStatus(user.id)).member : false;

  return (
    <AppChrome>
      <div className="relative isolate">
        <JoinBackdrop />
        <main className="mx-auto flex max-w-xl flex-col gap-8 px-5 py-8 md:py-14">
          <div className="relative overflow-hidden rounded-[24px] bg-feature px-6 py-8 text-white ring-1 ring-white/10">
            <span
              className="absolute -right-16 -top-20 size-[220px] rounded-full bg-spark opacity-30 blur-[70px]"
              aria-hidden
            />
            <span
              className="absolute -bottom-24 -left-10 size-[180px] rounded-full bg-brand-soft opacity-15 blur-[70px]"
              aria-hidden
            />
            <Sparkle className="absolute right-7 top-7 size-7 text-spark" />
            <Sparkle className="absolute right-[68px] top-[58px] size-3 text-spark opacity-70" />
            <div className="relative">
              <p className="text-sm font-semibold text-brand-soft">
                Free membership
              </p>
              <h1 className="mt-1 font-display text-[36px] font-medium leading-[1.05]">
                Join {CLUB_NAME}.
              </h1>
              <p className="mt-3 text-[16px] text-feature-muted">
                {CLUB_PITCH}
              </p>
            </div>
          </div>

          <ul className="flex flex-col gap-4">
            {CLUB_PERKS.map((p, i) => {
              const Icon = ICONS[i] ?? Ticket;
              return (
                <li key={p.title} className="flex gap-4">
                  <span
                    className="grid size-11 flex-none place-items-center rounded-full bg-tint text-brand"
                    aria-hidden
                  >
                    <Icon className="size-5" />
                  </span>
                  <div>
                    <h2 className="text-[17px] font-semibold">{p.title}</h2>
                    <p className="text-[15px] text-muted">{p.body}</p>
                  </div>
                </li>
              );
            })}
          </ul>

          <JoinPanel signedIn={!!user} member={member} />

          <section aria-labelledby="join-faq" className="flex flex-col gap-2">
            <h2 id="join-faq" className="font-display text-[22px] font-medium">
              Questions
            </h2>
            <div className="overflow-hidden rounded-[20px] border border-line bg-surface">
              {FAQ.map((f) => (
                <details
                  key={f.q}
                  className="group border-b border-line px-4 last:border-0"
                >
                  <summary className="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-3 text-[15px] font-medium">
                    {f.q}
                    <span
                      className="text-xl text-subtle transition-transform group-open:rotate-45"
                      aria-hidden
                    >
                      +
                    </span>
                  </summary>
                  <p className="pb-4 text-[15px] text-muted">{f.a}</p>
                </details>
              ))}
            </div>
          </section>
        </main>
      </div>
    </AppChrome>
  );
}
