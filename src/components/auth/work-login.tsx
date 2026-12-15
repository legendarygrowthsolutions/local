"use client";

import { useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Wordmark } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { OtpInput } from "./otp-input";
import { useOtpLogin } from "./use-otp-login";

/**
 * Sign-in for people who work with tonite (organisers, event staff, our own team): one plain card, the number
 * then the code, and straight to where they were going. No sign-up pitch, no "skip", and no profile set-up unless
 * `onboardNew` (a new number at the organiser login still has to say who they are before applying).
 */
export function WorkLogin({ area, title, blurb, next, onboardNew, children }: { area: string; title: string; blurb: string; next: string; onboardNew?: boolean; children?: React.ReactNode }) {
  const router = useRouter();
  const { step, setStep, phone, setPhone, phoneError, code, setCode, timer, devCode, channel, alt, expiresIn, send, verify, submitPhone, submitCode } = useOtpLogin((r) => {
    router.replace(r.isNew && onboardNew ? `/onboarding?next=${encodeURIComponent(next)}` : next);
    router.refresh();
  });
  const sentTo = `+91 ${phone.slice(0, 5)} ${phone.slice(5)}`;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-5 px-4 py-8">
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-end gap-2">
          <Wordmark className="text-brand" />
          <span className="text-base font-medium text-muted">{area}</span>
        </p>
        <ThemeToggle />
      </div>

      <div className="flex flex-col gap-5 rounded-[28px] border border-line bg-surface p-5 shadow-lift sm:p-7">
        {step === "phone" ? (
          <form onSubmit={submitPhone} className="flex flex-col gap-5">
            <div className="flex flex-col gap-1.5">
              <h1 className="font-display text-3xl font-medium leading-tight">{title}</h1>
              <p className="text-base text-muted">{blurb}</p>
            </div>
            <div className="flex flex-col gap-2.5">
              <label htmlFor="phone" className="text-sm font-semibold">Mobile number</label>
              <div className={`flex h-14 items-center gap-2.5 rounded-2xl border-2 bg-surface px-4 transition-[border-color,box-shadow] focus-within:border-brand focus-within:shadow-[0_0_0_4px_var(--color-tint)] ${phoneError ? "border-danger" : "border-line-strong"}`}>
                <span className="text-lg font-semibold">+91</span>
                <span className="h-6 w-px bg-line-strong" aria-hidden />
                <input
                  id="phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  inputMode="numeric"
                  autoComplete="tel-national"
                  placeholder="98765 43210"
                  autoFocus
                  aria-invalid={!!phoneError}
                  aria-describedby={phoneError ? "phone-error" : undefined}
                  className="h-full min-w-0 flex-1 bg-transparent text-lg font-semibold tracking-wide outline-none placeholder:font-normal placeholder:text-subtle"
                />
              </div>
              {phoneError && <p id="phone-error" className="text-sm text-danger">{phoneError}</p>}
              {send.error && <p role="alert" className="text-sm text-danger">{send.error.message}</p>}
            </div>
            <Button type="submit" size="lg" block loading={send.isPending} disabled={phone.length < 10} className="font-semibold">Send login code</Button>
          </form>
        ) : (
          <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-1.5">
              <button type="button" onClick={() => setStep("phone")} className="-ml-1 flex h-9 w-fit items-center gap-1 rounded-full pr-2 text-sm font-semibold text-muted hover:text-ink">
                <ChevronLeft className="size-4" aria-hidden /> Change number
              </button>
              <h1 className="font-display text-3xl font-medium leading-tight">Enter the code</h1>
              <p className="text-base text-muted">
                {devCode ? "For" : `Sent by ${channel === "whatsapp" ? "WhatsApp" : "SMS"} to`} <strong className="text-ink">{sentTo}</strong>
                {!devCode && ` · expires in ${expiresIn} minutes`}
              </p>
            </div>
            <OtpInput value={code} onChange={setCode} onComplete={submitCode} invalid={verify.isError} disabled={verify.isPending} />
            {(verify.error ?? send.error) && <p role="alert" className="text-sm text-danger">{(verify.error ?? send.error)!.message}</p>}
            {devCode && (
              <button type="button" onClick={() => { setCode(devCode); submitCode(devCode); }} className="flex min-h-12 items-center justify-between gap-3 rounded-xl bg-field px-4 text-left text-sm text-ink-2 hover:bg-tint" aria-label={`Use code ${devCode.split("").join(" ")}`}>
                <span>Test mode: no code is sent. Tap to use</span>
                <span className="font-mono text-lg font-semibold tracking-widest text-brand">{devCode}</span>
              </button>
            )}
            <Button size="lg" block loading={verify.isPending} disabled={code.length !== 6} onClick={() => submitCode()} className="font-semibold">Sign in</Button>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm text-muted">
              {timer > 0 ? (
                <span>Resend in <strong className="text-ink">0:{String(timer).padStart(2, "0")}</strong></span>
              ) : (
                <button type="button" onClick={() => submitPhone(undefined, channel)} className="font-semibold text-brand">Resend code</button>
              )}
              {alt && !devCode && (
                <button type="button" disabled={timer > 0} onClick={() => submitPhone(undefined, alt)} className="font-semibold text-brand disabled:text-subtle">
                  {alt === "whatsapp" ? "Get code on WhatsApp" : "Get code by SMS"}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {children && <div className="flex flex-col gap-2 px-1 text-sm text-muted">{children}</div>}
    </main>
  );
}
