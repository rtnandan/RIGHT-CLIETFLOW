import {
  formatINR,
  formatInvoiceDate,
  invoiceStatus,
  normalizeInvoiceItem,
  type InvoiceItem,
} from "@/lib/money";
import { RIGHTMETHOD_BRAND, type AgencyConfig, type InvoiceMetaRecord } from "@/lib/mou";

type InvoiceData = {
  id: string;
  number: string;
  issue_date: string;
  due_date: string | null;
  items: InvoiceItem[];
  notes: string;
  paid_paise: number;
  total_paise: number;
  status: string;
};

type ClientData = {
  name: string;
  designation?: string | null;
  email?: string | null;
  phone?: string | null;
} | null;

type SettingsData = {
  business_name?: string | null;
  business_email?: string | null;
  business_phone?: string | null;
} | null;

function cleanCustomerNotes(rawNotes: string | null | undefined): string {
  const lines = (rawNotes ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(
      (line) => line && !/^\[(Razorpay paid|Manual payment submitted|MOU signed)/i.test(line),
    );
  return lines.join("\n") || "Thank you for choosing us!";
}

function inferPaymentMethod(
  rawNotes: string | null | undefined,
  meta: InvoiceMetaRecord | null | undefined,
  agencyConfig: Partial<AgencyConfig> | undefined,
  status: "paid" | "partial" | "pending",
): string {
  if (meta?.payment_method?.trim()) {
    return status === "paid" ? `${meta.payment_method.trim()} (Paid)` : meta.payment_method.trim();
  }
  const notes = rawNotes ?? "";
  if (/\[Razorpay paid/i.test(notes)) return "Razorpay (Paid)";
  const manualMatch = notes.match(/\[Manual payment submitted \(([^)]+)\)/i);
  if (manualMatch?.[1]) {
    return status === "paid" ? `${manualMatch[1]} (Paid)` : manualMatch[1];
  }
  const fallback = agencyConfig?.invoice_payment_method?.trim() || "Bank Transfer / UPI";
  return status === "paid" ? `${fallback} (Paid)` : fallback;
}

export function InvoiceDocument({
  invoice,
  client,
  settings,
  agencyConfig,
  invoiceMeta,
}: {
  invoice: InvoiceData;
  client: ClientData;
  settings: SettingsData;
  agencyConfig?: Partial<AgencyConfig> | undefined;
  invoiceMeta?: InvoiceMetaRecord | null | undefined;
}) {
  const items = invoice.items.map((it) => normalizeInvoiceItem(it));
  const itemsSumPaise = items.reduce((s, it) => s + it.amount, 0);

  const subtotalPaise = invoiceMeta ? invoiceMeta.subtotal_paise : itemsSumPaise;
  const gstPercent = invoiceMeta ? invoiceMeta.gst_percent : 0;
  const gstPaise = invoiceMeta
    ? invoiceMeta.gst_paise
    : Math.max(invoice.total_paise - subtotalPaise, 0);

  const gstNumber = invoiceMeta?.gst_number?.trim() || agencyConfig?.gst_number?.trim() || "";
  const businessAddress =
    invoiceMeta?.business_address?.trim() || agencyConfig?.business_address?.trim() || "";
  const clientGstNumber = invoiceMeta?.client_gst_number?.trim() || "";

  const status = invoiceStatus(invoice.total_paise, invoice.paid_paise);
  const due = Math.max(invoice.total_paise - invoice.paid_paise, 0);
  const paymentMethodDisplay = inferPaymentMethod(invoice.notes, invoiceMeta, agencyConfig, status);
  const displayNotes = cleanCustomerNotes(invoice.notes);

  const fromName = settings?.business_name?.trim() || RIGHTMETHOD_BRAND.name;
  const fromEmail = settings?.business_email?.trim() || RIGHTMETHOD_BRAND.email;
  const fromPhone = settings?.business_phone?.trim() || "";

  return (
    <article
      className="relative mx-auto max-w-3xl overflow-hidden rounded-xl border border-neutral-200 bg-white px-8 pt-10 pb-36 text-[#18181b] shadow-sm sm:px-14 sm:pt-12 sm:pb-44 print:max-w-none print:rounded-none print:border-0 print:px-10 print:pt-10 print:pb-36 print:shadow-none"
      style={{ fontFamily: '"Plus Jakarta Sans", "Inter", system-ui, sans-serif' }}
    >
      {/* Top Row: Logo + Invoice No. */}
      <header className="flex items-start justify-between gap-6">
        <img
          src={RIGHTMETHOD_BRAND.logoPath}
          alt={fromName}
          className="h-7 w-auto object-contain"
        />
        <p className="text-xs font-medium uppercase tracking-[0.08em] text-[#27272a] tabular-nums">
          NO. {invoice.number}
        </p>
      </header>

      {/* Bold Display Heading */}
      <h1 className="mt-10 text-5xl font-black tracking-tight text-[#111214] uppercase sm:text-[3.5rem] sm:leading-none">
        INVOICE
      </h1>

      {/* Date */}
      <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-1 text-sm text-[#27272a]">
        <p>
          <span className="font-semibold text-[#111214]">Date:</span>{" "}
          {formatInvoiceDate(invoice.issue_date)}
        </p>
        {invoice.due_date && (
          <p className="text-[#52525b]">
            <span className="font-semibold text-[#111214]">Due:</span>{" "}
            {formatInvoiceDate(invoice.due_date)}
          </p>
        )}
      </div>

      {/* Billed to / From */}
      <section className="mt-8 grid gap-8 text-sm leading-relaxed sm:grid-cols-2">
        <div>
          <h2 className="font-semibold text-[#111214]">Billed to:</h2>
          <p className="mt-1 text-[#27272a]">{client?.name || "Client"}</p>
          {(client?.designation || client?.phone) && (
            <p className="text-[#3f3f46]">
              {[client?.designation, client?.phone].filter(Boolean).join(" · ")}
            </p>
          )}
          {client?.email && <p className="text-[#3f3f46]">{client.email}</p>}
          {clientGstNumber && (
            <p className="mt-1 text-xs font-medium text-[#27272a]">
              <span className="font-semibold">GST NO:</span> {clientGstNumber}
            </p>
          )}
        </div>

        <div>
          <h2 className="font-semibold text-[#111214]">From:</h2>
          <p className="mt-1 text-[#27272a]">{fromName}</p>
          {businessAddress && (
            <p className="whitespace-pre-line text-[#3f3f46]">{businessAddress}</p>
          )}
          {fromPhone && <p className="text-[#3f3f46]">{fromPhone}</p>}
          <p className="text-[#3f3f46]">{fromEmail}</p>
          <p className="mt-1 text-xs font-medium text-[#27272a]">
            <span className="font-semibold">GST NO:</span> {gstNumber || "—"}
          </p>
        </div>
      </section>

      {/* Items Table */}
      <section className="mt-9">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="bg-[#e6e7e8] text-[#27272a] [print-color-adjust:exact] [-webkit-print-color-adjust:exact]">
              <th className="px-4 py-2.5 text-left font-medium">Item</th>
              <th className="px-4 py-2.5 text-right font-medium">Quantity</th>
              <th className="px-4 py-2.5 text-right font-medium">Price</th>
              <th className="px-4 py-2.5 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody>
            {items.map((it, idx) => (
              <tr key={idx} className="text-[#27272a]">
                <td className="px-4 py-3 align-top">{it.description}</td>
                <td className="px-4 py-3 text-right align-top tabular-nums">{it.quantity}</td>
                <td className="px-4 py-3 text-right align-top tabular-nums">
                  {formatINR(it.unit_price)}
                </td>
                <td className="px-4 py-3 text-right align-top tabular-nums">
                  {formatINR(it.amount)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-b border-[#d4d4d8]">
            {(gstPercent > 0 || gstPaise > 0) && (
              <>
                <tr className="text-[#52525b]">
                  <td colSpan={2} className="px-4 pt-3 pb-1" />
                  <td className="px-4 pt-3 pb-1 text-right">Subtotal</td>
                  <td className="px-4 pt-3 pb-1 text-right tabular-nums">
                    {formatINR(subtotalPaise)}
                  </td>
                </tr>
                <tr className="text-[#52525b]">
                  <td colSpan={2} className="px-4 py-1" />
                  <td className="px-4 py-1 text-right">
                    GST{gstPercent > 0 ? ` (${gstPercent}%)` : ""}
                  </td>
                  <td className="px-4 py-1 text-right tabular-nums">{formatINR(gstPaise)}</td>
                </tr>
              </>
            )}
            <tr className="font-bold text-[#111214]">
              <td colSpan={2} className="px-4 py-3" />
              <td className="px-4 py-3 text-right">Total</td>
              <td className="px-4 py-3 text-right tabular-nums">
                {formatINR(invoice.total_paise)}
              </td>
            </tr>
            {invoice.paid_paise > 0 && status !== "paid" && (
              <>
                <tr className="text-xs text-[#52525b]">
                  <td colSpan={2} className="px-4 py-1" />
                  <td className="px-4 py-1 text-right">Received</td>
                  <td className="px-4 py-1 text-right tabular-nums">
                    {formatINR(invoice.paid_paise)}
                  </td>
                </tr>
                <tr className="text-xs font-semibold text-[#111214]">
                  <td colSpan={2} className="px-4 pt-1 pb-3" />
                  <td className="px-4 pt-1 pb-3 text-right">Balance due</td>
                  <td className="px-4 pt-1 pb-3 text-right tabular-nums">{formatINR(due)}</td>
                </tr>
              </>
            )}
          </tfoot>
        </table>
      </section>

      {/* Payment Method, Note & Optional Signature */}
      <section className="mt-9 flex flex-wrap items-end justify-between gap-6">
        <div className="space-y-2 text-sm text-[#27272a]">
          <p>
            <span className="font-semibold text-[#111214]">Payment method:</span>{" "}
            {paymentMethodDisplay}
          </p>
          <p className="whitespace-pre-line">
            <span className="font-semibold text-[#111214]">Note:</span> {displayNotes}
          </p>
        </div>

        {agencyConfig?.owner_signature_data_url && (
          <div className="text-right text-xs">
            <img
              src={agencyConfig.owner_signature_data_url}
              alt="Authorized signature"
              className="ml-auto max-h-14 w-auto object-contain"
            />
            <p className="mt-1 font-medium text-[#111214]">
              {agencyConfig.owner_signer_name} · {agencyConfig.owner_signer_title}
            </p>
          </div>
        )}
      </section>

      {/* Two-Tone Organic Footer Waves */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-28 sm:h-32 [print-color-adjust:exact] [-webkit-print-color-adjust:exact]"
      >
        <svg
          viewBox="0 0 800 140"
          preserveAspectRatio="none"
          className="h-full w-full"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path d="M0,16 C165,0 320,34 455,112 L455,140 L0,140 Z" fill="#d4d6d8" />
          <path d="M44,140 C175,62 325,52 475,60 C625,68 725,40 800,0 L800,140 Z" fill="#414448" />
        </svg>
      </div>
    </article>
  );
}
