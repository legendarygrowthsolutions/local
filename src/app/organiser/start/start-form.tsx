"use client";

import { Select } from "@/components/ui/select";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { startOrganiserAction, type StartOrganiserState } from "../actions";

const inputCls = "h-11 w-full rounded-xl border border-line-strong bg-surface px-3.5 text-[15px] outline-none focus:border-brand focus:shadow-[0_0_0_4px_var(--color-tint)]";

const initial: StartOrganiserState = { error: null };

export function StartForm({ cities, defaultCityId }: { cities: { id: string; name: string }[]; defaultCityId: string }) {
  const [state, action, pending] = useActionState(startOrganiserAction, initial);
  return (
    <form action={action} className="flex flex-col gap-4 rounded-[20px] border border-line bg-surface p-5">
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold">Group or brand name</span>
        <input name="brandName" required minLength={2} maxLength={80} className={inputCls} placeholder="e.g. Sunday Sketch Club" />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold">City</span>
        <Select name="cityId" defaultValue={defaultCityId} className={inputCls}>
          {cities.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </label>
      {state.error && <p className="text-sm text-danger">{state.error}</p>}
      <Button type="submit" size="lg" block loading={pending}>
        Start organising
      </Button>
    </form>
  );
}
