import "server-only";
import { HostSettingsSchema, type Host, type HostSettings, type JourneyTemplate, type ReschedulePolicy } from "@/contracts";
import { repo } from "@/repositories";
import { ServiceError } from "./errors";
import type { HostContext } from "./host";

/** A host's operational settings with every default filled in. Unparseable or missing = defaults. */
export function hostSettings(host: Pick<Host, "settings">): HostSettings {
  const r = HostSettingsSchema.safeParse(host.settings ?? {});
  return r.success ? r.data : HostSettingsSchema.parse({});
}

/** The reschedule rule that applies to a booking: the host's override, else the booking type's default. */
export function effectiveReschedule(host: Pick<Host, "settings">, tpl: Pick<JourneyTemplate, "reschedule"> | null): ReschedulePolicy {
  const s = hostSettings(host).reschedule;
  const base = tpl?.reschedule ?? { allowed: false, hoursBefore: 24, maxTimes: 1 };
  if (s.mode === "off") return { ...base, allowed: false };
  if (s.mode === "custom") return { allowed: true, hoursBefore: s.hoursBefore, maxTimes: s.maxTimes };
  return base;
}

/** Whether guests may book this host's events and courts online and pay in cash on arrival. */
export function acceptsPayAtVenue(host: Pick<Host, "settings">) {
  return hostSettings(host).payAtVenue.enabled;
}

/**
 * Whether this member may record and change bookings / set prices. These come from their role
 * (./host-permissions); for the built-in Manager role they follow `hostBookings.editBy` / `priceOverride`.
 * Checked on `ctx.perms` directly: importing ./host-permissions here would be an import cycle.
 */
export function canEditBookings(ctx: Pick<HostContext, "perms">) {
  return ctx.perms.has("record");
}
export function canOverridePrice(ctx: Pick<HostContext, "perms">) {
  return ctx.perms.has("price_override");
}

/** Replace the given sections of the host's settings (the "settings" permission). */
export async function updateHostSettings(ctx: HostContext, patch: Partial<HostSettings>) {
  if (!ctx.perms.has("settings")) throw new ServiceError(403, "forbidden", "Your role doesn't include “Settings”. Ask the owner.");
  const current = hostSettings(ctx.host);
  const merged = HostSettingsSchema.parse({ ...current, ...patch });
  // Extras keep stable ids so bookings that reference them still resolve.
  merged.extras = merged.extras.map((e, i) => ({ ...e, id: e.id || `x_${Date.now().toString(36)}_${i}` }));
  const host = await repo.hosts.update(ctx.host.id, { settings: merged });
  ctx.host = host ?? ctx.host;
  return merged;
}
