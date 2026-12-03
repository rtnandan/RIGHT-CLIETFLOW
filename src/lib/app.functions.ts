import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  claimAdminPassword,
  getAdminSession,
  getAuthStatus,
  isAdmin,
  passwordMatches,
  requireAdmin,
} from "./gate.server";
import {
  db,
  deleteClientExtraData,
  deleteInvoiceMeta,
  getAgencyConfig,
  getClientCustomAnswers,
  getFormConfig,
  getInvoiceMeta,
  getMouRecord,
  getOnboardingAmountPaise,
  listClientCustomAnswers,
  listInvoiceMeta,
  listMouRecords,
  nextInvoiceNumber,
  saveAgencyConfig,
  saveClientCustomAnswers,
  saveFormConfig,
  saveInvoiceMeta,
  saveMouRecord,
  setOnboardingAmountPaise,
} from "./data.server";
import {
  BUILTIN_CLIENT_FIELD_IDS,
  DEFAULT_FORM_CONFIG,
  type FormQuestionConfig,
  type FormTemplateConfig,
} from "./form-config";
import { calculateGstBreakdown, normalizeInvoiceItem, type InvoiceItem } from "./money";
import {
  createRazorpayOrder,
  isRazorpayConfigured,
  verifyRazorpaySignature,
} from "./razorpay.server";

function sanitizeQrDataUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    // fall through
  }
  throw new Error("QR code must be a PNG, JPEG, WebP, or GIF image or a valid http(s) URL.");
}

function sanitizeImageDataUrl(value: string, allowEmpty = false): string {
  const trimmed = value.trim();
  if (!trimmed && allowEmpty) return "";
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  throw new Error("Signature must be a PNG, JPEG, or WebP image.");
}

function computeDueDate(days: number): string | null {
  if (!days || days <= 0) return null;
  const d = new Date(Date.now() + days * 86_400_000);
  return d.toISOString().slice(0, 10);
}

const flexibleIntakeSchema = z.object({
  name: z.string().trim().min(1).max(200),
  designation: z.string().trim().max(200).optional().default(""),
  phone: z.string().trim().max(40).optional().default(""),
  email: z.string().trim().max(200).optional().default(""),
  purpose: z.array(z.string().trim().min(1).max(120)).max(20).optional().default([]),
  communication_channel: z.string().trim().max(200).optional().default(""),
  target_90_days: z.string().trim().max(3000).optional().default(""),
  approval_hours: z.string().trim().max(40).optional().default(""),
  not_approved_action: z.string().trim().max(2000).optional().default(""),
  posting_method: z.string().trim().max(200).optional().default(""),
  inspired_creators: z.string().trim().max(1500).optional().default(""),
  target_audience: z.string().trim().max(3000).optional().default(""),
  deliverables: z.string().trim().max(3000).optional().default(""),
  custom_answers: z.record(z.string().max(100), z.string().trim().max(3000)).optional().default({}),
});

type FlexibleIntakeInput = z.infer<typeof flexibleIntakeSchema>;

function extractAndValidateCustomAnswers(
  data: FlexibleIntakeInput,
  formConfig: FormTemplateConfig,
  enforceRequired: boolean,
): Record<string, string> {
  const customAnswers: Record<string, string> = {};
  const allowedCustomIds = new Set(
    formConfig.questions.filter((q) => !q.builtin && q.enabled).map((q) => q.id),
  );

  for (const [k, v] of Object.entries(data.custom_answers ?? {})) {
    if (allowedCustomIds.has(k) && v.trim()) {
      customAnswers[k] = v.trim();
    }
  }

  if (enforceRequired) {
    for (const q of formConfig.questions) {
      if (!q.enabled || !q.required) continue;
      if (q.builtin) {
        if (q.id === "purpose") {
          if (data.purpose.length === 0) {
            throw new Error(`Please select at least one option for "${q.label}".`);
          }
          continue;
        }
        const raw = data[q.id as keyof Omit<FlexibleIntakeInput, "purpose" | "custom_answers">];
        if (!String(raw ?? "").trim()) {
          throw new Error(`Please fill in "${q.label}".`);
        }
      } else if (!customAnswers[q.id]) {
        throw new Error(`Please fill in "${q.label}".`);
      }
    }
  }

  return customAnswers;
}

