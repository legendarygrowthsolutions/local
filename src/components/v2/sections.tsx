"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, m, useInView, useReducedMotion } from "motion/react";
import { ChevronDown, ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";
import { CategoryIcon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { ActivityStub } from "./activities";
import { StreetScene } from "./mascot";
import { BadmintonScene, BedScene, CouchScene, DinnerScene, KartScene, PartyScene, PickleballScene, PotteryScene, StageScene, TvScene } from "./scenes";
import s from "./v2.module.css";

const ease = [0.22, 1, 0.36, 1] as const;
export type Tag = { label: string; href: string; icon: string };

const pop = {
  initial: { opacity: 0, scale: 0.6, y: 10 },
  whileInView: { opacity: 1, scale: 1, y: 0 },
  viewport: { once: true, margin: "-60px" },
};

/* ───────────── Loop track: pick → book → go → again ───────────── */

const STEPS = ["Pick a night", "Book in a tap", "Show up", "Go again"];

export function LoopTrack() {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setStep((i) => (i + 1) % STEPS.length), 1600);
    return () => clearInterval(t);
  }, []);
  // Clockwise: top-left, top-right, bottom-right, bottom-left.
  const spots = ["left-[14%] top-[13%]", "right-[14%] top-[13%]", "right-[14%] bottom-[13%]", "left-[14%] bottom-[13%]"];
  return (
    <section className="flex flex-col items-center gap-12 pt-16 text-center">
      <m.h2 initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.6, ease }} className="text-[32px] font-medium leading-tight tracking-tight md:text-[52px]">
        Free tonight and no idea what to do?
      </m.h2>
      <m.div
        initial={{ opacity: 0, scale: 0.94 }}
        whileInView={{ opacity: 1, scale: 1 }}
        viewport={{ once: true, margin: "-80px" }}
        transition={{ duration: 0.7, ease }}
        className="relative mt-16 w-full max-w-[1100px] rounded-[56px] border-2 border-(--v2-edge) bg-(--v2-track) px-6 pb-10 pt-24 text-plum md:h-[320px] md:rounded-full md:p-0"
      >
        {/* the inner lane */}
        <div className="absolute inset-[16px] rounded-[42px] border-2 border-dashed border-plum/30 md:inset-[22px] md:rounded-full" />
        {/* the mascot leans out over the top edge */}
        <ActivityStub
          className="absolute left-1/2 top-0 h-[150px] -translate-x-1/2 -translate-y-[58%] md:h-[188px]"
          captionClassName="absolute inset-x-0 top-[62px] md:top-[76px]"
        />
        {/* phones: the loop runs top to bottom */}
        <ol className="relative flex flex-col items-center gap-1 md:hidden">
          {STEPS.map((label, i) => {
            const on = step === i;
            return (
              <li key={label} className="flex flex-col items-center gap-1">
                <span className={cn("relative rounded-full px-4 py-1.5 text-lg font-semibold transition-colors duration-300", on ? "text-cream" : "text-plum")}>
                  {on && <m.span layoutId="loop-step-sm" className="absolute inset-0 rounded-full bg-plum" transition={{ type: "spring", stiffness: 300, damping: 30 }} />}
                  <span className="relative">{label}</span>
                </span>
                {i < STEPS.length - 1 ? (
                  <ChevronDown className={cn("size-5 transition-transform duration-500", on && "translate-y-1")} strokeWidth={3} />
                ) : (
                  <span className="mt-2 flex items-center gap-1.5 text-sm font-semibold opacity-70">
                    <RotateCcw className="size-4" aria-hidden /> and round again
                  </span>
                )}
              </li>
            );
          })}
        </ol>
        {STEPS.map((label, i) => {
          const on = step === i;
          const Arrow = i < 2 ? ChevronRight : ChevronLeft;
          return (
            <div key={label} className={cn("absolute flex items-center gap-2 max-md:hidden", spots[i], i >= 2 && "flex-row-reverse")}>
              <Arrow className={cn("size-6 transition-transform duration-500", on && (i < 2 ? "translate-x-1" : "-translate-x-1"))} strokeWidth={3} />
              <span className={cn("relative rounded-full px-3.5 py-1.5 text-[15px] font-semibold transition-colors duration-300 md:text-lg", on ? "text-cream" : "text-plum")}>
                {on && <m.span layoutId="loop-step" className="absolute inset-0 rounded-full bg-plum" transition={{ type: "spring", stiffness: 300, damping: 30 }} />}
                <span className="relative">{label}</span>
              </span>
            </div>
          );
        })}
        <p className="absolute inset-x-0 top-1/2 -translate-y-1/2 px-24 text-sm font-semibold opacity-70 max-md:hidden">and round again, every weekend</p>
      </m.div>
      <div className="flex max-w-3xl flex-col gap-5">
        <m.h3 initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.6, ease }} className="text-[30px] font-medium leading-tight tracking-tight md:text-[48px]">
          Try lots of things, and find out what you love.
        </m.h3>
        <p className="mx-auto max-w-xl text-lg text-(--v2-muted)">
          You don&apos;t need a big plan or a big budget. Pick something small, go along, and see if it&apos;s your thing.
        </p>
      </div>
    </section>
  );
}

