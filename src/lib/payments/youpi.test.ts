// YOUPI PG provider: webhook verification, outcome mapping and payment creation.
// Pure: no network (fetch is stubbed) and no real keys.
import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({
  env: {
    isProd: false,
    YOUPI_API_URL: "https://pay.example.test/",
    YOUPI_MERCHANT_ID: "00000000-0000-0000-0000-000000000001",
    YOUPI_MERCHANT_API_KEY: "test-merchant-key",
    YOUPI_WEBHOOK_SECRET: "test-webhook-secret",
  },
  features: { youpiPayments: true },
}));

const { YOUPI_WEBHOOK_TOLERANCE_MS, allowedCheckoutUrl, parseWebhook, rupeesString, verifyYoupiSignature, youpiPayments, youpiStatus } =
  await import("./youpi");
const { PaymentProviderError } = await import("./provider");

const SECRET = "test-webhook-secret";
const now = new Date("2026-12-18T10:00:00Z");
const ts = String(now.getTime());
const hex = (payload: string, secret = SECRET) => createHmac("sha256", secret).update(payload, "utf8").digest("hex");
const h = (init: Record<string, string>) => new Headers(init);
const payload = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    event: "OBSERVED_SUCCESS",
    settlementState: "NOT_RECONCILED",
    method: "UPI",
    orderId: "VAKTEST123",
    amount: "57.82",
    amountPaise: 5782,
    utr: "123456789012",
    paymentId: "c7942127-14e3-469a-9e4a-9359a16f903a",
    deliveryId: "d-1",
    timestamp: Number(ts),
    ...over,
  });

describe("verifyYoupiSignature", () => {
  const body = payload();

  it("accepts the V1 signature over the raw body", () => {
    expect(verifyYoupiSignature(body, h({ "x-gateway-signature": `sha256=${hex(body)}` }), SECRET, now)).toBe(true);
  });

  it("accepts the V2 signature that binds the timestamp", () => {
    const headers = h({ "x-gateway-signature-v2": `sha256=${hex(`${ts}.${body}`)}`, "x-gateway-timestamp": ts });
    expect(verifyYoupiSignature(body, headers, SECRET, now)).toBe(true);
  });

  it("rejects tampered bodies, other secrets, missing and malformed signatures", () => {
    const sig = `sha256=${hex(body)}`;
    expect(verifyYoupiSignature(body.replace("5782", "100"), h({ "x-gateway-signature": sig }), SECRET, now)).toBe(false);
    expect(verifyYoupiSignature(body, h({ "x-gateway-signature": `sha256=${hex(body, "other")}` }), SECRET, now)).toBe(false);
    expect(verifyYoupiSignature(body, h({ "x-gateway-signature": sig.slice(0, -1) }), SECRET, now)).toBe(false);
    expect(verifyYoupiSignature(body, h({}), SECRET, now)).toBe(false);
    expect(verifyYoupiSignature(body, h({ "x-gateway-signature": sig }), undefined, now)).toBe(false);
  });

  it("rejects a V2 signature whose timestamp header was swapped", () => {
    const other = String(now.getTime() - 1000);
    const headers = h({ "x-gateway-signature-v2": `sha256=${hex(`${ts}.${body}`)}`, "x-gateway-timestamp": other });
    expect(verifyYoupiSignature(body, headers, SECRET, now)).toBe(false);
  });

  it("refuses stale deliveries but allows the gateway's one-hour retries", () => {
    const old = payload({ timestamp: now.getTime() - YOUPI_WEBHOOK_TOLERANCE_MS - 1 });
    expect(verifyYoupiSignature(old, h({ "x-gateway-signature": `sha256=${hex(old)}` }), SECRET, now)).toBe(false);
    const retried = payload({ timestamp: now.getTime() - 60 * 60 * 1000 });
    expect(verifyYoupiSignature(retried, h({ "x-gateway-signature": `sha256=${hex(retried)}` }), SECRET, now)).toBe(true);
  });

  it("requires the header timestamp to match the signed body timestamp", () => {
    const headers = h({ "x-gateway-signature": `sha256=${hex(body)}`, "x-gateway-timestamp": String(now.getTime() - 5) });
    expect(verifyYoupiSignature(body, headers, SECRET, now)).toBe(false);
  });
});

