import "server-only";
import { and, eq, gte, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { rateLimits } from "@/lib/db/schema";
import { sha256 } from "@/lib/crypto";

/**
 * Per-account lockout for email/password sign-in.
 *
 * Better Auth's own limiter counts requests per IP; an attacker spreading guesses over
 * many IPs never hits it. This counts *failed* sign-ins per email address (hashed, so the
 * table holds no addresses) and refuses further attempts once the limit is reached, until
 * the window ends. The lock applies to any email, registered or not, so it does not reveal
 * which accounts exist. A successful sign-in clears the count.
 */
export const LOCKOUT_MAX_FAILURES = 10;
export const LOCKOUT_WINDOW_SECONDS = 15 * 60;

export const LOCKOUT_MESSAGE = "Too many failed sign-in attempts. Try again in 15 minutes or reset your password.";

export function lockoutKey(email: string): string {
  return `auth-fail:${sha256(email.trim().toLowerCase())}`;
}

/** Start of the fixed window that `now` falls in. */
export function lockoutWindowStart(now: number, windowSeconds = LOCKOUT_WINDOW_SECONDS): Date {
  const ms = windowSeconds * 1000;
  return new Date(Math.floor(now / ms) * ms);
}

export function isLockedCount(failures: number, max = LOCKOUT_MAX_FAILURES): boolean {
  return failures >= max;
}

/** True when this email has reached the failure limit in the current window. */
export async function isAccountLocked(email: string, now = Date.now()): Promise<boolean> {
  const [row] = await db
    .select({ count: rateLimits.count })
    .from(rateLimits)
    .where(and(eq(rateLimits.key, lockoutKey(email)), eq(rateLimits.windowStart, lockoutWindowStart(now))))
    .limit(1);
  return isLockedCount(row?.count ?? 0);
}

/** Records one failed sign-in; returns the failure count for the current window. */
export async function recordFailedSignIn(email: string, now = Date.now()): Promise<number> {
  const [row] = await db
    .insert(rateLimits)
    .values({ key: lockoutKey(email), windowStart: lockoutWindowStart(now), count: 1 })
    .onConflictDoUpdate({ target: [rateLimits.key, rateLimits.windowStart], set: { count: sql`${rateLimits.count} + 1` } })
    .returning({ count: rateLimits.count });
  return row?.count ?? 1;
}

/** Clears failures after a successful sign-in. */
export async function clearFailedSignIns(email: string, now = Date.now()): Promise<void> {
  await db
    .delete(rateLimits)
    .where(and(eq(rateLimits.key, lockoutKey(email)), gte(rateLimits.windowStart, new Date(now - LOCKOUT_WINDOW_SECONDS * 2000))));
}
