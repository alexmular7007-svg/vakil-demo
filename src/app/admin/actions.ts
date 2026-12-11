"use server";

import { adminForAction, NOT_ADMIN } from "@/lib/admin/guard";
import { cachedDatabaseSecurity } from "@/lib/admin/stats";
import { fail, ok, toActionError, type ActionResult } from "@/lib/action";
import type { DoctorReport } from "@/lib/db/doctor";

/**
 * Runs the catalog-wide database security self-check on demand (5-minute cache).
 * Kept out of initial SSR streaming on /admin so 100+ sequential SQL checks
 * cannot time out the serverless response.
 */
export async function runDatabaseSecurityCheck(): Promise<ActionResult<DoctorReport>> {
  const admin = await adminForAction();
  if (!admin) return fail(NOT_ADMIN);

  try {
    const report = await cachedDatabaseSecurity();
    return ok(report);
  } catch (err) {
    return toActionError(err);
  }
}
