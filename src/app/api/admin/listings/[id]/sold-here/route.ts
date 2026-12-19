import { z } from "zod";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { markSoldHere, unmarkSoldHere } from "@/services/sold-here";

const Schema = z.object({ importedId: z.string().min(1).max(80) });

/** `[id]` is the organiser's listing that sells the event on tonite; the body names the imported copy it replaces. */
export const POST = route<{ id: string }>(async (req, { params }) => {
  const admin = await requireAdmin();
  const { importedId } = await body(req, Schema);
  await markSoldHere(admin, importedId, (await params).id);
  return { ok: true };
});

export const DELETE = route<{ id: string }>(async (req) => {
  await requireAdmin();
  const { importedId } = await body(req, Schema);
  await unmarkSoldHere(importedId);
  return { ok: true };
});