describe("parseWebhook / youpiStatus", () => {
  it("activates on a UPI bank alert or reconciliation", () => {
    expect(parseWebhook(payload(), h({}))).toEqual({
      eventId: "youpi:delivery:d-1",
      type: "OBSERVED_SUCCESS",
      orderId: "VAKTEST123",
      status: "paid",
      amountPaise: 5782,
      providerPaymentId: "c7942127-14e3-469a-9e4a-9359a16f903a",
    });
    expect(parseWebhook(payload({ event: "RECONCILED", settlementState: "RECONCILED" }), h({}))?.status).toBe("paid");
  });

  it("keys events by delivery, so retries dedupe but separate events still apply", () => {
    const first = parseWebhook(payload({ deliveryId: "d-1", amountPaise: 100 }), h({}))!;
    const retry = parseWebhook(payload({ deliveryId: "d-1", amountPaise: 100 }), h({}))!;
    const correct = parseWebhook(payload({ deliveryId: "d-2" }), h({}))!;
    expect(retry.eventId).toBe(first.eventId);
    expect(correct.eventId).not.toBe(first.eventId);
    const noDelivery = parseWebhook(payload({ deliveryId: undefined }), h({}))!;
    expect(noDelivery.eventId).toBe("youpi:VAKTEST123:OBSERVED_SUCCESS:5782");
    expect(parseWebhook(payload({ deliveryId: undefined, amountPaise: 100 }), h({}))!.eventId).not.toBe(noDelivery.eventId);
  });

  it("never treats cash/counter SUCCESS, manual review or non-UPI as paid", () => {
    expect(youpiStatus("SUCCESS", "UPI")).toBe("pending");
    expect(youpiStatus("SUCCESS", "COD")).toBe("pending");
    expect(youpiStatus("MANUAL_REVIEW", "UPI")).toBe("pending");
    expect(youpiStatus("OBSERVED_SUCCESS", "CASH_COUNTER")).toBe("pending");
    expect(youpiStatus("OBSERVED_SUCCESS", null)).toBe("pending");
  });

  it("marks ended attempts as failed", () => {
    for (const e of ["FAILED", "EXPIRED", "CANCELLED"]) expect(youpiStatus(e, "UPI")).toBe("failed");
  });

  it("reads the amount from amountPaise or the rupee string, and ignores junk", () => {
    expect(parseWebhook(payload({ amountPaise: undefined, amount: "352.82" }), h({}))?.amountPaise).toBe(35282);
    expect(parseWebhook(payload({ amountPaise: "5782" }), h({}))?.amountPaise).toBe(5782);
    expect(parseWebhook(payload({ amountPaise: undefined, amount: "x" }), h({}))?.amountPaise).toBeNull();
    expect(parseWebhook("not json", h({}))).toBeNull();
    expect(parseWebhook(JSON.stringify({ event: "OBSERVED_SUCCESS" }), h({}))).toBeNull();
  });
});

describe("helpers", () => {
  it("formats paise as the gateway's rupee string", () => {
    expect(rupeesString(5782)).toBe("57.82");
    expect(rupeesString(35282)).toBe("352.82");
  });

  it("only hands https (or localhost outside production) to the browser", () => {
    expect(allowedCheckoutUrl("https://pay.example.test/checkout/1", true)).toBe("https://pay.example.test/checkout/1");
    expect(allowedCheckoutUrl("http://localhost:7000/checkout/1", false)).toBe("http://localhost:7000/checkout/1");
    expect(allowedCheckoutUrl("http://localhost:7000/checkout/1", true)).toBeNull();
    expect(allowedCheckoutUrl("http://evil.example/checkout", false)).toBeNull();
    expect(allowedCheckoutUrl("javascript:alert(1)", false)).toBeNull();
  });
});

describe("createPayment", () => {
  afterEach(() => vi.unstubAllGlobals());
  const input = {
    orderId: "VAKTEST123",
    amountPaise: 5782,
    payerName: "Asha Rao",
    payerMobile: "9876543210",
    payerEmail: "asha@example.test",
    description: "Advocate Pro (monthly)",
    returnUrl: "https://app.example.test/app/settings/billing?checkout=returned",
  };

  it("sends the merchant headers and exact amount, and returns the checkout page", async () => {
    const fetchMock = vi.fn(async () =>
      Response.json(
        { paymentId: "pay-1", orderId: "VAKTEST123", amount: "57.82", amountPaise: "5782", status: "INITIATED", checkoutUrl: "https://pay.example.test/checkout/pay-1" },
        { status: 201 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(youpiPayments.createPayment(input)).resolves.toEqual({
      redirectUrl: "https://pay.example.test/checkout/pay-1",
      upiIntent: null,
      providerPaymentId: "pay-1",
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://pay.example.test/api/v1/payments");
    const headers = init.headers as Record<string, string>;
    expect(headers["X-Merchant-Id"]).toBe("00000000-0000-0000-0000-000000000001");
    expect(headers["X-Merchant-Key"]).toBe("test-merchant-key");
    expect(headers["Idempotency-Key"]).toBe("VAKTEST123");
    expect(JSON.parse(String(init.body))).toMatchObject({ orderId: "VAKTEST123", amount: "57.82", currency: "INR" });
  });

  it("refuses a response for another order or amount", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ orderId: "VAKTEST123", amountPaise: 100, checkoutUrl: "https://pay.example.test/c/1" }));
    await expect(youpiPayments.createPayment(input)).rejects.toBeInstanceOf(PaymentProviderError);
  });

  it("explains a duplicate open session (409)", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ error: "DUPLICATE_SESSION_DETECTED" }, { status: 409 }));
    await expect(youpiPayments.createPayment(input)).rejects.toThrow(/another device/);
  });

  it("refuses a non-https checkout link from a remote host", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ orderId: "VAKTEST123", amountPaise: 5782, checkoutUrl: "http://pay.example.test/c/1" }));
    await expect(youpiPayments.createPayment(input)).rejects.toThrow(/payment link/);
  });
});
