"use client";

import { Select } from "@/components/ui/select";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { BadgeCheck, Clock, FileText, Info, MapPin, MessageSquareText, Phone, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { CLAIM_DOC_KINDS, CLAIM_DOC_LABELS, type ClaimDocKind } from "@/contracts";
import { api } from "@/lib/api/client";
import { useSwitchHost } from "@/lib/api/host-hooks";
import type { ClaimPageData } from "@/services/claims";
import { imageToDataUrl } from "@/features/host-wizard/fields";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const input = "h-12 w-full rounded-xl border-[1.5px] border-line-strong bg-surface px-3.5 text-[15px] outline-none focus:border-brand focus:shadow-[0_0_0_4px_var(--color-tint)]";

async function documentToDataUrl(file: File): Promise<string> {
  if (file.type === "application/pdf") {
    if (file.size > 2 * 1024 * 1024) throw new Error("PDFs must be under 2 MB");
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(new Error("Couldn't read that file"));
      r.readAsDataURL(file);
    });
  }
  if (!file.type.startsWith("image/")) throw new Error("Upload a PDF, JPG or PNG");
  return imageToDataUrl(file, 1800);
}

export function ClaimFlow({ data, initialPlace }: { data: ClaimPageData; initialPlace: string | null }) {
  const router = useRouter();
  const switchHost = useSwitchHost();
  const { brand, places, myClaim } = data;
  const openConsole = () => switchHost.mutate(brand.id, { onSettled: () => router.push("/host/locations") });

  const head = (
    <div>
      <p className="text-xs font-semibold text-brand">Claim your business · free</p>
      <h1 className="mt-2 font-display text-3xl font-medium leading-tight md:text-4xl">{brand.name}</h1>
      <p className="mt-2 text-muted">Once it&apos;s yours you can correct your locations&apos; details (hours, phone, photos, menu tags) and list events and offers on tonite</p>
    </div>
  );

  if (brand.claimed || myClaim?.status === "approved") {
    const mine = data.isOwner || myClaim?.status === "approved";
    return (
      <>
        {head}
        <Card tone={mine ? "ok" : "muted"} icon={<BadgeCheck className="size-5" />} title={mine ? "This business is yours" : "This business has already been claimed"}>
          {mine ? (
            <>
              <p>Edit your locations and create listings from the host console.</p>
              <Button className="mt-3 self-start" onClick={openConsole} loading={switchHost.isPending}>
                Open host console
              </Button>
            </>
          ) : (
            <p>If you run it and didn&apos;t claim it, write to us from your registered business email and we&apos;ll look into it.</p>
          )}
        </Card>
        <Places places={places} />
      </>
    );
  }

  const open = myClaim && (myClaim.status === "pending" || myClaim.status === "verified");
  return (
    <>
      {head}
      {open && (
        <Card tone="warn" icon={<Clock className="size-5" />} title={myClaim.status === "verified" ? "Code verified, waiting for a quick check" : "Documents received, in review"}>
          <p>
            {myClaim.status === "verified"
              ? "Your code was right. Because of how this business is listed, someone on our team confirms the claim, usually within a day."
              : "Our team checks documents, usually within 1–2 working days. We'll text you when it's done."}
          </p>
          {myClaim.notes && <p className="mt-1 text-xs text-muted">{myClaim.notes}</p>}
        </Card>
      )}
      {myClaim?.status === "rejected" && (
        <Card tone="danger" icon={<Info className="size-5" />} title="Your last claim wasn't approved">
          <p>{myClaim.notes ?? "Try again with other proof."}</p>
        </Card>
      )}
      <Places places={places} />
      {!open && <Methods data={data} initialPlace={initialPlace} onApproved={openConsole} onDone={() => router.refresh()} />}
    </>
  );
}

function Card({ tone, icon, title, children }: { tone: "ok" | "warn" | "danger" | "muted"; icon: React.ReactNode; title: string; children: React.ReactNode }) {
  const cls = { ok: "bg-free-tint text-free", warn: "bg-warn-tint text-warn", danger: "bg-danger-tint text-danger", muted: "bg-field text-muted" }[tone];
  return (
    <section className="flex gap-3 rounded-2xl border border-line bg-surface p-4">
      <span className={cn("grid size-10 shrink-0 place-items-center rounded-full", cls)}>{icon}</span>
      <div className="flex min-w-0 flex-1 flex-col text-sm">
        <h2 className="font-semibold">{title}</h2>
        {children}
      </div>
    </section>
  );
}

