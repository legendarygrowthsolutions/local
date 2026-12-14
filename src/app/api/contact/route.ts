import { ContactSchema } from "@/contracts";
import { body, clientIp, route } from "@/lib/api/handler";
import { sendContactMessage } from "@/services/contact";

export const POST = route(async (req) => {
  await sendContactMessage(await body(req, ContactSchema), clientIp(req));
  return { ok: true };
});
