"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { ChevronLeft, CreditCard, RotateCw, Store, Ticket, WalletCards } from "lucide-react";
import type { PublicWalletInfo, PublicWalletView } from "@/contracts";
import { api } from "@/lib/api/client";
import { formatINR } from "@/lib/pricing";
import { formatDate, formatMins, fromISO } from "@/lib/time";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/states";
import { SignInSheet } from "@/features/booking/sign-in-sheet";

const PHONE = /^[6-9]\d{9}$/;
const spaced = (p: string) => `+91 ${p.slice(0, 5)} ${p.slice(5)}`;

/**
 * The lookup on an event's wallet page. With the login code on, the number is proved with the site's
 * normal sign-in sheet and the guest then sees their own wallet; with it off, any number shows its
 * balances (no name, no transactions) and the guest's own number, when signed in, the full view.
 */
export function WalletLookup({ info, eventHref, myPhone, initial }: { info: PublicWalletInfo; eventHref: string; myPhone: string | null; initial: PublicWalletView | null }) {
  const router = useRouter();
  const [me, setMe] = useState(myPhone);
  const [phone, setPhone] = useState(myPhone ?? "");
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [result, setResult] = useState<{ phone: string; view: PublicWalletView } | null>(initial && myPhone ? { phone: myPhone, view: initial } : null);
  const [signIn, setSignIn] = useState(false);
  const lookup = useMutation({
    mutationFn: (p: string) => api<PublicWalletView>(`/api/public/wallet/${info.listingId}`, { body: { phone: p } }).then((view) => ({ phone: p, view })),
    onSuccess: setResult,
  });

  const needsSignIn = (p: string) => info.otp && p !== me;
  const submit = (p = phone) => {
    if (!PHONE.test(p)) return setPhoneError("Enter a 10-digit mobile number");
    setPhoneError(null);
    if (needsSignIn(p)) return setSignIn(true);
    lookup.mutate(p);
  };
  const shown = result && result.phone === phone ? result : null;

  return (
    <main className="mx-auto flex max-w-md flex-col gap-5 px-5 pb-10 pt-5 md:pt-8">
      <Link href={eventHref} className="-ml-1 flex min-h-9 items-center gap-1 self-start text-[13px] font-semibold text-muted hover:text-ink">
        <ChevronLeft className="size-4" aria-hidden />
        {info.title}
      </Link>
      <header className="flex flex-col gap-1.5">
        <h1 className="font-display text-[28px] font-medium leading-[1.1]">Your card balance</h1>
        <p className="text-[15px] text-muted">
          See the money and credits on your tap card for {info.title}, and what you still have to collect at the Box Office.
          {info.otp ? " We'll send a login code to check it's your number." : ""}
        </p>
      </header>

      <form
        className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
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
              placeholder="10-digit number"
              aria-invalid={!!phoneError}
              className="h-full min-w-0 flex-1 bg-transparent pr-3 text-[17px] font-medium tabular-nums outline-none placeholder:text-subtle placeholder:font-normal"
            />
          </span>
        </label>
        {(phoneError ?? lookup.error?.message) && (
          <p className="text-sm text-danger" role="alert">
            {phoneError ?? lookup.error?.message}
          </p>
        )}
        <Button type="submit" size="lg" block loading={lookup.isPending} className="font-semibold">
          {needsSignIn(phone) && PHONE.test(phone) ? "Send login code" : "Check balance"}
        </Button>
        <p className="text-[13px] text-muted">Use the number you gave at the Box Office or booked with.</p>
      </form>

      {shown && (
        <Result
          phone={shown.phone}
          view={shown.view}
          refreshing={lookup.isPending}
          onRefresh={() => lookup.mutate(shown.phone)}
          onVerify={!shown.view.verified ? () => setSignIn(true) : undefined}
        />
      )}

      <SignInSheet
        open={signIn}
        onOpenChange={setSignIn}
        phone={phone}
        description="We check it's your number before showing what's on your card."
        onVerified={(user) => {
          setSignIn(false);
          setMe(user.phone);
          setPhone(user.phone);
          router.refresh();
          lookup.mutate(user.phone);
        }}
      />
    </main>
  );
}

