import { GatewayConnectSchema, GatewayEnabledSchema } from "@/contracts";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { connectGatewayAccount, setGatewayAccountEnabled } from "@/services/gateway-accounts";

/** Connect a host's own Razorpay account, or replace its keys. The reply never carries a secret. */
export const POST = route<{ id: string }>(async (req, { params }) => {
  const admin = await requireAdmin();
  return { gateway: await connectGatewayAccount(admin, (await params).id, await body(req, GatewayConnectSchema)) };
});

/** Switch the host's account off (payments go to tonite's account) or back on. Keys are kept. */
export const PATCH = route<{ id: string }>(async (req, { params }) => {
  const admin = await requireAdmin();
  const { enabled } = await body(req, GatewayEnabledSchema);
  return { gateway: await setGatewayAccountEnabled(admin, (await params).id, enabled) };
});
