import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { CheckCircle2, CircleSlash } from "lucide-react";
import { requireAdminPage } from "@/lib/admin/guard";
import { features } from "@/lib/env";
import { adminOverview, formatUsdMicros } from "@/lib/admin/stats";
import { paymentsConfigured } from "@/lib/payments/provider";
import { Card, PageHeader, Skeleton, Table, Td, Th } from "@/components/ui/display";
import { StatCard } from "@/components/admin/stat-card";
import { DailyActivityChart, PaymentBreakdownChart, QuickActionTiles, UserFunnelChart } from "@/components/admin/crm-charts";
import { SecurityCheckCard } from "@/components/admin/security-check-card";
import { formatINR } from "@/lib/utils";

export const metadata: Metadata = { title: "Overview" };

const integrations = [
  { key: "ai", label: "AI provider", on: () => features.ai },
  { key: "email", label: "Email (Resend or SMTP / Gmail)", on: () => features.email },
  { key: "google", label: "Sign in with Google", on: () => features.googleSignIn },
  { key: "payments", label: "CGPEY payments", on: () => paymentsConfigured() },
  { key: "directUpi", label: "Direct UPI / QR", on: () => features.directUpi },
  { key: "kyc", label: "CGPEY KYC", on: () => features.cgpeyKyc },
  { key: "esign", label: "Aadhaar eSign aggregator", on: () => features.aadhaarEsign },
];

function OverviewSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading CRM metrics">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-28" />
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Skeleton className="h-64" />
        <Skeleton className="h-64" />
      </div>
    </div>
  );
}

async function AdminOverviewSection() {
  await connection();
  let s: Awaited<ReturnType<typeof adminOverview>>;
  try {
    s = await adminOverview();
  } catch (err) {
    console.error("[admin] AdminOverviewSection failed", err);
    return (
      <Card className="border-danger/30 bg-danger-soft/40 p-5">
        <p className="text-sm font-semibold text-ink">Unable to load CRM metrics right now</p>
        <p className="mt-1 text-xs text-muted">
          A database query failed or timed out. Use the quick action tiles above or refresh the page to retry.
        </p>
      </Card>
    );
  }
  const totalEnvelopes = s.envelopes.reduce((a, r) => a + r.n, 0);

  return (
    <div className="space-y-8">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Users"
          value={s.users.toLocaleString("en-IN")}
          sub={s.banned ? `${s.banned} banned · ${s.funnel.loggedIn} logged in` : `${s.funnel.loggedIn} logged in · None banned`}
          href="/admin/users"
        />
        <StatCard
          label="Payments, last 30 days"
          value={formatINR(s.revenue30.paise)}
          sub={`${s.revenue30.payments} succeeded · ${s.paymentBreakdown.pending.count} pending`}
          href="/admin/payments"
          tone={s.paymentBreakdown.pending.count > 0 ? "warning" : "default"}
        />
        <StatCard
          label="Pending verifications"
          value={s.pendingVerifications}
          sub={`${s.verifiedAdvocates} verified advocates`}
          href="/admin/verifications"
          tone={s.pendingVerifications > 0 ? "warning" : "default"}
        />
        <StatCard
          label="AI cost, last 30 days"
          value={formatUsdMicros(s.ai30.costMicros)}
          sub={`${s.ai30.queries.toLocaleString("en-IN")} questions · ${s.ai30.users} users`}
          href="/admin/ai"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="AI cost today (IST)"
          value={formatUsdMicros(s.aiToday.costMicros)}
          sub={`${s.aiToday.queries.toLocaleString("en-IN")} questions · ${s.aiToday.users} users`}
          href="/admin/ai"
        />
        <StatCard
          label="Open rights requests"
          value={s.rightsOpen}
          sub={s.rightsOverdue ? `${s.rightsOverdue} past the 90-day due date` : "None overdue"}
          href="/admin/rights"
          tone={s.rightsOverdue ? "danger" : s.rightsOpen ? "warning" : "default"}
        />
        <StatCard label="E-sign envelopes" value={totalEnvelopes.toLocaleString("en-IN")} sub="All statuses" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <UserFunnelChart funnel={s.funnel} />
        <DailyActivityChart data={s.dailyActivity} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <PaymentBreakdownChart breakdown={s.paymentBreakdown} />

        <section aria-labelledby="int-heading" className="space-y-3">
          <h2 id="int-heading" className="text-base font-semibold text-ink">
            Integrations
          </h2>
          <Card>
            <ul className="divide-y divide-border">
              {integrations.map((i) => {
                const on = i.on();
                return (
                  <li key={i.key} className="flex items-center justify-between px-4 py-3 text-sm">
                    <span className="text-ink">{i.label}</span>
                    <span className={on ? "inline-flex items-center gap-1.5 text-success" : "inline-flex items-center gap-1.5 text-muted"}>
                      {on ? <CheckCircle2 className="size-4" aria-hidden /> : <CircleSlash className="size-4" aria-hidden />}
                      {on ? "Configured" : "Not configured"}
                    </span>
                  </li>
                );
              })}
            </ul>
          </Card>
        </section>
      </div>

      {s.envelopes.length > 0 ? (
        <section aria-labelledby="env-heading" className="space-y-3">
          <h2 id="env-heading" className="text-base font-semibold text-ink">
            Envelopes by status
          </h2>
          <Table>
            <thead>
              <tr>
                <Th>Status</Th>
                <Th className="text-right">Envelopes</Th>
              </tr>
            </thead>
            <tbody>
              {s.envelopes.map((e) => (
                <tr key={e.status}>
                  <Td className="capitalize">{e.status.replaceAll("_", " ").toLowerCase()}</Td>
                  <Td className="text-right tabular-nums">{e.n.toLocaleString("en-IN")}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </section>
      ) : null}
    </div>
  );
}

export default async function AdminOverviewPage() {
  await requireAdminPage();

  return (
    <div className="space-y-8">
      <PageHeader
        title="CRM &amp; Operations"
        description="Live funnel, daily activity, payment breakdown, and platform health. Financial figures in INR; AI estimates in USD."
      />

      <QuickActionTiles />

      <Suspense fallback={<OverviewSkeleton />}>
        <AdminOverviewSection />
      </Suspense>

      <SecurityCheckCard />
    </div>
  );
}
