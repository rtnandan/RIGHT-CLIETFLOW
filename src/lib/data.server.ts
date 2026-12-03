import { randomUUID } from "node:crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";
import { DEFAULT_FORM_CONFIG, type FormTemplateConfig } from "./form-config";
import {
  DEFAULT_AGENCY_CONFIG,
  type AgencyConfig,
  type InvoiceMetaRecord,
  type MouSignatureRecord,
} from "./mou";

type Tables = Database["public"]["Tables"];
type TableName = keyof Tables;
type RowMap = { [K in TableName]: Tables[K]["Row"] };

type Store = {
  clients: RowMap["clients"][];
  invoices: RowMap["invoices"][];
  settings: RowMap["settings"][];
};

const g = globalThis as typeof globalThis & {
  __studioDeskMockStore?: Store;
  __studioDeskOnboardingPaise?: number;
  __studioDeskMouRecords?: Record<string, MouSignatureRecord>;
  __studioDeskAgencyConfig?: AgencyConfig;
  __studioDeskFormConfig?: FormTemplateConfig;
  __studioDeskCustomAnswers?: Record<string, Record<string, string>>;
  __studioDeskInvoiceMeta?: Record<string, InvoiceMetaRecord>;
};

export function getOnboardingAmountPaise(): number {
  return g.__studioDeskOnboardingPaise ?? 0;
}

export function setOnboardingAmountPaise(paise: number): void {
  g.__studioDeskOnboardingPaise = Math.max(0, Math.round(paise));
}

export function getAgencyConfig(): AgencyConfig {
  if (!g.__studioDeskAgencyConfig) {
    g.__studioDeskAgencyConfig = structuredClone(DEFAULT_AGENCY_CONFIG);
  }
  return {
    ...DEFAULT_AGENCY_CONFIG,
    ...g.__studioDeskAgencyConfig,
  };
}

export function saveAgencyConfig(next: AgencyConfig): void {
  g.__studioDeskAgencyConfig = structuredClone(next);
}

function getMouMap(): Record<string, MouSignatureRecord> {
  if (!g.__studioDeskMouRecords) {
    g.__studioDeskMouRecords = {};
  }
  return g.__studioDeskMouRecords;
}

export function saveMouRecord(record: MouSignatureRecord): void {
  getMouMap()[record.client_id] = record;
}

export function getMouRecord(clientId: string): MouSignatureRecord | null {
  return getMouMap()[clientId] ?? null;
}

export function listMouRecords(): Record<string, MouSignatureRecord> {
  return { ...getMouMap() };
}

export function getFormConfig(): FormTemplateConfig {
  if (!g.__studioDeskFormConfig) {
    g.__studioDeskFormConfig = structuredClone(DEFAULT_FORM_CONFIG);
  }
  return g.__studioDeskFormConfig;
}

export function saveFormConfig(next: FormTemplateConfig): void {
  g.__studioDeskFormConfig = structuredClone(next);
}

function getCustomAnswersMap(): Record<string, Record<string, string>> {
  if (!g.__studioDeskCustomAnswers) {
    g.__studioDeskCustomAnswers = {};
  }
  return g.__studioDeskCustomAnswers;
}

export function saveClientCustomAnswers(clientId: string, answers: Record<string, string>): void {
  getCustomAnswersMap()[clientId] = { ...answers };
}

export function getClientCustomAnswers(clientId: string): Record<string, string> {
  return { ...(getCustomAnswersMap()[clientId] ?? {}) };
}

export function listClientCustomAnswers(): Record<string, Record<string, string>> {
  return { ...getCustomAnswersMap() };
}

function getInvoiceMetaMap(): Record<string, InvoiceMetaRecord> {
  if (!g.__studioDeskInvoiceMeta) {
    g.__studioDeskInvoiceMeta = {};
  }
  return g.__studioDeskInvoiceMeta;
}

export function saveInvoiceMeta(record: InvoiceMetaRecord): void {
  getInvoiceMetaMap()[record.invoice_id] = { ...record };
}

export function getInvoiceMeta(invoiceId: string): InvoiceMetaRecord | null {
  return getInvoiceMetaMap()[invoiceId] ?? null;
}

export function listInvoiceMeta(): Record<string, InvoiceMetaRecord> {
  return { ...getInvoiceMetaMap() };
}

export function deleteInvoiceMeta(invoiceId: string): void {
  delete getInvoiceMetaMap()[invoiceId];
}

export function deleteClientExtraData(clientId: string): void {
  delete getMouMap()[clientId];
  delete getCustomAnswersMap()[clientId];
}

function getMockStore(): Store {
  if (!g.__studioDeskMockStore) {
    g.__studioDeskMockStore = {
      clients: [],
      invoices: [],
      settings: [
        {
          id: 1,
          business_name: "RIGHTMETHOD",
          business_email: "partner@rightmethod.in",
          business_phone: "",
          account_name: "",
          account_number: "",
          ifsc: "",
          bank_name: "",
          upi_id: "",
          qr_data_url: "",
        },
      ],
    };
  }
  return g.__studioDeskMockStore;
}

type QueryResult<T = unknown> = {
  data: T;
  error: { message: string } | null;
  count?: number | undefined;
};

