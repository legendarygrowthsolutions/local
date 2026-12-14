"use client";

import { Select } from "@/components/ui/select";
import { useState } from "react";
import { ImagePlus, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import type { OpeningHours, Place } from "@/contracts";
import { normaliseIndianPhone, PLACE_TYPE_IDS, PLACE_TYPES, type PlaceType } from "@/lib/places";
import { imageToDataUrl } from "@/features/host-wizard/fields";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Edit form for one place, shared by the admin places table and the host console's Locations.
 * Sends a PlaceEditSchema payload (`photos` = kept `/media/<id>` URLs and new data URLs, first = cover).
 */

export interface PlaceFormPayload {
  name: string;
  type?: PlaceType;
  address: string | null;
  postcode: string | null;
  phone: string | null;
  website: string | null;
  email: string | null;
  instagram: string | null;
  openingHours: OpeningHours | null;
  priceRange: number | null;
  cuisines: string[];
  tags: string[];
  description: string | null;
  photos: string[];
}

const input = "h-11 w-full rounded-xl border-[1.5px] border-line-strong bg-surface px-3 text-sm outline-none focus:border-brand";
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const ORDER = [1, 2, 3, 4, 5, 6, 0];
const list = (s: string) => [...new Set(s.split(",").map((x) => x.trim()).filter(Boolean))];
const orNull = (s: string) => (s.trim() ? s.trim() : null);

export function PlaceForm({ place, photos: initialPhotos, admin, saving, onSave, onCancel }: {
  place: Place;
  photos: string[];
  /** Admins can also change the type. */
  admin?: boolean;
  saving?: boolean;
  onSave: (p: PlaceFormPayload) => void;
  onCancel?: () => void;
}) {
  const [v, setV] = useState({
    name: place.name,
    type: place.type,
    address: place.address ?? "",
    postcode: place.postcode ?? "",
    phone: place.phone ?? "",
    website: place.website ?? "",
    email: place.email ?? "",
    instagram: place.instagram ?? "",
    priceRange: place.priceRange ?? 0,
    cuisines: place.cuisines.join(", "),
    tags: place.tags.join(", "),
    description: place.description ?? "",
  });
  const [hours, setHours] = useState<OpeningHours | null>(place.openingHours);
  const [photos, setPhotos] = useState<string[]>(initialPhotos);
  const set = (p: Partial<typeof v>) => setV((x) => ({ ...x, ...p }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const phone = v.phone.trim() ? normaliseIndianPhone(v.phone) ?? v.phone.trim() : null;
    onSave({
      name: v.name.trim(),
      ...(admin ? { type: v.type } : {}),
      address: orNull(v.address),
      postcode: orNull(v.postcode),
      phone,
      website: orNull(v.website),
      email: orNull(v.email),
      instagram: orNull(v.instagram.replace(/^@/, "")),
      openingHours: hours,
      priceRange: v.priceRange || null,
      cuisines: list(v.cuisines),
      tags: list(v.tags),
      description: orNull(v.description),
      photos,
    });
  };

  const addPhoto = async (file: File | undefined) => {
    if (!file) return;
    try {
      const url = await imageToDataUrl(file, 1400);
      setPhotos((p) => [...p, url].slice(0, 12));
    } catch {
      toast.error("Couldn't read that photo");
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name">
          <input className={input} value={v.name} onChange={(e) => set({ name: e.target.value })} required minLength={2} maxLength={120} />
        </Field>
        {admin && (
          <Field label="Type">
            <Select className={input} value={v.type} onChange={(val) => set({ type: val as PlaceType })}>
              {PLACE_TYPE_IDS.map((t) => (
                <option key={t} value={t}>
                  {PLACE_TYPES[t].label}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Address" className="sm:col-span-2">
          <input className={input} value={v.address} onChange={(e) => set({ address: e.target.value })} maxLength={300} />
        </Field>
        <Field label="PIN code">
          <input className={input} value={v.postcode} onChange={(e) => set({ postcode: e.target.value })} inputMode="numeric" maxLength={6} />
        </Field>
        <Field label="Phone">
          <input className={input} value={v.phone} onChange={(e) => set({ phone: e.target.value })} placeholder="+91 98230 12345" />
        </Field>
        <Field label="Website">
          <input className={input} value={v.website} onChange={(e) => set({ website: e.target.value })} maxLength={300} placeholder="https://" />
        </Field>
        <Field label="Email">
          <input className={input} type="email" value={v.email} onChange={(e) => set({ email: e.target.value })} maxLength={120} />
        </Field>
        <Field label="Instagram">
          <input className={input} value={v.instagram} onChange={(e) => set({ instagram: e.target.value })} maxLength={60} placeholder="@handle" />
        </Field>
        <Field label="Price range">
          <Select className={input} value={v.priceRange} onChange={(val) => set({ priceRange: Number(val) })}>
            <option value={0}>Not set</option>
            {[1, 2, 3, 4].map((n) => (
              <option key={n} value={n}>
                {"₹".repeat(n)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Cuisines (comma separated)">
          <input className={input} value={v.cuisines} onChange={(e) => set({ cuisines: e.target.value })} placeholder="North Indian, Chinese" />
        </Field>
        <Field label="Tags (comma separated)">
          <input className={input} value={v.tags} onChange={(e) => set({ tags: e.target.value })} placeholder="Rooftop, Live music" />
        </Field>
        <Field label="Description" className="sm:col-span-2">
          <textarea className={cn(input, "h-28 py-2")} value={v.description} onChange={(e) => set({ description: e.target.value })} maxLength={5000} />
        </Field>
      </div>

      <HoursEditor value={hours} onChange={setHours} />

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-semibold">Photos (first is the cover, up to 12)</legend>
        <div className="flex flex-wrap gap-2">
          {photos.map((src, i) => (
            <div key={src.slice(-40) + i} className="relative size-24 overflow-hidden rounded-xl border border-line">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src} alt="" className="size-full object-cover" />
              <button type="button" aria-label="Remove photo" onClick={() => setPhotos((p) => p.filter((_, j) => j !== i))} className="absolute right-1 top-1 grid size-6 place-items-center rounded-full bg-feature/70 text-white">
                <X className="size-3.5" />
              </button>
              {i > 0 && (
                <button type="button" onClick={() => setPhotos((p) => [p[i], ...p.filter((_, j) => j !== i)])} className="absolute inset-x-1 bottom-1 rounded-md bg-feature/70 text-[11px] font-semibold text-white">
                  Make cover
                </button>
              )}
            </div>
          ))}
          {photos.length < 12 && (
            <label className="grid size-24 cursor-pointer place-items-center rounded-xl border-[1.5px] border-dashed border-line-strong text-muted hover:border-brand">
              <ImagePlus className="size-5" />
              <input type="file" accept="image/*" className="sr-only" onChange={(e) => (addPhoto(e.target.files?.[0]), (e.target.value = ""))} />
            </label>
          )}
        </div>
      </fieldset>

      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" loading={saving}>
          Save
        </Button>
      </div>
    </form>
  );
}

function Field({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <label className={cn("flex flex-col gap-1 text-[13px] font-semibold", className)}>
      {label}
      {children}
    </label>
  );
}

/** Weekly hours: unknown (null), or periods per day (a day with none is closed). */
function HoursEditor({ value, onChange }: { value: OpeningHours | null; onChange: (h: OpeningHours | null) => void }) {
  const known = value !== null;
  const periods = value ?? [];
  const update = (i: number, p: Partial<OpeningHours[number]>) => onChange(periods.map((x, j) => (j === i ? { ...x, ...p } : x)));
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 flex w-full items-center justify-between text-sm font-semibold">
        Opening hours
        <label className="flex items-center gap-2 text-[13px] font-normal">
          <input type="checkbox" checked={!known} onChange={(e) => onChange(e.target.checked ? null : ORDER.slice(0, 6).map((day) => ({ day, opens: "10:00", closes: "22:00" })))} className="accent-brand" />
          Not known
        </label>
      </legend>
      {known && (
        <ul className="flex flex-col gap-1.5">
          {ORDER.map((day) => {
            const mine = periods.map((p, i) => ({ p, i })).filter((x) => x.p.day === day);
            return (
              <li key={day} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="w-10 font-semibold">{DAYS[day]}</span>
                {mine.length === 0 && <span className="text-muted">Closed</span>}
                {mine.map(({ p, i }) => (
                  <span key={i} className="flex items-center gap-1">
                    <input type="time" className="h-9 rounded-lg border border-line-strong px-2" value={p.opens} onChange={(e) => update(i, { opens: e.target.value })} aria-label={`${DAYS[day]} opens`} />
                    –
                    <input type="time" className="h-9 rounded-lg border border-line-strong px-2" value={p.closes} onChange={(e) => update(i, { closes: e.target.value })} aria-label={`${DAYS[day]} closes`} />
                    <button type="button" aria-label="Remove period" onClick={() => onChange(periods.filter((_, j) => j !== i))} className="grid size-8 place-items-center rounded-full hover:bg-field">
                      <Trash2 className="size-3.5" />
                    </button>
                  </span>
                ))}
                <button type="button" onClick={() => onChange([...periods, { day, opens: "10:00", closes: "22:00" }])} className="inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline">
                  <Plus className="size-3.5" /> {mine.length ? "Add period" : "Open"}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-xs text-muted">A closing time earlier than opening runs past midnight. Open 24 hours: 00:00 – 00:00.</p>
    </fieldset>
  );
}
