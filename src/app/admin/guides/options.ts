import "server-only";
import type { Repository } from "@/repositories";

/** Cities, top-level categories and areas per city for the guide editor's selects. */
export async function editorOptions(repo: Repository) {
  const [cities, categories] = await Promise.all([repo.cities.listAll(), repo.categories.list()]);
  const areas: Record<string, { id: string; name: string }[]> = {};
  for (const c of cities) areas[c.id] = (await repo.areas.listByCity(c.id)).map((a) => ({ id: a.id, name: a.name }));
  return {
    cities: cities.map((c) => ({ id: c.id, name: c.active ? c.name : `${c.name} (hidden)`, slug: c.slug })),
    categories: categories.filter((c) => c.parentId === null).map((c) => ({ id: c.id, name: c.name })),
    areas,
  };
}
