"use client";

import { useEffect, useState } from "react";
import { PhoneSchema } from "@/contracts";
import { otherOtpChannel, useSendOtp, useVerifyOtp } from "@/lib/api/hooks";

type Channel = "sms" | "whatsapp";

/**
 * The two steps every login page shares: a mobile number, then the code sent to it. `onDone` runs once the code
 * is right (`isNew`: the number had no account before).
 */
export function useOtpLogin(onDone: (r: { isNew: boolean }) => void) {
  const [step, setStep] = useState<"phone" | "otp">("phone");
  const [phone, setPhoneRaw] = useState("");
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [timer, setTimer] = useState(0);
  // Only present when the server shows codes instead of sending them (development, or a test site).
  const [devCode, setDevCode] = useState<string | null>(null);
  const [channel, setChannel] = useState<Channel>("sms");
  /** The other channel the person can switch to, when it's set up. */
  const [alt, setAlt] = useState<Channel | null>(null);
  const [expiresIn, setExpiresIn] = useState(5);
  const send = useSendOtp();
  const verify = useVerifyOtp();

  useEffect(() => {
    if (timer <= 0) return;
    const t = setTimeout(() => setTimer((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [timer]);

  const setPhone = (v: string) => setPhoneRaw(v.replace(/\D/g, "").slice(0, 10));

  const submitPhone = (e?: React.FormEvent, via?: Channel) => {
    e?.preventDefault();
    const parsed = PhoneSchema.safeParse(phone);
    if (!parsed.success) return setPhoneError(parsed.error.issues[0].message);
    setPhoneError(null);
    send.mutate({ phone, channel: via }, {
      onSuccess: (r) => {
        verify.reset();
        setChannel(r.channel);
        setAlt(otherOtpChannel(r));
        setExpiresIn(r.expiresInMin ?? 5);
        setStep("otp");
        setCode("");
        setTimer(r.resendInSec);
        setDevCode(r.devCode ?? null);
      },
    });
  };

  const submitCode = (c = code) => {
    if (c.length !== 6 || verify.isPending) return;
    verify.mutate({ phone, code: c }, { onSuccess: (r) => onDone({ isNew: !!r.isNew }), onError: () => setCode("") });
  };

  return { step, setStep, phone, setPhone, phoneError, code, setCode, timer, devCode, channel, alt, expiresIn, send, verify, submitPhone, submitCode };
}
