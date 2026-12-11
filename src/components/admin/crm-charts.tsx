import Link from "next/link";
import { ArrowUpRight, BadgeCheck, Briefcase, FileClock, IndianRupee, Newspaper, UsersRound } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/display";
import { cn, formatINR } from "@/lib/utils";
import type { DailyActivityPoint } from "@/lib/admin/stats";

const quickActions = [
  {
    href: "/admin/users",
    label: "Users & Plans",
    sub: "Accounts, roles & trials",
    icon: UsersRound,
    tone: "bg-primary-soft text-primary",
  },
  {
    href: "/admin/payments",
    label: "Payments",
    sub: "Transactions & confirms",
    icon: IndianRupee,
    tone: "bg-success-soft text-success",
  },
  {
    href: "/admin/verifications",
    label: "Verifications",
    sub: "Bar Council review",
    icon: BadgeCheck,
    tone: "bg-accent-soft text-accent",
  },
  {
    href: "/admin/audit",
    label: "Audit & Mail",
    sub: "Hash-chained events",
    icon: FileClock,
    tone: "bg-info-soft text-info",
  },
  {
    href: "/admin/updates",
    label: "Legal Updates",
    sub: "News & court feeds",
    icon: Newspaper,
    tone: "bg-warning-soft text-warning",
  },
  {
    href: "/app",
    label: "Workspace",
    sub: "Open advocate app",
    icon: Briefcase,
    tone: "bg-surface-2 text-ink",
  },
] as const;

export function QuickActionTiles() {
  return (
    <section aria-label="Quick actions" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {quickActions.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          className="group relative flex flex-col justify-between rounded-xl border border-border/80 bg-surface p-3.5 shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary/35 hover:shadow-md"
        >
          <div className="flex items-start justify-between gap-2">
            <span className={cn("inline-flex size-9 items-center justify-center rounded-xl", item.tone)}>
              <item.icon className="size-4.5" aria-hidden />
            </span>
            <ArrowUpRight className="size-4 text-muted transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary" aria-hidden />
          </div>
          <div className="mt-3">
            <p className="text-sm font-semibold text-ink">{item.label}</p>
            <p className="mt-0.5 truncate text-xs text-muted">{item.sub}</p>
          </div>
        </Link>
      ))}
    </section>
  );
}

