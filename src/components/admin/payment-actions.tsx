"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { resolvePendingPayment } from "@/app/admin/payments/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";

export function PaymentActions({ paymentId, orderId }: { paymentId: string; orderId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [providerPaymentId, setProviderPaymentId] = useState("");
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();

  function submit(outcome: "paid" | "failed") {
    start(async () => {
      const res = await resolvePendingPayment({
        paymentId,
        outcome,
        providerPaymentId: providerPaymentId.trim() || undefined,
        reason: reason.trim() || undefined,
      });
      if (res.ok) {
        toast.success(outcome === "paid" ? `Payment ${orderId} confirmed.` : `Payment ${orderId} marked failed.`);
        setOpen(false);
        setProviderPaymentId("");
        setReason("");
        router.refresh();
      } else {
        toast.error(res.error);
      }
    });
  }

  if (!open) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        Resolve
      </Button>
    );
  }

  return (
    <div className="flex min-w-52 flex-col gap-2 rounded-md border border-border bg-surface-2/60 p-2.5">
      <Input
        aria-label="Provider reference or UTR (optional)"
        placeholder="Provider ref / UTR (optional)"
        value={providerPaymentId}
        onChange={(e) => setProviderPaymentId(e.target.value)}
        maxLength={120}
        className="h-8 text-xs"
      />
      <Input
        aria-label="Reason or note (optional)"
        placeholder="Reason / note (optional)"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        maxLength={500}
        className="h-8 text-xs"
      />
      <div className="flex flex-wrap items-center gap-1.5">
        <Button type="button" size="sm" disabled={pending} onClick={() => submit("paid")} className="h-8 px-2.5 text-xs">
          {pending ? <Loader2 className="animate-spin" /> : <Check />}
          Confirm
        </Button>
        <Button type="button" variant="danger" size="sm" disabled={pending} onClick={() => submit("failed")} className="h-8 px-2.5 text-xs">
          <X />
          Fail
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => setOpen(false)} className="h-8 px-2 text-xs">
          Cancel
        </Button>
      </div>
    </div>
  );
}