function createMockDb() {
  const store = getMockStore();

  function makeDefaults(table: TableName, input: Record<string, unknown>): Record<string, unknown> {
    const now = new Date().toISOString();
    if (table === "clients") {
      return {
        id: randomUUID(),
        created_at: now,
        designation: "",
        purpose: "",
        vision: "",
        access_links: "",
        phone: "",
        email: "",
        deliverables: "",
        communication_channel: "",
        target_90_days: "",
        approval_hours: "",
        not_approved_action: "",
        posting_method: "",
        inspired_creators: "",
        target_audience: "",
        ...input,
      };
    }
    if (table === "invoices") {
      return {
        id: randomUUID(),
        created_at: now,
        issue_date: now.slice(0, 10),
        due_date: null,
        items: [],
        notes: "",
        paid_paise: 0,
        rzp_order_id: null,
        status: "pending",
        total_paise: 0,
        ...input,
      };
    }
    return { ...input };
  }

  function createBuilder(table: TableName) {
    let op: "select" | "insert" | "update" | "delete" = "select";
    let payload: Record<string, unknown> | null = null;
    const filters: Array<[string, unknown]> = [];
    let orderBy: { col: string; ascending: boolean } | null = null;
    let mode: "many" | "single" | "maybeSingle" = "many";
    let headOnly = false;
    let countMode = false;
    let selectCols = "*";

    const execute = (): QueryResult => {
      const rows = store[table] as Array<Record<string, unknown>>;
      const matches = (row: Record<string, unknown>) => filters.every(([k, v]) => row[k] === v);

      const project = (row: Record<string, unknown>) => {
        if (selectCols === "*") return { ...row };
        const cols = selectCols.split(",").map((c) => c.trim());
        const out: Record<string, unknown> = {};
        for (const c of cols) out[c] = row[c];
        return out;
      };

      if (op === "insert" && payload) {
        const created = makeDefaults(table, payload);
        rows.push(created);
        if (mode === "single") return { data: project(created), error: null };
        if (mode === "maybeSingle") return { data: project(created), error: null };
        return { data: [project(created)], error: null };
      }

      if (op === "update" && payload) {
        const updated: Record<string, unknown>[] = [];
        for (const row of rows) {
          if (matches(row)) {
            Object.assign(row, payload);
            updated.push(project(row));
          }
        }
        if (mode === "single") {
          return {
            data: updated[0] ?? null,
            error: updated[0] ? null : { message: "Not found" },
          };
        }
        if (mode === "maybeSingle") return { data: updated[0] ?? null, error: null };
        return { data: updated, error: null };
      }

      if (op === "delete") {
        const remaining: Record<string, unknown>[] = [];
        const deletedIds: unknown[] = [];
        for (const row of rows) {
          if (matches(row)) deletedIds.push(row["id"]);
          else remaining.push(row);
        }
        store[table] = remaining as never;
        if (table === "clients" && deletedIds.length > 0) {
          store.invoices = store.invoices.filter((inv) => !deletedIds.includes(inv.client_id));
        }
        return { data: null, error: null };
      }

      let result = rows.filter(matches);
      if (orderBy) {
        const { col, ascending } = orderBy;
        result = [...result].sort((a, b) => {
          const av = String(a[col] ?? "");
          const bv = String(b[col] ?? "");
          return ascending ? av.localeCompare(bv) : bv.localeCompare(av);
        });
      }

      if (headOnly) {
        return { data: null, count: countMode ? result.length : undefined, error: null };
      }

      const projected = result.map(project);
      if (mode === "single") {
        return projected[0]
          ? { data: projected[0], error: null }
          : { data: null, error: { message: "Not found" } };
      }
      if (mode === "maybeSingle") {
        return { data: projected[0] ?? null, error: null };
      }
      return { data: projected, count: countMode ? projected.length : undefined, error: null };
    };

    const builder = {
      select(cols = "*", opts?: { count?: string; head?: boolean }) {
        selectCols = cols;
        if (opts?.count) countMode = true;
        if (opts?.head) headOnly = true;
        return builder;
      },
      insert(data: Record<string, unknown>) {
        op = "insert";
        payload = data;
        return builder;
      },
      update(data: Record<string, unknown>) {
        op = "update";
        payload = data;
        return builder;
      },
      delete() {
        op = "delete";
        return builder;
      },
      eq(col: string, val: unknown) {
        filters.push([col, val]);
        return builder;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        orderBy = { col, ascending: opts?.ascending ?? true };
        return builder;
      },
      single() {
        mode = "single";
        return builder;
      },
      maybeSingle() {
        mode = "maybeSingle";
        return builder;
      },
      then<TResult1 = QueryResult, TResult2 = never>(
        onfulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
        onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
      ) {
        return Promise.resolve().then(execute).then(onfulfilled, onrejected);
      },
    };

    return builder;
  }

  return {
    from(table: TableName) {
      return createBuilder(table);
    },
  };
}

const hasSupabaseAdmin = Boolean(
  process.env["SUPABASE_URL"] && process.env["SUPABASE_SERVICE_ROLE_KEY"],
);

if (!hasSupabaseAdmin) {
  console.warn(
    "[AI Studio] SUPABASE_SERVICE_ROLE_KEY not set — using in-memory store for clients, invoices & settings",
  );
}

export const db: typeof supabaseAdmin = hasSupabaseAdmin
  ? supabaseAdmin
  : (createMockDb() as unknown as typeof supabaseAdmin);

export async function nextInvoiceNumber() {
  const { count } = await db.from("invoices").select("id", { count: "exact", head: true });
  const year = new Date().getFullYear();
  return `INV-${year}-${String((count ?? 0) + 1).padStart(3, "0")}`;
}
