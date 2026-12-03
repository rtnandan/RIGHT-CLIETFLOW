import type { FormTemplateConfig } from "@/lib/form-config";
import { formatINR } from "@/lib/money";
import {
  DEFAULT_MOU_TERMS_INTRO,
  DEFAULT_MOU_TERMS_SECTIONS,
  RIGHTMETHOD_BRAND,
  type AgencyConfig,
} from "@/lib/mou";

export type MouClientFields = {
  id: string;
  name: string;
  designation: string;
  phone: string;
  email: string;
  communication_channel: string;
  purpose: string;
  target_90_days: string;
  approval_hours: string;
  not_approved_action: string;
  posting_method: string;
  inspired_creators: string;
  target_audience: string;
  deliverables: string;
  created_at?: string;
};

export type MouPaymentInfo = {
  status: "paid" | "submitted" | "pending";
  amountPaise: number;
  method: string;
  reference: string;
  invoiceNumber?: string | null;
};

export type MouSignatureInfo = {
  signerName: string;
  signatureDataUrl: string;
  signedAt?: string | undefined;
  acceptedTerms: boolean;
};

function cleanLine(value: string | null | undefined, fallback = "—"): string {
  const t = (value ?? "").trim();
  return t ? t.replace(/\r?\n+/g, " · ") : fallback;
}

