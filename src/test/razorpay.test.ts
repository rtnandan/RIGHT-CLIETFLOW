import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { handleCreateOrderRequest, handleVerifyPaymentRequest } from "@/lib/razorpay-api.server";

describe("Razorpay API handlers", () => {
  it("rejects create-order when amount is below 100 paise", async () => {
    const req = new Request("http://localhost/api/create-order", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ amount: 50, currency: "INR", receipt: "rcpt_min" }),
    });
    const res = await handleCreateOrderRequest(req);
    expect(res.status).toBe(400);
  });

  it("rejects verify-payment when required fields are missing", async () => {
    const req = new Request("http://localhost/api/verify-payment", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ razorpay_order_id: "order_123" }),
    });
    const res = await handleVerifyPaymentRequest(req);
    expect(res.status).toBe(400);
  });

  it("rejects verify-payment on invalid HMAC signature", async () => {
    process.env["RAZORPAY_KEY_SECRET"] = "test_secret_key_for_unit_test";
    const req = new Request("http://localhost/api/verify-payment", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        razorpay_order_id: "order_test_1",
        razorpay_payment_id: "pay_test_1",
        razorpay_signature: "0".repeat(64),
      }),
    });
    const res = await handleVerifyPaymentRequest(req);
    expect(res.status).toBe(400);
    const body = (await res.json()) as { verified: boolean };
    expect(body.verified).toBe(false);
  });

  it("accepts verify-payment on matching HMAC-SHA256 signature", async () => {
    const secret = process.env["RAZORPAY_KEY_SECRET"] || "test_secret_key_for_unit_test";
    process.env["RAZORPAY_KEY_SECRET"] = secret;
    const orderId = "order_test_valid";
    const paymentId = "pay_test_valid";
    const sig = createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest("hex");

    const req = new Request("http://localhost/api/verify-payment", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        razorpay_order_id: orderId,
        razorpay_payment_id: paymentId,
        razorpay_signature: sig,
      }),
    });
    const res = await handleVerifyPaymentRequest(req);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { verified: boolean; ok: boolean };
    expect(body.verified).toBe(true);
    expect(body.ok).toBe(true);
  });
});