export const getPublicFormConfig = createServerFn({ method: "GET" }).handler(async () =>
  getFormConfig(),
);

export const getOnboardingPaymentContext = createServerFn({ method: "GET" }).handler(async () => {
  const { data: settings } = await db.from("settings").select("*").eq("id", 1).single();
  return {
    settings: settings ?? null,
    defaultAmountPaise: getOnboardingAmountPaise(),
    razorpayConfigured: isRazorpayConfigured(),
    agencyConfig: getAgencyConfig(),
  };
});

export const submitOnboarding = createServerFn({ method: "POST" })
  .inputValidator((d) => flexibleIntakeSchema.parse(d))
  .handler(async ({ data }) => {
    const formConfig = getFormConfig();
    const customAnswers = extractAndValidateCustomAnswers(data, formConfig, true);
    const { purpose, custom_answers: _ignored, ...client } = data;
    const { data: createdClient, error } = await db
      .from("clients")
      .insert({
        ...client,
        purpose: purpose.join(", "),
      })
      .select("*")
      .single();
    if (error || !createdClient) throw new Error("Could not save your details");

    if (Object.keys(customAnswers).length > 0) {
      saveClientCustomAnswers(createdClient.id, customAnswers);
    }

    const defaultAmountPaise = getOnboardingAmountPaise();
    const agencyConfig = getAgencyConfig();
    let invoiceId: string | null = null;
    let invoiceNumber: string | null = null;
    let invoiceTotalPaise = 0;

    if (defaultAmountPaise > 0) {
      const number = await nextInvoiceNumber();
      const templateDesc =
        agencyConfig.invoice_template_items[0]?.description || "Personal branding onboarding";
      const gst = calculateGstBreakdown(defaultAmountPaise, agencyConfig.gst_percent);
      const { data: inv } = await db
        .from("invoices")
        .insert({
          client_id: createdClient.id,
          items: [
            {
              description: templateDesc,
              quantity: 1,
              unit_price: defaultAmountPaise,
              amount: defaultAmountPaise,
            },
          ],
          total_paise: gst.totalPaise,
          due_date: computeDueDate(agencyConfig.invoice_due_days),
          notes: agencyConfig.invoice_template_notes || "Thank you for choosing us!",
          number,
        })
        .select("id")
        .single();
      invoiceId = inv?.id ?? null;
      invoiceNumber = inv?.id ? number : null;
      invoiceTotalPaise = gst.totalPaise;
      if (inv?.id) {
        saveInvoiceMeta({
          invoice_id: inv.id,
          subtotal_paise: gst.subtotalPaise,
          gst_percent: gst.gstPercent,
          gst_paise: gst.gstPaise,
          gst_number: agencyConfig.gst_number,
          business_address: agencyConfig.business_address,
          client_gst_number: "",
          payment_method: agencyConfig.invoice_payment_method,
        });
      }
    }

    const { data: settings } = await db.from("settings").select("*").eq("id", 1).single();

    return {
      ok: true,
      clientId: createdClient.id,
      client: createdClient,
      customAnswers,
      formConfig,
      invoiceId,
      invoiceNumber,
      defaultAmountPaise,
      invoiceTotalPaise,
      gstPercent: agencyConfig.gst_percent,
      settings: settings ?? null,
      razorpayConfigured: isRazorpayConfigured(),
      agencyConfig,
    };
  });

