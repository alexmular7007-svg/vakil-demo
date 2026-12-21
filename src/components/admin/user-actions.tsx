"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Ban, CreditCard, Loader2, Undo2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { banUser, grantUserPlan, revokeUserPlan, setUserRole, unbanUser } from "@/app/admin/users/actions";
import { allPlans, planIsPaid, type PlanId } from "@/lib/plans";
import type { BillingInterval } from "@/lib/payments/pricing";
import { formatDate } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Dialog } from "@/components/ui/overlay";
import { useConfirm } from "@/components/ui/confirm";

type Role = "user" | "advocate" | "admin";

export type ActivePlanSummary = {
  planId: string;
  planName: string;
  interval: string;
  periodEnd: string;
  provider: string;
};

const paidPlans = allPlans.filter(planIsPaid);

export function UserActions({
  userId,
  name,
  role,
  banned,
  isSelf,
  activePlans,
}: {
  userId: string;
  name: string;
  role: Role;
  banned: boolean;
  isSelf: boolean;
  activePlans: ActivePlanSummary[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const confirm = useConfirm();
  const [banOpen, setBanOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState<Exclude<PlanId, "free">>(
    (paidPlans[0]?.id as Exclude<PlanId, "free">) ?? "pro",
  );
  const [selectedInterval, setSelectedInterval] = useState<BillingInterval>("month");

  if (isSelf) return <span className="text-xs text-muted">You</span>;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="sr-only" htmlFor={`role-${userId}`}>
        Role for {name}
      </label>
      <Select
        id={`role-${userId}`}
        value={role}
        disabled={pending}
        className="h-9 w-32"
        onChange={async (e) => {
          const next = e.target.value as Role;
          if (
            next === "admin" &&
            !(await confirm({ title: `Give ${name} administrator access?`, description: "Administrators can change roles, verify advocates and read the audit log.", confirmLabel: "Make admin", tone: "danger" }))
          )
            return;
          start(async () => {
            const res = await setUserRole({ userId, role: next });
            if (res.ok) {
              toast.success(`Role set to ${next}.`);
              router.refresh();
            } else toast.error(res.error);
          });
        }}
      >
        <option value="user">User</option>
        <option value="advocate">Advocate</option>
        <option value="admin">Admin</option>
      </Select>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => setPlanOpen(true)}>
        <CreditCard /> Plan
      </Button>
      {banned ? (
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const res = await unbanUser(userId);
              if (res.ok) {
                toast.success("User unbanned.");
                router.refresh();
              } else toast.error(res.error);
            })
          }
        >
          <Undo2 /> Unban
        </Button>
      ) : (
        <Button size="sm" variant="ghost" className="text-danger" disabled={pending} onClick={() => setBanOpen(true)}>
          <Ban /> Ban
        </Button>
      )}
      {pending ? <Loader2 className="size-4 animate-spin text-muted" aria-label="Saving" /> : null}

      <Dialog
        open={planOpen}
        onClose={() => setPlanOpen(false)}
        title={`Manage plan for ${name}`}
        description="Manually grant a paid plan or revoke an active subscription. All changes are logged to the audit trail."
      >
        <div className="grid gap-5">
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">Active subscriptions</p>
            {activePlans.length === 0 ? (
              <p className="rounded-md border border-border bg-surface-2 px-3 py-2 text-sm text-muted">
                Free plan (no active paid subscription).
              </p>
            ) : (
              <ul className="space-y-2">
                {activePlans.map((ap) => (
                  <li key={`${ap.planId}-${ap.periodEnd}`} className="flex items-center justify-between gap-2 rounded-md border border-border bg-surface-2 px-3 py-2 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium text-ink">{ap.planName}</p>
                      <p className="text-xs text-muted">
                        {ap.interval === "year" ? "Yearly" : ap.interval === "half_year" ? "6 months" : "Monthly"} · until {formatDate(ap.periodEnd)} · via {ap.provider}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="text-danger shrink-0"
                      disabled={pending}
                      onClick={() =>
                        start(async () => {
                          const res = await revokeUserPlan({ userId, planId: ap.planId as Exclude<PlanId, "free"> });
                          if (res.ok) {
                            toast.success(`${ap.planName} revoked.`);
                            router.refresh();
                          } else toast.error(res.error);
                        })
                      }
                    >
                      <XCircle /> Revoke
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <form
            className="grid gap-4 border-t border-border pt-4"
            onSubmit={(e) => {
              e.preventDefault();
              start(async () => {
                const res = await grantUserPlan({
                  userId,
                  planId: selectedPlanId,
                  interval: selectedInterval,
                });
                if (res.ok) {
                  toast.success("Plan granted.");
                  setPlanOpen(false);
                  router.refresh();
                } else {
                  toast.error(res.error);
                }
              });
            }}
          >
            <Field label="Assign plan" htmlFor={`grant-plan-${userId}`}>
              <Select
                id={`grant-plan-${userId}`}
                value={selectedPlanId}
                onChange={(e) => setSelectedPlanId(e.target.value as Exclude<PlanId, "free">)}
                disabled={pending}
              >
                {paidPlans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.kind === "addon" ? "Add-on" : "Main plan"})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Billing interval" htmlFor={`grant-interval-${userId}`}>
              <Select
                id={`grant-interval-${userId}`}
                value={selectedInterval}
                onChange={(e) => setSelectedInterval(e.target.value as BillingInterval)}
                disabled={pending}
              >
                <option value="month">Monthly (1 month)</option>
                <option value="half_year">6 months</option>
                <option value="year">Yearly (1 year)</option>
              </Select>
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setPlanOpen(false)}>
                Close
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? <Loader2 className="animate-spin" /> : null}
                Grant plan
              </Button>
            </div>
          </form>
        </div>
      </Dialog>

      <Dialog open={banOpen} onClose={() => setBanOpen(false)} title={`Ban ${name}`} description="They are signed out everywhere and cannot sign in until unbanned.">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            const daysRaw = String(fd.get("days") ?? "");
            start(async () => {
              const res = await banUser({
                userId,
                reason: String(fd.get("reason") ?? ""),
                days: daysRaw ? Number(daysRaw) : null,
              });
              if (res.ok) {
                toast.success("User banned.");
                setBanOpen(false);
                setReasonError(null);
                router.refresh();
              } else {
                setReasonError(res.fieldErrors?.reason ?? null);
                toast.error(res.error);
              }
            });
          }}
        >
          <Field label="Reason" htmlFor={`ban-reason-${userId}`} error={reasonError} hint="Recorded in the audit log.">
            <Textarea id={`ban-reason-${userId}`} name="reason" rows={3} maxLength={500} required />
          </Field>
          <Field label="Duration in days" htmlFor={`ban-days-${userId}`} hint="Leave empty for an indefinite ban.">
            <Input id={`ban-days-${userId}`} name="days" type="number" min={1} max={3650} inputMode="numeric" />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setBanOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" disabled={pending}>
              {pending ? <Loader2 className="animate-spin" /> : null}
              Ban user
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
