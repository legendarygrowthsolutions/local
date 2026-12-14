"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { PhoneSchema } from "@/contracts";
import type { PublicUser } from "@/services/users";
import { otherOtpChannel, useSendOtp, useVerifyOtp, type OtpSent } from "@/lib/api/hooks";
import { OtpInput } from "@/components/auth/otp-input";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

/**
 * Sign-in as the last step of booking: a sheet over the page that sends a one-time code to the number
 * the buyer already typed (or asks for one), checks it, and hands back the signed-in user. Nobody is
 * sent to the login page or through profile set-up; they stay on the booking and it carries on.
 */
export function SignInSheet({
  open,
  onOpenChange,
  phone: given = "",
  onVerified,
  description = "We send your tickets to this number and keep your bookings under it.",
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  phone?: string;
  onVerified: (user: PublicUser) => void;
  /** The line under the title: why the number is being checked. */
  description?: string;
}) {
  // State lives here, not inside the sheet, so closing and reopening keeps the code already sent
  // instead of asking for another one inside the resend wait.
  const [step, setStep] = useState<"phone" | "otp">("phone");
  const [phone, setPhone] = useState(given);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [timer, setTimer] = useState(0);
  // Only present when the server delivers codes in development mode (no SMS provider).
  const [devCode, setDevCode] = useState<string | null>(null);
  const [channel, setChannel] = useState<"sms" | "whatsapp">("sms");
  /** The other channel the person can switch to, when it's set up. */
  const [alt, setAlt] = useState<"sms" | "whatsapp" | null>(null);
  /** The number the last code went to. */
  const [sentTo, setSentTo] = useState<string | null>(null);
  const send = useSendOtp();
  const verify = useVerifyOtp();

  const onSent = (to: string) => (r: OtpSent) => {
    setSentTo(to);
    verify.reset();
    setChannel(r.channel);
    setAlt(otherOtpChannel(r));
    setStep("otp");
    setCode("");
    setTimer(r.resendInSec);
    setDevCode(r.devCode ?? null);
  };
  const sendCode = (to: string, via?: "sms" | "whatsapp") => {
    const parsed = PhoneSchema.safeParse(to);
    if (!parsed.success) return setPhoneError(parsed.error.issues[0].message);
    setPhoneError(null);
    send.mutate({ phone: to, channel: via }, { onSuccess: onSent(to) });
  };

  // On opening: a number from the details form is already valid, so its code goes out at once. If a
  // code already went to that number (the sheet was closed and reopened), keep it and send nothing.
  const known = PhoneSchema.safeParse(given).success;
  const fresh = !(known && sentTo === given);
  const [seen, setSeen] = useState({ open: false, given });
  if (seen.open !== open || (open && seen.given !== given)) {
    setSeen({ open, given });
    if (open && fresh) {
      setPhone(given);
      setCode("");
      setPhoneError(null);
      setStep(known ? "otp" : "phone");
    }
  }
  useEffect(() => {
    if (!open || !known || !fresh) return;
    verify.reset();
    send.mutate({ phone: given }, { onSuccess: onSent(given) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, given]);

  useEffect(() => {
    if (timer <= 0) return;
    const t = setTimeout(() => setTimer((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [timer]);

  const submitCode = (c = code) => {
    if (c.length !== 6 || verify.isPending) return;
    verify.mutate({ phone, code: c }, { onSuccess: (r) => onVerified(r.user), onError: () => setCode("") });
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Verify your number" description={description}>
      {step === "phone" ? (
        <form
          className="flex flex-col gap-4 pb-2 pt-1"
          onSubmit={(e) => {
            e.preventDefault();
            sendCode(phone);
          }}
        >
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-ink-2">Mobile number</span>
            <span className={cn("flex h-[52px] items-center rounded-xl border-[1.5px] bg-surface focus-within:border-brand focus-within:shadow-[0_0_0_4px_var(--color-tint)]", phoneError ? "border-danger" : "border-line-strong")}>
              <span className="pl-3.5 pr-2 text-[15px] text-muted">+91</span>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
                inputMode="numeric"
                autoComplete="tel-national"
                autoFocus
                aria-invalid={!!phoneError}
                className="h-full min-w-0 flex-1 bg-transparent pr-3 text-[17px] font-medium tabular-nums outline-none"
              />
            </span>
          </label>
          {(phoneError ?? send.error?.message) && (
            <p className="text-sm text-danger" role="alert">
              {phoneError ?? send.error?.message}
            </p>
          )}
          <Button type="submit" size="lg" block loading={send.isPending} className="font-semibold">
            Send code
          </Button>
        </form>
      ) : (
        <div className="flex flex-col gap-4 pb-2 pt-1">
          <p className="text-[15px] text-muted">
            {send.isPending ? "Sending a code to" : `Enter the code sent by ${channel === "whatsapp" ? "WhatsApp" : "SMS"} to`}{" "}
            <strong className="text-ink">
              +91 {phone.slice(0, 5)} {phone.slice(5)}
            </strong>{" "}
            ·{" "}
            <button type="button" onClick={() => setStep("phone")} className="font-semibold text-brand">
              Change
            </button>
          </p>
          <OtpInput value={code} onChange={setCode} onComplete={submitCode} invalid={verify.isError} disabled={verify.isPending || send.isPending} />
          {(verify.error ?? send.error) && (
            <p className="text-sm text-danger" role="alert">
              {(verify.error ?? send.error)!.message}
            </p>
          )}
          {!devCode && channel === "whatsapp" && alt === "sms" && !send.isPending && (
            <p className="text-[13px] text-muted">If WhatsApp can&apos;t reach your number, we&apos;ll text you a new code.</p>
          )}
          {devCode && (
            <p className="rounded-xl bg-field px-3 py-2.5 text-[13px] text-ink-2">
              Development mode: no SMS is sent. Your code is{" "}
              <button
                type="button"
                onClick={() => {
                  setCode(devCode);
                  submitCode(devCode);
                }}
                className="font-mono font-semibold tracking-widest text-brand underline-offset-2 hover:underline"
                aria-label={`Use code ${devCode.split("").join(" ")}`}
              >
                {devCode}
              </button>
            </p>
          )}
          <div className="flex items-center justify-between text-[13px] text-muted">
            {timer > 0 ? (
              <span>
                Resend in <strong className="text-ink">0:{String(timer).padStart(2, "0")}</strong>
              </span>
            ) : (
              <button type="button" onClick={() => sendCode(phone, channel)} className="font-semibold text-brand">
                Resend code
              </button>
            )}
            {alt && (
              <button type="button" disabled={timer > 0} onClick={() => sendCode(phone, alt)} className="font-semibold text-brand disabled:text-subtle">
                {alt === "whatsapp" ? "Get it on WhatsApp" : "Get it by SMS"}
              </button>
            )}
          </div>
          <Button size="lg" block loading={verify.isPending} disabled={code.length !== 6} onClick={() => submitCode()} className="font-semibold">
            Verify and continue
          </Button>
        </div>
      )}
      <p className="pb-1 pt-3 text-center text-xs leading-normal text-muted">
        By continuing you agree to our{" "}
        <Link href="/legal/terms" target="_blank" className="text-ink underline">
          Terms
        </Link>
        ,{" "}
        <Link href="/legal/refunds" target="_blank" className="text-ink underline">
          Refund policy
        </Link>{" "}
        and{" "}
        <Link href="/legal/privacy" target="_blank" className="text-ink underline">
          Privacy policy
        </Link>
        .
      </p>
    </Sheet>
  );
}