export const createOnboardingInvoice = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        client_id: z.string().uuid(),
        amount_paise: z.number().int().min(100).max(100_000_000),
        description: z.string().trim().min(1).max(300).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { data: client } = await db
      .from("clients")
      .select("id")
      .eq("id", data.client_id)
      .maybeSingle();
    if (!client) throw new Error("Client record not found");

    const configuredAmount = getOnboardingAmountPaise();
    const agencyConfig = getAgencyConfig();
    const basePaise = configuredAmount > 0 ? configuredAmount : data.amount_paise;
    const gst = calculateGstBreakdown(basePaise, agencyConfig.gst_percent);
    const number = await nextInvoiceNumber();
    const itemDesc =
      data.description ||
      agencyConfig.invoice_template_items[0]?.description ||
      "Personal branding onboarding";

    const { data: row, error } = await db
      .from("invoices")
      .insert({
        client_id: data.client_id,
        items: [
          {
            description: itemDesc,
            quantity: 1,
            unit_price: basePaise,
            amount: basePaise,
          },
        ],
        total_paise: gst.totalPaise,
        due_date: computeDueDate(agencyConfig.invoice_due_days),
        notes: agencyConfig.invoice_template_notes || "Thank you for choosing us!",
        number,
      })
      .select("id")
      .single();
    if (error || !row) throw new Error("Could not create invoice");

    saveInvoiceMeta({
      invoice_id: row.id,
      subtotal_paise: gst.subtotalPaise,
      gst_percent: gst.gstPercent,
      gst_paise: gst.gstPaise,
      gst_number: agencyConfig.gst_number,
      business_address: agencyConfig.business_address,
      client_gst_number: "",
      payment_method: agencyConfig.invoice_payment_method,
    });

    return {
      id: row.id,
      number,
      total_paise: gst.totalPaise,
      subtotal_paise: gst.subtotalPaise,
      gst_paise: gst.gstPaise,
      gst_percent: gst.gstPercent,
    };
  });

export const generateInvoiceFromTemplate = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        client_id: z.string().uuid(),
        existing_invoice_id: z.string().uuid().nullable().optional(),
        amount_paise: z.number().int().min(0).max(100_000_000).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { data: client } = await db
      .from("clients")
      .select("id, name, deliverables")
      .eq("id", data.client_id)
      .maybeSingle();
    if (!client) throw new Error("Client record not found");

    const agencyConfig = getAgencyConfig();
    if (data.existing_invoice_id) {
      const { data: existing } = await db
        .from("invoices")
        .select("id, number")
        .eq("id", data.existing_invoice_id)
        .eq("client_id", client.id)
        .maybeSingle();
      if (existing) {
        return { id: existing.id, number: existing.number };
      }
    }

    const templateItems = agencyConfig.invoice_template_items
      .filter((i) => i.description.trim())
      .map((i) => normalizeInvoiceItem(i));
    const templateSum = templateItems.reduce((s, i) => s + i.amount, 0);
    const configuredAmount = getOnboardingAmountPaise();
    const fallbackAmount = configuredAmount > 0 ? configuredAmount : (data.amount_paise ?? 0);

    const items =
      templateItems.length > 0 && templateSum > 0
        ? templateItems
        : [
            {
              description:
                templateItems[0]?.description ||
                client.deliverables ||
                "Personal Branding Strategy & Content Retainer",
              quantity: 1,
              unit_price: fallbackAmount,
              amount: fallbackAmount,
            },
          ];

    const subtotal = items.reduce((s, i) => s + i.amount, 0);
    const gst = calculateGstBreakdown(subtotal, agencyConfig.gst_percent);
    const number = await nextInvoiceNumber();

    const { data: row, error } = await db
      .from("invoices")
      .insert({
        client_id: client.id,
        items,
        total_paise: gst.totalPaise,
        due_date: computeDueDate(agencyConfig.invoice_due_days),
        notes: agencyConfig.invoice_template_notes,
        number,
      })
      .select("id")
      .single();
    if (error || !row) throw new Error("Could not generate invoice");

    saveInvoiceMeta({
      invoice_id: row.id,
      subtotal_paise: gst.subtotalPaise,
      gst_percent: gst.gstPercent,
      gst_paise: gst.gstPaise,
      gst_number: agencyConfig.gst_number,
      business_address: agencyConfig.business_address,
      client_gst_number: "",
      payment_method: agencyConfig.invoice_payment_method,
    });

    return { id: row.id, number };
  });

