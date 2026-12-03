import { z } from "zod";
import { db, getInvoiceMeta, saveInvoiceMeta } from "./data.server";
import { RazorpayApiError, createRazorpayOrder, verifyRazorpaySignature } from "./razorpay.server";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

const createOrderSchema = z.object({
  invoice_id: z.string().uuid().optional(),
  amount: z.number().finite().optional(),
  currency: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{3}$/, "Currency must be a 3-letter ISO code")
    .optional(),
  receipt: z.string().trim().min(1).max(40).optional(),
  notes: z.record(z.string(), z.string()).optional(),
});

const verifyPaymentSchema = z.object({
  razorpay_order_id: z.string().trim().min(1).max(100),
  razorpay_payment_id: z.string().trim().min(1).max(100),
  razorpay_signature: z.string().trim().min(1).max(200),
  invoice_id: z.string().uuid().optional(),
});

export async function handleCreateOrderRequest(request: Request): Promise<Response> {
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON request body." }, 400);
  }

  const parsed = createOrderSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonResponse(
      { error: parsed.error.issues[0]?.message || "Invalid order payload." },
      400,
    );
  }

  const data = parsed.data;

  try {
    if (data.invoice_id) {
      const { data: inv } = await db
        .from("invoices")
        .select("*")
        .eq("id", data.invoice_id)
        .maybeSingle();
      if (!inv) {
        return jsonResponse({ error: "Invoice not found." }, 404);
      }

      const duePaise = Math.max(inv.total_paise - inv.paid_paise, 0);
      if (duePaise < 100) {
        return jsonResponse({ error: "Payable amount must be at least 100 paise (₹1)." }, 400);
      }

      const [{ data: client }, { data: settings }] = await Promise.all([
        db.from("clients").select("name, email, phone").eq("id", inv.client_id).maybeSingle(),
        db.from("settings").select("business_name").eq("id", 1).single(),
      ]);

      const order = await createRazorpayOrder({
        amountPaise: duePaise,
        currency: data.currency || "INR",
        receipt: inv.number,
        notes: {
          ...(data.notes ?? {}),
          invoice_id: inv.id,
          invoice_number: inv.number,
        },
      });

      await db.from("invoices").update({ rzp_order_id: order.id }).eq("id", inv.id);

      return jsonResponse({
        order_id: order.id,
        amount: order.amount,
        currency: order.currency,
        key_id: order.keyId,
        business_name: settings?.business_name || "RIGHTMETHOD",
        invoice_number: inv.number,
        prefill: {
          name: client?.name ?? "",
          email: client?.email ?? "",
          contact: client?.phone ?? "",
        },
      });
    }

    if (typeof data.amount !== "number" || !Number.isInteger(data.amount) || data.amount < 100) {
      return jsonResponse({ error: "Amount must be an integer of at least 100 paise." }, 400);
    }

    const order = await createRazorpayOrder({
      amountPaise: data.amount,
      currency: data.currency || "INR",
      receipt: data.receipt || `rcpt_${Date.now()}`,
      ...(data.notes ? { notes: data.notes } : {}),
    });

    return jsonResponse({
      order_id: order.id,
      amount: order.amount,
      currency: order.currency,
      key_id: order.keyId,
    });
  } catch (err: unknown) {
    if (err instanceof RazorpayApiError) {
      return jsonResponse({ error: err.message }, err.status);
    }
    console.error("[Razorpay] Unexpected create-order error:", err);
    return jsonResponse({ error: "Could not create Razorpay order." }, 500);
  }
}

export async function handleVerifyPaymentRequest(request: Request): Promise<Response> {
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonResponse({ verified: false, error: "Invalid JSON request body." }, 400);
  }

  const parsed = verifyPaymentSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonResponse(
      {
        verified: false,
        error:
          "Missing required fields: razorpay_order_id, razorpay_payment_id, razorpay_signature.",
      },
      400,
    );
  }

  const data = parsed.data;
  const isValid = verifyRazorpaySignature({
    orderId: data.razorpay_order_id,
    paymentId: data.razorpay_payment_id,
    signature: data.razorpay_signature,
  });

  if (!isValid) {
    return jsonResponse({ verified: false, error: "Invalid payment signature." }, 400);
  }

  if (data.invoice_id) {
    const { data: inv } = await db
      .from("invoices")
      .select("*")
      .eq("id", data.invoice_id)
      .maybeSingle();
    if (!inv) {
      return jsonResponse({ verified: false, error: "Invoice not found." }, 404);
    }
    if (!inv.rzp_order_id || inv.rzp_order_id !== data.razorpay_order_id) {
      return jsonResponse({ verified: false, error: "Order mismatch." }, 400);
    }

    const noteLine = `[Razorpay paid · Payment ID: ${data.razorpay_payment_id}]`;
    const nextNotes = inv.notes ? `${inv.notes}\n${noteLine}` : noteLine;
    const { error } = await db
      .from("invoices")
      .update({
        paid_paise: inv.total_paise,
        status: "paid",
        notes: nextNotes,
      })
      .eq("id", inv.id);

    if (error) {
      return jsonResponse({ verified: false, error: "Could not update invoice status." }, 500);
    }

    const existingMeta = getInvoiceMeta(inv.id);
    if (existingMeta) {
      saveInvoiceMeta({ ...existingMeta, payment_method: "Razorpay" });
    }

    return jsonResponse({
      ok: true,
      verified: true,
      order_id: data.razorpay_order_id,
      payment_id: data.razorpay_payment_id,
      paid_paise: inv.total_paise,
      invoice_number: inv.number,
    });
  }

  return jsonResponse({
    ok: true,
    verified: true,
    order_id: data.razorpay_order_id,
    payment_id: data.razorpay_payment_id,
  });
}
