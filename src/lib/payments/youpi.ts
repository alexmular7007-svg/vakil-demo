import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";
import {
  PaymentProviderError,
  PaymentsNotConfiguredError,
  type CreatePaymentInput,
  type CreatePaymentResult,
  type PaymentProvider,
  type WebhookEvent,
} from "./provider";

/**
 * YOUPI PG V2, a self-hosted UPI gateway (https://github.com/youpi-pg/YouPI-PG; contract
 * from its openapi.yaml, README "Webhook Contract" and packages/merchant-sdk, read
 * 2026-12-18):
 *
 *   POST {YOUPI_API_URL}/api/v1/payments
 *   headers: X-Merchant-Id, X-Merchant-Key (server-only), Idempotency-Key
 *   body:    { orderId, amount: "57.82", currency: "INR", customer, description,
 *              returnUrl, metadata }
 *   201/200: { paymentId, orderId, amount, amountPaise, status, checkoutUrl }
 *   409:     DUPLICATE_SESSION_DETECTED (an open session on another device)
 *
 *   Webhook: X-Gateway-Signature: sha256=HMAC(secret, rawBody)
 *            X-Gateway-Signature-V2: sha256=HMAC(secret, "<timestamp_ms>.<rawBody>")
 *            X-Gateway-Timestamp (ms, first signing; reused on retries for up to 1 hour)
 *            X-Gateway-Delivery-Id, X-Gateway-Event
 *   body:    { event, settlementState, method, orderId, amount, amountPaise, utr,
 *              paymentId, deliveryId, timestamp, ... }
 *
 * Outcomes: OBSERVED_SUCCESS = a bank SMS/email alert matched this UPI session (not yet
 * reconciled with a bank statement); RECONCILED = an imported statement line matched;
 * MANUAL_REVIEW = ambiguous or flagged; SUCCESS = cash/counter order (no money proof);
 * FAILED / EXPIRED / CANCELLED = attempt ended.
 *
 * Business decision (2026-12-18): a UPI subscription activates on OBSERVED_SUCCESS, so
 * customers do not wait for reconciliation. YOUPI documents that an alert is not proof of
 * settlement, so reconcile YOUPI's statement import against billing.payments regularly;
 * every webhook body (with UTR) is kept in billing.webhook_events for that.
 */

/** Gateway retries resend the original timestamp for up to an hour; allow two. */
export const YOUPI_WEBHOOK_TOLERANCE_MS = 2 * 60 * 60 * 1000;

const PAID_EVENTS = new Set(["OBSERVED_SUCCESS", "RECONCILED"]);
const FAILED_EVENTS = new Set(["FAILED", "EXPIRED", "CANCELLED"]);

function config() {
  if (!env.YOUPI_API_URL || !env.YOUPI_MERCHANT_ID || !env.YOUPI_MERCHANT_API_KEY) throw new PaymentsNotConfiguredError();
  const apiUrl = env.YOUPI_API_URL.replace(/\/+$/, "");
  if (env.isProd && !apiUrl.startsWith("https://")) {
    console.error("[youpi] YOUPI_API_URL must use https in production");
    throw new PaymentsNotConfiguredError();
  }
  return { apiUrl, merchantId: env.YOUPI_MERCHANT_ID, apiKey: env.YOUPI_MERCHANT_API_KEY };
}

/** https always; plain http only for a gateway on this machine outside production. */
export function allowedCheckoutUrl(value: unknown, isProd = env.isProd): string | null {
  if (typeof value !== "string") return null;
  try {
    const u = new URL(value.trim());
    if (u.protocol === "https:") return u.toString();
    if (!isProd && u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)) return u.toString();
  } catch {
    // not a URL
  }
  return null;
}

/** Paise to the gateway's "123.45" rupee string. */
export function rupeesString(paise: number): string {
  return (paise / 100).toFixed(2);
}

async function createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult> {
  const { apiUrl, merchantId, apiKey } = config();
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(input.orderId)) throw new PaymentProviderError("Invalid order id.");
  const body = {
    orderId: input.orderId,
    amount: rupeesString(input.amountPaise),
    currency: "INR",
    customer: { name: input.payerName.slice(0, 80), email: input.payerEmail, phoneNumber: input.payerMobile },
    description: input.description.slice(0, 120),
    returnUrl: input.returnUrl,
    metadata: { source: "vaakil", orderId: input.orderId },
  };
  let res: Response;
  try {
    res = await fetch(`${apiUrl}/api/v1/payments`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-Merchant-Id": merchantId,
        "X-Merchant-Key": apiKey,
        // Our order id is unique per checkout, so a retried request returns the same session.
        "Idempotency-Key": input.orderId,
      },
      body: JSON.stringify(body),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    console.error("[youpi] create payment network error", err instanceof Error ? err.message : err);
    throw new PaymentProviderError("The payment gateway could not be reached. Please try again.");
  }
  const json = (await res.json().catch(() => null)) as {
    paymentId?: unknown;
    orderId?: unknown;
    amountPaise?: unknown;
    checkoutUrl?: unknown;
    error?: unknown;
    code?: unknown;
  } | null;
  if (res.status === 409) {
    throw new PaymentProviderError("A payment is already open for this account on another device. Finish or cancel it, then try again.");
  }
  if (!res.ok || !json) {
    console.error("[youpi] create payment rejected", res.status, typeof json?.error === "string" ? json.error.slice(0, 200) : null);
    throw new PaymentProviderError(
      res.status === 401 || res.status === 403
        ? "The payment gateway refused this request. Please contact support."
        : "The payment gateway could not start this payment.",
    );
  }
  // The gateway must echo our order and amount; anything else is not our payment.
  const echoedPaise = json.amountPaise === undefined ? null : Number(json.amountPaise);
  if ((typeof json.orderId === "string" && json.orderId !== input.orderId) || (echoedPaise !== null && echoedPaise !== input.amountPaise)) {
    console.error("[youpi] create payment echoed a different order or amount");
    throw new PaymentProviderError("The payment gateway returned a mismatched payment. Please try again.");
  }
  const redirectUrl = allowedCheckoutUrl(json.checkoutUrl);
  if (!redirectUrl) {
    console.error("[youpi] create payment returned no usable checkout URL");
    throw new PaymentProviderError("The payment gateway did not return a payment link.");
  }
  return { redirectUrl, upiIntent: null, providerPaymentId: typeof json.paymentId === "string" ? json.paymentId.slice(0, 120) : null };
}

