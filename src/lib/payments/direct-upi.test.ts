import { describe, expect, it } from "vitest";
import { buildDirectUpiIntent } from "./direct-upi";

describe("buildDirectUpiIntent", () => {
  it("carries the payee and exact amount, with spaces as %20", () => {
    const intent = buildDirectUpiIntent({ upiId: "shop.123@icici", payeeName: "MY WEB SHOP", amountPaise: 5782, note: "A + B" });
    expect(intent).toBe("upi://pay?pa=shop.123%40icici&pn=MY%20WEB%20SHOP&am=57.82&cu=INR&tn=A%20%2B%20B");
  });
});
