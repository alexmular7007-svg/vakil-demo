import type { Metadata } from "next";
import Link from "next/link";
import { and, count, desc, eq, exists, ilike, inArray, max, notExists, or, sql, type SQL } from "drizzle-orm";
import { ChevronLeft, ChevronRight, Search, ShieldCheck } from "lucide-react";
import { requireAdminPage } from "@/lib/admin/guard";
import { db } from "@/lib/db";
import { payments, session as sessionTable, subscriptions, user as userTable } from "@/lib/db/schema";
import { findPlan, MAIN_PLAN_IDS } from "@/lib/plans";
import { Badge, PageHeader, Table, Td, Th } from "@/components/ui/display";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { UserActions, type ActivePlanSummary } from "@/components/admin/user-actions";
import { formatDate, formatDateTime, formatINR } from "@/lib/utils";

export const metadata: Metadata = { title: "Users" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const PAGE = 25;

function one(v: string | string[] | undefined, max = 100) {
  return ((Array.isArray(v) ? v[0] : v) ?? "").trim().slice(0, max);
}

export default async function AdminUsersPage({ searchParams }: { searchParams: SearchParams }) {
  const admin = await requireAdminPage();
  const sp = await searchParams;
  const q = one(sp.q);
  const roleFilter = ["user", "advocate", "admin", "banned"].includes(one(sp.role)) ? one(sp.role) : "";
  const paymentFilter = ["logged_in_no_payment", "paid", "pending_failed"].includes(one(sp.payment)) ? one(sp.payment) : "";
  const page = Math.max(1, Number.parseInt(one(sp.page, 5), 10) || 1);

  const conds: SQL[] = [];
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const c = or(ilike(userTable.name, like), ilike(userTable.email, like), eq(userTable.id, q));
    if (c) conds.push(c);
  }
  if (roleFilter === "banned") conds.push(eq(userTable.banned, true));
  else if (roleFilter) conds.push(eq(userTable.role, roleFilter));

  if (paymentFilter === "logged_in_no_payment") {
    conds.push(
      exists(db.select({ _: sql`1` }).from(sessionTable).where(eq(sessionTable.userId, userTable.id))),
      notExists(db.select({ _: sql`1` }).from(payments).where(eq(payments.userId, userTable.id))),
    );
  } else if (paymentFilter === "paid") {
    conds.push(
      exists(
        db
          .select({ _: sql`1` })
          .from(payments)
          .where(and(eq(payments.userId, userTable.id), eq(payments.status, "paid"))),
      ),
    );
  } else if (paymentFilter === "pending_failed") {
    conds.push(
      exists(
        db
          .select({ _: sql`1` })
          .from(payments)
          .where(and(eq(payments.userId, userTable.id), inArray(payments.status, ["created", "failed"]))),
      ),
      notExists(
        db
          .select({ _: sql`1` })
          .from(payments)
          .where(and(eq(payments.userId, userTable.id), eq(payments.status, "paid"))),
      ),
    );
  }

  const where = conds.length ? and(...conds) : undefined;

  const [rows, [total]] = await Promise.all([
    db
      .select({
        id: userTable.id,
        name: userTable.name,
        email: userTable.email,
        emailVerified: userTable.emailVerified,
        role: userTable.role,
        banned: userTable.banned,
        banReason: userTable.banReason,
        banExpires: userTable.banExpires,
        twoFactorEnabled: userTable.twoFactorEnabled,
        createdAt: userTable.createdAt,
      })
      .from(userTable)
      .where(where)
      .orderBy(desc(userTable.createdAt), desc(userTable.id))
      .limit(PAGE)
      .offset((page - 1) * PAGE),
    db.select({ n: count() }).from(userTable).where(where),
  ]);

  const userIds = rows.map((u) => u.id);
  const now = new Date();
  const [loginRows, subRows, paymentRows] =
    userIds.length > 0
      ? await Promise.all([
          db
            .select({ userId: sessionTable.userId, lastLogin: max(sessionTable.createdAt) })
            .from(sessionTable)
            .where(inArray(sessionTable.userId, userIds))
            .groupBy(sessionTable.userId),
          db
            .select({
              userId: subscriptions.userId,
              planId: subscriptions.planId,
              status: subscriptions.status,
              interval: subscriptions.interval,
              periodEnd: subscriptions.periodEnd,
              provider: subscriptions.provider,
            })
            .from(subscriptions)
            .where(inArray(subscriptions.userId, userIds))
            .orderBy(desc(subscriptions.periodEnd), desc(subscriptions.createdAt)),
          db
            .select({
              userId: payments.userId,
              status: payments.status,
              amountPaise: payments.amountPaise,
              createdAt: payments.createdAt,
              paidAt: payments.paidAt,
            })
            .from(payments)
            .where(inArray(payments.userId, userIds))
            .orderBy(desc(payments.createdAt)),
        ])
      : [[], [], []];

  const lastLoginMap = new Map<string, Date | null>(loginRows.map((r) => [r.userId, r.lastLogin]));

  type SubRow = (typeof subRows)[number];
  const subsByUser = new Map<string, SubRow[]>();
  for (const s of subRows) {
    const list = subsByUser.get(s.userId) ?? [];
    list.push(s);
    subsByUser.set(s.userId, list);
  }

  type PayRow = (typeof paymentRows)[number];
  const paymentsByUser = new Map<string, PayRow[]>();
  for (const p of paymentRows) {
    const list = paymentsByUser.get(p.userId) ?? [];
    list.push(p);
    paymentsByUser.set(p.userId, list);
  }

  const totalN = Number(total?.n ?? 0);
  const pages = Math.max(1, Math.ceil(totalN / PAGE));
  const link = (p: number) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (roleFilter) params.set("role", roleFilter);
    if (paymentFilter) params.set("payment", paymentFilter);
    params.set("page", String(p));
    return `/admin/users?${params.toString()}`;
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Users" description={`${totalN.toLocaleString("en-IN")} ${totalN === 1 ? "account" : "accounts"}. Role and ban changes are written to the audit log.`} />

      <form method="get" role="search" aria-label="Search users" className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <label htmlFor="q" className="sr-only">
          Name, email or user id
        </label>
        <Input id="q" name="q" defaultValue={q} placeholder="Name, email or user id" className="sm:max-w-sm" />
        <label htmlFor="role" className="sr-only">
          Filter by role
        </label>
        <Select id="role" name="role" defaultValue={roleFilter} className="sm:w-40">
          <option value="">All roles</option>
          <option value="user">Users</option>
          <option value="advocate">Advocates</option>
          <option value="admin">Admins</option>
          <option value="banned">Banned</option>
        </Select>
        <label htmlFor="payment" className="sr-only">
          Filter by login and payment status
        </label>
        <Select id="payment" name="payment" defaultValue={paymentFilter} className="sm:w-56">
          <option value="">All login &amp; payment</option>
          <option value="logged_in_no_payment">Logged-in only (no payment)</option>
          <option value="paid">Paid</option>
          <option value="pending_failed">Pending / Failed payment</option>
        </Select>
        <Button type="submit" variant="outline">
          <Search /> Search
        </Button>
      </form>

      <Table>
        <thead>
          <tr>
            <Th>User</Th>
            <Th className="hidden md:table-cell">Status</Th>
            <Th className="hidden lg:table-cell">Last login</Th>
            <Th className="hidden sm:table-cell">Plan</Th>
            <Th className="hidden sm:table-cell">Payment</Th>
            <Th>Role and access</Th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <Td colSpan={6} className="py-10 text-center text-muted">
                No users match.
              </Td>
            </tr>
          ) : (
            rows.map((u) => {
              const lastLogin = lastLoginMap.get(u.id) ?? null;
              const userSubs = subsByUser.get(u.id) ?? [];
              const activeSubs = userSubs.filter((s) => s.status === "active" && s.periodEnd > now);
              const activeMain = activeSubs.find((s) => (MAIN_PLAN_IDS as readonly string[]).includes(s.planId));
              const latestMain = activeMain ?? userSubs.find((s) => (MAIN_PLAN_IDS as readonly string[]).includes(s.planId));
              const activeAddon = activeSubs.find((s) => s.planId === "updates");

              const activePlanSummaries: ActivePlanSummary[] = activeSubs.map((s) => ({
                planId: s.planId,
                planName: findPlan(s.planId)?.name ?? s.planId,
                interval: s.interval,
                periodEnd: s.periodEnd.toISOString(),
                provider: s.provider,
              }));

              const mainPlanName = activeMain ? (findPlan(activeMain.planId)?.name ?? activeMain.planId) : "Free";
              const subStatusBadge = activeMain ? (
                <Badge tone="success">Active</Badge>
              ) : latestMain ? (
                latestMain.status === "past_due" ? (
                  <Badge tone="warning">Past due</Badge>
                ) : latestMain.status === "cancelled" ? (
                  <Badge tone="neutral">Cancelled</Badge>
                ) : (
                  <Badge tone="neutral">Expired</Badge>
                )
              ) : (
                <Badge tone="neutral">Free</Badge>
              );

              const userPayments = paymentsByUser.get(u.id) ?? [];
              const paidPay = userPayments.find((p) => p.status === "paid");
              const pendingPay = userPayments.find((p) => p.status === "created");
              const failedPay = userPayments.find((p) => p.status === "failed");
              const payBadge = paidPay ? (
                <Badge tone="success">Paid</Badge>
              ) : pendingPay ? (
                <Badge tone="warning">Pending</Badge>
              ) : failedPay ? (
                <Badge tone="danger">Failed</Badge>
              ) : (
                <Badge tone="neutral">No payment</Badge>
              );

              return (
                <tr key={u.id}>
                  <Td className="max-w-[16rem]">
                    <p className="truncate font-medium text-ink">{u.name}</p>
                    <p className="truncate text-xs text-muted">{u.email}</p>
                    <div className="mt-1 flex flex-wrap gap-1 md:hidden">
                      {u.banned ? <Badge tone="danger">Banned</Badge> : null}
                      {u.twoFactorEnabled ? <Badge tone="success">2FA</Badge> : null}
                      <span className="sm:hidden">{payBadge}</span>
                    </div>
                  </Td>
                  <Td className="hidden md:table-cell">
                    <div className="flex flex-wrap gap-1">
                      {u.banned ? (
                        <Badge tone="danger" title={u.banReason ?? undefined}>
                          Banned{u.banExpires ? ` until ${formatDate(u.banExpires)}` : ""}
                        </Badge>
                      ) : (
                        <Badge tone="success">Active</Badge>
                      )}
                      {u.emailVerified ? null : <Badge tone="warning">Email unverified</Badge>}
                      {u.twoFactorEnabled ? (
                        <Badge tone="info">
                          <ShieldCheck /> 2FA
                        </Badge>
                      ) : null}
                    </div>
                    {u.banned && u.banReason ? <p className="mt-1 max-w-56 truncate text-xs text-muted">{u.banReason}</p> : null}
                  </Td>
                  <Td className="hidden whitespace-nowrap lg:table-cell">
                    <p className={lastLogin ? "text-ink" : "text-muted"}>{lastLogin ? formatDateTime(lastLogin) : "Never"}</p>
                    <p className="text-xs text-muted">Joined {formatDate(u.createdAt)}</p>
                  </Td>
                  <Td className="hidden sm:table-cell">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium text-ink">{mainPlanName}</span>
                      {subStatusBadge}
                      {activeAddon ? <Badge tone="info">+ Updates</Badge> : null}
                    </div>
                    {activeMain ? (
                      <p className="mt-0.5 text-xs text-muted">
                        Until {formatDate(activeMain.periodEnd)}
                        {activeMain.provider === "admin" ? " · manual" : ""}
                      </p>
                    ) : latestMain && latestMain.planId !== "free" ? (
                      <p className="mt-0.5 text-xs text-muted">
                        Was {findPlan(latestMain.planId)?.name ?? latestMain.planId}
                      </p>
                    ) : null}
                  </Td>
                  <Td className="hidden whitespace-nowrap sm:table-cell">
                    {payBadge}
                    {paidPay ? (
                      <p className="mt-0.5 text-xs text-muted">
                        {formatINR(paidPay.amountPaise)} · {formatDate(paidPay.paidAt ?? paidPay.createdAt)}
                      </p>
                    ) : pendingPay ? (
                      <p className="mt-0.5 text-xs text-muted">{formatDate(pendingPay.createdAt)}</p>
                    ) : failedPay ? (
                      <p className="mt-0.5 text-xs text-muted">{formatDate(failedPay.createdAt)}</p>
                    ) : null}
                  </Td>
                  <Td>
                    <UserActions
                      userId={u.id}
                      name={u.name}
                      role={(u.role === "admin" || u.role === "advocate" ? u.role : "user") as "user" | "advocate" | "admin"}
                      banned={Boolean(u.banned)}
                      isSelf={u.id === admin.id}
                      activePlans={activePlanSummaries}
                    />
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