function Places({ places }: { places: ClaimPageData["places"] }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-semibold">
        {places.length} {places.length === 1 ? "location" : "locations"}
      </h2>
      <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
        {places.map((p) => (
          <li key={p.id} className="flex gap-3 p-3.5 text-sm">
            <MapPin className="mt-0.5 size-4 shrink-0 text-brand" />
            <span className="min-w-0 flex-1">
              <b className="block">{p.name}</b>
              <span className="block truncate text-xs text-muted">{[p.address, p.area, p.city].filter(Boolean).join(", ")}</span>
            </span>
            {p.phoneMasked && <span className="shrink-0 font-mono text-xs text-muted">{p.phoneMasked}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Methods({ data, initialPlace, onApproved, onDone }: { data: ClaimPageData; initialPlace: string | null; onApproved: () => void; onDone: () => void }) {
  const otpPlaces = data.places.filter((p) => p.otp);
  const canOtp = data.otpAvailable && otpPlaces.length > 0;
  const [tab, setTab] = useState<"otp" | "documents">(canOtp ? "otp" : "documents");
  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-4 md:p-5">
      <h2 className="font-display text-xl font-medium">Show us it&apos;s yours</h2>
      <div className="grid grid-cols-2 gap-2" role="tablist">
        {[
          { id: "otp" as const, label: "Text a code", sub: "To the number listed for a location", icon: Phone, disabled: !canOtp },
          { id: "documents" as const, label: "Upload proof", sub: "GST, FSSAI, shop licence or a bill", icon: FileText, disabled: false },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            disabled={t.disabled}
            onClick={() => setTab(t.id)}
            className={cn("flex flex-col items-start gap-0.5 rounded-xl border px-3 py-2.5 text-left disabled:opacity-45", tab === t.id ? "border-brand bg-tint" : "border-line-strong bg-surface")}
          >
            <span className="flex items-center gap-1.5 text-sm font-semibold">
              <t.icon className="size-4" /> {t.label}
            </span>
            <span className="text-xs text-muted">{t.sub}</span>
          </button>
        ))}
      </div>
      {!canOtp && (
        <p className="text-xs text-muted">
          {otpPlaces.length === 0 ? "None of the listed numbers is a mobile, so we can't text a code. Upload proof instead." : "Codes by SMS aren't available right now. Upload proof instead."}
        </p>
      )}
      {tab === "otp" && canOtp ? (
        <OtpForm brand={data.brand.slug} places={otpPlaces} initialPlace={initialPlace} onApproved={onApproved} onReview={onDone} />
      ) : (
        <DocumentsForm brand={data.brand.slug} places={data.places} initialPlace={initialPlace} onDone={onDone} />
      )}
    </section>
  );
}

function OtpForm({ brand, places, initialPlace, onApproved, onReview }: { brand: string; places: ClaimPageData["places"]; initialPlace: string | null; onApproved: () => void; onReview: () => void }) {
  const [placeId, setPlaceId] = useState(places.find((p) => p.id === initialPlace)?.id ?? places[0].id);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: () => api<{ to: string; devCode?: string }>("/api/claims/otp/send", { body: { brand, placeId } }),
    onSuccess: (r) => {
      setSentTo(r.to);
      setDevCode(r.devCode ?? null);
      setCode("");
    },
    onError: (e) => toast.error(e.message),
  });
  const verify = useMutation({
    mutationFn: (c: string) => api<{ approved: boolean }>("/api/claims/otp/verify", { body: { brand, placeId, code: c } }),
    onSuccess: (r) => {
      if (r.approved) {
        toast.success("It's yours! Opening the host console…");
        onApproved();
      } else {
        toast.success("Code verified. We'll confirm shortly.");
        onReview();
      }
    },
    onError: (e) => toast.error(e.message),
  });
  const submit = (c = code) => c.length === 6 && !verify.isPending && verify.mutate(c);
  return (
    <div className="flex flex-col gap-3">
      <fieldset className="flex flex-col gap-2" disabled={!!sentTo}>
        <legend className="mb-1 text-sm font-semibold">Which location&apos;s number should we text?</legend>
        {places.map((p) => (
          <label key={p.id} className={cn("flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 text-sm", placeId === p.id ? "border-brand bg-tint" : "border-line-strong")}>
            <input type="radio" name="place" value={p.id} checked={placeId === p.id} onChange={() => setPlaceId(p.id)} className="accent-brand" />
            <span className="min-w-0 flex-1 truncate">{p.name}</span>
            <span className="font-mono text-xs">{p.phoneMasked}</span>
          </label>
        ))}
      </fieldset>
      {!sentTo ? (
        <Button onClick={() => send.mutate()} loading={send.isPending} className="self-start">
          <MessageSquareText className="size-4" /> Send code to {places.find((p) => p.id === placeId)?.phoneMasked}
        </Button>
      ) : (
        <div className="flex flex-col gap-2">
          <label className="text-sm font-semibold" htmlFor="claim-code">
            Enter the 6-digit code sent to {sentTo}
          </label>
          <div className="flex gap-2">
            <input
              id="claim-code"
              className={cn(input, "max-w-[12rem] font-mono tracking-[0.3em]")}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => {
                const c = e.target.value.replace(/\D/g, "").slice(0, 6);
                setCode(c);
                if (c.length === 6) submit(c);
              }}
            />
            <Button onClick={() => submit()} loading={verify.isPending} disabled={code.length !== 6}>
              Verify
            </Button>
          </div>
          {devCode && (
            <p className="text-[13px] text-ink-2">
              Development mode: no SMS is sent. The code is{" "}
              <button type="button" className="font-mono font-semibold tracking-widest text-brand hover:underline" onClick={() => (setCode(devCode), submit(devCode))}>
                {devCode}
              </button>
              .
            </p>
          )}
          <div className="flex gap-3 text-sm">
            <button type="button" className="font-semibold text-brand hover:underline" onClick={() => send.mutate()} disabled={send.isPending}>
              Send again
            </button>
            <button type="button" className="font-medium text-muted hover:underline" onClick={() => setSentTo(null)}>
              Use another number
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

interface Doc {
  kind: ClaimDocKind;
  fileName: string;
  data: string;
}

function DocumentsForm({ brand, places, initialPlace, onDone }: { brand: string; places: ClaimPageData["places"]; initialPlace: string | null; onDone: () => void }) {
  const [placeId, setPlaceId] = useState(places.find((p) => p.id === initialPlace)?.id ?? "");
  const [kind, setKind] = useState<ClaimDocKind>("gst");
  const [docs, setDocs] = useState<Doc[]>([]);
  const [message, setMessage] = useState("");
  const [reading, setReading] = useState(false);
  const submit = useMutation({
    mutationFn: () => api("/api/claims/documents", { body: { brand, placeId: placeId || null, message: message || undefined, documents: docs } }),
    onSuccess: () => {
      toast.success("Sent for review");
      onDone();
    },
    onError: (e) => toast.error(e.message),
  });
  const add = async (file: File | undefined) => {
    if (!file) return;
    setReading(true);
    try {
      const data = await documentToDataUrl(file);
      setDocs((d) => [...d, { kind, fileName: file.name.slice(0, 120), data }].slice(0, 3));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setReading(false);
    }
  };
  return (
    <div className="flex flex-col gap-3">
      {places.length > 1 && (
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Location the proof is for (optional)
          <Select className={input} value={placeId} onChange={(val) => setPlaceId(val)}>
            <option value="">The whole business</option>
            {places.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.area ? `, ${p.area}` : ""}
              </option>
            ))}
          </Select>
        </label>
      )}
      <div className="flex flex-col gap-2">
        <span className="text-sm font-semibold">Proof in the business&apos;s name or at its address (up to 3, PDF or photo, 2 MB each)</span>
        {docs.map((d, i) => (
          <div key={i} className="flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-sm">
            <FileText className="size-4 text-brand" />
            <span className="min-w-0 flex-1 truncate">
              <b>{CLAIM_DOC_LABELS[d.kind]}</b> · {d.fileName}
            </span>
            <button type="button" aria-label="Remove" onClick={() => setDocs((x) => x.filter((_, j) => j !== i))} className="grid size-8 place-items-center rounded-full hover:bg-field">
              <X className="size-4" />
            </button>
          </div>
        ))}
        {docs.length < 3 && (
          <div className="flex flex-wrap gap-2">
            <Select className={cn(input, "max-w-xs")} value={kind} onChange={(val) => setKind(val as ClaimDocKind)} aria-label="Document type">
              {CLAIM_DOC_KINDS.map((k) => (
                <option key={k} value={k}>
                  {CLAIM_DOC_LABELS[k]}
                </option>
              ))}
            </Select>
            <label className={cn("inline-flex h-12 cursor-pointer items-center gap-2 rounded-xl border-[1.5px] border-dashed border-line-strong px-4 text-sm font-semibold hover:border-brand", reading && "opacity-50")}>
              <Upload className="size-4" /> {reading ? "Reading…" : "Choose file"}
              <input type="file" accept="application/pdf,image/*" className="sr-only" onChange={(e) => (add(e.target.files?.[0]), (e.target.value = ""))} />
            </label>
          </div>
        )}
      </div>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Anything we should know? (optional)
        <textarea className={cn(input, "h-24 py-2.5")} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="e.g. I'm the owner; the GST certificate is in our company name." />
      </label>
      <Button className="self-start" onClick={() => submit.mutate()} loading={submit.isPending} disabled={!docs.length || reading}>
        Send for review
      </Button>
      <p className="text-xs text-muted">Only our team can see these files. We use them to check this claim and nothing else.</p>
    </div>
  );
}

