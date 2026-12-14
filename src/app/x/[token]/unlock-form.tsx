"use client";

import { useActionState } from "react";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { unlockAction, type UnlockState } from "./actions";

const initial: UnlockState = { error: null };

export function UnlockForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(unlockAction.bind(null, token), initial);
  return (
    <form action={action} className="flex w-full flex-col gap-4 rounded-[20px] border border-line bg-surface p-5">
      <span className="grid size-12 place-items-center rounded-2xl bg-tint text-brand">
        <Lock className="size-6" aria-hidden />
      </span>
      <div>
        <h1 className="font-display text-[28px] font-medium leading-tight">This event is private</h1>
        <p className="mt-1.5 text-[15px] text-muted">Enter the password the organiser shared with you to see the details.</p>
      </div>
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold">Password</span>
        <input
          name="password"
          type="password"
          required
          maxLength={64}
          autoFocus
          autoComplete="off"
          aria-invalid={!!state.error}
          aria-describedby={state.error ? "unlock-error" : undefined}
          className="h-12 w-full rounded-xl border border-line-strong bg-surface px-3.5 text-base outline-none focus:border-brand focus:shadow-[0_0_0_4px_var(--color-tint)]"
        />
      </label>
      {state.error && (
        <p id="unlock-error" role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      )}
      <Button type="submit" size="lg" block loading={pending}>
        Open event
      </Button>
    </form>
  );
}
