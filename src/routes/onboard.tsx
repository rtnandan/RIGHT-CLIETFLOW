import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { queryOptions, useMutation, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { MouDocument } from "@/components/mou-document";
import { SignaturePad } from "@/components/signature-pad";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import {
  createOnboardingInvoice,
  generateInvoiceFromTemplate,
  getPublicFormConfig,
  submitManualPaymentReference,
  submitMouAgreement,
  submitOnboarding,
} from "@/lib/app.functions";
import { calculateGstBreakdown, formatINR, rupeesToPaise } from "@/lib/money";
import { RIGHTMETHOD_BRAND } from "@/lib/mou";
import { startRazorpayInvoiceCheckout } from "@/lib/razorpay-client";

const formConfigQuery = queryOptions({
  queryKey: ["public-form-config"],
  queryFn: () => getPublicFormConfig(),
  staleTime: 0,
});

export const Route = createFileRoute("/onboard")({
  loader: ({ context }) => context.queryClient.ensureQueryData(formConfigQuery),
  head: () => ({
    meta: [
      { title: "Client Form — RIGHTMETHOD" },
      {
        name: "description",
        content: "Share your contact details, 90-day goals, audience, and posting preferences.",
      },
      { property: "og:title", content: "Client Form — RIGHTMETHOD" },
      {
        property: "og:description",
        content: "Share your contact details, 90-day goals, audience, and posting preferences.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Onboard,
});

type SubmittedState = Awaited<ReturnType<typeof submitOnboarding>>;

type CompletedPayment = {
  invoiceId: string | null;
  invoiceNumber: string | null;
  amountPaise: number;
  method: string;
  reference: string;
  status: "paid" | "submitted" | "pending";
};

function Onboard() {
  const { data: formConfig } = useSuspenseQuery(formConfigQuery);
  const submit = useServerFn(submitOnboarding);
  const [submitted, setSubmitted] = useState<SubmittedState | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [multiValues, setMultiValues] = useState<Record<string, string[]>>({});

  const m = useMutation({
    mutationFn: submit,
    onSuccess: (res) => {
      setSubmitted(res);
      toast.success("Details saved! Complete payment to continue.");
    },
    onError: (err) =>
      toast.error(err instanceof Error ? err.message : "Something went wrong. Please try again."),
  });

  if (submitted) {
    return <PostOnboardingFlow initial={submitted} />;
  }

  const activeQuestions = formConfig.questions.filter((q) => q.enabled);

  return (
    <main className="min-h-screen bg-background px-6 py-12">
      <form
        className="mx-auto max-w-3xl rounded-xl border bg-card p-6 shadow-sm sm:p-8"
        onSubmit={(e) => {
          e.preventDefault();
          for (const q of activeQuestions) {
            if (!q.required) continue;
            if (q.type === "checkbox_group") {
              if ((multiValues[q.id]?.length ?? 0) === 0) {
                toast.error(`Please select at least one option for "${q.label}".`);
                return;
              }
            } else if (!(values[q.id] ?? "").trim()) {
              toast.error(`Please fill in "${q.label}".`);
              return;
            }
          }

          const customAnswers: Record<string, string> = {};
          for (const q of activeQuestions) {
            if (q.builtin) continue;
            if (q.type === "checkbox_group") {
              const joined = (multiValues[q.id] ?? []).join(", ");
              if (joined) customAnswers[q.id] = joined;
            } else {
              const val = (values[q.id] ?? "").trim();
              if (val) customAnswers[q.id] = val;
            }
          }

          m.mutate({
            data: {
              name: values["name"] ?? "",
              designation: values["designation"] ?? "",
              phone: values["phone"] ?? "",
              email: values["email"] ?? "",
              communication_channel: values["communication_channel"] ?? "",
              purpose: multiValues["purpose"] ?? [],
              target_90_days: values["target_90_days"] ?? "",
              approval_hours: values["approval_hours"] ?? "",
              not_approved_action: values["not_approved_action"] ?? "",
              posting_method: values["posting_method"] ?? "",
              inspired_creators: values["inspired_creators"] ?? "",
              target_audience: values["target_audience"] ?? "",
              deliverables: values["deliverables"] ?? "",
              custom_answers: customAnswers,
            },
          });
        }}
      >
        <div className="mb-6 flex items-center justify-between gap-4 border-b pb-4">
          <img
            src={RIGHTMETHOD_BRAND.logoPath}
            alt={RIGHTMETHOD_BRAND.name}
            className="h-6 w-auto object-contain"
          />
          <span className="text-xs text-muted-foreground">{RIGHTMETHOD_BRAND.email}</span>
        </div>

        <p className="text-sm font-medium uppercase tracking-[0.2em] text-primary">
          Step 1 of 3 · Client Form
        </p>
        <h1 className="mt-2 font-display text-3xl font-bold">{formConfig.form_title}</h1>
        {formConfig.form_subtitle && (
          <p className="mt-2 text-sm text-muted-foreground">{formConfig.form_subtitle}</p>
        )}

        <div className="mt-8 grid gap-5 sm:grid-cols-2">
          {activeQuestions.map((q) => {
            const spanClass = q.width === "full" ? "sm:col-span-2" : "";
            const inputId = `field-${q.id}`;
            const labelText = (
              <>
                {q.label}
                {q.required ? " *" : ""}
              </>
            );

            if (q.type === "checkbox_group") {
              const selected = multiValues[q.id] ?? [];
              return (
                <fieldset key={q.id} className={spanClass}>
                  <legend className="text-sm font-medium">{labelText}</legend>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {q.options.map((opt) => {
                      const optId = `${inputId}-${opt.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
                      return (
                        <Label
                          key={opt}
                          htmlFor={optId}
                          className="flex min-h-11 items-center gap-3 rounded-md border px-3 py-2 font-normal"
                        >
                          <Checkbox
                            id={optId}
                            checked={selected.includes(opt)}
                            onCheckedChange={(checked) =>
                              setMultiValues((cur) => {
                                const list = cur[q.id] ?? [];
                                return {
                                  ...cur,
                                  [q.id]:
                                    checked === true
                                      ? [...list, opt]
                                      : list.filter((v) => v !== opt),
                                };
                              })
                            }
                          />
                          {opt}
                        </Label>
                      );
                    })}
                  </div>
                </fieldset>
              );
            }

            if (q.type === "radio_group") {
              return (
                <fieldset key={q.id} className={spanClass}>
                  <legend className="text-sm font-medium">{labelText}</legend>
                  <RadioGroup
                    value={values[q.id] ?? ""}
                    onValueChange={(nextVal) => setValues((cur) => ({ ...cur, [q.id]: nextVal }))}
                    className="mt-3 grid gap-3 sm:grid-cols-2"
                  >
                    {q.options.map((opt) => {
                      const optId = `${inputId}-${opt.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
                      return (
                        <Label
                          key={opt}
                          htmlFor={optId}
                          className="flex min-h-11 items-center gap-3 rounded-md border px-3 py-2 font-normal"
                        >
                          <RadioGroupItem id={optId} value={opt} />
                          {opt}
                        </Label>
                      );
                    })}
                  </RadioGroup>
                </fieldset>
              );
            }

            if (q.type === "textarea") {
              return (
                <div key={q.id} className={spanClass}>
                  <Label htmlFor={inputId}>{labelText}</Label>
                  <Textarea
                    id={inputId}
                    rows={3}
                    required={q.required}
                    maxLength={3000}
                    placeholder={q.placeholder}
                    value={values[q.id] ?? ""}
                    onChange={(e) => setValues((cur) => ({ ...cur, [q.id]: e.target.value }))}
                    className="mt-1.5"
                  />
                </div>
              );
            }

            return (
              <div key={q.id} className={spanClass}>
                <Label htmlFor={inputId}>{labelText}</Label>
                <Input
                  id={inputId}
                  type={q.type}
                  min={q.type === "number" ? "1" : undefined}
                  step={q.type === "number" ? "1" : undefined}
                  required={q.required}
                  maxLength={q.type === "tel" ? 40 : 300}
                  placeholder={q.placeholder}
                  value={values[q.id] ?? ""}
                  onChange={(e) => setValues((cur) => ({ ...cur, [q.id]: e.target.value }))}
                  className="mt-1.5"
                  autoComplete={
                    q.id === "name"
                      ? "name"
                      : q.id === "email"
                        ? "email"
                        : q.id === "phone"
                          ? "tel"
                          : undefined
                  }
                />
              </div>
            );
          })}
        </div>

        <Button type="submit" size="lg" className="mt-8 w-full" disabled={m.isPending}>
          {m.isPending ? "Sending…" : formConfig.submit_button_label}
        </Button>
      </form>
    </main>
  );
}

function PostOnboardingFlow({ initial }: { initial: SubmittedState }) {
  const createInv = useServerFn(createOnboardingInvoice);
  const submitManual = useServerFn(submitManualPaymentReference);

  const [invoiceId, setInvoiceId] = useState<string | null>(initial.invoiceId);
  const [invoiceNumber, setInvoiceNumber] = useState<string | null>(initial.invoiceNumber);
  const [invoiceBasePaise, setInvoiceBasePaise] = useState<number>(initial.defaultAmountPaise);
  const [amountRupees, setAmountRupees] = useState<string>(
    initial.defaultAmountPaise > 0 ? String(initial.defaultAmountPaise / 100) : "",
  );
  const [completedPayment, setCompletedPayment] = useState<CompletedPayment | null>(null);
  const [busyRazorpay, setBusyRazorpay] = useState(false);
  const [razorpayError, setRazorpayError] = useState<string | null>(null);
  const [busyManual, setBusyManual] = useState(false);
  const [manualMethod, setManualMethod] = useState<"UPI / QR" | "Bank Transfer" | "Cash / Other">(
    "UPI / QR",
  );
  const [manualRef, setManualRef] = useState("");

  const s = initial.settings;
  const fixedPaise = initial.defaultAmountPaise;
  const effectiveBasePaise = fixedPaise > 0 ? fixedPaise : rupeesToPaise(Number(amountRupees) || 0);
  const gstPercent = initial.gstPercent ?? initial.agencyConfig?.gst_percent ?? 0;
  const gstCalc = calculateGstBreakdown(effectiveBasePaise, gstPercent);
  const effectivePaise = gstCalc.totalPaise;
  const [inIframe, setInIframe] = useState(false);
  useEffect(() => {
    setInIframe(window.self !== window.top);
  }, []);

  async function ensureInvoice(): Promise<{ id: string; number: string | null }> {
    if (effectiveBasePaise < 100) {
      throw new Error("Please enter an amount of at least ₹1.");
    }
    if (invoiceId && (fixedPaise > 0 || invoiceBasePaise === effectiveBasePaise)) {
      return { id: invoiceId, number: invoiceNumber };
    }
    const created = await createInv({
      data: {
        client_id: initial.clientId,
        amount_paise: effectiveBasePaise,
      },
    });
    setInvoiceId(created.id);
    setInvoiceNumber(created.number);
    setInvoiceBasePaise(effectiveBasePaise);
    return { id: created.id, number: created.number };
  }

  async function handleRazorpay() {
    setRazorpayError(null);
    setBusyRazorpay(true);
    try {
      const inv = await ensureInvoice();
      await startRazorpayInvoiceCheckout({
        invoiceId: inv.id,
        description: inv.number ? `Onboarding — ${inv.number}` : "RIGHTMETHOD Onboarding",
        onSuccess: ({ paymentId, paidPaise, invoiceNumber: verifiedNumber }) => {
          setBusyRazorpay(false);
          setRazorpayError(null);
          setCompletedPayment({
            invoiceId: inv.id,
            invoiceNumber: verifiedNumber || inv.number,
            amountPaise: paidPaise,
            method: "Razorpay",
            reference: paymentId,
            status: "paid",
          });
          toast.success("Payment received! Please review and sign your MOU.");
        },
        onError: (message) => {
          setBusyRazorpay(false);
          setRazorpayError(message);
          toast.error(message);
        },
        onDismiss: () => {
          setBusyRazorpay(false);
          setRazorpayError("Payment checkout was closed before completion.");
          toast.info("Payment cancelled.");
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not start payment";
      setBusyRazorpay(false);
      setRazorpayError(message);
      toast.error(message);
    }
  }

  async function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!manualRef.trim()) return;
    setBusyManual(true);
    try {
      const inv = await ensureInvoice();
      const saved = await submitManual({
        data: {
          invoice_id: inv.id,
          reference: manualRef.trim(),
          method: manualMethod,
          amount_paise: effectivePaise >= 100 ? effectivePaise : undefined,
        },
      });
      setCompletedPayment({
        invoiceId: inv.id,
        invoiceNumber: saved.invoiceNumber,
        amountPaise: saved.amountPaise,
        method: manualMethod,
        reference: manualRef.trim(),
        status: "submitted",
      });
      toast.success("Payment recorded! Please review and sign your MOU.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save payment reference");
    } finally {
      setBusyManual(false);
    }
  }

  if (completedPayment) {
    return (
      <MouSigningStep
        client={initial.client}
        businessEmail={s?.business_email}
        agencyConfig={initial.agencyConfig}
        formConfig={initial.formConfig}
        customAnswers={initial.customAnswers}
        payment={completedPayment}
      />
    );
  }

  const hasBankDetails = Boolean(
    s?.account_name || s?.bank_name || s?.account_number || s?.ifsc || s?.upi_id || s?.qr_data_url,
  );

  return (
    <main className="min-h-screen bg-background px-6 py-12">
      <div className="mx-auto max-w-3xl space-y-6 rounded-xl border bg-card p-6 shadow-sm sm:p-8">
        <div className="flex items-center justify-between gap-4 border-b pb-4">
          <img
            src={RIGHTMETHOD_BRAND.logoPath}
            alt={RIGHTMETHOD_BRAND.name}
            className="h-6 w-auto object-contain"
          />
          <span className="text-xs text-muted-foreground">
            {s?.business_email || RIGHTMETHOD_BRAND.email}
          </span>
        </div>

        <div>
          <p className="text-sm font-medium uppercase tracking-[0.2em] text-primary">
            Step 2 of 3 · Payment details
          </p>
          <h1 className="mt-2 font-display text-3xl font-bold">Complete your payment</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            After payment, you will review and sign the RIGHTMETHOD MOU, download your signed PDF,
            and generate your invoice.
          </p>
        </div>

        <div className="rounded-lg border bg-background p-4">
          {fixedPaise > 0 ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">
                  {gstCalc.gstPercent > 0
                    ? "Total payable (incl. GST)"
                    : "Onboarding / retainer amount"}
                </span>
                <span className="font-display text-2xl font-bold tabular-nums">
                  {formatINR(effectivePaise)}
                </span>
              </div>
              {gstCalc.gstPercent > 0 && (
                <p className="text-xs text-muted-foreground tabular-nums">
                  Subtotal {formatINR(gstCalc.subtotalPaise)} + GST ({gstCalc.gstPercent}%){" "}
                  {formatINR(gstCalc.gstPaise)}
                </p>
              )}
            </div>
          ) : (
            <div>
              <Label htmlFor="onboard-amount">Base payment amount (₹)</Label>
              <Input
                id="onboard-amount"
                type="number"
                min="1"
                step="1"
                placeholder="Enter agreed amount in INR (e.g. 15000)"
                value={amountRupees}
                onChange={(e) => setAmountRupees(e.target.value)}
                className="mt-1.5 max-w-xs"
              />
              {effectiveBasePaise >= 100 && gstCalc.gstPercent > 0 && (
                <p className="mt-2 text-xs text-muted-foreground tabular-nums">
                  Subtotal {formatINR(gstCalc.subtotalPaise)} + GST ({gstCalc.gstPercent}%){" "}
                  {formatINR(gstCalc.gstPaise)} ={" "}
                  <span className="font-semibold text-foreground">
                    Total {formatINR(effectivePaise)}
                  </span>
                </p>
              )}
            </div>
          )}
        </div>

        <div className="rounded-xl border p-5">
          <h2 className="font-display text-lg font-bold">Pay online via Razorpay</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Cards, UPI, Netbanking, and Wallets supported.
          </p>
          <div className="mt-4">
            <Button
              type="button"
              onClick={handleRazorpay}
              disabled={busyRazorpay || !initial.razorpayConfigured}
            >
              {busyRazorpay
                ? "Opening Razorpay…"
                : initial.razorpayConfigured
                  ? `Pay ${effectivePaise >= 100 ? formatINR(effectivePaise) : "now"} with Razorpay`
                  : "Razorpay checkout (awaiting API keys)"}
            </Button>
            {razorpayError && (
              <div
                role="alert"
                className="mt-3 space-y-1.5 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                <p>{razorpayError}</p>
                {invoiceId && (
                  <p className="text-foreground">
                    If the checkout popup is blocked in preview,{" "}
                    <a
                      href={`/invoice/${invoiceId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium underline"
                    >
                      open this payment page in a new tab
                    </a>
                    .
                  </p>
                )}
              </div>
            )}
            {inIframe && invoiceId && !razorpayError && (
              <p className="mt-2 text-xs text-muted-foreground">
                Using preview? If your bank popup is blocked,{" "}
                <a
                  href={`/invoice/${invoiceId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-foreground underline"
                >
                  open payment in a new tab
                </a>
                .
              </p>
            )}
            {!initial.razorpayConfigured && (
              <p className="mt-2 text-xs text-muted-foreground">
                Razorpay API keys have not been added yet. Please use the manual bank / QR payment
                option below.
              </p>
            )}
          </div>
        </div>

        <div className="rounded-xl bg-muted p-6">
          <div className="grid gap-6 sm:grid-cols-[minmax(0,1fr)_10rem]">
            <div className="min-w-0 text-sm">
              <h2 className="font-display text-lg font-bold">Manual payment (Bank / UPI / QR)</h2>
              {hasBankDetails ? (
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
              ) : (
                <p className="mt-2 text-muted-foreground">
                  Bank and UPI details haven't been added yet. You can still record a payment
                  reference below.
                </p>
              )}

              <form
                className="mt-5 space-y-3 border-t border-border/60 pt-4"
                onSubmit={handleManualSubmit}
              >
                <p className="font-medium">
                  Paid via bank transfer or QR? Enter reference to proceed
                </p>
                <div className="grid gap-2 sm:grid-cols-[9rem_minmax(0,1fr)_auto]">
                  <select
                    aria-label="Manual payment method"
                    value={manualMethod}
                    onChange={(e) =>
                      setManualMethod(
                        e.target.value as "UPI / QR" | "Bank Transfer" | "Cash / Other",
                      )
                    }
                    className="h-9 rounded-md border bg-card px-2.5 text-sm"
                  >
                    <option value="UPI / QR">UPI / QR</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Cash / Other">Cash / Other</option>
                  </select>
                  <Input
                    placeholder="UTR / UPI Transaction ID"
                    value={manualRef}
                    onChange={(e) => setManualRef(e.target.value)}
                    maxLength={120}
                    required
                  />
                  <Button type="submit" variant="secondary" disabled={busyManual}>
                    {busyManual ? "Saving…" : "Submit & continue"}
                  </Button>
                </div>
              </form>
            </div>
            {s?.qr_data_url && (
              <img src={s.qr_data_url} alt="Scan to pay" className="w-40 rounded-lg bg-card p-2" />
            )}
          </div>
        </div>
      </div>
    </main>
  );
}

function MouSigningStep({
  client,
  businessEmail,
  agencyConfig,
  formConfig,
  customAnswers,
  payment,
}: {
  client: SubmittedState["client"];
  businessEmail?: string | undefined;
  agencyConfig?: SubmittedState["agencyConfig"] | undefined;
  formConfig?: SubmittedState["formConfig"] | undefined;
  customAnswers?: SubmittedState["customAnswers"] | undefined;
  payment: CompletedPayment;
}) {
  const navigate = useNavigate();
  const submitMou = useServerFn(submitMouAgreement);
  const generateInvoice = useServerFn(generateInvoiceFromTemplate);

  const [accepted, setAccepted] = useState(false);
  const [signerName, setSignerName] = useState(client.name);
  const [signatureDataUrl, setSignatureDataUrl] = useState("");
  const [signedAt, setSignedAt] = useState<string | null>(null);
  const [generatedInvoiceId, setGeneratedInvoiceId] = useState<string | null>(payment.invoiceId);

  const m = useMutation({
    mutationFn: submitMou,
    onSuccess: (res) => {
      setSignedAt(res.signedAt);
      toast.success("MOU signed! Download your MOU PDF or generate your invoice below.");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not submit MOU"),
  });

  const genInvM = useMutation({
    mutationFn: generateInvoice,
    onSuccess: async (res) => {
      setGeneratedInvoiceId(res.id);
      toast.success(`Invoice ${res.number} ready!`);
      await navigate({ to: "/invoice/$id", params: { id: res.id } });
    },
    onError: () => toast.error("Could not generate invoice"),
  });

  return (
    <main className="min-h-screen bg-background px-4 py-10 print:bg-white print:p-0">
      <div className="mx-auto mb-6 max-w-3xl space-y-4 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-5">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.2em] text-primary">
              {signedAt ? "Completed · MOU Signed" : "Step 3 of 3 · Terms, Sign & Invoice"}
            </p>
            <h1 className="mt-1 font-display text-2xl font-bold">
              {signedAt
                ? "MOU signed — Download PDF & Generate Invoice"
                : "Review & sign your onboarding MOU"}
            </h1>
          </div>
          <div className="flex flex-wrap gap-2">
            {signedAt && (
              <>
                <Button onClick={() => window.print()}>Download MOU PDF</Button>
                <Button
                  variant="secondary"
                  disabled={genInvM.isPending}
                  onClick={() => {
                    if (generatedInvoiceId) {
                      navigate({ to: "/invoice/$id", params: { id: generatedInvoiceId } });
                      return;
                    }
                    genInvM.mutate({
                      data: {
                        client_id: client.id,
                        existing_invoice_id: generatedInvoiceId,
                        amount_paise: payment.amountPaise,
                      },
                    });
                  }}
                >
                  {genInvM.isPending ? "Generating…" : "Generate Invoice PDF"}
                </Button>
                <Button asChild variant="ghost">
                  <Link to="/">Home</Link>
                </Button>
              </>
            )}
          </div>
        </div>

        {!signedAt && (
          <form
            className="space-y-4 rounded-xl border bg-card p-5 shadow-sm"
            onSubmit={(e) => {
              e.preventDefault();
              if (!accepted) {
                toast.error("Please accept the Terms & Conditions.");
                return;
              }
              if (!signatureDataUrl) {
                toast.error("Please draw or upload your signature.");
                return;
              }
              m.mutate({
                data: {
                  client_id: client.id,
                  invoice_id: payment.invoiceId,
                  signer_name: signerName.trim() || client.name,
                  signature_data_url: signatureDataUrl,
                  accepted_terms: true,
                  payment_amount_paise: payment.amountPaise,
                  payment_method: payment.method,
                  payment_reference: payment.reference,
                  payment_status: payment.status,
                },
              });
            }}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="signer-name">Full name (for signature)</Label>
                <Input
                  id="signer-name"
                  value={signerName}
                  onChange={(e) => setSignerName(e.target.value)}
                  required
                  maxLength={200}
                  className="mt-1.5"
                />
              </div>
              <div className="flex items-end">
                <Label
                  htmlFor="accept-mou-terms"
                  className="flex min-h-9 w-full items-center gap-2.5 rounded-md border px-3 py-2 text-sm font-normal"
                >
                  <Checkbox
                    id="accept-mou-terms"
                    checked={accepted}
                    onCheckedChange={(checked) => setAccepted(checked === true)}
                  />
                  I accept the RIGHTMETHOD Terms & Conditions
                </Label>
              </div>
            </div>

            <SignaturePad
              value={signatureDataUrl}
              onChange={setSignatureDataUrl}
              label="Client signature (draw or upload image)"
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <Button type="button" variant="outline" onClick={() => window.print()}>
                Preview PDF
              </Button>
              <Button type="submit" disabled={m.isPending}>
                {m.isPending ? "Submitting…" : "Sign & Submit MOU"}
              </Button>
            </div>
          </form>
        )}
      </div>

      <MouDocument
        client={client}
        businessEmail={businessEmail}
        agencyConfig={agencyConfig}
        formConfig={formConfig}
        customAnswers={customAnswers}
        payment={{
          status: payment.status,
          amountPaise: payment.amountPaise,
          method: payment.method,
          reference: payment.reference,
          invoiceNumber: payment.invoiceNumber,
        }}
        signature={{
          signerName,
          signatureDataUrl,
          signedAt: signedAt ?? undefined,
          acceptedTerms: accepted || Boolean(signedAt),
        }}
      />
    </main>
  );
}
