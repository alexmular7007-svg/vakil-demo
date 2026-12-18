import type { Metadata } from "next";
import Link from "next/link";
import { and, count, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { requireAdminPage } from "@/lib/admin/guard";
import { db } from "@/lib/db";
import { auditEvents, payments, user as userTable } from "@/lib/db/schema";
import { findPlan } from "@/lib/plans";
import { Badge, PageHeader, Table, Td, Th } from "@/components/ui/display";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { StatCard } from "@/components/admin/stat-card";
import { PaymentActions } from "@/components/admin/payment-actions";
import { formatDateTime, formatINR } from "@/lib/utils";

export const metadata: Metadata = { title: "Payments" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const PAGE = 25;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function one(v: string | string[] | undefined, max = 100) {
  return ((Array.isArray(v) ? v[0] : v) ?? "").trim().slice(0, max);
}

function normalizeStatus(raw: string): "" | "paid" | "created" | "failed" | "refunded" {
  const s = raw.toLowerCase();
  if (s === "paid" || s === "succeeded") return "paid";
  if (s === "created" || s === "pending") return "created";
  if (s === "failed") return "failed";
  if (s === "refunded") return "refunded";
  return "";
}

function formatInterval(interval: string | null): string {
  if (interval === "month") return "Monthly";
  if (interval === "half_year") return "6 months";
  if (interval === "year") return "Yearly";
  return interval ?? "—";
}

function statusBadge(status: string) {
  if (status === "paid") return <Badge tone="success">Succeeded</Badge>;
  if (status === "created") return <Badge tone="warning">Pending</Badge>;
  if (status === "failed") return <Badge tone="danger">Failed</Badge>;
  return <Badge tone="neutral">{status}</Badge>;
}

function extractAuditNote(action: string, data: unknown): string | null {
  const d = (data && typeof data === "object" ? data : null) as Record<string, unknown> | null;
  if (typeof d?.reason === "string" && d.reason.trim()) return d.reason.trim();
  if (action === "billing.amount_mismatch") {
    const received = typeof d?.receivedPaise === "number" ? formatINR(d.receivedPaise) : null;
    return received ? `Amount mismatch (received ${received})` : "Amount mismatch";
  }
  if (action === "billing.payment_failed") return "Reported failed by provider webhook";
  if (action === "admin.payment_failed") return "Marked failed by admin";
  if (action === "admin.payment_confirmed") return "Confirmed manually by admin";
  return null;
}

export default async function AdminPaymentsPage({ searchParams }: { searchParams: SearchParams }) {
  await requireAdminPage();
  const sp = await searchParams;
  const q = one(sp.q);
  const statusFilter = normalizeStatus(one(sp.status, 20));
  const page = Math.max(1, Number.parseInt(one(sp.page, 5), 10) || 1);

  const conds: SQL[] = [];
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const matches: SQL[] = [
      ilike(userTable.name, like),
      ilike(userTable.email, like),
      ilike(payments.providerOrderId, like),
      ilike(payments.providerPaymentId, like),
    ];
    if (UUID_RE.test(q)) matches.push(eq(payments.id, q));
    const c = or(...matches);
    if (c) conds.push(c);
  }
  if (statusFilter) conds.push(eq(payments.status, statusFilter));
  const where = conds.length ? and(...conds) : undefined;

  const [rows, [total], [summary]] = await Promise.all([
    db
      .select({
        id: payments.id,
        userId: payments.userId,
        userName: userTable.name,
        userEmail: userTable.email,
        planId: payments.planId,
        interval: payments.interval,
        amountPaise: payments.amountPaise,
        currency: payments.currency,
        provider: payments.provider,
        providerOrderId: payments.providerOrderId,
        providerPaymentId: payments.providerPaymentId,
        status: payments.status,
        createdAt: payments.createdAt,
        paidAt: payments.paidAt,
      })
      .from(payments)
      .leftJoin(userTable, eq(payments.userId, userTable.id))
      .where(where)
      .orderBy(desc(payments.createdAt), desc(payments.id))
      .limit(PAGE)
      .offset((page - 1) * PAGE),
    db
      .select({ n: count() })
      .from(payments)
      .leftJoin(userTable, eq(payments.userId, userTable.id))
      .where(where),
    db
      .select({
        totalCount: count(),
        paidCount: sql<number>`count(*) filter (where ${payments.status} = 'paid')::int`,
        paidPaise: sql<number>`coalesce(sum(${payments.amountPaise}) filter (where ${payments.status} = 'paid'), 0)::bigint`,
        pendingCount: sql<number>`count(*) filter (where ${payments.status} = 'created')::int`,
        failedCount: sql<number>`count(*) filter (where ${payments.status} = 'failed')::int`,
      })
      .from(payments),
  ]);

  const paymentIds = rows.map((r) => r.id);
  const auditNotes = new Map<string, string>();
  if (paymentIds.length > 0) {
    const events = await db
      .select({
        entityId: auditEvents.entityId,
        action: auditEvents.action,
        data: auditEvents.data,
      })
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.entityType, "payment"),
          inArray(auditEvents.entityId, paymentIds),
          inArray(auditEvents.action, [
            "billing.payment_failed",
            "billing.amount_mismatch",
            "admin.payment_failed",
            "admin.payment_confirmed",
          ]),
        ),
      )
      .orderBy(desc(auditEvents.seq));

    for (const ev of events) {
      if (!ev.entityId || auditNotes.has(ev.entityId)) continue;
      const note = extractAuditNote(ev.action, ev.data);
      if (note) auditNotes.set(ev.entityId, note);
    }
  }

  const totalN = Number(total?.n ?? 0);
  const pages = Math.max(1, Math.ceil(totalN / PAGE));
  const link = (p: number) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (statusFilter) params.set("status", statusFilter);
    params.set("page", String(p));
    return `/admin/payments?${params.toString()}`;
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Payments"
        description={`${totalN.toLocaleString("en-IN")} ${totalN === 1 ? "transaction" : "transactions"}. Manual confirmations activate the plan and write to the audit log.`}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="All transactions" value={Number(summary?.totalCount ?? 0).toLocaleString("en-IN")} />
        <StatCard
          label="Succeeded"
          value={formatINR(Number(summary?.paidPaise ?? 0))}
          sub={`${Number(summary?.paidCount ?? 0).toLocaleString("en-IN")} paid`}
        />
        <StatCard
          label="Pending"
          value={Number(summary?.pendingCount ?? 0).toLocaleString("en-IN")}
          tone={Number(summary?.pendingCount ?? 0) > 0 ? "warning" : "default"}
        />
        <StatCard label="Failed" value={Number(summary?.failedCount ?? 0).toLocaleString("en-IN")} />
      </div>

      <form method="get" role="search" aria-label="Search payments" className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor="q" className="sr-only">
          User name, email, order ID or provider reference
        </label>
        <Input
          id="q"
          name="q"
          defaultValue={q}
          placeholder="Name, email, order ID or provider ref"
          className="sm:max-w-sm"
        />
        <label htmlFor="status" className="sr-only">
          Filter by status
        </label>
        <Select id="status" name="status" defaultValue={statusFilter} className="sm:w-44">
          <option value="">All statuses</option>
          <option value="paid">Succeeded</option>
          <option value="created">Pending</option>
          <option value="failed">Failed</option>
          <option value="refunded">Refunded</option>
        </Select>
        <Button type="submit" variant="outline">
          <Search /> Search
        </Button>
      </form>

      <Table>
        <thead>
          <tr>
            <Th>User</Th>
            <Th>Plan</Th>
            <Th className="text-right">Amount</Th>
            <Th className="hidden md:table-cell">Order ID</Th>
            <Th className="hidden lg:table-cell">Provider / Ref</Th>
            <Th>Status</Th>
            <Th className="hidden xl:table-cell">Timestamps</Th>
            <Th>Actions</Th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <Td colSpan={8} className="py-10 text-center text-muted">
                No payments match.
              </Td>
            </tr>
          ) : (
            rows.map((p) => {
              const plan = findPlan(p.planId);
              const note = auditNotes.get(p.id);
              return (
                <tr key={p.id}>
                  <Td className="max-w-[14rem]">
                    <p className="truncate font-medium text-ink">{p.userName ?? "Unknown user"}</p>
                    <p className="truncate text-xs text-muted">{p.userEmail ?? p.userId}</p>
                    <p className="mt-1 font-mono text-[11px] text-muted md:hidden">{p.providerOrderId ?? "—"}</p>
                  </Td>
                  <Td className="whitespace-nowrap">
                    <p className="font-medium text-ink">{plan?.name ?? p.planId ?? "—"}</p>
                    <p className="text-xs text-muted">{formatInterval(p.interval)}</p>
                  </Td>
                  <Td className="text-right font-medium whitespace-nowrap tabular-nums">{formatINR(p.amountPaise)}</Td>
                  <Td className="hidden max-w-[12rem] md:table-cell">
                    <code className="block truncate font-mono text-xs text-ink" title={p.providerOrderId ?? undefined}>
                      {p.providerOrderId ?? "—"}
                    </code>
                  </Td>
                  <Td className="hidden max-w-[14rem] lg:table-cell">
                    <p className="text-xs font-medium uppercase text-ink-2">{p.provider}</p>
                    <code className="block truncate font-mono text-[11px] text-muted" title={p.providerPaymentId ?? undefined}>
                      {p.providerPaymentId ?? "—"}
                    </code>
                    {note ? (
                      <p className="mt-0.5 truncate text-[11px] text-muted" title={note}>
                        {note}
                      </p>
                    ) : null}
                  </Td>
                  <Td>
                    {statusBadge(p.status)}
                    <p className="mt-1 text-[11px] text-muted xl:hidden">{formatDateTime(p.createdAt)}</p>
                  </Td>
                  <Td className="hidden whitespace-nowrap text-xs xl:table-cell">
                    <p>Created: {formatDateTime(p.createdAt)}</p>
                    {p.paidAt ? <p className="text-muted">Paid: {formatDateTime(p.paidAt)}</p> : null}
                  </Td>
                  <Td>
                    {p.status === "created" ? (
                      <PaymentActions paymentId={p.id} orderId={p.providerOrderId ?? p.id} />
                    ) : (
                      <span className="text-xs text-muted">—</span>
                    )}
                  </Td>
                </tr>
              );
            })
          )}
        </tbody>
      </Table>

      {pages > 1 ? (
        <nav aria-label="Pagination" className="flex items-center justify-between">
          {page > 1 ? (
            <Button asChild variant="outline" size="sm">
              <Link href={link(page - 1)}>
                <ChevronLeft /> Previous
              </Link>
            </Button>
          ) : (
            <span />
          )}
          <span className="text-sm text-muted">
            Page {page} of {pages}
          </span>
          {page < pages ? (
            <Button asChild variant="outline" size="sm">
              <Link href={link(page + 1)}>
                Next <ChevronRight />
              </Link>
            </Button>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </div>
  );
}
