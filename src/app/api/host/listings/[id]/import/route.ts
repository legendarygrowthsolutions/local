import { z } from "zod";
import { body, route } from "@/lib/api/handler";
import { MAX_IMPORT_BYTES } from "@/lib/imports/booking-sheet";
import { requireHostApi } from "@/lib/host-session";
import { checkImport, importBookings } from "@/services/booking-import";

const Defaults = z.object({
  source: z.string().trim().max(60).nullable().default(null),
  payment: z.enum(["online", "cash", "upi", "card", "complimentary"]).nullable().default(null),
});
const Check = z.object({ action: z.literal("check"), csv: z.string().max(MAX_IMPORT_BYTES), defaults: Defaults });
const Import = z.object({
  action: z.literal("import"),
  csv: z.string().max(MAX_IMPORT_BYTES),
  fileName: z.string().max(200).default(""),
  defaults: Defaults,
  importId: z.string().regex(/^imp_[A-Za-z0-9_-]{8,32}$/),
  expect: z.object({ ready: z.number().int().min(0), amount: z.number().min(0) }),
  acceptWarnings: z.boolean().default(false),
  notify: z.boolean().default(false),
});
const Input = z.discriminatedUnion("action", [Check, Import]);

/**
 * POST {action: "check", csv, defaults} → what each row of the sheet would book, with errors and warnings. Changes nothing.
 * POST {action: "import", …} → imports every row, or none (see services/booking-import).
 */
export const POST = route<{ id: string }>(async (req, { params }) => {
  const { id } = await params;
  const ctx = await requireHostApi();
  // The sheet (up to 2 MB of text) travels as JSON: allow for the escaping.
  const input = await body(req, Input, 3 * MAX_IMPORT_BYTES);
  if (input.action === "check") return { plan: await checkImport(ctx, id, input) };
  return { result: await importBookings(ctx, id, input) };
});
