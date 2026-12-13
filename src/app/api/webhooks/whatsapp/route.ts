import { NextResponse, type NextRequest } from "next/server";
import { ServiceError } from "@/services/errors";
import { handleWhatsAppWebhook, verifyWhatsAppSubscription } from "@/services/whatsapp-webhook";

/** Meta saves the webhook URL by calling this with hub.challenge; we echo it as plain text. */
export async function GET(req: NextRequest) {
  try {
    return new NextResponse(verifyWhatsAppSubscription(req.nextUrl.searchParams), { headers: { "content-type": "text/plain" } });
  } catch (e) {
    if (e instanceof ServiceError) return NextResponse.json({ error: e.code }, { status: e.status });
    throw e;
  }
}

/** Message status updates from Meta. Signed with META_WA_APP_SECRET; the raw body is what's signed. */
export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > 256 * 1024) return NextResponse.json({ error: "too_large" }, { status: 413 });
  try {
    return NextResponse.json(await handleWhatsAppWebhook(raw, req.headers.get("x-hub-signature-256")));
  } catch (e) {
    if (e instanceof ServiceError) return NextResponse.json({ error: e.code }, { status: e.status });
    console.error("[whatsapp webhook]", e);
    // 5xx makes Meta retry later.
    return NextResponse.json({ error: "internal" }, { status: 500 });
  }
}
