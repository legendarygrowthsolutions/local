"use client";

import { Lock } from "lucide-react";
import type { EventListingInput } from "@/contracts";
import { needsKycToSell } from "@/lib/kyc";
import { cn } from "@/lib/utils";
import { Card, Field, inputCls } from "./fields";
import { ChipSelect, LinesEditor, MediaPicker, QuestionsEditor, TermsEditor } from "./steps-shared";
import { SessionsEditor } from "./steps-event";
import { PRIVATE_FREE_TEMPLATE, PRIVATE_PAID_TEMPLATE, withPrivatePricing } from "./private";
import type { WizardCatalog, WizardHost } from "./types";

type P = { v: EventListingInput; set: (p: Partial<EventListingInput>) => void; errors: Record<string, string>; catalog: WizardCatalog; host: WizardHost };

const LANGS = ["English", "Hindi", "Marathi", "Gujarati", "Tamil", "Bengali"];
const AGES = ["All ages", "12+", "16+", "18+", "21+"];

export function PrivateBasics({ v, set, errors }: P) {
  return (
    <>
      <Card title="What is it?">
        <Field label="Title" error={errors.title} hint="Short and specific: “Priya's 30th”, “Sunday board games”.">
          <input className={inputCls} value={v.title} maxLength={80} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. Priya's 30th" />
        </Field>
        <Field label="One-line summary" error={errors.summary} hint={`${v.summary.length}/140 · shown to invited guests`}>
          <input className={inputCls} value={v.summary} maxLength={140} onChange={(e) => set({ summary: e.target.value })} />
        </Field>
        <Field label="Description" error={errors.description} hint="What to expect, dress code, anything guests should know.">
          <textarea className={cn(inputCls, "h-40 resize-y py-3")} value={v.description} onChange={(e) => set({ description: e.target.value })} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <span className="text-sm font-semibold">Age</span>
            <ChipSelect options={AGES.map((a) => ({ id: a, label: a }))} value={[v.ageLimit]} onChange={(x) => set({ ageLimit: x[0] })} />
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-sm font-semibold">Languages</span>
            <ChipSelect multi options={LANGS.map((a) => ({ id: a, label: a }))} value={v.languages} onChange={(x) => set({ languages: x })} />
            {errors.languages && <span className="text-sm text-danger">{errors.languages}</span>}
          </div>
        </div>
      </Card>
    </>
  );
}

export function PrivateWhen(p: P) {
  return (
    <Card title="When is it?" sub="One date and time.">
      <SessionsEditor v={p.v} set={p.set} schedule="single" mode="rsvp" error={p.errors.sessions} />
    </Card>
  );
}

export function PrivatePlace({ v, set, errors }: P) {
  return (
    <>
      <Card title="Where is it?" sub="Optional. Share the address only with people you invite.">
        <Field label="Place name" error={errors.venueName}>
          <input className={inputCls} value={v.venueName ?? ""} onChange={(e) => set({ venueName: e.target.value || null })} placeholder="e.g. Our place, Terrace Cafe" />
        </Field>
        <Field label="Full address" error={errors.address}>
          <textarea className={cn(inputCls, "h-20 resize-none py-3")} value={v.address ?? ""} onChange={(e) => set({ address: e.target.value || null })} placeholder="Building, street, landmark" />
        </Field>
      </Card>
      <MediaPicker media={v.media} onChange={(media) => set({ media })} />
    </>
  );
}

export function PrivatePricing({ v, set, host }: P) {
  const paid = v.templateId === PRIVATE_PAID_TEMPLATE;
  const locked = needsKycToSell(host);
  return (
    <Card title="Free or paid?" sub="Free events need nothing else. Paid tickets carry a convenience fee plus GST, added at checkout.">
      <div className="flex flex-wrap gap-[3px] rounded-lg bg-field p-[3px]" role="radiogroup" aria-label="Price">
        <button type="button" role="radio" aria-checked={!paid} onClick={() => set(withPrivatePricing(v, false))} className={cn("h-9 flex-1 rounded-lg px-3 text-[13px] font-semibold", !paid ? "bg-surface shadow-soft" : "text-muted")}>
          Free RSVP
        </button>
        <button type="button" role="radio" aria-checked={paid} disabled={locked} onClick={() => set(withPrivatePricing(v, true))} className={cn("inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold disabled:opacity-50", paid ? "bg-surface shadow-soft" : "text-muted")}>
          Paid tickets
          {locked && <Lock className="size-3" aria-hidden />}
        </button>
      </div>
      {locked && paid === false && <p className="text-sm text-muted">Paid tickets need a verified organiser. You can add them later.</p>}
      {paid && locked && <p className="text-sm text-warn">Paid tickets need verification before guests can pay.</p>}
    </Card>
  );
}

export function PrivateTickets(p: P) {
  const paid = p.v.templateId === PRIVATE_PAID_TEMPLATE;
  if (!paid) return null;
  return (
    <Card title="Ticket" sub="One ticket type is enough for most events. Guests pay the price plus the platform fee.">
      <Field label="Price per ticket (₹)" error={p.errors.tickets} hint="Set the price below; add more tiers from the editor if needed.">
        <input
          className={inputCls}
          type="number"
          min={0}
          value={p.v.tickets[0]?.price ?? 0}
          onChange={(e) => p.set({ tickets: [{ ...(p.v.tickets[0] ?? { name: "General", description: "", qty: 50, perOrderMax: 6, isPass: false, sessionIndex: null }), price: Number(e.target.value) || 0 }] })}
        />
      </Field>
    </Card>
  );
}

export function PrivateQuestions({ v, set, errors }: P) {
  return (
    <>
      <Card title="Things to know" sub="Short notes shown to invited guests.">
        <LinesEditor lines={v.thingsToKnow} onChange={(thingsToKnow) => set({ thingsToKnow })} placeholder="e.g. Shoes off at the door" />
      </Card>
      <Card title="Questions for guests" sub="Asked when they RSVP or book. Keep it short.">
        <QuestionsEditor fields={v.formFields} onChange={(formFields) => set({ formFields })} />
      </Card>
      <TermsEditor terms={v.terms} onChange={(terms) => set({ terms })} error={errors.terms} sub="House rules, what to bring, photo consent… Shown to guests when they RSVP or book." />
    </>
  );
}

export const PRIVATE_TEMPLATE_IDS = [PRIVATE_FREE_TEMPLATE, PRIVATE_PAID_TEMPLATE] as const;
