type RazorpaySuccessResponse = {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
};

type RazorpayFailedResponse = {
  error?: {
    code?: string;
    description?: string;
    reason?: string;
  };
};

type RazorpayCheckoutOptions = {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description?: string;
  order_id: string;
  prefill?: {
    name?: string;
    email?: string;
    contact?: string;
  };
  theme?: {
    color?: string;
  };
  handler: (response: RazorpaySuccessResponse) => void | Promise<void>;
  modal?: {
    ondismiss?: () => void;
  };
};

type RazorpayInstance = {
  open: () => void;
  on: (event: "payment.failed", callback: (response: RazorpayFailedResponse) => void) => void;
};

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayCheckoutOptions) => RazorpayInstance;
  }
}

const CHECKOUT_SCRIPT_SRC = "https://checkout.razorpay.com/v1/checkout.js";
let scriptPromise: Promise<void> | null = null;

function injectFreshScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    const stale = document.querySelector<HTMLScriptElement>(`script[src="${CHECKOUT_SCRIPT_SRC}"]`);
    if (stale) {
      stale.remove();
    }

    const script = document.createElement("script");
    script.src = CHECKOUT_SCRIPT_SRC;
    script.async = true;

    const timer = window.setTimeout(() => {
      scriptPromise = null;
      reject(new Error("Razorpay Checkout script timed out. Check your connection or ad blocker."));
    }, 10_000);

    script.onload = () => {
      window.clearTimeout(timer);
      if (window.Razorpay) {
        resolve();
      } else {
        scriptPromise = null;
        reject(new Error("Razorpay Checkout failed to initialize."));
      }
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      scriptPromise = null;
      reject(new Error("Could not load Razorpay Checkout. Check if a blocker is active."));
    };
    document.body.appendChild(script);
  });
}

export function loadRazorpayScript(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Razorpay Checkout only runs in the browser."));
  }
  if (window.Razorpay) return Promise.resolve();
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${CHECKOUT_SCRIPT_SRC}"]`,
    );
    if (existing) {
      let checks = 0;
      const poll = window.setInterval(() => {
        if (window.Razorpay) {
          window.clearInterval(poll);
          resolve();
          return;
        }
        checks += 1;
        if (checks >= 12) {
          window.clearInterval(poll);
          injectFreshScript().then(resolve, reject);
        }
      }, 150);
      return;
    }

    injectFreshScript().then(resolve, reject);
  });

  return scriptPromise;
}

type CreateOrderApiResponse = {
  order_id: string;
  amount: number;
  currency: string;
  key_id?: string;
  business_name?: string;
  invoice_number?: string;
  prefill?: {
    name?: string;
    email?: string;
    contact?: string;
  };
  error?: string;
};

type VerifyPaymentApiResponse = {
  ok?: boolean;
  verified?: boolean;
  order_id?: string;
  payment_id?: string;
  paid_paise?: number;
  invoice_number?: string;
  error?: string;
};

export async function startRazorpayInvoiceCheckout(params: {
  invoiceId: string;
  description?: string;
  onSuccess: (result: {
    orderId: string;
    paymentId: string;
    paidPaise: number;
    invoiceNumber: string;
  }) => void | Promise<void>;
  onError: (message: string) => void;
  onDismiss?: () => void;
}): Promise<void> {
  const orderRes = await fetch("/api/create-order", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ invoice_id: params.invoiceId }),
  });

  const orderData = (await orderRes.json().catch(() => ({}))) as CreateOrderApiResponse;
  if (!orderRes.ok || !orderData.order_id) {
    throw new Error(orderData.error || "Could not initialize Razorpay order.");
  }

  const publicKey =
    orderData.key_id || (import.meta.env["VITE_RAZORPAY_KEY_ID"] as string | undefined) || "";
  if (!publicKey) {
    throw new Error("Razorpay public key is not configured.");
  }

  await loadRazorpayScript();
  if (!window.Razorpay) {
    throw new Error("Razorpay Checkout unavailable.");
  }

  const cleanPrefill: { name?: string; email?: string; contact?: string } = {};
  if (orderData.prefill?.name?.trim()) cleanPrefill.name = orderData.prefill.name.trim();
  if (orderData.prefill?.email?.trim()) cleanPrefill.email = orderData.prefill.email.trim();
  if (orderData.prefill?.contact?.trim()) cleanPrefill.contact = orderData.prefill.contact.trim();

  let handledOutcome = false;

  const rzp = new window.Razorpay({
    key: publicKey,
    amount: orderData.amount,
    currency: orderData.currency,
    name: orderData.business_name || "RIGHTMETHOD",
    description:
      params.description ||
      (orderData.invoice_number ? `Invoice ${orderData.invoice_number}` : "Onboarding Payment"),
    order_id: orderData.order_id,
    ...(Object.keys(cleanPrefill).length > 0 ? { prefill: cleanPrefill } : {}),
    theme: { color: "#111827" },
    handler: async (resp) => {
      handledOutcome = true;
      try {
        const verifyRes = await fetch("/api/verify-payment", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            invoice_id: params.invoiceId,
            razorpay_order_id: resp.razorpay_order_id,
            razorpay_payment_id: resp.razorpay_payment_id,
            razorpay_signature: resp.razorpay_signature,
          }),
        });
        const verifyData = (await verifyRes.json().catch(() => ({}))) as VerifyPaymentApiResponse;
        if (!verifyRes.ok || !verifyData.verified) {
          params.onError(
            verifyData.error || "Payment verification failed. Contact the agency if charged.",
          );
          return;
        }
        await params.onSuccess({
          orderId: resp.razorpay_order_id,
          paymentId: resp.razorpay_payment_id,
          paidPaise: verifyData.paid_paise ?? orderData.amount,
          invoiceNumber: verifyData.invoice_number ?? orderData.invoice_number ?? "",
        });
      } catch {
        params.onError("Could not verify payment with the server.");
      }
    },
    modal: {
      ondismiss: () => {
        if (!handledOutcome) {
          params.onDismiss?.();
        }
      },
    },
  });

  rzp.on("payment.failed", (failure) => {
    handledOutcome = true;
    const reason =
      failure.error?.description ||
      failure.error?.reason ||
      "Payment failed. Please retry or use manual transfer.";
    params.onError(reason);
  });

  rzp.open();
}
