"use client";

import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Ban, CirclePlus, Printer, Repeat, ShieldCheck, Undo2, Wallet, X } from "lucide-react";
import { tagKey, tagLabel } from "@/lib/discounts/engine";
import type { LedgerEntry, LedgerType, OpsCardView } from "@/contracts/festival";
import { Button } from "@/components/ui/button";
import { isOpsError, opsFetch } from "@/lib/ops/api";
import { useOps } from "@/lib/ops/context";
import { ACTION_PERMISSION, mayRefund } from "@/lib/ops/tabs";
import { useCardReader } from "@/lib/ops/use-card-reader";
import { useOpsAction } from "@/lib/ops/use-ops-action";
import { creditLine, heldCredits, heldLine, loadableFor } from "@/lib/ops/tap";
import { cn } from "@/lib/utils";
import { useKotPrinter } from "../kot";
import { useOpsNav } from "../nav";
import { BigStepper, Card, clock, ErrorNote, Field, GuestStrip, KeyButton, MemberTags, PanelButton, ResultPanel, rupees, SectionTitle, signal, TapCard, UnsureRetry } from "../ui";

const WORDS: Record<LedgerType, string> = {
  card_fee: "Card fee",
  topup: "Top-up",
  comp_topup: "Complimentary top-up",
  charge: "Charge",
  credit_load: "Credit loaded",
  credit_use: "Credit used",
  refund: "Refund",
  transfer_in: "Moved from old card",
  transfer_out: "Moved to new card",
  adjust: "Adjustment",
};

type Row = OpsCardView["recent"][number];
type Mode = { kind: "view" } | { kind: "replace" } | { kind: "refund"; row: Row } | { kind: "load" } | { kind: "block" };

