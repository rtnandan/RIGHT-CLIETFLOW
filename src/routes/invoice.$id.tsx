import {
  createFileRoute,
  notFound,
  useRouter,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { queryOptions, useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { InvoiceDocument } from "@/components/invoice-document";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getPublicInvoice, submitManualPaymentReference } from "@/lib/app.functions";
import { formatINR, invoiceStatus } from "@/lib/money";
import { startRazorpayInvoiceCheckout } from "@/lib/razorpay-client";

const invQuery = (id: string) =>
  queryOptions({
    queryKey: ["invoice", id],
    queryFn: async () => {
      const r = await getPublicInvoice({ data: { id } });
      if (!r) throw notFound();
      return r;
    },
  });

export const Route = createFileRoute("/invoice/$id")({
  loader: ({ context, params }) => {
    if (!/^[0-9a-f-]{36}$/i.test(params.id)) throw notFound();
    return context.queryClient.ensureQueryData(invQuery(params.id));
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: loaderData ? `Invoice ${loaderData.invoice.number}` : "Invoice" },
      { name: "description", content: "Your invoice and payment details." },
      {
        property: "og:title",
        content: loaderData ? `Invoice ${loaderData.invoice.number}` : "Invoice",
      },
      { property: "og:description", content: "Your invoice and payment details." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  errorComponent: InvError,
  notFoundComponent: () => <p className="p-12 text-center">Invoice not found.</p>,
  component: InvoicePage,
});

function InvError({ reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <div className="p-12 text-center">
      <p>Couldn't load this invoice.</p>
      <Button
        className="mt-4"
        onClick={() => {
          router.invalidate();
          reset();
        }}
      >
        Try again
      </Button>
    </div>
  );
}

function InvoicePage() {
  const { id } = Route.useParams();
  const { data } = useSuspenseQuery(invQuery(id));
  const qc = useQueryClient();
  const submitManualRef = useServerFn(submitManualPaymentReference);

  const [payingOnline, setPayingOnline] = useState(false);
  const [razorpayError, setRazorpayError] = useState<string | null>(null);
  const [inIframe, setInIframe] = useState(false);
  useEffect(() => {
    setInIframe(window.self !== window.top);
  }, []);
  const [manualRef, setManualRef] = useState("");
  const [manualMethod, setManualMethod] = useState<"UPI / QR" | "Bank Transfer" | "Cash / Other">(
    "UPI / QR",
  );
  const [manualSubmitted, setManualSubmitted] = useState(false);

  const { invoice: inv, client, settings: s, razorpayConfigured, agencyConfig, invoiceMeta } = data;
  const status = invoiceStatus(inv.total_paise, inv.paid_paise);
  const due = inv.total_paise - inv.paid_paise;

  const manualM = useMutation({
    mutationFn: submitManualRef,
    onSuccess: () => {
      setManualSubmitted(true);
      setManualRef("");
      toast.success("Payment reference submitted");
      qc.invalidateQueries({ queryKey: ["invoice", id] });
    },
    onError: () => toast.error("Could not submit payment reference"),
  });

  async function handleRazorpayPay() {
    setRazorpayError(null);
    setPayingOnline(true);
    try {
      await startRazorpayInvoiceCheckout({
        invoiceId: inv.id,
        description: `Invoice ${inv.number}`,
        onSuccess: async () => {
          setPayingOnline(false);
          setRazorpayError(null);
          toast.success("Payment received!");
          await qc.invalidateQueries({ queryKey: ["invoice", id] });
        },
        onError: (message) => {
          setPayingOnline(false);
          setRazorpayError(message);
          toast.error(message);
        },
        onDismiss: () => {
          setPayingOnline(false);
          setRazorpayError("Payment checkout was closed before completion.");
          toast.info("Payment cancelled.");
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not start Razorpay checkout";
      setPayingOnline(false);
      setRazorpayError(message);
      toast.error(message);
    }
  }

  return (
    <main className="min-h-screen bg-background px-4 py-10 print:bg-white print:p-0">
      <div className="mx-auto mb-4 flex max-w-3xl items-center justify-between gap-2 print:hidden">
        <span className="text-sm text-muted-foreground">
          {status === "paid"
            ? "Paid in full"
            : status === "partial"
              ? `Partly paid · Balance ${formatINR(Math.max(due, 0))}`
              : `Amount due · ${formatINR(Math.max(due, 0))}`}
        </span>
        <Button onClick={() => window.print()}>Download Invoice PDF</Button>
      </div>

      <InvoiceDocument
        invoice={inv}
        client={client}
        settings={s}
        agencyConfig={agencyConfig}
        invoiceMeta={invoiceMeta}
      />

      {status !== "paid" && (
        <section className="mx-auto mt-6 grid max-w-3xl gap-6 rounded-xl border bg-card p-6 sm:grid-cols-[minmax(0,1fr)_10rem] print:hidden">
          <div className="min-w-0 text-sm">
            <h2 className="font-display text-lg font-bold">Pay this invoice</h2>
            <dl className="mt-3 space-y-1">
              {(
                [
                  ["Account name", s?.account_name],
                  ["Bank", s?.bank_name],
                  ["Account no.", s?.account_number],
                  ["IFSC", s?.ifsc],
                  ["UPI", s?.upi_id],
                ] as const
              ).map(([k, v]) =>
                v ? (
                  <div key={k} className="grid grid-cols-[7rem_minmax(0,1fr)]">
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd className="break-words font-medium">{v}</dd>
                  </div>
                ) : null,
              )}
            </dl>

            <div className="mt-5 space-y-2">
              <Button onClick={handleRazorpayPay} disabled={payingOnline || !razorpayConfigured}>
                {payingOnline
                  ? "Opening Razorpay…"
                  : razorpayConfigured
                    ? `Pay ${formatINR(Math.max(due, 0))} with Razorpay`
                    : "Pay with Razorpay (awaiting API keys)"}
              </Button>
              {razorpayError && (
                <div
                  role="alert"
                  className="space-y-1.5 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                >
                  <p>{razorpayError}</p>
                  <p className="text-foreground">
                    If the checkout popup is blocked in preview,{" "}
                    <a
                      href={`/invoice/${inv.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium underline"
                    >
                      open this invoice in a new tab
                    </a>
                    .
                  </p>
                </div>
              )}
              {inIframe && !razorpayError && (
                <p className="text-xs text-muted-foreground">
                  If Razorpay's bank popup is blocked in preview,{" "}
                  <a
                    href={`/invoice/${inv.id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-foreground underline"
                  >
                    open in a new tab
                  </a>
                  .
                </p>
              )}
            </div>

            <form
              className="mt-6 space-y-3 border-t border-border/60 pt-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (!manualRef.trim()) return;
                manualM.mutate({
                  data: {
                    invoice_id: inv.id,
                    reference: manualRef.trim(),
                    method: manualMethod,
                  },
                });
              }}
            >
              <p className="font-medium">Paid manually via UPI, QR, or bank transfer?</p>
              <div className="grid gap-2 sm:grid-cols-[9rem_minmax(0,1fr)_auto]">
                <select
                  aria-label="Payment method"
                  value={manualMethod}
                  onChange={(e) =>
                    setManualMethod(e.target.value as "UPI / QR" | "Bank Transfer" | "Cash / Other")
                  }
                  className="h-9 rounded-md border bg-card px-2.5 text-sm"
                >
                  <option value="UPI / QR">UPI / QR</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Cash / Other">Cash / Other</option>
                </select>
                <div className="min-w-0">
                  <Label htmlFor="manual-ref" className="sr-only">
                    UTR or transaction reference
                  </Label>
                  <Input
                    id="manual-ref"
                    placeholder="Enter UTR / Transaction ID"
                    value={manualRef}
                    onChange={(e) => setManualRef(e.target.value)}
                    maxLength={120}
                    required
                  />
                </div>
                <Button type="submit" variant="secondary" disabled={manualM.isPending}>
                  {manualM.isPending ? "Saving…" : "Submit ref"}
                </Button>
              </div>
              {manualSubmitted && (
                <p className="text-xs text-muted-foreground">
                  Reference recorded. The agency will verify and mark this invoice paid.
                </p>
              )}
            </form>
          </div>
          {s?.qr_data_url && (
            <img src={s.qr_data_url} alt="Scan to pay" className="w-40 rounded-lg bg-card p-2" />
          )}
        </section>
      )}
    </main>
  );
}
