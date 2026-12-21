import { NextResponse } from "next/server";
import { features } from "@/lib/env";
import { appendAudit } from "@/lib/audit";
import { applyPaymentWebhook } from "@/lib/payments/activate";

// YOUPI PG callbacks (set <APP_URL>/api/webhooks/youpi as the merchant webhook URL).
// Same order of checks as /api/webhooks/payments: configured -> size -> HMAC over the raw
// body (constant time, timestamp freshness) -> parse -> idempotent record -> amount vs
// plan price -> activate + audit. src/lib/payments/youpi.ts maps YOUPI outcomes.

const MAX_BODY_BYTES = 64 * 1024;

export async function POST(request: Request) {
  if (!features.youpiPayments) {
    return NextResponse.json({ received: false, error: "YOUPI payments are not configured." }, { status: 503 });
  }
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > MAX_BODY_BYTES) return NextResponse.json({ received: false, error: "Payload too large." }, { status: 413 });
  const rawBody = await request.text();
  if (rawBody.length > MAX_BODY_BYTES) return NextResponse.json({ received: false, error: "Payload too large." }, { status: 413 });

  const { youpiPayments: provider } = await import("@/lib/payments/youpi");
  if (!provider.verifyWebhook(rawBody, request.headers)) {
    await appendAudit({
      action: "billing.webhook_rejected",
      actorRole: "system",
      entityType: "webhook",
      ip: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
      data: { provider: provider.id, reason: "bad_signature" },
    });
    return NextResponse.json({ received: false, error: "Invalid webhook signature" }, { status: 401 });
  }

  const event = provider.parseWebhook(rawBody, request.headers);
  if (!event) return NextResponse.json({ received: true, outcome: "ignored" });

  let payload: unknown = null;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    payload = null;
  }

  try {
    const outcome = await applyPaymentWebhook(provider.id, event, payload, {
      deliveryId: request.headers.get("x-gateway-delivery-id")?.slice(0, 120) ?? null,
    });
    return NextResponse.json({ received: true, outcome: outcome.kind });
  } catch (err) {
    console.error("[webhook/youpi] processing failed", err);
    // 500 makes the gateway retry; the transaction rolled back, so the retry starts fresh.
    return NextResponse.json({ received: false, error: "Processing failed" }, { status: 500 });
  }
}