/** Everything about one card, and the things staff may do to it. */
export function LookupScreen({ uid: initialUid }: { uid?: string }) {
  const { path, can, state } = useOps();
  const nav = useOpsNav();
  const [card, setCard] = useState<OpsCardView | null>(null);
  const [mode, setMode] = useState<Mode>({ kind: "view" });
  const [note, setNote] = useState("");
  const [picks, setPicks] = useState<Record<string, number>>({});
  const load = useMutation({
    mutationFn: (uid: string) => opsFetch<OpsCardView>(path("cards", uid)),
    onSuccess: (c) => {
      setCard(c);
      // An older card that already carries a number: one tap links it.
      setTagPhone(c.linked ? "" : (c.card.holderPhone ?? "").replace(/\D/g, "").slice(-10));
      setMode({ kind: "view" });
    },
    onError: () => {
      setCard(null);
      signal("bad");
    },
  });
  const { mutate: loadCard } = load;
  /** Load credits, replace, refund: all answer with the card as it is now. */
  const act = useOpsAction<OpsCardView>();
  const [tagPhone, setTagPhone] = useState("");
  const tag = useMutation({
    mutationFn: (v: { tag: string; on: boolean }) => opsFetch<OpsCardView>(path("cards", card!.card.uid, "tags"), { body: v }),
    onSuccess: (c, v) => {
      setCard(c);
      toast.success(`${tagLabel(tagKey(v.tag))} ${v.on ? "given" : "removed"}`);
    },
  });
  const [holderName, setHolderName] = useState("");
  const link = useMutation({
    mutationFn: () => opsFetch<OpsCardView>(path("cards", card!.card.uid, "holder"), { body: { phone: tagPhone, ...(holderName.trim() ? { name: holderName.trim() } : {}) } }),
    onSuccess: (c) => {
      setCard(c);
      setTagPhone("");
      setHolderName("");
      toast.success("Card linked to its holder");
    },
  });
  const block = useMutation({
    mutationFn: (blocked: boolean) => opsFetch<OpsCardView>(path("cards", card!.card.uid, "block"), { body: { blocked, ...(note.trim() ? { note: note.trim() } : {}) } }),
    onSuccess: (c) => {
      setCard(c);
      back();
      toast.success(c.card.status === "blocked" ? "Card blocked" : "Card unblocked");
    },
  });

  const opened = useRef(false);
  useEffect(() => {
    if (initialUid && !opened.current) {
      opened.current = true;
      loadCard(initialUid);
    }
  }, [initialUid, loadCard]);

  function back() {
    setMode({ kind: "view" });
    setNote("");
    act.reset();
  }
  const finish = (message: string) => (c: OpsCardView) => {
    signal("ok");
    setCard(c);
    back();
    toast.success(message);
  };

  // A tap while looking at a card opens the tapped card (except while replacing: that tap is the new card).
  useCardReader({ card: (uid) => (act.busy || mode.kind !== "view" ? toast.message("Finish or cancel this first") : loadCard(uid)), block: true, enabled: !!card && mode.kind !== "replace" });

  const kot = useKotPrinter();
  /** The stall an order was taken at, when it prints kitchen tickets (and this device knows it). */
  const kotBooth = (boothId: string | null) => state.booths.find((b) => b.id === boothId && b.type === "fnb" && b.kotMode !== "off") ?? null;
  const printOrder = (entry: LedgerEntry) => {
    const booth = kotBooth(entry.boothId);
    if (booth && entry.orderNo != null) kot.print({ entry, booth, eventTitle: state.listing.title, staffName: state.me.name });
  };
  const wrap = (children: React.ReactNode) => <div className="mx-auto flex max-w-xl flex-col gap-4">{kot.node}{children}</div>;

  if (act.unsure || (act.state.status === "pending" && act.state.attempts > 1)) return wrap(<UnsureRetry action={act} />);

  if (!card) {
    const notFound = isOpsError(load.error, "card_not_found");
    return wrap(
      <>
        {load.error && notFound && (
          <ResultPanel tone="bad" title="Card not issued" sub={`${load.variables ?? "This card"} hasn't been issued for this event.`}>
            {can("issue_card") && <PanelButton shortcut="i" onClick={() => nav.go({ tab: "issue", uid: load.variables })}>Issue this card</PanelButton>}
          </ResultPanel>
        )}
        {load.error && !notFound && <ErrorNote error={load.error} permission="lookup" />}
        <TapCard title="Tap card to look it up" onCard={(uid) => loadCard(uid)} disabled={load.isPending} disabledReason="Reading card…" tone="dark" />
      </>,
    );
  }

  const c = card.card;
  const active = c.status === "active";
  const manage = can(ACTION_PERMISSION.block);
  const canTag = can("issue_card") || can("topup") || can("charge");
  const addable = state.memberTags.filter((t) => !card.memberTags.includes(tagLabel(t)));

  const loadable = loadableFor(card.booking, state.entryMode ?? "qr");
  const held = heldCredits(card.credits);
  const refunded = new Set(card.recent.filter((r) => r.type === "refund" && r.refId).map((r) => r.refId));

  if (mode.kind === "replace")
    return wrap(
      <>
        <Card className="text-base">Replacing <b className="font-mono">{c.uid}</b>. Everything on it ({rupees(card.cash)} and any credits) moves to the new card, and the old card stops working.</Card>
        <TapCard
          title="Tap the NEW card"
          hint="Hold the replacement card on the reader"
          disabled={act.pending}
          disabledReason="Moving the balance…"
          onCard={(newUid) => {
            if (newUid === c.uid) return void toast.error("That's the old card. Tap the new one.");
            act.run(path("cards", c.uid, "replace"), { newUid, ...(note.trim() ? { note: note.trim() } : {}) }, { onSuccess: finish("Card replaced. This is the new card."), onError: () => signal("bad") });
          }}
        />
        <Field label="Why (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="e.g. Lost card" />
        {act.error && <ErrorNote error={act.error} permission={ACTION_PERMISSION.replace} />}
        <KeyButton size="lg" block variant="secondary" shortcut="Escape" disabled={act.pending} onClick={back}>Cancel</KeyButton>
      </>,
    );

  if (mode.kind === "refund") {
    const row = mode.row;
    const money = row.purse === "cash";
    return wrap(
      <>
        <Card>
          <SectionTitle>Refund to the card</SectionTitle>
          <p className="text-3xl font-semibold">{money ? rupees(Math.abs(row.amount)) : `${Math.abs(row.amount)} credit${Math.abs(row.amount) === 1 ? "" : "s"}`}</p>
          <p className="text-base text-muted">{WORDS[row.type]} · {row.boothName ?? "No booth"} · {clock(row.createdAt)}{row.items?.length ? ` · ${row.items.map((i) => `${i.qty} × ${i.name}`).join(", ")}` : ""}</p>
          <p className="mt-2 text-base">It goes back onto the card. No cash is handed over.</p>
        </Card>
        <Field label="Reason (required)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} autoFocus placeholder="e.g. Wrong item charged" />
        {act.error && <ErrorNote error={act.error} permission="refund" />}
        <KeyButton size="lg" block className="h-16 text-xl" shortcut="Enter" loading={act.pending} disabled={note.trim().length < 2} onClick={() => act.run(path("ledger", row.id, "refund"), { note: note.trim() }, {
          onSuccess: (c) => {
            finish("Refunded to the card")(c);
            // The kitchen gets a VOID slip for a food order, so it stops making it.
            const voided = c.recent.find((r) => r.type === "refund" && r.refId === row.id);
            if (voided) setTimeout(() => printOrder(voided), 60);
          },
          onError: () => signal("bad"),
        })}>
          Refund {money ? rupees(Math.abs(row.amount)) : "credit"}
        </KeyButton>
        <KeyButton size="lg" block variant="secondary" shortcut="Escape" disabled={act.pending} onClick={back}>Cancel</KeyButton>
      </>,
    );
  }

  if (mode.kind === "load")
    return wrap(
      <>
        {card.booking && <GuestStrip guest={card.booking} />}
        <Card>
          <SectionTitle>Put on card {c.uid}</SectionTitle>
          <ul className="flex flex-col divide-y divide-line">
            {loadable.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-2 py-2">
                <span className="min-w-0 text-base"><b className="block">{heldLine(a)}</b><span className="text-sm text-muted">{a.kind === "entry" ? `${a.label} · ` : ""}{a.remaining} not yet on a card</span></span>
                <BigStepper value={Math.min(picks[a.id] ?? 0, a.remaining)} max={a.remaining} onChange={(v) => setPicks((p) => ({ ...p, [a.id]: v }))} label={a.label} />
              </li>
            ))}
          </ul>
        </Card>
        {act.error && <ErrorNote error={act.error} permission={ACTION_PERMISSION.loadCredits} />}
        <KeyButton
          size="lg"
          block
          className="h-16 text-xl"
          shortcut="Enter"
          loading={act.pending}
          disabled={!loadable.some((a) => (picks[a.id] ?? 0) > 0)}
          onClick={() => act.run(path("cards", c.uid, "load-credits"), { credits: loadable.filter((a) => (picks[a.id] ?? 0) > 0).map((a) => ({ entitlementId: a.id, qty: Math.min(picks[a.id], a.remaining) })), boothId: null }, { onSuccess: finish("Credits loaded"), onError: () => signal("bad") })}
        >
          Load onto card
        </KeyButton>
        <KeyButton size="lg" block variant="secondary" shortcut="Escape" disabled={act.pending} onClick={back}>Cancel</KeyButton>
      </>,
    );

  if (mode.kind === "block") {
    const blocking = c.status !== "blocked";
    return wrap(
      <>
        <ResultPanel tone={blocking ? "bad" : "ok"} title={blocking ? `Block card ${c.uid}?` : `Unblock card ${c.uid}?`} sub={blocking ? "It can't be used anywhere until it is unblocked or replaced. The balance stays safe." : "It will work again straight away."} />
        <Field label="Why (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder={blocking ? "e.g. Reported lost" : ""} />
        {block.error && <ErrorNote error={block.error} permission={ACTION_PERMISSION.block} />}
        <KeyButton size="lg" block className="h-16 text-xl" shortcut="Enter" variant={blocking ? "dark" : "primary"} loading={block.isPending} onClick={() => block.mutate(blocking)}>{blocking ? "Block card" : "Unblock card"}</KeyButton>
        <KeyButton size="lg" block variant="secondary" shortcut="Escape" disabled={block.isPending} onClick={back}>Cancel</KeyButton>
      </>,
    );
  }

  return wrap(
    <>
      <div className={cn("rounded-3xl p-5", active ? "bg-feature text-white" : "bg-danger text-surface")}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-lg font-semibold">{c.holderName ?? card.booking?.name ?? "No name"}</p>
            <p className="font-mono text-base opacity-90">{c.uid}{c.holderPhone ? ` · ${c.holderPhone}` : ""}</p>
            <MemberTags tags={card.memberTags} onDark className="mt-1.5" />
          </div>
          {!active && <span className="rounded-lg bg-surface px-2 py-1 text-sm font-semibold text-danger">{c.status}</span>}
        </div>
        <p className="mt-3 text-sm font-semibold opacity-80">Balance</p>
        <p className="text-6xl font-semibold tabular-nums">{rupees(card.cash)}</p>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {can("topup") && active && state.wallet.enabled && <KeyButton size="lg" className="h-14" shortcut="t" onClick={() => nav.go({ tab: "topup", uid: c.uid })}><Wallet className="size-5" /> Top up</KeyButton>}
        {manage && active && loadable.length > 0 && (
          <KeyButton size="lg" variant="secondary" className="h-14" shortcut="l" onClick={() => { setPicks(Object.fromEntries(loadable.map((a) => [a.id, a.remaining]))); setMode({ kind: "load" }); }}><CirclePlus className="size-5" /> Load credits</KeyButton>
        )}
        {manage && c.status !== "replaced" && <KeyButton size="lg" variant="secondary" className="h-14" shortcut="r" onClick={() => setMode({ kind: "replace" })}><Repeat className="size-5" /> Replace</KeyButton>}
        {manage && c.status !== "replaced" && (
          <KeyButton size="lg" variant={active ? "danger" : "secondary"} className="h-14" shortcut="x" onClick={() => setMode({ kind: "block" })}>{active ? <><Ban className="size-5" /> Block</> : <><ShieldCheck className="size-5" /> Unblock</>}</KeyButton>
        )}
        <KeyButton size="lg" variant="ghost" className="col-span-2 h-12" shortcut="Escape" onClick={() => { setCard(null); load.reset(); }}>Look up another card</KeyButton>
      </div>

      {!card.linked && (
        <Card className="flex flex-col gap-3 border-2 border-warn bg-warn-tint">
          <SectionTitle>No holder on this card</SectionTitle>
          <p className="text-base">This card was issued without a person. Add the holder&apos;s mobile number to link it to them, so their member discounts apply.</p>
          {canTag ? (
            <>
              <Field label="Holder's mobile number" value={tagPhone} onChange={(e) => setTagPhone(e.target.value.replace(/\D/g, "").slice(0, 10))} inputMode="numeric" placeholder="10-digit number" autoComplete="off" />
              <Field label="Name (optional)" value={holderName} onChange={(e) => setHolderName(e.target.value)} maxLength={80} autoComplete="off" />
              <Button size="lg" className="h-14" loading={link.isPending} disabled={!/^[6-9]\d{9}$/.test(tagPhone)} onClick={() => link.mutate()}>Link card to this person</Button>
              {link.error && <ErrorNote error={link.error} />}
            </>
          ) : <p className="text-base font-semibold">Send them to the help desk or a billing counter to link it.</p>}
        </Card>
      )}

      {card.linked && (state.memberTags.length > 0 || card.memberTags.length > 0) && (
        <Card>
          <SectionTitle>Member tags</SectionTitle>
          {card.memberTags.length === 0 ? <p className="text-base text-muted">None. Tags unlock member discounts wherever this person pays or books.</p> : (
            <ul className="flex flex-wrap gap-2">
              {card.memberTags.map((t) => (
                <li key={t} className="inline-flex items-center gap-1 rounded-full bg-spark py-1 pl-3 pr-1 text-base font-semibold text-spark-ink">
                  {t}
                  {canTag && (
                    <button type="button" disabled={tag.isPending} onClick={() => window.confirm(`Remove ${t} from this person?`) && tag.mutate({ tag: t, on: false })} aria-label={`Remove ${t}`} className="grid size-9 place-items-center rounded-full hover:bg-white/50">
                      <X className="size-4" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {canTag && addable.length > 0 && (
            <div className="mt-3 flex flex-col gap-2 border-t border-line pt-3">
              <div className="flex flex-wrap gap-2">
                {addable.map((t) => (
                  <Button key={t} variant="secondary" className="h-12" disabled={tag.isPending} onClick={() => tag.mutate({ tag: t, on: true })}>
                    <CirclePlus className="size-5" /> {tagLabel(t)}
                  </Button>
                ))}
              </div>
            </div>
          )}
          {tag.error && <ErrorNote error={tag.error} />}
        </Card>
      )}

      <Card>
        <SectionTitle>Credits</SectionTitle>
        {held.length === 0 ? <p className="text-base text-muted">None on this card</p> : (
          <ul className="flex flex-col divide-y divide-line text-base">
            {held.map((x) => (
              <li key={x.purse} className="flex items-center justify-between gap-3 py-2">
                <span>
                  <b className={cn(x.entry && "text-brand-ink")}>{x.entry ? creditLine(x) : `${x.balance} × ${x.label}`}</b>
                  <span className="block text-sm text-muted">{x.entry ? `${x.label} · tapped at the entry gate` : x.dayLabel ? `Valid ${x.dayLabel} only` : "Valid any day"}</span>
                </span>
                <span className={cn("shrink-0 rounded-lg px-2 py-1 text-sm font-semibold", x.validToday ? "bg-free-tint text-free" : "bg-field text-muted")}>{x.validToday ? "Usable today" : "Not today"}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {card.booking && (
        <Card>
          <SectionTitle>Guest</SectionTitle>
          <GuestStrip guest={card.booking} />
          {nav.tabs.includes("scan") && <Button variant="secondary" className="mt-2 h-12 w-full" onClick={() => nav.go({ tab: "scan", code: card.booking!.code })}>Open guest</Button>}
        </Card>
      )}

      <Card>
        <SectionTitle>Recent</SectionTitle>
        {card.recent.length === 0 ? <p className="text-base text-muted">Nothing yet</p> : (
          <ul className="flex flex-col divide-y divide-line">
            {card.recent.map((r) => {
              const money = r.purse === "cash";
              const canRefund = mayRefund(state.me.permissions, state.booths.map((b) => b.id), r.boothId) && (r.type === "charge" || r.type === "credit_use") && !refunded.has(r.id);
              return (
                <li key={r.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0 text-base">
                    <p className="font-semibold">{r.orderNo != null && <span className="tabular-nums">#{r.orderNo} · </span>}{WORDS[r.type]}{r.items?.length ? <span className="font-normal text-muted"> · {r.items.map((i) => `${i.qty} × ${i.name}`).join(", ")}</span> : null}</p>
                    <p className="text-sm text-muted">{clock(r.createdAt)} · {r.day} · {r.boothName ?? "No booth"} · {r.operatorName ?? "Staff"}{r.note ? ` · “${r.note}”` : ""}</p>
                    {refunded.has(r.id) && <p className="text-sm font-semibold text-warn">Refunded</p>}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className={cn("text-lg font-semibold tabular-nums", r.amount > 0 ? "text-free" : r.amount < 0 ? "text-ink" : "text-muted")}>
                      {r.type === "card_fee" ? rupees(r.collected) : money ? `${r.amount > 0 ? "+" : "−"}${rupees(Math.abs(r.amount))}` : `${r.amount > 0 ? "+" : "−"}${Math.abs(r.amount)}`}
                    </span>
                    {canRefund && <Button variant="secondary" className="h-12" onClick={() => { setNote(""); setMode({ kind: "refund", row: r }); }}><Undo2 className="size-4" /> Refund</Button>}
                    {r.orderNo != null && kotBooth(r.boothId) && <Button variant="ghost" className="h-12" onClick={() => printOrder(r)} aria-label={`Print ticket for order ${r.orderNo}`}><Printer className="size-4" /> {r.type === "refund" ? "VOID slip" : "Reprint"}</Button>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <p className="text-center text-sm text-muted">{state.listing.title}</p>
    </>,
  );
}
