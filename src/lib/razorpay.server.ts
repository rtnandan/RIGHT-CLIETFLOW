import { createHmac, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import Razorpay from "razorpay";

let cachedEnvMtime = -1;
let cachedEnvKeys: { keyId?: string; keySecret?: string } = {};

function readDotEnvRazorpayKeys(): { keyId?: string; keySecret?: string } {
  if (process.env["VITEST"] || !existsSync(".env")) {
    return {};
  }
  try {
    const mtime = statSync(".env").mtimeMs;
    if (mtime === cachedEnvMtime) {
      return cachedEnvKeys;
    }
    const content = readFileSync(".env", "utf8");
    const parsed: { keyId?: string; keySecret?: string } = {};
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eqIdx = line.indexOf("=");
      if (eqIdx === -1) continue;
      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1).trim();
      }
      if (key === "RAZORPAY_KEY_ID" && val) parsed.keyId = val;
      if (key === "RAZORPAY_KEY_SECRET" && val) parsed.keySecret = val;
    }
    cachedEnvMtime = mtime;
    cachedEnvKeys = parsed;
    return parsed;
  } catch {
    return {};
  }
}

function getRazorpayCredentials(): { keyId: string | null; keySecret: string | null } {
  const fromDotEnv = readDotEnvRazorpayKeys();
  const keyId = fromDotEnv.keyId || process.env["RAZORPAY_KEY_ID"] || null;
  const keySecret = fromDotEnv.keySecret || process.env["RAZORPAY_KEY_SECRET"] || null;
  return { keyId, keySecret };
}

export class RazorpayApiError extends Error {
  readonly status: 400 | 401 | 500;

  constructor(message: string, status: 400 | 401 | 500) {
    super(message);
    this.name = "RazorpayApiError";
    this.status = status;
  }
}

export function isRazorpayConfigured(): boolean {
  const { keyId, keySecret } = getRazorpayCredentials();
  return Boolean(keyId && keySecret);
}

export function getRazorpayPublicKeyId(): string | null {
  return getRazorpayCredentials().keyId;
}

export async function createRazorpayOrder(params: {
  amountPaise: number;
  currency?: string;
  receipt: string;
  notes?: Record<string, string>;
}): Promise<{ id: string; amount: number; currency: string; keyId: string }> {
  const { keyId, keySecret } = getRazorpayCredentials();
  if (!keyId || !keySecret) {
    throw new RazorpayApiError("Razorpay API credentials are not configured.", 401);
  }

  if (!Number.isInteger(params.amountPaise) || params.amountPaise < 100) {
    throw new RazorpayApiError("Order amount must be at least 100 paise (₹1).", 400);
  }

  const client = new Razorpay({
    key_id: keyId,
    key_secret: keySecret,
  });

  try {
    const order = await client.orders.create({
      amount: params.amountPaise,
      currency: (params.currency || "INR").toUpperCase(),
      receipt: params.receipt.slice(0, 40),
      notes: params.notes ?? {},
    });

    return {
      id: order.id,
      amount: Number(order.amount),
      currency: order.currency,
      keyId,
    };
  } catch (err: unknown) {
    const statusCode =
      err != null && typeof err === "object" && "statusCode" in err
        ? Number((err as { statusCode?: unknown }).statusCode)
        : 500;
    const description =
      err != null &&
      typeof err === "object" &&
      "error" in err &&
      (err as { error?: { description?: unknown } }).error?.description
        ? String((err as { error: { description: unknown } }).error.description)
        : "Could not initialize Razorpay order.";

    console.error("[Razorpay] Failed to create order:", statusCode, description);
    if (statusCode === 401) {
      throw new RazorpayApiError(
        "Razorpay rejected the configured API keys (401 Authentication failed). Please update RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET with an active key pair from your Razorpay Dashboard, or use Manual payment below.",
        401,
      );
    }
    if (statusCode === 400) {
      throw new RazorpayApiError(description, 400);
    }
    throw new RazorpayApiError("Could not initialize Razorpay order.", 500);
  }
}

export function verifyRazorpaySignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
}): boolean {
  const { keySecret } = getRazorpayCredentials();
  if (!keySecret || !params.orderId || !params.paymentId || !params.signature) {
    return false;
  }

  const expectedHex = createHmac("sha256", keySecret)
    .update(`${params.orderId}|${params.paymentId}`)
    .digest("hex");
  const expectedBuf = Buffer.from(expectedHex, "utf8");
  const actualBuf = Buffer.from(params.signature, "utf8");
  if (expectedBuf.length !== actualBuf.length) return false;
  return timingSafeEqual(expectedBuf, actualBuf);
}
