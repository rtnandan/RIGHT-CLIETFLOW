import type { InvoiceItem } from "./money";

export const RIGHTMETHOD_BRAND = {
  name: "RIGHTMETHOD",
  email: "partner@rightmethod.in",
  tagline: "RIGHTMETHOD — We build the right methods to scale your growth.",
  logoPath: "/assets/rightmethod-logo.png",
} as const;

export const DEFAULT_MOU_TERMS_INTRO =
  "This Memorandum of Understanding sets out the core working principles between RIGHTMETHOD and the Client for personal branding strategy, content execution, and growth.";

export type MouTermClause = {
  title: string;
  body: string;
};

export const DEFAULT_MOU_TERMS_SECTIONS: MouTermClause[] = [
  {
    title: "1. Long-Term Commitment",
    body: "Personal branding is an ongoing process, not a short-term campaign. RIGHTMETHOD does not promise overnight virality or guaranteed vanity metrics; we focus on consistent positioning, authority, and audience trust.",
  },
  {
    title: "2. Patience, Cooperation & Strategy Consistency",
    body: "Consistent execution and experimentation require time. Frequent direction changes based on short-term fluctuations undermine results; the Client agrees to trust the agreed strategy and allow sufficient time for compounding growth.",
  },
  {
    title: "3. Client Expertise & Minimal Time Input",
    body: "The Client provides authentic insights, stories, and domain expertise while RIGHTMETHOD handles research, positioning, scripting, and execution. Timely participation for recordings, approvals, and feedback is essential.",
  },
  {
    title: "4. Monthly Payment & Billing Discipline",
    body: "Payments must be cleared on or before the agreed monthly due date (with reminders sent 2 days prior). Payment obligations apply throughout the engagement regardless of short-term content metrics, unless otherwise agreed in writing.",
  },
  {
    title: "5. Mutual Respect & Process Ownership",
    body: "Both parties commit to transparent communication, constructive feedback, and professional respect for the agreed workflow and creative execution.",
  },
];

export type AgencyConfig = {
  owner_signer_name: string;
  owner_signer_title: string;
  owner_signature_data_url: string;
  gst_number: string;
  gst_percent: number;
  business_address: string;
  invoice_payment_method: string;
  invoice_template_items: InvoiceItem[];
  invoice_template_notes: string;
  invoice_due_days: number;
  mou_terms_intro: string;
  mou_terms_sections: MouTermClause[];
  mou_tagline: string;
};

export const DEFAULT_AGENCY_CONFIG: AgencyConfig = {
  owner_signer_name: "Authorized Signatory",
  owner_signer_title: "RIGHTMETHOD",
  owner_signature_data_url: "",
  gst_number: "",
  gst_percent: 18,
  business_address: "",
  invoice_payment_method: "Razorpay / UPI / Bank Transfer",
  invoice_template_items: [
    {
      description: "Personal Branding Strategy & Content Retainer",
      quantity: 1,
      unit_price: 0,
      amount: 0,
    },
  ],
  invoice_template_notes: "Thank you for choosing us!",
  invoice_due_days: 7,
  mou_terms_intro: DEFAULT_MOU_TERMS_INTRO,
  mou_terms_sections: DEFAULT_MOU_TERMS_SECTIONS,
  mou_tagline: RIGHTMETHOD_BRAND.tagline,
};

export type InvoiceMetaRecord = {
  invoice_id: string;
  subtotal_paise: number;
  gst_percent: number;
  gst_paise: number;
  gst_number: string;
  business_address: string;
  client_gst_number: string;
  payment_method: string;
};

export type MouSignatureRecord = {
  client_id: string;
  invoice_id: string | null;
  signer_name: string;
  signature_data_url: string;
  payment_amount_paise: number;
  payment_method: string;
  payment_reference: string;
  payment_status: "paid" | "submitted" | "pending";
  accepted_terms: boolean;
  signed_at: string;
};