export function MouDocument({
  client,
  payment,
  signature,
  businessEmail,
  agencyConfig,
  formConfig,
  customAnswers,
}: {
  client: MouClientFields;
  payment: MouPaymentInfo;
  signature: MouSignatureInfo;
  businessEmail?: string | undefined;
  agencyConfig?: Partial<AgencyConfig> | undefined;
  formConfig?: FormTemplateConfig | undefined;
  customAnswers?: Record<string, string> | undefined;
}) {
  const issuedDate = (signature.signedAt || client.created_at || new Date().toISOString()).slice(
    0,
    10,
  );
  const docRef = `RM-MOU-${client.id.slice(0, 8).toUpperCase()}`;
  const contactEmail = businessEmail?.trim() || RIGHTMETHOD_BRAND.email;

  const termsIntro = agencyConfig?.mou_terms_intro?.trim() || DEFAULT_MOU_TERMS_INTRO;
  const termsSections =
    agencyConfig?.mou_terms_sections && agencyConfig.mou_terms_sections.length > 0
      ? agencyConfig.mou_terms_sections
      : DEFAULT_MOU_TERMS_SECTIONS;
  const tagline = agencyConfig?.mou_tagline?.trim() || RIGHTMETHOD_BRAND.tagline;
  const ownerSignerName = agencyConfig?.owner_signer_name?.trim() || "Authorized Signatory";
  const ownerSignerTitle = agencyConfig?.owner_signer_title?.trim() || RIGHTMETHOD_BRAND.name;
  const ownerSignatureUrl = agencyConfig?.owner_signature_data_url || "";

  const customQuestions = (formConfig?.questions ?? []).filter(
    (q) => !q.builtin && Boolean(customAnswers?.[q.id]?.trim()),
  );
  const profileCustomRows = customQuestions.filter((q) => q.section === "profile");
  const strategyCustomRows = customQuestions.filter((q) => q.section === "strategy");

  const paymentLabel =
    payment.status === "paid"
      ? "PAYMENT DONE"
      : payment.status === "submitted"
        ? "PAYMENT SUBMITTED"
        : "PAYMENT PENDING";

  return (
    <article className="mx-auto max-w-3xl rounded-xl border border-neutral-200 bg-white p-8 text-neutral-900 shadow-sm sm:p-10 print:max-w-none print:rounded-none print:border-0 print:p-4 print:shadow-none">
      {/* Executive Letterhead */}
      <header className="flex flex-wrap items-end justify-between gap-4 border-b-2 border-neutral-900 pb-4">
        <div>
          <img
            src={RIGHTMETHOD_BRAND.logoPath}
            alt={RIGHTMETHOD_BRAND.name}
            className="h-7 w-auto object-contain"
          />
          <p className="mt-1.5 text-[11px] tracking-wide text-neutral-600">{contactEmail}</p>
        </div>
        <div className="text-right text-[11px] text-neutral-600">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-neutral-900">
            Memorandum of Understanding
          </p>
          <p className="mt-0.5 font-medium text-neutral-800">
            Ref: {docRef} · Date: {issuedDate}
          </p>
        </div>
      </header>

      {/* Neatly Sorted Client Summary Table */}
      <section className="mt-5">
        <h2 className="text-[11px] font-bold uppercase tracking-[0.15em] text-neutral-900">
          1. Client Profile & Communication
        </h2>
        <table className="mt-2 w-full border-collapse text-xs">
          <tbody>
            <tr className="border border-neutral-200">
              <th className="w-40 bg-neutral-50 px-3 py-1.5 text-left font-medium text-neutral-600">
                Client Name
              </th>
              <td className="px-3 py-1.5 font-semibold text-neutral-900">{client.name}</td>
              <th className="w-36 bg-neutral-50 px-3 py-1.5 text-left font-medium text-neutral-600">
                Designation
              </th>
              <td className="px-3 py-1.5 text-neutral-900">{cleanLine(client.designation)}</td>
            </tr>
            <tr className="border border-neutral-200">
              <th className="bg-neutral-50 px-3 py-1.5 text-left font-medium text-neutral-600">
                Personal Number
              </th>
              <td className="px-3 py-1.5 text-neutral-900">{cleanLine(client.phone)}</td>
              <th className="bg-neutral-50 px-3 py-1.5 text-left font-medium text-neutral-600">
                Personal Email
              </th>
              <td className="px-3 py-1.5 text-neutral-900">{cleanLine(client.email)}</td>
            </tr>
            <tr className="border border-neutral-200">
              <th className="bg-neutral-50 px-3 py-1.5 text-left font-medium text-neutral-600">
                Primary Channel
              </th>
              <td className="px-3 py-1.5 text-neutral-900" colSpan={3}>
                {cleanLine(client.communication_channel)}
              </td>
            </tr>
            {profileCustomRows.map((q) => (
              <tr key={q.id} className="border border-neutral-200">
                <th className="bg-neutral-50 px-3 py-1.5 text-left font-medium text-neutral-600">
                  {q.label}
                </th>
                <td className="px-3 py-1.5 text-neutral-900" colSpan={3}>
                  {cleanLine(customAnswers?.[q.id])}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="mt-4">
        <h2 className="text-[11px] font-bold uppercase tracking-[0.15em] text-neutral-900">
          2. Brand Strategy & Workflow Brief
        </h2>
        <table className="mt-2 w-full border-collapse text-xs">
          <tbody>
            <tr className="border border-neutral-200">
              <th className="w-44 bg-neutral-50 px-3 py-1.5 text-left font-medium text-neutral-600">
                Branding Purpose
              </th>
              <td className="px-3 py-1.5 text-neutral-900">{cleanLine(client.purpose)}</td>
            </tr>
            <tr className="border border-neutral-200">
              <th className="bg-neutral-50 px-3 py-1.5 text-left font-medium text-neutral-600">
                90-Day Target Result
              </th>
              <td className="px-3 py-1.5 text-neutral-900">{cleanLine(client.target_90_days)}</td>
            </tr>
            <tr className="border border-neutral-200">
              <th className="bg-neutral-50 px-3 py-1.5 text-left font-medium text-neutral-600">
                Ideal Audience (ICP)
              </th>
              <td className="px-3 py-1.5 text-neutral-900">{cleanLine(client.target_audience)}</td>
            </tr>
            <tr className="border border-neutral-200">
              <th className="bg-neutral-50 px-3 py-1.5 text-left font-medium text-neutral-600">
                Reference Creators
              </th>
              <td className="px-3 py-1.5 text-neutral-900">
                {cleanLine(client.inspired_creators)}
              </td>
            </tr>
            <tr className="border border-neutral-200">
              <th className="bg-neutral-50 px-3 py-1.5 text-left font-medium text-neutral-600">
                Posting & Approval
              </th>
              <td className="px-3 py-1.5 text-neutral-900">
                {[
                  client.posting_method ? `Posting: ${client.posting_method}` : "",
                  client.approval_hours ? `Approval window: ${client.approval_hours}h` : "",
                  client.not_approved_action ? `If late: ${client.not_approved_action}` : "",
                ]
                  .filter(Boolean)
                  .join(" · ") || "—"}
              </td>
            </tr>
            <tr className="border border-neutral-200">
              <th className="bg-neutral-50 px-3 py-1.5 text-left font-medium text-neutral-600">
                Expected Deliverables
              </th>
              <td className="px-3 py-1.5 text-neutral-900">
                {cleanLine(
                  client.deliverables,
                  "Full-service personal branding managed by RIGHTMETHOD",
                )}
              </td>
            </tr>
            {strategyCustomRows.map((q) => (
              <tr key={q.id} className="border border-neutral-200">
                <th className="bg-neutral-50 px-3 py-1.5 text-left font-medium text-neutral-600">
                  {q.label}
                </th>
                <td className="px-3 py-1.5 text-neutral-900">{cleanLine(customAnswers?.[q.id])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Payment Confirmation */}
      <section className="mt-4">
        <h2 className="text-[11px] font-bold uppercase tracking-[0.15em] text-neutral-900">
          3. Payment Summary
        </h2>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-md border border-neutral-300 bg-neutral-50 px-4 py-2.5 text-xs">
          <div>
            <span className="font-bold uppercase tracking-wider text-neutral-900">
              {paymentLabel}
            </span>
            {payment.invoiceNumber && (
              <span className="ml-2 text-neutral-600">· {payment.invoiceNumber}</span>
            )}
            <p className="mt-0.5 text-neutral-600">
              Method: <span className="font-medium text-neutral-900">{payment.method || "—"}</span>
              {payment.reference ? (
                <>
                  {" "}
                  · Ref: <span className="font-medium text-neutral-900">{payment.reference}</span>
                </>
              ) : null}
            </p>
          </div>
          <div className="text-right">
            <p className="text-[10px] uppercase tracking-wider text-neutral-500">Amount Paid</p>
            <p className="font-display text-lg font-bold text-neutral-900">
              {payment.amountPaise > 0 ? formatINR(payment.amountPaise) : "₹0.00"}
            </p>
          </div>
        </div>
      </section>

      {/* Necessary-only Terms & Conditions */}
      <section className="mt-5">
        <h2 className="border-b border-neutral-300 pb-1 text-[11px] font-bold uppercase tracking-[0.15em] text-neutral-900">
          4. Personal Branding Terms & Conditions
        </h2>
        <p className="mt-2 text-[11px] leading-snug text-neutral-700">{termsIntro}</p>
        <div className="mt-2.5 space-y-2">
          {termsSections.map((sec) => (
            <div key={sec.title} className="text-[11px] leading-snug">
              <span className="font-semibold text-neutral-900">{sec.title}: </span>
              <span className="text-neutral-700">{sec.body}</span>
            </div>
          ))}
        </div>
        <p className="mt-3 text-[11px] font-semibold text-neutral-900">{tagline}</p>
      </section>

      {/* Dual Signatures (Owner + Client) */}
      <section className="mt-6 grid gap-6 border-t-2 border-neutral-900 pt-4 text-xs sm:grid-cols-2">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
            For {RIGHTMETHOD_BRAND.name}
          </p>
          <div className="mt-2 flex h-16 items-end">
            {ownerSignatureUrl ? (
              <img
                src={ownerSignatureUrl}
                alt="RIGHTMETHOD owner signature"
                className="max-h-16 w-auto object-contain"
              />
            ) : (
              <img
                src={RIGHTMETHOD_BRAND.logoPath}
                alt={RIGHTMETHOD_BRAND.name}
                className="h-5 w-auto opacity-85"
              />
            )}
          </div>
          <p className="mt-2 border-t border-neutral-300 pt-1.5 font-medium text-neutral-900">
            {ownerSignerName} · {ownerSignerTitle}
          </p>
          <p className="text-[10px] text-neutral-500">{contactEmail}</p>
        </div>

        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
            Client Acceptance & Signature
          </p>
          <div className="mt-2 flex h-16 items-end">
            {signature.signatureDataUrl ? (
              <img
                src={signature.signatureDataUrl}
                alt="Client signature"
                className="max-h-16 w-auto object-contain"
              />
            ) : (
              <span className="text-neutral-400 italic">Pending client signature</span>
            )}
          </div>
          <p className="mt-2 border-t border-neutral-300 pt-1.5 font-medium text-neutral-900">
            {signature.signerName || client.name}
            {signature.acceptedTerms ? " · Terms Accepted" : ""}
          </p>
          <p className="text-[10px] text-neutral-500">
            {signature.signedAt
              ? `Signed on ${signature.signedAt.slice(0, 10)}`
              : `Date: ${issuedDate}`}
          </p>
        </div>
      </section>
    </article>
  );
}
