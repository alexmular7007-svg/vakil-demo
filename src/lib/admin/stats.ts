import "server-only";
import { count, gte, sql, sum } from "drizzle-orm";
import { db } from "@/lib/db";
import { checkDatabaseSecurity, type DoctorReport } from "@/lib/db/doctor";
import { advocateProfiles, envelopes, featureTrials, payments, rightsRequests, session, usageLedger, user } from "@/lib/db/schema";

/** YYYY-MM-DD in Asia/Kolkata (the usage ledger's day boundary). */
export function istDay(d = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);
}

const DB_SECURITY_TTL_MS = 5 * 60 * 1000;
let dbSecurityCache: { value: DoctorReport; expiresAt: number } | null = null;
let dbSecurityInFlight: Promise<DoctorReport> | null = null;

/**
 * Cached database security self-check (5-minute in-memory TTL).
 * Avoids running 100+ catalog queries on every /admin page load while keeping
 * concurrent requests deduplicated.
 */
export async function cachedDatabaseSecurity(): Promise<DoctorReport> {
  const now = Date.now();
  if (dbSecurityCache && dbSecurityCache.expiresAt > now) {
    return dbSecurityCache.value;
  }
  if (!dbSecurityInFlight) {
    dbSecurityInFlight = checkDatabaseSecurity(async (q) => {
      const r = (await db.execute(sql.raw(q))) as unknown;
      return (Array.isArray(r) ? r : (r as { rows: Record<string, unknown>[] }).rows) as Record<string, unknown>[];
    })
      .then((report) => {
        dbSecurityCache = { value: report, expiresAt: Date.now() + DB_SECURITY_TTL_MS };
        return report;
      })
      .finally(() => {
        dbSecurityInFlight = null;
      });
  }
  return dbSecurityInFlight;
}

export type DailyActivityPoint = {
  day: string;
  label: string;
  signups: number;
  logins: number;
};

async function safeQuery<T>(promise: Promise<T>, fallback: T, label: string): Promise<T> {
  try {
    return await promise;
  } catch (err) {
    console.error("[adminOverview]", label, err);
    return fallback;
  }
}

