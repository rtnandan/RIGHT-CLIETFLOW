import {
  createFileRoute,
  Link,
  notFound,
  useRouter,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { MouDocument } from "@/components/mou-document";
import { Button } from "@/components/ui/button";
import { getPublicMou } from "@/lib/app.functions";

const mouQuery = (id: string) =>
  queryOptions({
    queryKey: ["mou", id],
    queryFn: async () => {
      const r = await getPublicMou({ data: { clientId: id } });
      if (!r) throw notFound();
      return r;
    },
  });

export const Route = createFileRoute("/mou/$id")({
  loader: ({ context, params }) => {
    if (!/^[0-9a-f-]{36}$/i.test(params.id)) throw notFound();
    return context.queryClient.ensureQueryData(mouQuery(params.id));
  },
  head: ({ loaderData }) => ({
    meta: [
      {
        title: loaderData
          ? `MOU — ${loaderData.client.name} · RIGHTMETHOD`
          : "Client MOU — RIGHTMETHOD",
      },
      { name: "description", content: "RIGHTMETHOD client onboarding MOU and agreement." },
      { name: "robots", content: "noindex" },
    ],
  }),
  errorComponent: MouError,
  notFoundComponent: () => <p className="p-12 text-center">Agreement not found.</p>,
  component: MouPage,
});

function MouError({ reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <div className="p-12 text-center">
      <p>Couldn't load this MOU.</p>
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

function MouPage() {
  const { id } = Route.useParams();
  const { data } = useSuspenseQuery(mouQuery(id));
  const { client, invoice, mou, settings, agencyConfig, formConfig, customAnswers } = data;

  const paymentStatus: "paid" | "submitted" | "pending" =
    mou?.payment_status ??
    (invoice && invoice.paid_paise > 0
      ? "paid"
      : invoice?.status === "verification_pending"
        ? "submitted"
        : "pending");

  const amountPaise =
    mou?.payment_amount_paise ??
    (invoice ? (invoice.paid_paise > 0 ? invoice.paid_paise : invoice.total_paise) : 0);

  return (
    <main className="min-h-screen bg-background px-4 py-10 print:bg-white print:p-0">
      <div className="mx-auto mb-4 flex max-w-3xl items-center justify-between gap-2 print:hidden">
        <Button asChild variant="ghost" size="sm">
          <Link to="/">Back home</Link>
        </Button>
        <div className="flex gap-2">
          {invoice && (
            <Button asChild variant="outline" size="sm">
              <Link to="/invoice/$id" params={{ id: invoice.id }}>
                Open invoice
              </Link>
            </Button>
          )}
          <Button size="sm" onClick={() => window.print()}>
            Download MOU PDF
          </Button>
        </div>
      </div>

      <MouDocument
        client={client}
        businessEmail={settings?.business_email}
        agencyConfig={agencyConfig}
        formConfig={formConfig}
        customAnswers={customAnswers}
        payment={{
          status: paymentStatus,
          amountPaise,
          method: mou?.payment_method || (paymentStatus === "paid" ? "Razorpay" : "Manual"),
          reference: mou?.payment_reference || invoice?.rzp_order_id || "",
          invoiceNumber: invoice?.number ?? null,
        }}
        signature={{
          signerName: mou?.signer_name ?? client.name,
          signatureDataUrl: mou?.signature_data_url ?? "",
          signedAt: mou?.signed_at,
          acceptedTerms: mou?.accepted_terms ?? false,
        }}
      />
    </main>
  );
}
