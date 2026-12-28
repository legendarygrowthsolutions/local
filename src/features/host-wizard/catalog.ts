import "server-only";
import { repo } from "@/repositories";
import type { HostContext } from "@/services/host";
import type { WizardCatalog, WizardHost } from "./types";

export async function wizardProps(ctx: HostContext): Promise<{ catalog: WizardCatalog; host: WizardHost }> {
  const [all, areas, templates, city] = await Promise.all([repo.categories.list(), repo.areas.listByCity(ctx.host.cityId), repo.templates.list(), repo.cities.byId(ctx.host.cityId)]);
  // Hidden categories stay in the tree so lookups by id still resolve (the private event's own category). steps-event.tsx hides them from the picker.
  // The seed names the private category "Private events"; the wizard Review row needs its singular "Private event".
  const tree = all.filter((c) => c.parentId === null).map((c) => ({ ...c, name: c.hidden ? c.singular : c.name, children: all.filter((s) => s.parentId === c.id) }));
  return {
    catalog: {
      categories: tree,
      sports: tree.find((c) => c.slug === "sports")?.children ?? [],
      areas,
      templates: templates
        .filter((t) => t.active)
        .map(({ id, name, description, bookingMode, schedule, pricing, allowedCategories, ticketScope, cancellation, ctaLabel, rules, fees }) => ({ id, name, description, bookingMode, schedule, pricing, allowedCategories, ticketScope, cancellation, ctaLabel, rules, fees })),
    },
    host: { type: ctx.host.type, kycStatus: ctx.host.kycStatus, mode: ctx.host.mode, cityName: city?.name ?? "" },
  };
}
