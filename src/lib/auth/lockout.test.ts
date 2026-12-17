import { describe, expect, it } from "vitest";
import { isLockedCount, LOCKOUT_MAX_FAILURES, lockoutKey, lockoutWindowStart } from "./lockout";

describe("account lockout", () => {
  it("keys by normalised, hashed email (no address stored)", () => {
    expect(lockoutKey(" User@Example.com ")).toBe(lockoutKey("user@example.com"));
    expect(lockoutKey("user@example.com")).not.toContain("example");
    expect(lockoutKey("a@b.co")).toMatch(/^auth-fail:[0-9a-f]{64}$/);
  });
  it("locks at the failure limit", () => {
    expect(isLockedCount(LOCKOUT_MAX_FAILURES - 1)).toBe(false);
    expect(isLockedCount(LOCKOUT_MAX_FAILURES)).toBe(true);
  });
  it("uses fixed 15-minute windows", () => {
    const t = Date.UTC(2026, 0, 1, 10, 7, 30);
    expect(lockoutWindowStart(t).toISOString()).toBe("2026-01-01T10:00:00.000Z");
    expect(lockoutWindowStart(t + 8 * 60_000).toISOString()).toBe("2026-01-01T10:15:00.000Z");
  });
});
