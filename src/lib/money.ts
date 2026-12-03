export type InvoiceItem = {
  description: string;
  amount: number; // line total in paise
  quantity?: number | undefined;
  unit_price?: number | undefined; // per-unit price in paise
};

export type NormalizedInvoiceItem = {
  description: string;
  quantity: number;
  unit_price: number;
  amount: number;
};

export function normalizeInvoiceItem(item: InvoiceItem): NormalizedInvoiceItem {
  const quantity =
    typeof item.quantity === "number" && Number.isFinite(item.quantity) && item.quantity > 0
      ? Math.round(item.quantity)
      : 1;
  const amount = Math.max(0, Math.round(item.amount || 0));
  const unit_price =
    typeof item.unit_price === "number" && Number.isFinite(item.unit_price) && item.unit_price >= 0
      ? Math.round(item.unit_price)
      : Math.round(amount / quantity);
  const computedAmount =
    typeof item.unit_price === "number" && typeof item.quantity === "number"
      ? quantity * unit_price
      : amount;
  return {
    description: item.description,
    quantity,
    unit_price,
    amount: computedAmount,
  };
}

export function calculateGstBreakdown(subtotalPaise: number, gstPercent: number) {
  const safeSubtotal = Math.max(0, Math.round(subtotalPaise || 0));
  const safePercent = Math.max(0, Math.min(100, Number(gstPercent) || 0));
  const gstPaise = Math.round((safeSubtotal * safePercent) / 100);
  return {
    subtotalPaise: safeSubtotal,
    gstPercent: safePercent,
    gstPaise,
    totalPaise: safeSubtotal + gstPaise,
  };
}

export function formatINR(paise: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(paise / 100);
}

export function rupeesToPaise(rupees: number) {
  return Math.round(rupees * 100);
}

export function invoiceStatus(
  totalPaise: number,
  paidPaise: number,
): "paid" | "partial" | "pending" {
  if (totalPaise > 0 && paidPaise >= totalPaise) return "paid";
  if (paidPaise > 0) return "partial";
  return "pending";
}

export function formatInvoiceDate(isoDate: string): string {
  const parsed = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  const day = String(parsed.getUTCDate()).padStart(2, "0");
  const month = parsed.toLocaleString("en-US", { month: "long", timeZone: "UTC" });
  const year = parsed.getUTCFullYear();
  return `${day} ${month}, ${year}`;
}