function hmacDigest(secret: string, payload: string): Buffer {
  return createHmac("sha256", secret).update(payload, "utf8").digest();
}

/** "sha256=<64 hex>" (prefix optional) to 32 raw bytes, or null. */
function signatureBytes(header: string | null): Buffer | null {
  const v = header?.trim().replace(/^sha256=/i, "").toLowerCase() ?? "";
  return /^[0-9a-f]{64}$/.test(v) ? Buffer.from(v, "hex") : null;
}

function matches(expected: Buffer, received: Buffer | null): boolean {
  return received !== null && expected.length === received.length && timingSafeEqual(expected, received);
}

function fresh(ms: number, now: Date): boolean {
  return Number.isFinite(ms) && Math.abs(now.getTime() - ms) <= YOUPI_WEBHOOK_TOLERANCE_MS;
}

/**
 * Verifies a YOUPI webhook over the raw body. Accepts the V2 signature (timestamp bound
 * into the HMAC) or the V1 signature (body only). Any timestamp present, in the header or
 * inside the signed body, must be within YOUPI_WEBHOOK_TOLERANCE_MS of `now`, and the two
 * must agree. Constant-time comparisons; pure (secret and clock passed in).
 */
export function verifyYoupiSignature(rawBody: string, headers: Headers, secret: string | undefined, now: Date = new Date()): boolean {
  if (!secret) return false;
  const v1 = signatureBytes(headers.get("x-gateway-signature"));
  const v2 = signatureBytes(headers.get("x-gateway-signature-v2"));
  if (!v1 && !v2) return false;

  const tsHeader = headers.get("x-gateway-timestamp")?.trim() ?? null;
  if (tsHeader !== null && (!/^\d{10,16}$/.test(tsHeader) || !fresh(Number(tsHeader), now))) return false;

  const valid =
    (tsHeader !== null && matches(hmacDigest(secret, `${tsHeader}.${rawBody}`), v2)) || matches(hmacDigest(secret, rawBody), v1);
  if (!valid) return false;

  // The body is now authenticated; its own timestamp (when present) must be fresh too.
  let bodyTs: unknown;
  try {
    bodyTs = (JSON.parse(rawBody) as { timestamp?: unknown } | null)?.timestamp;
  } catch {
    return false;
  }
  if (bodyTs !== undefined && bodyTs !== null) {
    if (!fresh(Number(bodyTs), now)) return false;
    if (tsHeader !== null && String(bodyTs).trim() !== tsHeader) return false;
  }
  return true;
}

function verifyWebhook(rawBody: string, headers: Headers): boolean {
  return verifyYoupiSignature(rawBody, headers, env.YOUPI_WEBHOOK_SECRET);
}

function str(v: unknown, max = 120): string | null {
  return typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;
}

/** Integer paise from amountPaise, falling back to the "499.00" amount string. */
function amountPaiseOf(payload: Record<string, unknown>): number | null {
  const p = typeof payload.amountPaise === "number" ? payload.amountPaise : Number(str(payload.amountPaise) ?? NaN);
  if (Number.isInteger(p) && p > 0) return p;
  const r = Number(str(payload.amount) ?? NaN);
  return Number.isFinite(r) && r > 0 ? Math.round(r * 100) : null;
}

/** Maps a YOUPI outcome to our payment status (see the business decision above). */
export function youpiStatus(event: string, method: string | null): WebhookEvent["status"] {
  if (PAID_EVENTS.has(event)) return method === "UPI" ? "paid" : "pending";
  if (FAILED_EVENTS.has(event)) return "failed";
  // SUCCESS (cash/counter, no money proof), MANUAL_REVIEW and anything new: wait.
  return "pending";
}

export function parseWebhook(rawBody: string, headers: Headers): WebhookEvent | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const payload = parsed as Record<string, unknown>;
  const orderId = str(payload.orderId, 64);
  const event = (str(payload.event, 40) ?? str(headers.get("x-gateway-event"), 40))?.toUpperCase() ?? null;
  if (!orderId || !event) return null;
  const method = str(payload.method, 20)?.toUpperCase() ?? null;
  const amountPaise = amountPaiseOf(payload);
  // Idempotency key. YOUPI's signed deliveryId is stable across retries of one delivery
  // and different for every other delivery, so a retry is applied once while a separate
  // event for the same order (say, a correct alert after a wrong-amount one) is still
  // applied. Without one, fall back to order + outcome + amount.
  const deliveryId = str(payload.deliveryId, 100);
  return {
    eventId: deliveryId ? `youpi:delivery:${deliveryId}` : `youpi:${orderId}:${event}:${amountPaise ?? "?"}`,
    type: event,
    orderId,
    status: youpiStatus(event, method),
    amountPaise,
    providerPaymentId: str(payload.paymentId),
  };
}

export const youpiPayments: PaymentProvider = {
  id: "youpi",
  createPayment,
  verifyWebhook,
  parseWebhook,
};
