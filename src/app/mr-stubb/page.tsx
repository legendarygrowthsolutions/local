import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { AppChrome } from "@/components/layout/app-chrome";
import { ActivityStub } from "@/components/v2/activities";
import { Stub, StreetScene } from "@/components/v2/mascot";
import { CouchScene, KartScene, PotteryScene, StageScene } from "@/components/v2/scenes";
import { StubbMoods } from "@/components/v2/stubb-moods";
import s from "@/components/v2/v2.module.css";
import { cn, SITE_NAME } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Meet Mr Stubb",
  description: `Mr Stubb is the ticket stub with legs you see all over ${SITE_NAME}: the half of the ticket you keep, and the one who would rather you went out tonight.`,
};

const FACTS = [
  ["Name", "Mr Stubb. Two b's: one for Friday, one for Saturday."],
  ["Job", "Getting you out of the house."],
  ["Made of", "Paper, mostly. Nerve, partly."],
  ["Size", "Fits in a back pocket."],
  ["Usually found", "Near the front, slightly early."],
  ["Weak against", "Rain and washing machines."],
  ["Says a lot", "\"Booked!\""],
];

const TRAITS = [
  { title: "Game for anything", body: "Football, pottery, an open mic I have no business being at. I say yes first and work out the rest on the way." },
  { title: "Bad at most of it", body: "I have never won at pickleball. I still turn up. Being good was never the point: being there is." },
  { title: "Never late", body: "I'm a ticket. The time is printed on me. Doors at 8 means I'm outside at 7:50, waving." },
  { title: "Keeps everything", body: "The stub is the half you keep. I remember every night out, including the ones that went a bit wrong." },
];

const NIGHTS = [
  { Scene: CouchScene, caption: "Before: me, a couch and a phone. I don't talk about this period." },
  { Scene: StageScene, caption: "My first open mic. Terrified. Went back the next week." },
  { Scene: PotteryScene, caption: "Pottery. It was meant to be a bowl." },
  { Scene: KartScene, caption: "Go-karts. I came last and asked to go again." },
];

const LIKES = ["Plans made at 6 for 8", "Front rows", "First-timers", "Free entry", "Street food on the way home", "My scooter"];
const DISLIKES = ["\"Let's see\"", "One more episode", "Group chats that plan and never go", "Sold out signs", "Being left in a pocket on wash day"];

const H2 = "text-[30px] font-medium leading-[1.1] tracking-tight md:text-[44px]";
const CARD = "rounded-[28px] border border-(--v2-line) bg-(--v2-panel)";

