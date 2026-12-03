import { describe, expect, it } from "vitest";
import {
  calculateGstBreakdown,
  formatInvoiceDate,
  invoiceStatus,
  normalizeInvoiceItem,
  rupeesToPaise,
} from "@/lib/money";

describe("invoice status & GST helpers", () => {
  it("is paid when the full amount is received", () =>
    expect(invoiceStatus(10000, 10000)).toBe("paid"));
  it("is partial when part is received", () => expect(invoiceStatus(10000, 2500)).toBe("partial"));
  it("is pending when nothing is received", () => expect(invoiceStatus(10000, 0)).toBe("pending"));
  it("converts rupees to paise", () => expect(rupeesToPaise(499.5)).toBe(49950));

  it("normalizes legacy items and multi-quantity items", () => {
    expect(normalizeInvoiceItem({ description: "Strategy", amount: 50000 })).toEqual({
      description: "Strategy",
      quantity: 1,
      unit_price: 50000,
      amount: 50000,
    });
    expect(
      normalizeInvoiceItem({ description: "Banner", quantity: 2, unit_price: 4500, amount: 9000 }),
    ).toEqual({
      description: "Banner",
      quantity: 2,
      unit_price: 4500,
      amount: 9000,
    });
  });

  it("computes GST breakdown accurately", () => {
    expect(calculateGstBreakdown(100_000, 18)).toEqual({
      subtotalPaise: 100_000,
      gstPercent: 18,
      gstPaise: 18_000,
      totalPaise: 118_000,
    });
    expect(calculateGstBreakdown(100_000, 0)).toEqual({
      subtotalPaise: 100_000,
      gstPercent: 0,
      gstPaise: 0,
      totalPaise: 100_000,
    });
  });

  it("formats invoice dates in readable template style", () => {
    expect(formatInvoiceDate("2026-12-03")).toBe("03 December, 2026");
  });
});