/** Admin overview & CRM figures. Owner connection: call only after requireAdmin(). */
export async function adminOverview() {
  const now = new Date();
  const today = istDay(now);
  const from30 = istDay(new Date(now.getTime() - 29 * 24 * 3600 * 1000));
  const since30 = new Date(now.getTime() - 30 * 24 * 3600 * 1000);
  const since14 = new Date(now.getTime() - 14 * 24 * 3600 * 1000);

  // Batch 1 (max 5 concurrent queries to avoid saturating the DB pool)
  const [[userStats], [advocateStats], [aiStats], envelopeRows, [rightsStats]] = await Promise.all([
    safeQuery(
      db
        .select({
          total: count(),
          banned: sql<number>`count(*) filter (where ${user.banned} = true)::int`,
        })
        .from(user),
      [{ total: 0, banned: 0 }],
      "userStats",
    ),
    safeQuery(
      db
        .select({
          pending: sql<number>`count(*) filter (where ${advocateProfiles.verificationStatus} = 'pending')::int`,
          verified: sql<number>`count(*) filter (where ${advocateProfiles.verificationStatus} = 'verified')::int`,
        })
        .from(advocateProfiles),
      [{ pending: 0, verified: 0 }],
      "advocateStats",
    ),
    safeQuery(
      db
        .select({
          todayCost: sql<number>`coalesce(sum(${usageLedger.costMicros}) filter (where ${usageLedger.day} = ${today}), 0)::bigint`,
          todayQueries: sql<number>`coalesce(sum(${usageLedger.queries}) filter (where ${usageLedger.day} = ${today}), 0)::bigint`,
          todayUsers: sql<number>`count(*) filter (where ${usageLedger.day} = ${today})::int`,
          cost30: sum(usageLedger.costMicros),
          queries30: sum(usageLedger.queries),
          users30: sql<number>`count(distinct ${usageLedger.userId})::int`,
        })
        .from(usageLedger)
        .where(gte(usageLedger.day, from30)),
      [{ todayCost: 0, todayQueries: 0, todayUsers: 0, cost30: null, queries30: null, users30: 0 }],
      "aiStats",
    ),
    safeQuery(
      db.select({ status: envelopes.status, n: count() }).from(envelopes).groupBy(envelopes.status),
      [],
      "envelopeRows",
    ),
    safeQuery(
      db
        .select({
          open: sql<number>`count(*) filter (where ${rightsRequests.status} in ('open', 'in_progress'))::int`,
          overdue: sql<number>`count(*) filter (where ${rightsRequests.status} in ('open', 'in_progress') and ${rightsRequests.dueAt} < ${now})::int`,
        })
        .from(rightsRequests),
      [{ open: 0, overdue: 0 }],
      "rightsStats",
    ),
  ]);

  // Batch 2 (max 5 concurrent queries)
  const [[paymentStats], [sessionStats], [trialStats], dailySignupRows, dailyLoginRows] = await Promise.all([
    safeQuery(
      db
        .select({
          rev30Paise: sql<number>`coalesce(sum(${payments.amountPaise}) filter (where ${payments.status} = 'paid' and ${payments.paidAt} >= ${since30}), 0)::bigint`,
          rev30Count: sql<number>`count(*) filter (where ${payments.status} = 'paid' and ${payments.paidAt} >= ${since30})::int`,
          paidCount: sql<number>`count(*) filter (where ${payments.status} = 'paid')::int`,
          paidPaise: sql<number>`coalesce(sum(${payments.amountPaise}) filter (where ${payments.status} = 'paid'), 0)::bigint`,
          pendingCount: sql<number>`count(*) filter (where ${payments.status} = 'created')::int`,
          pendingPaise: sql<number>`coalesce(sum(${payments.amountPaise}) filter (where ${payments.status} = 'created'), 0)::bigint`,
          failedCount: sql<number>`count(*) filter (where ${payments.status} = 'failed')::int`,
          failedPaise: sql<number>`coalesce(sum(${payments.amountPaise}) filter (where ${payments.status} = 'failed'), 0)::bigint`,
          paidUsers: sql<number>`count(distinct ${payments.userId}) filter (where ${payments.status} = 'paid')::int`,
        })
        .from(payments),
      [
        {
          rev30Paise: 0,
          rev30Count: 0,
          paidCount: 0,
          paidPaise: 0,
          pendingCount: 0,
          pendingPaise: 0,
          failedCount: 0,
          failedPaise: 0,
          paidUsers: 0,
        },
      ],
      "paymentStats",
    ),
    safeQuery(
      db
        .select({
          loggedInUsers: sql<number>`count(distinct ${session.userId})::int`,
        })
        .from(session),
      [{ loggedInUsers: 0 }],
      "sessionStats",
    ),
    safeQuery(
      db
        .select({
          trialUsers: sql<number>`count(distinct ${featureTrials.userId})::int`,
        })
        .from(featureTrials),
      [{ trialUsers: 0 }],
      "trialStats",
    ),
    safeQuery(
      db
        .select({
          day: sql<string>`to_char(${user.createdAt} at time zone 'Asia/Kolkata', 'YYYY-MM-DD')`,
          n: count(),
        })
        .from(user)
        .where(gte(user.createdAt, since14))
        .groupBy(sql`to_char(${user.createdAt} at time zone 'Asia/Kolkata', 'YYYY-MM-DD')`),
      [],
      "dailySignupRows",
    ),
    safeQuery(
      db
        .select({
          day: sql<string>`to_char(${session.createdAt} at time zone 'Asia/Kolkata', 'YYYY-MM-DD')`,
          n: count(),
        })
        .from(session)
        .where(gte(session.createdAt, since14))
        .groupBy(sql`to_char(${session.createdAt} at time zone 'Asia/Kolkata', 'YYYY-MM-DD')`),
      [],
      "dailyLoginRows",
    ),
  ]);

  const signupByDay = new Map(dailySignupRows.map((r) => [r.day, Number(r.n)]));
  const loginByDay = new Map(dailyLoginRows.map((r) => [r.day, Number(r.n)]));
  const labelFmt = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
  const dailyActivity: DailyActivityPoint[] = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 24 * 3600 * 1000);
    const day = istDay(d);
    dailyActivity.push({
      day,
      label: labelFmt.format(d),
      signups: signupByDay.get(day) ?? 0,
      logins: loginByDay.get(day) ?? 0,
    });
  }

  return {
    users: Number(userStats?.total ?? 0),
    banned: Number(userStats?.banned ?? 0),
    pendingVerifications: Number(advocateStats?.pending ?? 0),
    verifiedAdvocates: Number(advocateStats?.verified ?? 0),
    aiToday: {
      costMicros: Number(aiStats?.todayCost ?? 0),
      queries: Number(aiStats?.todayQueries ?? 0),
      users: Number(aiStats?.todayUsers ?? 0),
    },
    ai30: {
      costMicros: Number(aiStats?.cost30 ?? 0),
      queries: Number(aiStats?.queries30 ?? 0),
      users: Number(aiStats?.users30 ?? 0),
    },
    envelopes: envelopeRows.map((r) => ({ status: r.status, n: Number(r.n) })).sort((a, b) => b.n - a.n),
    rightsOpen: Number(rightsStats?.open ?? 0),
    rightsOverdue: Number(rightsStats?.overdue ?? 0),
    revenue30: {
      paise: Number(paymentStats?.rev30Paise ?? 0),
      payments: Number(paymentStats?.rev30Count ?? 0),
    },
    paymentBreakdown: {
      paid: { count: Number(paymentStats?.paidCount ?? 0), paise: Number(paymentStats?.paidPaise ?? 0) },
      pending: { count: Number(paymentStats?.pendingCount ?? 0), paise: Number(paymentStats?.pendingPaise ?? 0) },
      failed: { count: Number(paymentStats?.failedCount ?? 0), paise: Number(paymentStats?.failedPaise ?? 0) },
    },
    funnel: {
      signedUp: Number(userStats?.total ?? 0),
      loggedIn: Number(sessionStats?.loggedInUsers ?? 0),
      trialUsers: Number(trialStats?.trialUsers ?? 0),
      paidUsers: Number(paymentStats?.paidUsers ?? 0),
    },
    dailyActivity,
  };
}

/** micro-USD -> "$1.23" */
export function formatUsdMicros(micros: number) {
  const usd = micros / 1_000_000;
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: usd < 10 ? 4 : 2 }).format(usd);
}