export const submitManualPaymentReference = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        invoice_id: z.string().uuid(),
        reference: z.string().trim().min(2).max(120),
        method: z.enum(["UPI / QR", "Bank Transfer", "Cash / Other"]).default("UPI / QR"),
        amount_paise: z.number().int().min(100).max(100_000_000).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { data: inv } = await db
      .from("invoices")
      .select("id, number, total_paise, notes, status")
      .eq("id", data.invoice_id)
      .maybeSingle();
    if (!inv) throw new Error("Invoice not found");

    const amountPaise = data.amount_paise ?? inv.total_paise;
    const amountNote = amountPaise ? ` · ₹${(amountPaise / 100).toLocaleString("en-IN")}` : "";
    const entry = `[Manual payment submitted (${data.method}) · Ref: ${data.reference}${amountNote}]`;
    const nextNotes = inv.notes ? `${inv.notes}\n${entry}` : entry;

    const { error } = await db
      .from("invoices")
      .update({
        notes: nextNotes,
        status: inv.status === "paid" ? "paid" : "verification_pending",
      })
      .eq("id", inv.id);
    if (error) throw new Error("Could not record payment reference");

    const existingMeta = getInvoiceMeta(inv.id);
    if (existingMeta) {
      saveInvoiceMeta({ ...existingMeta, payment_method: data.method });
    }

    return {
      ok: true,
      invoiceNumber: inv.number,
      amountPaise,
    };
  });

export const createInvoiceRazorpayOrder = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ invoice_id: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    if (!isRazorpayConfigured()) {
      return { configured: false as const };
    }

    const { data: inv } = await db
      .from("invoices")
      .select("*")
      .eq("id", data.invoice_id)
      .maybeSingle();
    if (!inv) throw new Error("Invoice not found");

    const duePaise = Math.max(inv.total_paise - inv.paid_paise, 0);
    if (duePaise <= 0) throw new Error("Invoice is already paid");

    const [{ data: client }, { data: settings }] = await Promise.all([
      db.from("clients").select("name, email, phone").eq("id", inv.client_id).maybeSingle(),
      db.from("settings").select("business_name").eq("id", 1).single(),
    ]);

    const order = await createRazorpayOrder({
      amountPaise: duePaise,
      receipt: inv.number,
      notes: { invoice_id: inv.id, invoice_number: inv.number },
    });

    await db.from("invoices").update({ rzp_order_id: order.id }).eq("id", inv.id);

    return {
      configured: true as const,
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId: order.keyId,
      businessName: settings?.business_name || "RIGHTMETHOD",
      invoiceNumber: inv.number,
      prefill: {
        name: client?.name ?? "",
        email: client?.email ?? "",
        contact: client?.phone ?? "",
      },
    };
  });

export const verifyInvoiceRazorpayPayment = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        invoice_id: z.string().uuid(),
        razorpay_order_id: z.string().trim().min(1).max(100),
        razorpay_payment_id: z.string().trim().min(1).max(100),
        razorpay_signature: z.string().trim().min(1).max(200),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { data: inv } = await db
      .from("invoices")
      .select("*")
      .eq("id", data.invoice_id)
      .maybeSingle();
    if (!inv) throw new Error("Invoice not found");
    if (!inv.rzp_order_id || inv.rzp_order_id !== data.razorpay_order_id) {
      throw new Error("Order mismatch");
    }

    const valid = verifyRazorpaySignature({
      orderId: data.razorpay_order_id,
      paymentId: data.razorpay_payment_id,
      signature: data.razorpay_signature,
    });
    if (!valid) throw new Error("Invalid payment signature");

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
    if (error) throw new Error("Could not update invoice status");

    const existingMeta = getInvoiceMeta(inv.id);
    if (existingMeta) {
      saveInvoiceMeta({ ...existingMeta, payment_method: "Razorpay" });
    }

    return {
      ok: true,
      paidPaise: inv.total_paise,
      invoiceNumber: inv.number,
    };
  });

