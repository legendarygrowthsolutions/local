import { requireUser, route } from "@/lib/api/handler";
import { opsEventsFor } from "@/services/festival/ops-context";

export const GET = route(async () => opsEventsFor(await requireUser()));
