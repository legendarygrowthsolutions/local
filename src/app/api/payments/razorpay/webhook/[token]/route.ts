import { NextResponse } from "next/server";
import { ServiceError } from "@/services/errors";
import { handleRazorpayWebhook } from "@/services/payments";

/**
 * A host's own Razorpay account → us. The token in the URL names the host account; the raw body is
 * signed with the webhook secret that host entered in their Razorpay dashboard.
 */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const raw = await req.text();
  if (raw.length > 256 * 1024) return NextResponse.json({ error: "too_large" }, { status: 413 });
  try {
    return NextResponse.json(await handleRazorpayWebhook(raw, req.headers.get("x-razorpay-signature"), (await params).token));
  } catch (e) {
    if (e instanceof ServiceError) return NextResponse.json({ error: e.code }, { status: e.status });
    console.error("[razorpay host webhook]", e);
    // 5xx makes Razorpay retry later.
    return NextResponse.json({ error: "internal" }, { status: 500 });
  }
}
