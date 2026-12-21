"use client";

import { useEffect, useState, useTransition } from "react";
import QRCode from "qrcode";
import { Check, Copy, ExternalLink, Loader2, QrCode, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { startCheckout, submitDirectUpiPayment } from "@/app/app/settings/billing/actions";
import { Button } from "@/components/ui/button";
import { Alert, Badge } from "@/components/ui/display";
import { Field, Input } from "@/components/ui/form";
import { Dialog, Tabs } from "@/components/ui/overlay";
import { buildDirectUpiIntent, type DirectUpiConfig } from "@/lib/payments/direct-upi";
import type { PlanId } from "@/lib/plans";
import { cn, formatINR } from "@/lib/utils";

export type PlanCard = {
  id: PlanId;
  kind: "main" | "addon";
  name: string;
  tagline: string;
  features: string[];
  highlight: boolean;
  /** Has a price; free plans show no checkout button. */
  paid: boolean;
  perSeat?: boolean;
  /** The billing periods this plan can be bought for, with the exact charge for each. */
  prices: Partial<Record<Interval, Price>>;
};

type Price = { basePaise: number; gstPaise: number; totalPaise: number };
type Interval = "month" | "half_year" | "year";

const INTERVALS: { value: Interval; tab: string; per: string; title: string }[] = [
  { value: "month", tab: "Monthly", per: " / month", title: "monthly" },
  { value: "half_year", tab: "6 months", per: " / 6 months", title: "6 months" },
  { value: "year", tab: "Yearly", per: " / year", title: "yearly" },
];
const intervalInfo = (i: Interval) => INTERVALS.find((x) => x.value === i)!;

export function BillingPlans({
  plans,
  currentPlanId,
  selectedPlanId,
  paymentsEnabled,
  directUpi = null,
  defaultMobile,
}: {
  plans: PlanCard[];
  currentPlanId: string;
  selectedPlanId: string | null;
  paymentsEnabled: boolean;
  directUpi?: DirectUpiConfig | null;
  defaultMobile: string;
}) {
  // Tabs for every period at least one plan is sold for.
  const offered = INTERVALS.filter((i) => plans.some((p) => p.prices[i.value]));
  const [interval, setBillingInterval] = useState<Interval>(offered[0]?.value ?? "month");
  const [checkoutPlan, setCheckoutPlan] = useState<PlanCard | null>(null);
  const [method, setMethod] = useState<"online" | "direct_upi">(paymentsEnabled ? "online" : "direct_upi");
  const [mobileError, setMobileError] = useState<string | null>(null);
  const [utrError, setUtrError] = useState<string | null>(null);
  const [directSubmitted, setDirectSubmitted] = useState<{ orderId: string; utr: string | null } | null>(null);
  const [directQrData, setDirectQrData] = useState<string | null>(null);
  const [upi, setUpi] = useState<{ intent: string; qr: string | null } | null>(null);
  const [pending, start] = useTransition();

  const canCheckout = paymentsEnabled || Boolean(directUpi);

  // ?plan=pro|chambers (e.g. from the pricing page): bring that plan into view.
  useEffect(() => {
    if (!selectedPlanId) return;
    document.getElementById(`plan-${selectedPlanId}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [selectedPlanId]);

  const upiIntent = upi?.intent ?? null;
  useEffect(() => {
    if (!upiIntent) return;
    let cancelled = false;
    QRCode.toDataURL(upiIntent, { margin: 1, width: 224 })
      .then((qr) => {
        if (!cancelled) setUpi({ intent: upiIntent, qr });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [upiIntent]);

  const activePrice = checkoutPlan?.paid ? checkoutPlan.prices[interval] ?? null : null;
  const directUpiIntent =
    directUpi?.upiId && checkoutPlan && activePrice
      ? buildDirectUpiIntent({
          upiId: directUpi.upiId,
          payeeName: directUpi.payeeName,
          amountPaise: activePrice.totalPaise,
          note: `Vaakil AI ${checkoutPlan.name}`,
        })
      : null;

  useEffect(() => {
    if (!directUpiIntent || directUpi?.qrUrl || method !== "direct_upi") return;
    let cancelled = false;
    QRCode.toDataURL(directUpiIntent, { margin: 1, width: 224 })
      .then((qr) => {
        if (!cancelled) setDirectQrData(qr);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [directUpiIntent, directUpi?.qrUrl, method]);

  function pay(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!checkoutPlan || !checkoutPlan.paid) return;
    const mobile = String(new FormData(e.currentTarget).get("mobile") ?? "");
    const planId = checkoutPlan.id;
    start(async () => {
      const res = await startCheckout({ planId, interval, mobile });
      if (!res.ok) {
        setMobileError(res.fieldErrors?.mobile ?? null);
        toast.error(res.error);
        return;
      }
      setMobileError(null);
      if (res.data.redirectUrl) {
        window.location.assign(res.data.redirectUrl);
        return;
      }
      if (res.data.upiIntent) setUpi({ intent: res.data.upiIntent, qr: null });
    });
  }

  function submitDirectUpi(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!checkoutPlan || !checkoutPlan.paid) return;
    const utr = String(new FormData(e.currentTarget).get("utr") ?? "");
    const planId = checkoutPlan.id;
    start(async () => {
      const res = await submitDirectUpiPayment({ planId, interval, utr });
      if (!res.ok) {
        setUtrError(res.fieldErrors?.utr ?? null);
        toast.error(res.error);
        return;
      }
      setUtrError(null);
      setDirectSubmitted(res.data);
      toast.success("Marked as paid! Your plan activates after quick verification.");
    });
  }

  async function copyUpiId(upiId: string) {
    try {
      await navigator.clipboard.writeText(upiId);
      toast.success("UPI ID copied.");
    } catch {
      toast.error("Could not copy UPI ID.");
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Tabs
          tabs={offered.map((i) => ({ value: i.value, label: i.tab }))}
          value={interval}
          onChange={(v) => setBillingInterval(v as Interval)}
        />
        <p className="text-sm text-muted">Prices plus 18% GST. The total is shown before you pay.</p>
      </div>

      <div className={cn("grid grid-cols-1 gap-4", plans.length === 1 ? "max-w-md" : "md:grid-cols-3")}>
        {plans.map((p) => {
          const price = p.prices[interval];
          const available = !p.paid || Boolean(price);
          const isCurrent = p.id === currentPlanId;
          const isSelected = p.id === selectedPlanId;
          return (
            <div
              key={p.id}
              id={`plan-${p.id}`}
              className={cn(
                "flex flex-col rounded-xl border bg-surface p-5",
                isSelected ? "border-primary ring-2 ring-primary/30" : p.highlight ? "border-primary/50" : "border-border",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold text-ink">{p.name}</h3>
                {isCurrent ? <Badge tone="success">{p.kind === "addon" ? "Active" : "Current plan"}</Badge> : p.highlight ? <Badge tone="accent">Recommended</Badge> : null}
              </div>
              <p className="mt-1 text-sm text-muted">{p.tagline}</p>
              {!p.paid ? (
                <>
                  <p className="mt-4">
                    <span className="font-serif text-3xl font-semibold text-ink">{formatINR(0)}</span>
                  </p>
                  <p className="text-xs text-muted">Free forever</p>
                </>
              ) : price ? (
                <>
                  <p className="mt-4">
                    <span className="font-serif text-3xl font-semibold text-ink">{formatINR(price.basePaise)}</span>
                    <span className="text-sm text-muted">
                      {intervalInfo(interval).per}
                      {p.perSeat ? " per seat" : ""}
                    </span>
                  </p>
                  <p className="text-xs text-muted">{formatINR(price.totalPaise)} incl. GST</p>
                </>
              ) : (
                <p className="mt-4 text-sm text-muted">
                  Not sold {intervalInfo(interval).title}. Available:{" "}
                  {INTERVALS.filter((i) => p.prices[i.value]).map((i) => i.title).join(", ")}.
                </p>
              )}
              <ul className="mt-4 flex-1 space-y-2">
                {p.features.map((f) => (
                  <li key={f} className="flex gap-2 text-sm text-ink-2">
                    <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden /> {f}
                  </li>
                ))}
              </ul>
              {!p.paid ? null : (
                <Button
                  className="mt-5"
                  variant={p.highlight || isSelected ? "primary" : "outline"}
                  disabled={!canCheckout || !available}
                  onClick={() => {
                    setUpi(null);
                    setMobileError(null);
                    setUtrError(null);
                    setDirectSubmitted(null);
                    setDirectQrData(null);
                    setMethod(paymentsEnabled ? "online" : "direct_upi");
                    setCheckoutPlan(p);
                  }}
                >
                  {isCurrent ? "Renew" : `Choose ${p.name}`}
                </Button>
              )}
            </div>
          );
        })}
      </div>

      <Dialog
        open={checkoutPlan !== null}
        onClose={() => {
          setCheckoutPlan(null);
          setUpi(null);
          setDirectSubmitted(null);
          setUtrError(null);
        }}
        title={checkoutPlan ? `${checkoutPlan.name}, ${intervalInfo(interval).title}` : ""}
        description={
          method === "direct_upi"
            ? "Scan the QR code or pay to the UPI ID, then click I have paid."
            : "Pay by UPI through our payment partner."
        }
      >
        {checkoutPlan && checkoutPlan.paid && checkoutPlan.prices[interval] ? (
          <div className="grid gap-4">
            {paymentsEnabled && directUpi && !upi && !directSubmitted ? (
              <Tabs
                tabs={[
                  { value: "online", label: "Pay online" },
                  { value: "direct_upi", label: "Direct UPI / QR" },
                ]}
                value={method}
                onChange={(v) => setMethod(v as "online" | "direct_upi")}
              />
            ) : null}

            {method === "direct_upi" && directUpi ? (
              directSubmitted ? (
                <div className="grid gap-4 text-center">
                  <Alert tone="success" title="Payment recorded — awaiting confirmation">
                    Order <strong>{directSubmitted.orderId}</strong>
                    {directSubmitted.utr ? (
                      <>
                        {" "}
                        (Ref <strong>{directSubmitted.utr}</strong>)
                      </>
                    ) : null}{" "}
                    has been received. Your plan activates as soon as we confirm the payment.
                  </Alert>
                  <div className="flex justify-end">
                    <Button type="button" onClick={() => setCheckoutPlan(null)}>
                      Done
                    </Button>
                  </div>
                </div>
              ) : (
                <form onSubmit={submitDirectUpi} className="grid gap-4">
                  <dl className="grid gap-1.5 rounded-lg bg-surface-2 p-3.5 text-sm">
                    <div className="flex justify-between">
                      <dt className="text-ink-2">Plan price</dt>
                      <dd className="text-ink">{formatINR(checkoutPlan.prices[interval]!.basePaise)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-ink-2">GST (18%)</dt>
                      <dd className="text-ink">{formatINR(checkoutPlan.prices[interval]!.gstPaise)}</dd>
                    </div>
                    <div className="mt-1 flex justify-between border-t border-border pt-2 font-semibold">
                      <dt className="text-ink">Total to pay</dt>
                      <dd className="text-ink">{formatINR(checkoutPlan.prices[interval]!.totalPaise)}</dd>
                    </div>
                  </dl>

                  <div className="flex flex-col items-center gap-3">
                    {directUpi.qrUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={directUpi.qrUrl}
                        alt="UPI payment QR code"
                        width={224}
                        height={224}
                        className="rounded-lg border border-border bg-white p-2 object-contain"
                      />
                    ) : directQrData ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={directQrData}
                        alt="UPI payment QR code"
                        width={224}
                        height={224}
                        className="rounded-lg border border-border bg-white p-2"
                      />
                    ) : (
                      <div className="flex size-56 items-center justify-center rounded-lg border border-border">
                        <Loader2 className="size-5 animate-spin text-muted" aria-label="Creating QR code" />
                      </div>
                    )}

                    {directUpi.upiId ? (
                      <div className="flex flex-wrap items-center justify-center gap-2 rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-sm">
                        <QrCode className="size-4 text-primary" aria-hidden />
                        <span className="font-mono text-ink">{directUpi.upiId}</span>
                        <Button type="button" variant="ghost" size="sm" className="h-7 px-2" onClick={() => copyUpiId(directUpi.upiId!)}>
                          <Copy className="size-3.5" />
                          Copy
                        </Button>
                      </div>
                    ) : null}

                    {directUpiIntent ? (
                      <Button asChild variant="outline" className="sm:hidden">
                        <a href={directUpiIntent}>
                          <Smartphone /> Open UPI app
                        </a>
                      </Button>
                    ) : null}
                  </div>

                  <Field
                    label="UTR / Reference number (optional)"
                    htmlFor="utr"
                    hint="Optional — helps us confirm your payment faster."
                    error={utrError}
                  >
                    <Input id="utr" name="utr" inputMode="text" autoComplete="off" placeholder="Optional" />
                  </Field>

                  <div className="flex justify-end gap-2">
                    <Button type="button" variant="ghost" onClick={() => setCheckoutPlan(null)}>
                      Cancel
                    </Button>
                    <Button type="submit" disabled={pending}>
                      {pending ? <Loader2 className="animate-spin" /> : <Check />}
                      I have paid
                    </Button>
                  </div>
                </form>
              )
            ) : upi ? (
              <div className="grid gap-4 text-center">
                <p className="text-sm text-ink-2">Scan with any UPI app, or open your UPI app on this phone.</p>
                <div className="flex justify-center">
                  {upi.qr ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={upi.qr} alt="UPI payment QR code" width={224} height={224} className="rounded-lg border border-border bg-white p-2" />
                  ) : (
                    <div className="flex size-56 items-center justify-center rounded-lg border border-border">
                      <Loader2 className="size-5 animate-spin text-muted" aria-label="Creating QR code" />
                    </div>
                  )}
                </div>
                <Button asChild variant="outline" className="sm:hidden">
                  <a href={upi.intent}>
                    <Smartphone /> Open UPI app
                  </a>
                </Button>
                <Alert tone="info">
                  Your plan changes as soon as the payment partner confirms the payment, usually within a minute. Refresh this
                  page after paying.
                </Alert>
              </div>
            ) : (
              <form onSubmit={pay} className="grid gap-4">
                <dl className="grid gap-1.5 rounded-lg bg-surface-2 p-4 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-ink-2">Plan price</dt>
                    <dd className="text-ink">{formatINR(checkoutPlan.prices[interval]!.basePaise)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-ink-2">GST (18%)</dt>
                    <dd className="text-ink">{formatINR(checkoutPlan.prices[interval]!.gstPaise)}</dd>
                  </div>
                  <div className="mt-1 flex justify-between border-t border-border pt-2 font-semibold">
                    <dt className="text-ink">Total</dt>
                    <dd className="text-ink">{formatINR(checkoutPlan.prices[interval]!.totalPaise)}</dd>
                  </div>
                </dl>
                <Field label="Mobile number for the UPI request" htmlFor="mobile" error={mobileError}>
                  <Input id="mobile" name="mobile" type="tel" inputMode="tel" autoComplete="tel" defaultValue={defaultMobile} placeholder="98xxxxxxxx" required />
                </Field>
                <p className="text-xs text-muted">
                  You will be taken to our payment partner. We never see your UPI PIN or bank details. Plans renew only when
                  you pay again; there is no auto-debit.
                </p>
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="ghost" onClick={() => setCheckoutPlan(null)}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={pending}>
                    {pending ? <Loader2 className="animate-spin" /> : <ExternalLink />}
                    Pay {formatINR(checkoutPlan.prices[interval]!.totalPaise)}
                  </Button>
                </div>
              </form>
            )}
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
