import { z } from "zod";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { applyImportRun } from "@/services/importers/khelomore/sync";

const ApplyInput = z.object({
  venues: z.array(z.number().int()).max(1000),
  allowProtected: z.array(z.number().int()).max(1000).default([]),
  pause: z.array(z.string().min(1)).max(1000).default([]),
  events: z.array(z.number().int()).max(1000).default([]),
});

export const POST = route<{ runId: string }>(async (req, { params }) => {
  const admin = await requireAdmin();
  return { result: await applyImportRun((await params).runId, admin, await body(req, ApplyInput)) };
});
