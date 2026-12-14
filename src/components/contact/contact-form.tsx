"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { ContactSchema, type ContactInput } from "@/contracts";
import { api, ApiError } from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const field = "w-full rounded-xl border-[1.5px] border-line-strong bg-surface px-3.5 text-[15px] outline-none focus:border-brand focus:shadow-[0_0_0_4px_var(--color-tint)]";

export function ContactForm() {
  const [v, setV] = useState<ContactInput>({ name: "", email: "", message: "", company: "" });
  const [errors, setErrors] = useState<Partial<Record<keyof ContactInput, string>>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const set = (p: Partial<ContactInput>) => setV((x) => ({ ...x, ...p }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFailure(null);
    const res = ContactSchema.safeParse(v);
    if (!res.success) {
      const errs: typeof errors = {};
      for (const i of res.error.issues) errs[i.path[0] as keyof ContactInput] ??= i.message;
      setErrors(errs);
      return;
    }
    setErrors({});
    setSending(true);
    try {
      await api("/api/contact", { body: res.data });
      setSent(true);
    } catch (err) {
      setFailure(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
    } finally {
      setSending(false);
    }
  };

  if (sent) {
    return (
      <div role="status" className="flex flex-col items-start gap-3 rounded-2xl border border-line bg-surface p-6">
        <span className="grid size-11 place-items-center rounded-full bg-tint text-brand">
          <Check className="size-5" />
        </span>
        <h2 className="font-display text-2xl font-medium">Thanks, we got it.</h2>
        <p className="text-[15px] text-muted">We&apos;ll reply to {v.email.trim()}, usually within two working days.</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <Field label="Name" error={errors.name}>
        <input id="name" autoComplete="name" value={v.name} onChange={(e) => set({ name: e.target.value })} className={cn(field, "h-[52px]")} aria-invalid={!!errors.name} />
      </Field>
      <Field label="Email" error={errors.email}>
        <input id="email" type="email" autoComplete="email" value={v.email} onChange={(e) => set({ email: e.target.value })} className={cn(field, "h-[52px]")} aria-invalid={!!errors.email} />
      </Field>
      <Field label="Message" error={errors.message}>
        <textarea id="message" rows={6} value={v.message} onChange={(e) => set({ message: e.target.value })} className={cn(field, "resize-y py-3 leading-relaxed")} aria-invalid={!!errors.message} />
      </Field>
      {/* Honeypot: hidden from people and screen readers; bots fill it in. */}
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>
          Company
          <input tabIndex={-1} autoComplete="off" value={v.company} onChange={(e) => set({ company: e.target.value })} />
        </label>
      </div>
      {failure && (
        <p role="alert" className="rounded-xl bg-warn-tint px-4 py-3 text-sm text-warn">
          {failure}
        </p>
      )}
      <Button type="submit" size="lg" block loading={sending}>
        Send message
      </Button>
    </form>
  );
}

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactElement<{ id: string }> }) {
  const id = children.props.id;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      {children}
      {error && <p className="text-sm text-danger">{error}</p>}
    </div>
  );
}