export const submitMouAgreement = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        client_id: z.string().uuid(),
        invoice_id: z.string().uuid().nullable(),
        signer_name: z.string().trim().min(1).max(200),
        signature_data_url: z.string().max(1_500_000),
        accepted_terms: z.literal(true),
        payment_amount_paise: z.number().int().min(0).max(100_000_000),
        payment_method: z.string().trim().max(100),
        payment_reference: z.string().trim().max(200),
        payment_status: z.enum(["paid", "submitted", "pending"]),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { data: client } = await db
      .from("clients")
      .select("id")
      .eq("id", data.client_id)
      .maybeSingle();
    if (!client) throw new Error("Client record not found");

    const safeSig = sanitizeImageDataUrl(data.signature_data_url, false);
    const signedAt = new Date().toISOString();

    let verifiedAmount = data.payment_amount_paise;
    let verifiedStatus = data.payment_status;
    if (data.invoice_id) {
      const { data: inv } = await db
        .from("invoices")
        .select("id, total_paise, paid_paise, status, notes")
        .eq("id", data.invoice_id)
        .eq("client_id", data.client_id)
        .maybeSingle();
      if (inv) {
        if (inv.paid_paise > 0) {
          verifiedAmount = inv.paid_paise;
          verifiedStatus = "paid";
        } else {
          verifiedAmount = inv.total_paise;
        }
        const signedNote = `[MOU signed by ${data.signer_name} on ${signedAt.slice(0, 10)}]`;
        const nextNotes = inv.notes ? `${inv.notes}\n${signedNote}` : signedNote;
        await db.from("invoices").update({ notes: nextNotes }).eq("id", inv.id);
      }
    }

    saveMouRecord({
      client_id: data.client_id,
      invoice_id: data.invoice_id,
      signer_name: data.signer_name,
      signature_data_url: safeSig,
      payment_amount_paise: verifiedAmount,
      payment_method: data.payment_method,
      payment_reference: data.payment_reference,
      payment_status: verifiedStatus,
      accepted_terms: true,
      signed_at: signedAt,
    });

    return { ok: true, signedAt };
  });

export const getPublicMou = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ clientId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const { data: client } = await db
      .from("clients")
      .select("*")
      .eq("id", data.clientId)
      .maybeSingle();
    if (!client) return null;

    const [{ data: invoices }, { data: settings }] = await Promise.all([
      db
        .from("invoices")
        .select("*")
        .eq("client_id", client.id)
        .order("created_at", { ascending: false }),
      db.from("settings").select("*").eq("id", 1).single(),
    ]);

    const mou = getMouRecord(client.id);
    const latestInvoice = invoices?.[0] ?? null;

    return {
      client,
      invoice: latestInvoice,
      mou,
      settings: settings ?? null,
      agencyConfig: getAgencyConfig(),
      formConfig: getFormConfig(),
      customAnswers: getClientCustomAnswers(client.id),
    };
  });

export const getLoginStatus = createServerFn({ method: "GET" }).handler(async () =>
  getAuthStatus(),
);

export const claimOwnerPassword = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ password: z.string().min(6).max(200) }).parse(d))
  .handler(async ({ data }) => {
    const claimed = claimAdminPassword(data.password);
    if (!claimed) return { ok: false };
    const s = await getAdminSession();
    await s.update({ admin: true });
    return { ok: true };
  });

export const login = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ password: z.string().max(200) }).parse(d))
  .handler(async ({ data }) => {
    if (!passwordMatches(data.password)) return { ok: false };
    const s = await getAdminSession();
    await s.update({ admin: true });
    return { ok: true };
  });

export const logout = createServerFn({ method: "POST" }).handler(async () => {
  const s = await getAdminSession();
  await s.clear();
  return { ok: true };
});

