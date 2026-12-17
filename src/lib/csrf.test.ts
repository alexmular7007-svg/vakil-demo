import { describe, expect, it } from "vitest";
import { isCrossSiteRequest, needsCsrfCheck } from "./csrf";

describe("needsCsrfCheck", () => {
  it("skips safe methods", () => {
    expect(needsCsrfCheck("GET", "/api/search")).toBe(false);
    expect(needsCsrfCheck("HEAD", "/api/chat")).toBe(false);
  });
  it("checks state-changing API calls", () => {
    expect(needsCsrfCheck("POST", "/api/chat")).toBe(true);
    expect(needsCsrfCheck("DELETE", "/api/documents")).toBe(true);
  });
  it("exempts signed server-to-server endpoints and Better Auth", () => {
    expect(needsCsrfCheck("POST", "/api/webhooks/payments")).toBe(false);
    expect(needsCsrfCheck("POST", "/api/esign/webhook")).toBe(false);
    expect(needsCsrfCheck("POST", "/api/auth/sign-in/email")).toBe(false);
    expect(needsCsrfCheck("POST", "/api/esign/envelopes")).toBe(true);
  });
});

describe("isCrossSiteRequest", () => {
  const h = (init: Record<string, string>) => new Headers(init);
  it("allows same-origin", () => {
    expect(isCrossSiteRequest(h({ origin: "https://vaakil.com" }), "vaakil.com")).toBe(false);
  });
  it("refuses another origin", () => {
    expect(isCrossSiteRequest(h({ origin: "https://evil.example" }), "vaakil.com")).toBe(true);
    expect(isCrossSiteRequest(h({ origin: "null" }), "vaakil.com")).toBe(true);
  });
  it("falls back to Sec-Fetch-Site", () => {
    expect(isCrossSiteRequest(h({ "sec-fetch-site": "cross-site" }), "vaakil.com")).toBe(true);
    expect(isCrossSiteRequest(h({ "sec-fetch-site": "same-origin" }), "vaakil.com")).toBe(false);
  });
  it("lets non-browser clients through (no cookies to ride)", () => {
    expect(isCrossSiteRequest(h({}), "vaakil.com")).toBe(false);
  });
});
