/** Builds a standard NPCI UPI intent URL with exact INR amount. */
export function buildDirectUpiIntent(input: {
  upiId: string;
  payeeName: string;
  amountPaise: number;
  note?: string;
}): string {
  const params = new URLSearchParams({
    pa: input.upiId.trim(),
    pn: input.payeeName.trim() || "Vaakil AI",
    am: (input.amountPaise / 100).toFixed(2),
    cu: "INR",
  });
  if (input.note) params.set("tn", input.note.slice(0, 60));
  return `upi://pay?${params.toString()}`;
}

export type DirectUpiConfig = {
  upiId: string | null;
  payeeName: string;
  qrUrl: string | null;
};