export const checkAdmin = createServerFn({ method: "GET" }).handler(async () => ({
  admin: await isAdmin(),
}));

export const getDashboard = createServerFn({ method: "GET" }).handler(async () => {
  await requireAdmin();
  const [clients, invoices, settings] = await Promise.all([
    db.from("clients").select("*").order("created_at", { ascending: false }),
    db.from("invoices").select("*").order("created_at", { ascending: false }),
    db.from("settings").select("*").eq("id", 1).single(),
  ]);
  if (clients.error || invoices.error || settings.error) throw new Error("Could not load data");
  return {
    clients: clients.data,
    invoices: invoices.data.map((i) => ({ ...i, items: i.items as unknown as InvoiceItem[] })),
    settings: settings.data,
    onboardingAmountPaise: getOnboardingAmountPaise(),
    razorpayConfigured: isRazorpayConfigured(),
    mouRecords: listMouRecords(),
    agencyConfig: getAgencyConfig(),
    formConfig: getFormConfig(),
    customAnswersByClient: listClientCustomAnswers(),
    invoiceMetaById: listInvoiceMeta(),
  };
});

export const createClientByAdmin = createServerFn({ method: "POST" })
  .inputValidator((d) => flexibleIntakeSchema.parse(d))
  .handler(async ({ data }) => {
    await requireAdmin();
    const formConfig = getFormConfig();
    const customAnswers = extractAndValidateCustomAnswers(data, formConfig, false);
    const { purpose, custom_answers: _ignored, ...client } = data;
    const { data: row, error } = await db
      .from("clients")
      .insert({
        ...client,
        purpose: purpose.join(", "),
      })
      .select("id")
      .single();
    if (error || !row) throw new Error("Could not add client");
    if (Object.keys(customAnswers).length > 0) {
      saveClientCustomAnswers(row.id, customAnswers);
    }
    return { id: row.id };
  });

export const updateClientByAdmin = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        id: z.string().uuid(),
        client: flexibleIntakeSchema,
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    await requireAdmin();
    const formConfig = getFormConfig();
    const customAnswers = extractAndValidateCustomAnswers(data.client, formConfig, false);
    const { purpose, custom_answers: _ignored, ...rest } = data.client;
    const { error } = await db
      .from("clients")
      .update({
        ...rest,
        purpose: purpose.join(", "),
      })
      .eq("id", data.id);
    if (error) throw new Error("Could not update client");
    saveClientCustomAnswers(data.id, customAnswers);
    return { ok: true };
  });

export const createInvoice = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        client_id: z.string().uuid(),
        items: z
          .array(
            z.object({
              description: z.string().trim().min(1).max(300),
              amount: z.number().int().min(0),
              quantity: z.number().int().min(1).max(10_000).optional(),
              unit_price: z.number().int().min(0).optional(),
            }),
          )
          .min(1)
          .max(50),
        due_date: z.string().max(20).nullable(),
        notes: z.string().max(2000),
        gst_percent: z.number().min(0).max(100).optional(),
        client_gst_number: z.string().trim().max(40).optional(),
        payment_method: z.string().trim().max(100).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    await requireAdmin();
    const agencyConfig = getAgencyConfig();
    const normalizedItems = data.items.map((it) => normalizeInvoiceItem(it));
    const subtotal = normalizedItems.reduce((s, i) => s + i.amount, 0);
    const gst = calculateGstBreakdown(subtotal, data.gst_percent ?? agencyConfig.gst_percent);
    const number = await nextInvoiceNumber();
    const { data: row, error } = await db
      .from("invoices")
      .insert({
        client_id: data.client_id,
        items: normalizedItems,
        total_paise: gst.totalPaise,
        due_date: data.due_date || null,
        notes: data.notes,
        number,
      })
      .select("id")
      .single();
    if (error || !row) throw new Error("Could not create invoice");

    saveInvoiceMeta({
      invoice_id: row.id,
      subtotal_paise: gst.subtotalPaise,
      gst_percent: gst.gstPercent,
      gst_paise: gst.gstPaise,
      gst_number: agencyConfig.gst_number,
      business_address: agencyConfig.business_address,
      client_gst_number: (data.client_gst_number ?? "").trim().toUpperCase(),
      payment_method: data.payment_method?.trim() || agencyConfig.invoice_payment_method,
    });

    return { id: row.id };
  });

