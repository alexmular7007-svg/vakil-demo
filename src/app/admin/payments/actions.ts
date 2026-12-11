"use server";

import { revalidatePath } from "next/cache";
import { and, desc, eq, gt, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { requestIp } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { payments, subscriptions } from "@/lib/db/schema";
import { appendAudit } from "@/lib/audit";
import { adminForAction, NOT_ADMIN } from "@/lib/admin/guard";
import { ActionError, fail, ok, toActionError, type ActionResult } from "@/lib/action";
import { addInterval, isBillingInterval, isPaidPlan, planGroup } from "@/lib/payments/pricing";

const resolvePaymentSchema = z.object({
  paymentId: z.string().uuid("Invalid payment ID."),
  outcome: z.enum(["paid", "failed"]),
  providerPaymentId: z
    .string()
    .trim()
    .max(120, "Provider reference is too long.")
    .optional()
    .transform((v) => (v ? v : null)),
  reason: z
    .string()
    .trim()
    .max(500, "Reason is too long.")
    .optional()
    .transform((v) => (v ? v : null)),
});

export type ResolvePaymentInput = {
  paymentId: string;
  outcome: "paid" | "failed";
  providerPaymentId?: string;
  reason?: string;
};

/**
 * Manually marks a pending (`created`) payment as confirmed (`paid`) or `failed`.
 * Confirming a payment also activates or extends the user's subscription inside
 * the same transaction, matching webhook activation.
 */
export async function resolvePendingPayment(input: ResolvePaymentInput): Promise<ActionResult<{ status: "paid" | "failed" }>> {
  const admin = await adminForAction();
  if (!admin) return fail(NOT_ADMIN);

  const parsed = resolvePaymentSchema.safeParse(input);
  if (!parsed.success) return toActionError(parsed.error);

  const { paymentId, outcome, providerPaymentId, reason } = parsed.data;

  try {
    const result = await db.transaction(async (tx) => {
      const [payment] = await tx
        .select()
        .from(payments)
        .where(eq(payments.id, paymentId))
        .limit(1)
        .for("update");

      if (!payment) throw new ActionError("Payment not found.");
      if (payment.status !== "created") {
        throw new ActionError("Only pending payments can be updated manually.");
      }

      const nextProviderPaymentId = providerPaymentId ?? payment.providerPaymentId;

      if (outcome === "failed") {
        await tx
          .update(payments)
          .set({ status: "failed", providerPaymentId: nextProviderPaymentId })
          .where(eq(payments.id, payment.id));

        return {
          paymentId: payment.id,
          userId: payment.userId,
          orderId: payment.providerOrderId,
          planId: payment.planId,
          interval: payment.interval,
          amountPaise: payment.amountPaise,
          providerPaymentId: nextProviderPaymentId,
          subscriptionId: null as string | null,
        };
      }

      const now = new Date();
      await tx
        .update(payments)
        .set({ status: "paid", paidAt: now, providerPaymentId: nextProviderPaymentId })
        .where(eq(payments.id, payment.id));

      let subscriptionId: string | null = null;
      const planId = payment.planId ?? "";
      const interval = isBillingInterval(payment.interval) ? payment.interval : null;

      if (interval !== null && isPaidPlan(planId)) {
        const [current] = await tx
          .select({ id: subscriptions.id, planId: subscriptions.planId, periodEnd: subscriptions.periodEnd })
          .from(subscriptions)
          .where(
            and(
              eq(subscriptions.userId, payment.userId),
              eq(subscriptions.status, "active"),
              gt(subscriptions.periodEnd, now),
              inArray(subscriptions.planId, planGroup(planId)),
            ),
          )
          .orderBy(desc(subscriptions.periodEnd))
          .limit(1);

        const periodStart = current && current.planId === planId ? current.periodEnd : now;
        if (!current || current.planId !== planId) {
          await tx
            .update(subscriptions)
            .set({ status: "cancelled" })
            .where(
              and(
                eq(subscriptions.userId, payment.userId),
                eq(subscriptions.status, "active"),
                ne(subscriptions.planId, planId),
                inArray(subscriptions.planId, planGroup(planId)),
              ),
            );
        }

        const [sub] = await tx
          .insert(subscriptions)
          .values({
            userId: payment.userId,
            planId,
            status: "active",
            interval,
            periodStart,
            periodEnd: addInterval(periodStart, interval),
            provider: payment.provider,
            providerRef: payment.providerOrderId,
          })
          .returning({ id: subscriptions.id });
        subscriptionId = sub.id;
      }

      return {
        paymentId: payment.id,
        userId: payment.userId,
        orderId: payment.providerOrderId,
        planId: payment.planId,
        interval: payment.interval,
        amountPaise: payment.amountPaise,
        providerPaymentId: nextProviderPaymentId,
        subscriptionId,
      };
    });

    await appendAudit({
      action: outcome === "paid" ? "admin.payment_confirmed" : "admin.payment_failed",
      actorId: admin.id,
      actorRole: "admin",
      entityType: "payment",
      entityId: result.paymentId,
      ip: await requestIp(),
      data: {
        orderId: result.orderId,
        userId: result.userId,
        planId: result.planId,
        interval: result.interval,
        amountPaise: result.amountPaise,
        providerPaymentId: result.providerPaymentId,
        subscriptionId: result.subscriptionId,
        reason,
      },
    });

    revalidatePath("/admin/payments");
    revalidatePath("/admin");
    return ok({ status: outcome });
  } catch (err) {
    return toActionError(err);
  }
}