/* ───────────── Tag rows ───────────── */

const STICKER_COLORS = ["text-[#ff6b00]", "text-[#e0569b]", "text-[#d9a21b]", "text-[#2f9e8f]", "text-[#8a7cf0]"];

function TagRow({ tags, reverse, slow }: { tags: Tag[]; reverse?: boolean; slow?: boolean }) {
  const row = [...tags, ...tags];
  return (
    <div className={cn(s.marqueeWrap, "overflow-hidden py-1.5")}>
      <div className={cn(s.marquee, reverse && s.reverse, slow && s.slow)}>
        {[0, 1].map((k) => (
          <div key={k} className="flex shrink-0 items-center" aria-hidden={k === 1}>
            {row.map((t, i) => (
              <span key={`${k}-${i}`} className="flex items-center">
                <Link
                  href={t.href}
                  tabIndex={k === 1 ? -1 : undefined}
                  className="mx-2.5 rounded-full border border-(--v2-line-strong) bg-(--v2-panel) px-5 py-2.5 text-lg font-medium whitespace-nowrap transition-[transform,background-color,color] duration-200 hover:-rotate-2 hover:scale-105 hover:bg-(--v2-ink) hover:text-(--v2-page)"
                >
                  {t.label}
                </Link>
                {i % 2 === 0 && (
                  <CategoryIcon
                    name={t.icon}
                    className={cn("mx-2.5 size-11 transition-transform duration-300 hover:rotate-12 hover:scale-125", STICKER_COLORS[i % STICKER_COLORS.length], i % 4 === 0 ? "-rotate-12" : "rotate-6")}
                    strokeWidth={2}
                  />
                )}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function TagCloud({ tags, city }: { tags: Tag[]; city: string }) {
  if (tags.length < 6) return null;
  const third = Math.ceil(tags.length / 3);
  return (
    <section className="flex flex-col gap-10 py-16">
      <div className="flex flex-col items-center gap-3 px-4 text-center">
        <m.h2 initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.6, ease }} className="text-[40px] font-medium leading-none tracking-tight md:text-[72px]">
          Endless plans
        </m.h2>
        <p className="text-lg text-(--v2-muted)">The best events, classes and courts in {city}, all in one place.</p>
      </div>
      <div className="flex flex-col gap-2">
        <TagRow tags={tags.slice(0, third)} />
        <TagRow tags={tags.slice(third, third * 2)} reverse slow />
        <TagRow tags={tags.slice(third * 2)} />
      </div>
    </section>
  );
}

/* ───────────── Comic panels ───────────── */

function Bubble({ children, className, delay = 0 }: { children: React.ReactNode; className?: string; delay?: number }) {
  return (
    <m.p {...pop} transition={{ type: "spring", stiffness: 380, damping: 18, delay }} className={cn("absolute z-10 rounded-2xl border border-(--v2-line-strong) bg-(--v2-panel) px-5 py-3 text-[15px] font-medium shadow-[3px_3px_0_var(--v2-edge)]", className)}>
      {children}
    </m.p>
  );
}

function Panel({ children, className, delay = 0 }: { children: React.ReactNode; className?: string; delay?: number }) {
  return (
    <m.div
      initial={{ opacity: 0, y: 30 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-80px" }}
      transition={{ duration: 0.6, ease, delay }}
      className={cn("relative rounded-[28px] border border-(--v2-line) bg-(--v2-panel)", className)}
    >
      {children}
    </m.div>
  );
}

type SceneC = (p: { className?: string }) => React.ReactNode;
const SCENARIOS: { stay: string; Stay: SceneC; go: string; Go: SceneC }[] = [
  { stay: "scrolling all night", Stay: CouchScene, go: "go to an open mic down the road", Go: StageScene },
  { stay: "one more episode", Stay: TvScene, go: "play pickleball with new people", Go: PickleballScene },
  { stay: "noodles in bed again", Stay: BedScene, go: "try that new place round the corner", Go: DinnerScene },
  { stay: "doomscrolling reels", Stay: CouchScene, go: "race go-karts with your mates", Go: KartScene },
  { stay: "rewatching the same sitcom", Stay: TvScene, go: "get your hands muddy at pottery", Go: PotteryScene },
  { stay: "rotting in bed", Stay: BedScene, go: "smash a few shuttles at badminton", Go: BadmintonScene },
  { stay: "another quiet Saturday", Stay: CouchScene, go: "dance it out at a party", Go: PartyScene },
];
const SCENARIO_MS = 5000;

function SceneSwap({ k, children }: { k: number; children: React.ReactNode }) {
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <m.div
        key={k}
        className="absolute inset-0"
        initial={{ opacity: 0, scale: 1.08 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.96 }}
        transition={{ duration: 0.45, ease }}
      >
        {children}
      </m.div>
    </AnimatePresence>
  );
}

function SwapText({ k, children }: { k: number; children: React.ReactNode }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <m.span key={k} className="inline-block" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2 }}>
        {children}
      </m.span>
    </AnimatePresence>
  );
}

/* From tablet up the four comic boxes share one screen: the scenes shrink with the window's height. */
const COMIC_TITLE = "text-[34px] font-medium leading-[1.1] tracking-tight md:text-[clamp(22px,min(2.9vw,4.4svh),38px)] md:whitespace-nowrap";
const SCENE = "relative aspect-square w-full max-w-[380px] overflow-hidden rounded-full border-2 border-(--v2-edge) md:w-[clamp(150px,calc(100svh-380px),360px)]";

export function ComicPanels() {
  const ref = useRef<HTMLElement>(null);
  const inView = useInView(ref, { margin: "-120px" });
  const reduce = useReducedMotion();
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (!inView || paused || reduce) return;
    const t = setTimeout(() => setI((n) => (n + 1) % SCENARIOS.length), SCENARIO_MS);
    return () => clearTimeout(t);
  }, [i, inView, paused, reduce]);
  const { stay, Stay, go, Go } = SCENARIOS[i];
  return (
    <section ref={ref} className="grid gap-6 pt-10 md:grid-cols-2 md:gap-4 md:pt-4" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <div className="flex flex-col gap-6 md:gap-4">
        <Panel className="p-8 md:px-8 md:py-6">
          <p className={COMIC_TITLE}>
            Don&apos;t stay in. That&apos;s boring!
          </p>
        </Panel>
        <Panel className="flex flex-1 items-center justify-center p-6 pt-20 md:p-5 md:pt-[72px]" delay={0.05}>
          <Bubble className="left-5 top-5 max-sm:right-5" delay={0.2}>
            <SwapText k={i}>Instead of {stay}…</SwapText>
          </Bubble>
          <div className={SCENE}>
            <SceneSwap k={i}>
              <Stay className="size-full" />
            </SceneSwap>
          </div>
        </Panel>
      </div>
      <div className="flex flex-col gap-6 md:gap-4">
        <Panel className="flex flex-1 items-center justify-center p-6 pb-20 md:p-5 md:pb-[72px]" delay={0.1}>
          <div className={SCENE}>
            <SceneSwap k={i}>
              <Go className="size-full" />
            </SceneSwap>
          </div>
          <Bubble className="bottom-6 left-6 max-sm:right-6 md:bottom-4 md:left-5" delay={0.45}>
            <SwapText k={i}>…{go}!</SwapText>
          </Bubble>
        </Panel>
        <Panel className="p-8 md:px-8 md:py-6" delay={0.15}>
          <p className={COMIC_TITLE}>
            Try something exciting!
          </p>
          <div className="mt-4 flex items-center gap-3 md:mt-3">
            <div className="flex gap-1.5" role="tablist" aria-label="Scenarios">
              {SCENARIOS.map((sc, n) => (
                <button
                  key={n}
                  type="button"
                  role="tab"
                  aria-selected={n === i}
                  aria-label={`Instead of ${sc.stay}, ${sc.go}`}
                  onClick={() => setI(n)}
                  className={cn("h-2 rounded-full bg-current transition-all", n === i ? "w-6" : "w-2 opacity-25 hover:opacity-50")}
                />
              ))}
            </div>
          </div>
        </Panel>
      </div>
    </section>
  );
}

/* ───────────── Street scene ───────────── */

export function Street() {
  return (
    <section className="relative mt-10 overflow-hidden border-y-2 border-(--v2-edge)">
      <StreetScene className="block h-[260px] w-full md:h-[380px]" />
      <Bubble className="left-[10%] top-[14%] max-sm:hidden" delay={0.1}>Booked!</Bubble>
      <Bubble className="left-[46%] top-[8%] max-sm:left-1/2 max-sm:top-[6%] max-sm:-translate-x-1/2" delay={0.35}>See you there!</Bubble>
      <Bubble className="right-[8%] top-[16%] max-sm:hidden" delay={0.6}>₹0 entry tonight</Bubble>
    </section>
  );
}