export function UserFunnelChart({
  funnel,
}: {
  funnel: { signedUp: number; loggedIn: number; trialUsers: number; paidUsers: number };
}) {
  const base = Math.max(1, funnel.signedUp);
  const steps = [
    { label: "Signed Up", count: funnel.signedUp, color: "bg-primary", pct: Math.round((funnel.signedUp / base) * 100) },
    { label: "Logged In", count: funnel.loggedIn, color: "bg-info", pct: Math.round((funnel.loggedIn / base) * 100) },
    { label: "15-Day Trial", count: funnel.trialUsers, color: "bg-accent", pct: Math.round((funnel.trialUsers / base) * 100) },
    { label: "Paid", count: funnel.paidUsers, color: "bg-success", pct: Math.round((funnel.paidUsers / base) * 100) },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle>User &amp; Login Funnel</CardTitle>
        <CardDescription>Conversion from registration to active trial and paid plans</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {steps.map((step, idx) => {
          const prev = idx > 0 ? steps[idx - 1].count : null;
          const stepConv = prev && prev > 0 ? Math.round((step.count / prev) * 100) : null;
          const barWidth = step.count === 0 ? 0 : Math.max(4, Math.min(100, step.pct));
          return (
            <div key={step.label} className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <div className="flex items-center gap-2">
                  <span className={cn("inline-block size-2.5 rounded-full", step.color)} aria-hidden />
                  <span className="font-medium text-ink">{step.label}</span>
                  {stepConv !== null ? (
                    <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-muted tabular-nums">
                      {stepConv}% of prev
                    </span>
                  ) : null}
                </div>
                <div className="flex items-baseline gap-2 tabular-nums">
                  <span className="font-semibold text-ink">{step.count.toLocaleString("en-IN")}</span>
                  <span className="w-10 text-right text-xs text-muted">{step.pct}%</span>
                </div>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface-2">
                <div className={cn("h-full rounded-full transition-all", step.color)} style={{ width: `${barWidth}%` }} />
              </div>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

export function DailyActivityChart({ data }: { data: DailyActivityPoint[] }) {
  const maxVal = Math.max(1, ...data.flatMap((d) => [d.signups, d.logins]));
  const totalSignups = data.reduce((a, b) => a + b.signups, 0);
  const totalLogins = data.reduce((a, b) => a + b.logins, 0);

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>Daily Signups &amp; Logins (14d IST)</CardTitle>
          <CardDescription>
            {totalSignups.toLocaleString("en-IN")} signups · {totalLogins.toLocaleString("en-IN")} sessions
          </CardDescription>
        </div>
        <div className="flex items-center gap-3 text-xs text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-xs bg-primary" aria-hidden />
            Signups
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-xs bg-accent" aria-hidden />
            Logins
          </span>
        </div>
      </CardHeader>
      <CardContent>
        <div className="relative flex h-44 items-end gap-1.5 border-b border-border pt-4 pb-1" role="img" aria-label="14-day signups and logins bar chart">
          {data.map((point) => {
            const signupH = point.signups === 0 ? 0 : Math.max(6, Math.round((point.signups / maxVal) * 100));
            const loginH = point.logins === 0 ? 0 : Math.max(6, Math.round((point.logins / maxVal) * 100));
            return (
              <div
                key={point.day}
                className="group relative flex h-full flex-1 flex-col items-center justify-end"
                title={`${point.label}: ${point.signups} signups, ${point.logins} logins`}
              >
                <div className="flex h-full w-full items-end justify-center gap-0.5">
                  <div
                    className="w-2/5 max-w-3 rounded-t-xs bg-primary transition-opacity group-hover:opacity-80"
                    style={{ height: `${signupH}%` }}
                  />
                  <div
                    className="w-2/5 max-w-3 rounded-t-xs bg-accent transition-opacity group-hover:opacity-80"
                    style={{ height: `${loginH}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
        <div className="mt-2 flex justify-between text-[11px] text-muted tabular-nums">
          <span>{data[0]?.label ?? ""}</span>
          <span>{data[Math.floor(data.length / 2)]?.label ?? ""}</span>
          <span>{data[data.length - 1]?.label ?? ""}</span>
        </div>
      </CardContent>
    </Card>
  );
}

export function PaymentBreakdownChart({
  breakdown,
}: {
  breakdown: {
    paid: { count: number; paise: number };
    pending: { count: number; paise: number };
    failed: { count: number; paise: number };
  };
}) {
  const totalCount = breakdown.paid.count + breakdown.pending.count + breakdown.failed.count;
  const denom = Math.max(1, totalCount);
  const items = [
    {
      key: "paid",
      label: "Succeeded",
      count: breakdown.paid.count,
      paise: breakdown.paid.paise,
      stroke: "stroke-success",
      dot: "bg-success",
      pct: (breakdown.paid.count / denom) * 100,
    },
    {
      key: "pending",
      label: "Pending",
      count: breakdown.pending.count,
      paise: breakdown.pending.paise,
      stroke: "stroke-warning",
      dot: "bg-warning",
      pct: (breakdown.pending.count / denom) * 100,
    },
    {
      key: "failed",
      label: "Failed",
      count: breakdown.failed.count,
      paise: breakdown.failed.paise,
      stroke: "stroke-danger",
      dot: "bg-danger",
      pct: (breakdown.failed.count / denom) * 100,
    },
  ];

  // SVG donut ring (r = 38, circumference ≈ 238.76)
  const r = 38;
  const c = 2 * Math.PI * r;
  const segments = items.reduce<{ key: string; stroke: string; dash: number; offset: number }[]>((acc, item) => {
    const prevUsed = acc.reduce((sum, s) => sum + s.dash, 0);
    const dash = (item.pct / 100) * c;
    acc.push({ key: item.key, stroke: item.stroke, dash, offset: prevUsed });
    return acc;
  }, []);

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-2">
        <div>
          <CardTitle>Payment Breakdown</CardTitle>
          <CardDescription>All-time transaction outcomes</CardDescription>
        </div>
        <Link href="/admin/payments" className="text-xs font-semibold text-primary hover:underline">
          View all
        </Link>
      </CardHeader>
      <CardContent className="flex flex-col gap-5 sm:flex-row sm:items-center">
        <div className="relative mx-auto size-28 shrink-0 sm:mx-0">
          <svg viewBox="0 0 100 100" className="-rotate-90 size-full" aria-label="Payment breakdown chart">
            <circle cx="50" cy="50" r={r} fill="none" strokeWidth="12" className="stroke-surface-2" />
            {totalCount > 0
              ? segments.map((seg) =>
                  seg.dash > 0 ? (
                    <circle
                      key={seg.key}
                      cx="50"
                      cy="50"
                      r={r}
                      fill="none"
                      strokeWidth="12"
                      strokeDasharray={`${seg.dash} ${c - seg.dash}`}
                      strokeDashoffset={-seg.offset}
                      className={seg.stroke}
                    />
                  ) : null,
                )
              : null}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="font-serif text-xl font-semibold text-ink tabular-nums">{totalCount.toLocaleString("en-IN")}</span>
            <span className="text-[10px] font-medium uppercase tracking-wide text-muted">Total</span>
          </div>
        </div>

        <div className="flex-1 space-y-2.5">
          {items.map((item) => (
            <div key={item.key} className="flex items-center justify-between gap-3 rounded-lg bg-surface-2/50 px-3 py-2 text-sm">
              <div className="flex items-center gap-2">
                <span className={cn("size-2.5 rounded-full", item.dot)} aria-hidden />
                <span className="font-medium text-ink">{item.label}</span>
              </div>
              <div className="text-right tabular-nums">
                <span className="font-semibold text-ink">{formatINR(item.paise)}</span>
                <span className="ml-2 text-xs text-muted">({item.count.toLocaleString("en-IN")})</span>
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