function Result({ phone, view, refreshing, onRefresh, onVerify }: { phone: string; view: PublicWalletView; refreshing: boolean; onRefresh: () => void; onVerify?: () => void }) {
  const nothing = !view.cards.length && !view.toCollect.length && !view.memberTags.length;
  return (
    <section className="flex flex-col gap-4" aria-labelledby="wl-result" aria-busy={refreshing}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="wl-result" className="truncate text-[18px] font-semibold leading-tight">
            {view.verified && view.name ? view.name : spaced(phone)}
          </h2>
          {view.verified && view.name && <p className="text-[13px] text-muted">{spaced(phone)}</p>}
        </div>
        <Button variant="secondary" size="sm" onClick={onRefresh} loading={refreshing} className="flex-none">
          {!refreshing && <RotateCw className="size-4" aria-hidden />}
          Refresh
        </Button>
      </div>

      {view.memberTags.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Member status">
          {view.memberTags.map((t) => (
            <li key={t} className="rounded-full bg-tint px-3 py-1 text-[13px] font-semibold text-brand-ink">
              {t} member
            </li>
          ))}
        </ul>
      )}

      {nothing ? (
        <EmptyState icon={<WalletCards className="size-5" />} title="Nothing found for this number at this event" body="Try the number you gave at the Box Office when you got your card, or the one you booked with." />
      ) : (
        <>
          {view.cards.map((c) => (
            <article key={c.last4 + c.status} className="overflow-hidden rounded-2xl border border-line bg-surface">
              <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
                <p className="flex items-center gap-2 text-[15px] font-semibold">
                  <CreditCard className="size-[18px] text-muted" aria-hidden />
                  Card •••• {c.last4}
                </p>
                {c.status === "blocked" && <span className="rounded-full bg-danger-tint px-2.5 py-0.5 text-xs font-semibold text-danger">Blocked</span>}
              </header>
              <div className="flex flex-col gap-0.5 px-4 py-3.5">
                <p className="text-xs font-semibold text-muted">Money on card</p>
                <p className="text-[30px] font-semibold leading-none tabular-nums">{formatINR(c.cash)}</p>
              </div>
              {c.credits.length > 0 && (
                <ul className="flex flex-col divide-y divide-line border-t border-line">
                  {c.credits.map((cr) => (
                    <li key={`${cr.label}|${cr.dayLabel}`} className="flex items-center justify-between gap-3 px-4 py-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        {cr.entry ? <Ticket className="size-4 flex-none text-muted" aria-hidden /> : <Store className="size-4 flex-none text-muted" aria-hidden />}
                        <p className="min-w-0 text-sm">
                          <span className="font-semibold">{cr.label}</span>
                          {cr.dayLabel && <span className="text-muted"> · {cr.dayLabel}</span>}
                          {!cr.dayLabel && <span className="text-muted"> · any day</span>}
                        </p>
                      </div>
                      <span className="flex flex-none items-center gap-2">
                        {cr.validToday && <span className="rounded-md bg-free-tint px-1.5 py-0.5 text-[11px] font-semibold text-free">Today</span>}
                        <span className="text-sm font-semibold tabular-nums">× {cr.balance}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          ))}

          {view.toCollect.length > 0 && (
            <section className="flex flex-col gap-2 rounded-2xl border border-line bg-surface p-4" aria-labelledby="wl-collect">
              <h3 id="wl-collect" className="text-[15px] font-semibold">
                To collect at the Box Office
              </h3>
              <p className="text-[13px] text-muted">Bought, not on a card yet. Show your booking QR at the Box Office and they&apos;ll put it on your card.</p>
              <ul className="flex flex-col gap-1.5 pt-1 text-sm">
                {view.toCollect.map((t) => (
                  <li key={`${t.entry}|${t.label}|${t.dayLabel}`} className="flex justify-between gap-3">
                    <span className="min-w-0">
                      {t.label}
                      <span className="text-muted"> · {t.dayLabel ?? "any day"}</span>
                    </span>
                    <span className="flex-none font-semibold tabular-nums">× {t.qty}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {view.verified ? (
            view.recent.length > 0 && (
              <section className="flex flex-col gap-2" aria-labelledby="wl-recent">
                <h3 id="wl-recent" className="text-[15px] font-semibold">
                  Recent activity
                </h3>
                <ul className="flex flex-col divide-y divide-line rounded-2xl border border-line bg-surface">
                  {view.recent.map((r, i) => {
                    const at = fromISO(r.at);
                    return (
                      <li key={`${r.at}-${i}`} className="flex items-center justify-between gap-3 px-4 py-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold">{r.label}</p>
                          <p className="truncate text-xs text-muted">{[r.boothName, `${formatDate(at.ymd)}, ${formatMins(at.mins)}`].filter(Boolean).join(" · ")}</p>
                        </div>
                        <span className={cn("flex-none text-sm font-semibold tabular-nums", r.amount > 0 && "text-free")}>{amountText(r)}</span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )
          ) : (
            onVerify && (
              <p className="text-[13px] text-muted">
                Your transactions are shown once you sign in with this number.{" "}
                <button type="button" onClick={onVerify} className="font-semibold text-brand">
                  Sign in
                </button>
              </p>
            )
          )}
        </>
      )}
    </section>
  );
}

function amountText(r: PublicWalletView["recent"][number]) {
  const sign = r.amount > 0 ? "+" : r.amount < 0 ? "−" : "";
  const n = Math.abs(r.amount);
  return r.money ? `${sign}${formatINR(n)}` : `${sign}${n} ${n === 1 ? "credit" : "credits"}`;
}