export default function MrStubbPage() {
  return (
    <AppChrome>
      <main className={cn(s.root, "bg-(--v2-page) font-sans text-(--v2-ink)")}>
        <div className="mx-auto flex max-w-[1280px] flex-col gap-16 px-4 pb-16 pt-6 md:gap-24 md:px-8 md:pb-24 md:pt-10">
          {/* Hello */}
          <section className="grid items-center gap-8 rounded-[28px] border-2 border-(--v2-edge) bg-(--v2-band) p-6 text-plum shadow-[6px_6px_0_var(--v2-card-shadow)] md:grid-cols-[minmax(0,1fr)_300px] md:gap-12 md:rounded-[40px] md:p-14">
            <div className="flex flex-col gap-5">
              <p className="w-fit rounded-full border-2 border-plum bg-tangerine px-3 py-1 text-[13px] font-semibold">The {SITE_NAME} mascot</p>
              <h1 className="text-[44px] font-medium leading-[1.02] tracking-tight md:text-[76px]">Hello, I&apos;m Mr Stubb.</h1>
              <p className="max-w-[34ch] text-[19px] leading-snug md:text-[22px]">
                I&apos;m a ticket stub. The half they tear off and hand back: the half you keep. I got legs somewhere along the way and I have not stayed in since.
              </p>
              <Link
                href="/"
                className="group mt-2 flex h-13 w-fit items-center gap-2 rounded-xl border-2 border-plum bg-tangerine px-5 text-[16px] font-semibold shadow-[3px_3px_0_var(--color-plum)] transition-[transform,box-shadow] active:translate-x-0.5 active:translate-y-0.5 active:shadow-none"
              >
                Find something for tonight
                <ArrowRight className="size-5 transition-transform group-hover:translate-x-1" aria-hidden />
              </Link>
            </div>
            <div className="relative mx-auto">
              <p className="absolute -left-4 top-0 z-10 -rotate-6 rounded-2xl border-2 border-plum bg-cream px-4 py-2 text-[15px] font-semibold shadow-[3px_3px_0_var(--color-plum)] md:-left-12">
                See you there!
              </p>
              <Stub wave mood="happy" className={cn(s.bob, "h-[260px] w-auto md:h-[340px]")} />
            </div>
          </section>

          {/* Who I am */}
          <section className="grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-12">
            <div className="flex flex-col gap-6">
              <h2 className={H2}>The short version</h2>
              {/* A ticket: details above the tear line, the stub below. */}
              <div className="rounded-[20px] border-2 border-(--v2-edge) bg-(--v2-band) text-plum shadow-[6px_6px_0_var(--v2-card-shadow)]">
                <dl className="flex flex-col gap-3 p-6">
                  {FACTS.map(([k, v]) => (
                    <div key={k} className="grid grid-cols-[112px_minmax(0,1fr)] gap-3 text-[15px]">
                      <dt className="font-semibold opacity-70">{k}</dt>
                      <dd className="font-medium">{v}</dd>
                    </div>
                  ))}
                </dl>
                <div className="flex items-center justify-between border-t-2 border-dashed border-plum/40 px-6 py-4 text-[13px] font-semibold">
                  <span>Admit one</span>
                  <span>Keep this half</span>
                </div>
              </div>
            </div>
            <div className="flex flex-col gap-6">
              <h2 className={H2}>What I&apos;m like</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                {TRAITS.map((t) => (
                  <div key={t.title} className={cn(CARD, "flex flex-col gap-2 p-6")}>
                    <h3 className="text-[20px] font-semibold tracking-tight">{t.title}</h3>
                    <p className="text-[15px] leading-relaxed text-(--v2-muted)">{t.body}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Moods */}
          <section className="flex flex-col gap-6">
            <h2 className={H2}>I have three faces</h2>
            <StubbMoods />
          </section>

          {/* What I get up to */}
          <section className="flex flex-col gap-6">
            <div className="flex flex-col gap-2">
              <h2 className={H2}>Nights I&apos;ve had</h2>
              <p className="max-w-[52ch] text-[17px] text-(--v2-muted)">I try a different thing most evenings. I&apos;m rarely good at it. I always go again.</p>
            </div>
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
              <div className="relative flex min-h-[320px] flex-col items-center justify-end rounded-[28px] border-2 border-(--v2-edge) bg-(--v2-track) p-6 text-plum">
                <ActivityStub className="h-[200px]" captionClassName="mt-4 flex h-8 justify-center" />
              </div>
              <ul className="grid grid-cols-2 gap-4">
                {NIGHTS.map(({ Scene, caption }) => (
                  <li key={caption} className={cn(CARD, "flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:gap-4 sm:p-4")}>
                    <div className="aspect-square w-full flex-none overflow-hidden rounded-2xl border-2 border-(--v2-edge) sm:w-[128px]">
                      <Scene className="size-full" />
                    </div>
                    <p className="text-[15px] font-medium leading-snug">{caption}</p>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {/* Likes and dislikes */}
          <section className="grid gap-4 md:grid-cols-2">
            <div className={cn(CARD, "flex flex-col gap-4 p-6 md:p-8")}>
              <h2 className="text-[26px] font-medium tracking-tight">Things I love</h2>
              <ul className="flex flex-wrap gap-2">
                {LIKES.map((x) => (
                  <li key={x} className="rounded-full border-2 border-plum bg-tangerine px-3.5 py-1.5 text-[15px] font-semibold text-plum">
                    {x}
                  </li>
                ))}
              </ul>
            </div>
            <div className={cn(CARD, "flex flex-col gap-4 p-6 md:p-8")}>
              <h2 className="text-[26px] font-medium tracking-tight">Things I can&apos;t stand</h2>
              <ul className="flex flex-wrap gap-2">
                {DISLIKES.map((x) => (
                  <li key={x} className="rounded-full border border-(--v2-line-strong) px-3.5 py-1.5 text-[15px] font-medium">
                    {x}
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {/* Sign-off */}
          <section className="flex flex-col items-center gap-5 text-center">
            <h2 className="max-w-[18ch] text-[34px] font-medium leading-[1.05] tracking-tight md:text-[56px]">I&apos;ll be outside. Slightly early.</h2>
            <p className="max-w-[46ch] text-[17px] text-(--v2-muted)">
              You&apos;ll spot me around {SITE_NAME}: on the couch, on a stage, somewhere near the front. Wave back.
            </p>
            <Link
              href="/"
              className="group flex h-13 items-center gap-2 rounded-xl border-2 border-plum bg-tangerine px-5 text-[16px] font-semibold text-plum shadow-[3px_3px_0_var(--v2-btn-shadow)] transition-[transform,box-shadow] active:translate-x-0.5 active:translate-y-0.5 active:shadow-none"
            >
              See what&apos;s on tonight
              <ArrowRight className="size-5 transition-transform group-hover:translate-x-1" aria-hidden />
            </Link>
          </section>
        </div>
        <StreetScene className="block h-[220px] w-full border-t-2 border-(--v2-edge) md:h-[340px]" />
      </main>
    </AppChrome>
  );
}