export const recordPayment = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ id: z.string().uuid(), paid_paise: z.number().int().min(0) }).parse(d),
  )
  .handler(async ({ data }) => {
    await requireAdmin();
    const { error } = await db
      .from("invoices")
      .update({ paid_paise: data.paid_paise })
      .eq("id", data.id);
    if (error) throw new Error("Could not update payment");
    return { ok: true };
  });

export const deleteRecord = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ table: z.enum(["clients", "invoices"]), id: z.string().uuid() }).parse(d),
  )
  .handler(async ({ data }) => {
    await requireAdmin();
    const { error } = await db.from(data.table).delete().eq("id", data.id);
    if (error) throw new Error("Could not delete");
    if (data.table === "clients") {
      deleteClientExtraData(data.id);
    } else if (data.table === "invoices") {
      deleteInvoiceMeta(data.id);
    }
    return { ok: true };
  });

export const saveSettings = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        business_name: z.string().max(200),
        business_email: z.string().max(200),
        business_phone: z.string().max(40),
        account_name: z.string().max(200),
        account_number: z.string().max(40),
        ifsc: z.string().max(20),
        bank_name: z.string().max(200),
        upi_id: z.string().max(100),
        qr_data_url: z.string().max(1_500_000),
        onboarding_amount_paise: z.number().int().min(0).max(100_000_000).optional(),
        gst_number: z.string().trim().max(40).optional(),
        gst_percent: z.number().min(0).max(100).optional(),
        business_address: z.string().trim().max(500).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    await requireAdmin();
    const {
      onboarding_amount_paise,
      qr_data_url,
      gst_number,
      gst_percent,
      business_address,
      ...rest
    } = data;
    const safeQr = sanitizeQrDataUrl(qr_data_url);
    if (typeof onboarding_amount_paise === "number") {
      setOnboardingAmountPaise(onboarding_amount_paise);
    }
    if (
      typeof gst_number === "string" ||
      typeof gst_percent === "number" ||
      typeof business_address === "string"
    ) {
      const currentAgency = getAgencyConfig();
      saveAgencyConfig({
        ...currentAgency,
        ...(typeof gst_number === "string" ? { gst_number: gst_number.toUpperCase() } : {}),
        ...(typeof gst_percent === "number" ? { gst_percent } : {}),
        ...(typeof business_address === "string" ? { business_address } : {}),
      });
    }
    const { error } = await db
      .from("settings")
      .update({ ...rest, qr_data_url: safeQr })
      .eq("id", 1);
    if (error) throw new Error("Could not save settings");
    return { ok: true };
  });

export const saveAgencyTemplates = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        owner_signer_name: z.string().trim().min(1).max(200),
        owner_signer_title: z.string().trim().min(1).max(200),
        owner_signature_data_url: z.string().max(1_500_000),
        gst_number: z.string().trim().max(40).optional().default(""),
        gst_percent: z.number().min(0).max(100).optional().default(18),
        business_address: z.string().trim().max(500).optional().default(""),
        invoice_payment_method: z
          .string()
          .trim()
          .max(120)
          .optional()
          .default("Razorpay / UPI / Bank Transfer"),
        invoice_template_items: z
          .array(
            z.object({
              description: z.string().trim().min(1).max(300),
              amount: z.number().int().min(0).max(100_000_000),
              quantity: z.number().int().min(1).max(10_000).optional(),
              unit_price: z.number().int().min(0).max(100_000_000).optional(),
            }),
          )
          .min(1)
          .max(50),
        invoice_template_notes: z.string().max(2000),
        invoice_due_days: z.number().int().min(0).max(365),
        mou_terms_intro: z.string().trim().min(1).max(2000),
        mou_terms_sections: z
          .array(
            z.object({
              title: z.string().trim().min(1).max(200),
              body: z.string().trim().min(1).max(2000),
            }),
          )
          .min(1)
          .max(20),
        mou_tagline: z.string().trim().min(1).max(300),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    await requireAdmin();
    const safeOwnerSig = sanitizeImageDataUrl(data.owner_signature_data_url, true);
    saveAgencyConfig({
      ...data,
      gst_number: data.gst_number.trim().toUpperCase(),
      invoice_template_items: data.invoice_template_items.map((it) => normalizeInvoiceItem(it)),
      owner_signature_data_url: safeOwnerSig,
    });
    return { ok: true };
  });

