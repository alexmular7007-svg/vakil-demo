"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getCurrentUser, requestIp } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { payments } from "@/lib/db/schema";
import { appendAudit } from "@/lib/audit";
import { env, features } from "@/lib/env";
import { enforceRateLimit } from "@/lib/rate-limit";
import { ActionError, fail, ok, toActionError, type ActionResult } from "@/lib/action";
import { BILLING_INTERVALS } from "@/lib/db/schema/enums";
import { PAID_PLAN_IDS } from "@/lib/plans";
import { chargeFor, isPurchasable } from "@/lib/payments/pricing";
import { beginCheckout } from "@/lib/payments/checkout";
import {
  PaymentProviderError,
  PaymentsNotConfiguredError,
  getPaymentProvider,
  paymentsConfigured,
} from "@/lib/payments/provider";

const checkoutSchema = z
  .object({
    // Validated against the catalogue: only plans with a price can be bought.
    planId: z.enum(PAID_PLAN_IDS, "Choose a plan."),
    interval: z.enum(BILLING_INTERVALS, "Choose a billing period."),
    mobile: z
      .string()
      .trim()
      .transform((v) => v.replace(/[\s-]/g, "").replace(/^\+91/, "").replace(/^0/, ""))
      .refine((v) => /^[6-9]\d{9}$/.test(v), "Enter a 10-digit Indian mobile number."),
  })
  .refine((v) => isPurchasable(v.planId, v.interval), { message: "That plan is not available.", path: ["planId"] });

export type CheckoutResult = { redirectUrl: string | null; upiIntent: string | null; orderId: string };

/**
 * Starts a checkout. It only creates a pending payment (or hands back the one started
 * in the last few minutes for the same plan) and returns the provider's payment link;
 * the plan changes when the signed webhook confirms the payment.
 *
 * Not built on defineAction on purpose: defineAction runs its body inside withUser()'s
 * app_user transaction, but billing tables are written on the owner connection and the
 * provider call can take seconds, which must not hold a user transaction open. The same
 * discipline is kept by hand, in the same order: session -> configured -> zod ->
 * rate limit -> work (src/lib/payments/checkout.ts) -> audit -> revalidate -> safe errors.
 */
export async function startCheckout(input: z.input<typeof checkoutSchema>): Promise<ActionResult<CheckoutResult>> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in.");
  if (!paymentsConfigured()) return fail("Online payments are not configured yet.");
  try {
    const { planId, interval, mobile } = checkoutSchema.parse(input);
    await enforceRateLimit(`checkout:${user.id}`, 5, 10 * 60);
    const provider = await getPaymentProvider();
    const started = await beginCheckout({
      user,
      planId,
      interval,
      mobile,
      provider,
      returnUrl: (orderId) => `${env.APP_URL}/app/settings/billing?checkout=returned&order=${encodeURIComponent(orderId)}`,
      ip: await requestIp().catch(() => null),
    });
    revalidatePath("/app/settings/billing");
    return ok({ redirectUrl: started.redirectUrl, upiIntent: started.upiIntent, orderId: started.orderId });
  } catch (err) {
    if (err instanceof PaymentsNotConfiguredError || err instanceof PaymentProviderError) return fail(err.message);
    return toActionError(err);
  }
}

const directUpiSchema = z
  .object({
    planId: z.enum(PAID_PLAN_IDS, "Choose a plan."),
    interval: z.enum(BILLING_INTERVALS, "Choose a billing period."),
    utr: z
      .string()
      .trim()
      .optional()
      .transform((v) => {
        const clean = (v ?? "").replace(/\s+/g, "").toUpperCase();
        return clean === "" ? null : clean;
      })
      .refine((v) => v === null || /^[A-Z0-9-]{6,40}$/.test(v), "Enter a valid UTR / reference number, or leave it blank."),
  })
  .refine((v) => isPurchasable(v.planId, v.interval), { message: "That plan is not available.", path: ["planId"] });

export async function submitDirectUpiPayment(
  input: z.input<typeof directUpiSchema>,
): Promise<ActionResult<{ orderId: string; utr: string | null }>> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in.");
  if (!features.directUpi) return fail("Direct UPI payment is not configured yet.");
  try {
    const { planId, interval, utr } = directUpiSchema.parse(input);
    await enforceRateLimit(`direct_upi:${user.id}`, 5, 10 * 60);
    const charge = chargeFor(planId, interval);

    if (utr) {
      const [dup] = await db
        .select({ id: payments.id })
        .from(payments)
        .where(
          and(
            eq(payments.provider, "direct_upi"),
            eq(payments.providerPaymentId, utr),
            inArray(payments.status, ["created", "paid"]),
          ),
        )
        .limit(1);
      if (dup) {
        throw new ActionError("This UTR / reference number has already been submitted.");
      }
    }

    const orderId = `VKL_UPI_${Date.now().toString(36).toUpperCase()}_${randomBytes(3).toString("hex").toUpperCase()}`;
    const [row] = await db
      .insert(payments)
      .values({
        userId: user.id,
        planId,
        interval,
        amountPaise: charge.totalPaise,
        currency: "INR",
        provider: "direct_upi",
        providerOrderId: orderId,
        providerPaymentId: utr,
        status: "created",
      })
      .returning({ id: payments.id });

    await appendAudit({
      action: "billing.direct_upi_submitted",
      actorId: user.id,
      actorRole: user.role,
      entityType: "payment",
      entityId: row.id,
      ip: await requestIp().catch(() => null),
      data: { orderId, planId, interval, amountPaise: charge.totalPaise, utr },
    });

    revalidatePath("/app/settings/billing");
    revalidatePath("/admin/payments");
    return ok({ orderId, utr });
  } catch (err) {
    return toActionError(err);
  }
}
