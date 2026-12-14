"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { Stub } from "./mascot";

const MOODS = [
  { mood: "happy", label: "Booked", color: "#ff6b00", line: "Booked. That's it, that's the whole feeling. I've got somewhere to be and a time to be there." },
  { mood: "meh", label: "Staying in", color: "#f1dce6", line: "It's 9pm, I'm on the couch, and the group chat just said \"let's see\". Nobody has ever seen." },
  { mood: "wow", label: "Just found a plan", color: "#fff0d9", line: "Hang on. That's on tonight? Ten minutes away? And there are seats left?" },
] as const;

/** Mr Stubb's three faces: pick one and he says how it feels. */
export function StubbMoods() {
  const [i, setI] = useState(0);
  const { mood, color, line } = MOODS[i];
  return (
    <div className="grid items-center gap-8 rounded-[28px] border-2 border-(--v2-edge) bg-(--v2-track) p-6 text-plum shadow-[6px_6px_0_var(--v2-card-shadow)] md:grid-cols-[220px_minmax(0,1fr)] md:gap-10 md:p-10">
      <Stub mood={mood} color={color} wave={mood === "wow"} armUp={mood === "wow"} className="mx-auto h-[200px] w-auto md:h-[240px]" />
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Mr Stubb's moods">
          {MOODS.map((m, n) => (
            <button
              key={m.mood}
              type="button"
              aria-pressed={n === i}
              onClick={() => setI(n)}
              className={cn(
                "h-11 rounded-full border-2 border-plum px-4 text-[15px] font-semibold transition-colors",
                n === i ? "bg-plum text-cream" : "bg-cream/60 hover:bg-cream",
              )}
            >
              {m.label}
            </button>
          ))}
        </div>
        <p aria-live="polite" className="min-h-[4.5em] text-[22px] font-medium leading-snug tracking-tight md:text-[28px]">
          &ldquo;{line}&rdquo;
        </p>
      </div>
    </div>
  );
}