const formQuestionSchema = z.object({
  id: z.string().trim().min(1).max(80),
  label: z.string().trim().min(1).max(300),
  type: z.enum(["text", "textarea", "number", "email", "tel", "checkbox_group", "radio_group"]),
  placeholder: z.string().trim().max(300).default(""),
  required: z.boolean(),
  enabled: z.boolean(),
  options: z.array(z.string().trim().min(1).max(120)).max(30).default([]),
  builtin: z.boolean(),
  section: z.enum(["profile", "strategy"]),
  width: z.enum(["half", "full"]),
});

export const saveFormTemplate = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        form_title: z.string().trim().min(1).max(200),
        form_subtitle: z.string().trim().max(500).default(""),
        submit_button_label: z.string().trim().min(1).max(120),
        questions: z.array(formQuestionSchema).min(1).max(50),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    await requireAdmin();
    const seenIds = new Set<string>();
    const normalized: FormQuestionConfig[] = data.questions.map((q) => {
      const isBuiltin = BUILTIN_CLIENT_FIELD_IDS.has(q.id);
      let id = q.id.replace(/[^a-zA-Z0-9_-]/g, "_");
      if (!isBuiltin && (!id || seenIds.has(id))) {
        id = `q_${globalThis.crypto.randomUUID().slice(0, 8)}`;
      }
      seenIds.add(id);

      const cleanOptions = Array.from(new Set(q.options.map((opt) => opt.trim()).filter(Boolean)));

      if ((q.type === "checkbox_group" || q.type === "radio_group") && cleanOptions.length === 0) {
        throw new Error(`Add at least one option for "${q.label}".`);
      }

      return {
        ...q,
        id,
        builtin: isBuiltin,
        enabled: id === "name" ? true : q.enabled,
        required: id === "name" ? true : q.required,
        options: cleanOptions,
      };
    });

    if (!normalized.some((q) => q.id === "name")) {
      const defaultName = DEFAULT_FORM_CONFIG.questions[0];
      if (defaultName) {
        normalized.unshift({ ...defaultName });
      }
    }

    saveFormConfig({
      form_title: data.form_title,
      form_subtitle: data.form_subtitle,
      submit_button_label: data.submit_button_label,
      questions: normalized,
    });
    return { ok: true };
  });

export const resetFormTemplate = createServerFn({ method: "POST" }).handler(async () => {
  await requireAdmin();
  saveFormConfig(structuredClone(DEFAULT_FORM_CONFIG));
  return { ok: true };
});

export const getPublicInvoice = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const { data: inv } = await db.from("invoices").select("*").eq("id", data.id).maybeSingle();
    if (!inv) return null;
    const [{ data: client }, { data: settings }] = await Promise.all([
      db.from("clients").select("name, designation, email, phone").eq("id", inv.client_id).single(),
      db.from("settings").select("*").eq("id", 1).single(),
    ]);
    return {
      invoice: { ...inv, items: inv.items as unknown as InvoiceItem[] },
      client,
      settings,
      razorpayConfigured: isRazorpayConfigured(),
      agencyConfig: getAgencyConfig(),
      invoiceMeta: getInvoiceMeta(inv.id),
    };
  });
