import {
  createFileRoute,
  Link,
  redirect,
  useNavigate,
  useRouter,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { queryOptions, useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { SignaturePad } from "@/components/signature-pad";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  checkAdmin,
  createClientByAdmin,
  createInvoice,
  deleteRecord,
  generateInvoiceFromTemplate,
  getDashboard,
  logout,
  recordPayment,
  resetFormTemplate,
  saveAgencyTemplates,
  saveFormTemplate,
  saveSettings,
  updateClientByAdmin,
} from "@/lib/app.functions";
import {
  DEFAULT_FORM_CONFIG,
  type FormQuestionConfig,
  type FormQuestionType,
  type FormSection,
} from "@/lib/form-config";
import {
  calculateGstBreakdown,
  formatINR,
  invoiceStatus,
  normalizeInvoiceItem,
  rupeesToPaise,
} from "@/lib/money";
import { RIGHTMETHOD_BRAND, type MouTermClause } from "@/lib/mou";
import { personalBrandingGoals } from "@/lib/onboarding";

const dashQuery = queryOptions({ queryKey: ["dashboard"], queryFn: () => getDashboard() });

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [
      { title: "Dashboard — RIGHTMETHOD" },
      { name: "description", content: "Clients, invoices, templates and payments." },
      { property: "og:title", content: "Dashboard — RIGHTMETHOD" },
      { property: "og:description", content: "Clients, invoices, templates and payments." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  beforeLoad: async () => {
    const { admin } = await checkAdmin();
    if (!admin) throw redirect({ to: "/login" });
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(dashQuery),
  errorComponent: AdminError,
  notFoundComponent: () => <p className="p-8">Not found</p>,
  component: Admin,
});

function AdminError({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <div className="p-8">
      <p className="text-destructive">
        {error instanceof Error ? error.message : "Something went wrong"}
      </p>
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

type Dash = Awaited<ReturnType<typeof getDashboard>>;

function Admin() {
  const { data } = useSuspenseQuery(dashQuery);
  const doLogout = useServerFn(logout);
  const navigate = useNavigate();
  const total = data.invoices.reduce((s, i) => s + i.total_paise, 0);
  const paid = data.invoices.reduce((s, i) => s + i.paid_paise, 0);

  return (
    <main className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link to="/" className="flex items-center gap-3">
            <img
              src={RIGHTMETHOD_BRAND.logoPath}
              alt={RIGHTMETHOD_BRAND.name}
              className="h-5 w-auto object-contain"
            />
          </Link>
          <Button
            variant="ghost"
            size="sm"
            onClick={async () => {
              await doLogout();
              await navigate({ to: "/login" });
            }}
          >
            Log out
          </Button>
        </div>
      </header>
      <div className="mx-auto max-w-6xl px-6 py-8">
        <div className="grid gap-4 sm:grid-cols-4">
          <Stat label="Clients" value={String(data.clients.length)} />
          <Stat label="Invoiced" value={formatINR(total)} />
          <Stat label="Received" value={formatINR(paid)} />
          <Stat label="Outstanding" value={formatINR(total - paid)} highlight />
        </div>
        <Tabs defaultValue="payments" className="mt-8">
          <TabsList className="flex-wrap">
            <TabsTrigger value="payments">Payment tracker</TabsTrigger>
            <TabsTrigger value="clients">Clients</TabsTrigger>
            <TabsTrigger value="form">Client form</TabsTrigger>
            <TabsTrigger value="settings">Bank, QR & Razorpay</TabsTrigger>
            <TabsTrigger value="templates">Signature & Templates</TabsTrigger>
          </TabsList>
          <TabsContent value="payments">
            <Payments data={data} />
          </TabsContent>
          <TabsContent value="clients">
            <Clients data={data} />
          </TabsContent>
          <TabsContent value="form">
            <FormEditor formConfig={data.formConfig} />
          </TabsContent>
          <TabsContent value="settings">
            <Settings
              settings={data.settings}
              agencyConfig={data.agencyConfig}
              onboardingAmountPaise={data.onboardingAmountPaise}
              razorpayConfigured={data.razorpayConfigured}
            />
          </TabsContent>
          <TabsContent value="templates">
            <TemplatesEditor config={data.agencyConfig} />
          </TabsContent>
        </Tabs>
      </div>
    </main>
  );
}

function Stat({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div
      className={`rounded-xl border p-5 ${highlight ? "bg-primary text-primary-foreground" : "bg-card"}`}
    >
      <p className={`text-sm ${highlight ? "" : "text-muted-foreground"}`}>{label}</p>
      <p className="mt-1 font-display text-2xl font-bold">{value}</p>
    </div>
  );
}

function useRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ["dashboard"] });
}

function StatusBadge({ total, paid, status }: { total: number; paid: number; status?: string }) {
  const s = invoiceStatus(total, paid);
  if (s === "pending" && status === "verification_pending") {
    return <Badge className="bg-warning text-foreground">Reference sent</Badge>;
  }
  const cls =
    s === "paid"
      ? "bg-success text-primary-foreground"
      : s === "partial"
        ? "bg-warning text-foreground"
        : "bg-muted text-muted-foreground";
  return (
    <Badge className={cls}>
      {s === "paid" ? "Paid" : s === "partial" ? "Partly paid" : "Pending"}
    </Badge>
  );
}

function DeleteButton({ onConfirm }: { onConfirm: () => void }) {
  const [confirming, setConfirming] = useState(false);
  if (confirming) {
    return (
      <span className="inline-flex items-center gap-1">
        <Button
          size="sm"
          variant="destructive"
          onClick={() => {
            setConfirming(false);
            onConfirm();
          }}
        >
          Confirm
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
          Cancel
        </Button>
      </span>
    );
  }
  return (
    <Button size="sm" variant="ghost" onClick={() => setConfirming(true)}>
      Delete
    </Button>
  );
}

function Payments({ data }: { data: Dash }) {
  const refresh = useRefresh();
  const pay = useServerFn(recordPayment);
  const del = useServerFn(deleteRecord);
  const payM = useMutation({
    mutationFn: pay,
    onSuccess: () => {
      toast.success("Payment updated");
      refresh();
    },
  });
  const delM = useMutation({ mutationFn: del, onSuccess: refresh });
  const names = new Map(data.clients.map((c) => [c.id, c.name]));

  return (
    <div className="mt-4 rounded-xl border bg-card">
      <div className="flex items-center justify-between border-b p-4">
        <h2 className="font-display text-lg font-bold">Invoices</h2>
        <NewInvoice clients={data.clients} agencyConfig={data.agencyConfig} />
      </div>
      {data.invoices.length === 0 ? (
        <p className="p-8 text-center text-muted-foreground">No invoices yet.</p>
      ) : (
        <div className="divide-y">
          {data.invoices.map((inv) => {
            const invMeta = data.invoiceMetaById?.[inv.id];
            return (
              <div
                key={inv.id}
                className="grid gap-3 p-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-center"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{inv.number}</span>
                    <StatusBadge
                      total={inv.total_paise}
                      paid={inv.paid_paise}
                      status={inv.status}
                    />
                  </div>
                  <p className="truncate text-sm text-muted-foreground">
                    {names.get(inv.client_id) ?? "—"} · {formatINR(inv.paid_paise)} of{" "}
                    {formatINR(inv.total_paise)} received
                    {invMeta && invMeta.gst_percent > 0
                      ? ` · incl. ${invMeta.gst_percent}% GST`
                      : ""}
                    {inv.due_date ? ` · due ${inv.due_date}` : ""}
                  </p>
                  {inv.notes && (
                    <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">
                      {inv.notes}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <form
                    className="flex gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const v = Number(new FormData(e.currentTarget).get("paid") ?? 0);
                      payM.mutate({ data: { id: inv.id, paid_paise: rupeesToPaise(v) } });
                    }}
                  >
                    <Input
                      name="paid"
                      type="number"
                      step="0.01"
                      min="0"
                      defaultValue={inv.paid_paise / 100}
                      className="w-28"
                      aria-label="Amount received"
                    />
                    <Button type="submit" size="sm" variant="secondary">
                      Save
                    </Button>
                  </form>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      payM.mutate({ data: { id: inv.id, paid_paise: inv.total_paise } })
                    }
                  >
                    Mark paid
                  </Button>
                  <Button size="sm" asChild>
                    <Link to="/invoice/$id" params={{ id: inv.id }}>
                      Open
                    </Link>
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const url = `${window.location.origin}/invoice/${inv.id}`;
                      navigator.clipboard?.writeText(url).then(
                        () => toast.success("Invoice link copied"),
                        () => toast.error("Could not copy link"),
                      );
                    }}
                  >
                    Copy link
                  </Button>
                  <DeleteButton
                    onConfirm={() => delM.mutate({ data: { table: "invoices", id: inv.id } })}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function NewInvoice({
  clients,
  agencyConfig,
}: {
  clients: Dash["clients"];
  agencyConfig: Dash["agencyConfig"];
}) {
  const refresh = useRefresh();
  const create = useServerFn(createInvoice);
  const [open, setOpen] = useState(false);

  const makeDefaultItems = () =>
    agencyConfig.invoice_template_items.length > 0
      ? agencyConfig.invoice_template_items.map((it) => {
          const norm = normalizeInvoiceItem(it);
          return {
            description: norm.description,
            quantity: String(norm.quantity),
            unitPrice: norm.unit_price > 0 ? String(norm.unit_price / 100) : "",
          };
        })
      : [{ description: "", quantity: "1", unitPrice: "" }];

  const [items, setItems] = useState(makeDefaultItems);
  const [gstPercent, setGstPercent] = useState(String(agencyConfig.gst_percent ?? 18));
  const [clientGst, setClientGst] = useState("");
  const [paymentMethod, setPaymentMethod] = useState(
    agencyConfig.invoice_payment_method || "Razorpay / UPI / Bank Transfer",
  );

  const defaultDue =
    agencyConfig.invoice_due_days > 0
      ? new Date(Date.now() + agencyConfig.invoice_due_days * 86_400_000).toISOString().slice(0, 10)
      : "";

  const m = useMutation({
    mutationFn: create,
    onSuccess: () => {
      toast.success("Invoice created");
      setOpen(false);
      setItems(makeDefaultItems());
      setClientGst("");
      refresh();
    },
    onError: () => toast.error("Could not create invoice"),
  });

  const subtotalPaise = items.reduce((sum, it) => {
    const qty = Math.max(1, Math.round(Number(it.quantity) || 1));
    const unitPaise = rupeesToPaise(Math.max(0, Number(it.unitPrice) || 0));
    return sum + qty * unitPaise;
  }, 0);
  const gstCalc = calculateGstBreakdown(subtotalPaise, Number(gstPercent) || 0);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" disabled={clients.length === 0}>
          New invoice
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New invoice (with GST & template)</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const preparedItems = items
              .filter((i) => i.description.trim())
              .map((i) => {
                const qty = Math.max(1, Math.round(Number(i.quantity) || 1));
                const unitPricePaise = rupeesToPaise(Math.max(0, Number(i.unitPrice) || 0));
                return {
                  description: i.description.trim(),
                  quantity: qty,
                  unit_price: unitPricePaise,
                  amount: qty * unitPricePaise,
                };
              });
            if (preparedItems.length === 0) {
              toast.error("Add at least one item");
              return;
            }
            m.mutate({
              data: {
                client_id: String(f.get("client_id")),
                due_date: String(f.get("due_date") || "") || null,
                notes: String(f.get("notes") ?? ""),
                gst_percent: Math.max(0, Math.min(100, Number(gstPercent) || 0)),
                client_gst_number: clientGst.trim().toUpperCase(),
                payment_method: paymentMethod.trim() || "Razorpay / UPI / Bank Transfer",
                items: preparedItems,
              },
            });
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="client_id">Client</Label>
              <select
                id="client_id"
                name="client_id"
                required
                className="mt-1.5 h-9 w-full rounded-md border bg-background px-3 text-sm"
              >
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="client_gst">Client GST NO. (optional)</Label>
              <Input
                id="client_gst"
                placeholder="e.g. 29ABCDE1234F1Z5"
                value={clientGst}
                onChange={(e) => setClientGst(e.target.value.toUpperCase())}
                maxLength={30}
                className="mt-1.5"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="grid grid-cols-[minmax(0,1fr)_4.5rem_7rem] gap-2 text-xs font-medium text-muted-foreground">
              <span>Item</span>
              <span>Qty</span>
              <span>Price (₹)</span>
            </div>
            {items.map((it, idx) => (
              <div key={idx} className="grid grid-cols-[minmax(0,1fr)_4.5rem_7rem] gap-2">
                <Input
                  placeholder="e.g. Monthly content – Instagram"
                  value={it.description}
                  aria-label="Item description"
                  onChange={(e) =>
                    setItems(
                      items.map((x, j) => (j === idx ? { ...x, description: e.target.value } : x)),
                    )
                  }
                />
                <Input
                  type="number"
                  min="1"
                  step="1"
                  value={it.quantity}
                  aria-label="Quantity"
                  onChange={(e) =>
                    setItems(
                      items.map((x, j) => (j === idx ? { ...x, quantity: e.target.value } : x)),
                    )
                  }
                />
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="Price"
                  value={it.unitPrice}
                  aria-label="Unit price"
                  onChange={(e) =>
                    setItems(
                      items.map((x, j) => (j === idx ? { ...x, unitPrice: e.target.value } : x)),
                    )
                  }
                />
              </div>
            ))}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() =>
                setItems([...items, { description: "", quantity: "1", unitPrice: "" }])
              }
            >
              + Add item
            </Button>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label htmlFor="inv_gst_percent">GST (%)</Label>
              <Input
                id="inv_gst_percent"
                type="number"
                min="0"
                max="100"
                step="0.5"
                value={gstPercent}
                onChange={(e) => setGstPercent(e.target.value)}
                className="mt-1.5"
              />
            </div>
            <div>
              <Label htmlFor="inv_pay_method">Payment method</Label>
              <Input
                id="inv_pay_method"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                placeholder="Cash / UPI / Razorpay"
                className="mt-1.5"
              />
            </div>
            <div>
              <Label htmlFor="due_date">Due date</Label>
              <Input
                id="due_date"
                name="due_date"
                type="date"
                defaultValue={defaultDue}
                className="mt-1.5"
              />
            </div>
          </div>

          <div>
            <Label htmlFor="notes">Note</Label>
            <Textarea
              id="notes"
              name="notes"
              rows={2}
              defaultValue={agencyConfig.invoice_template_notes}
              className="mt-1.5"
            />
          </div>

          <div className="rounded-lg border bg-muted/40 p-3 text-sm tabular-nums">
            <div className="flex justify-between text-muted-foreground">
              <span>Subtotal</span>
              <span>{formatINR(gstCalc.subtotalPaise)}</span>
            </div>
            {gstCalc.gstPercent > 0 && (
              <div className="mt-1 flex justify-between text-muted-foreground">
                <span>GST ({gstCalc.gstPercent}%)</span>
                <span>{formatINR(gstCalc.gstPaise)}</span>
              </div>
            )}
            <div className="mt-2 flex items-center justify-between border-t pt-2 font-semibold">
              <span>Total {formatINR(gstCalc.totalPaise)}</span>
              <Button type="submit" disabled={m.isPending}>
                Create invoice
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type ClientRow = Dash["clients"][number];

function ClientFormDialog({
  mode,
  client,
  formConfig,
  customAnswers,
  triggerLabel,
  triggerVariant = "default",
}: {
  mode: "add" | "edit";
  client?: ClientRow;
  formConfig: Dash["formConfig"];
  customAnswers?: Record<string, string> | undefined;
  triggerLabel: string;
  triggerVariant?: "default" | "outline" | "ghost";
}) {
  const refresh = useRefresh();
  const addClient = useServerFn(createClientByAdmin);
  const editClient = useServerFn(updateClientByAdmin);
  const [open, setOpen] = useState(false);

  const purposeQuestion = formConfig.questions.find((q) => q.id === "purpose");
  const goalOptions =
    purposeQuestion && purposeQuestion.options.length > 0
      ? purposeQuestion.options
      : [...personalBrandingGoals];
  const postingQuestion = formConfig.questions.find((q) => q.id === "posting_method");
  const postingOptions =
    postingQuestion && postingQuestion.options.length > 0
      ? postingQuestion.options
      : ["I will post", "You post for me"];

  const initialGoals = client?.purpose
    ? client.purpose
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  const [selectedGoals, setSelectedGoals] = useState<string[]>(initialGoals);
  const [postingMethod, setPostingMethod] = useState(client?.posting_method ?? "");
  const [customValues, setCustomValues] = useState<Record<string, string>>(customAnswers ?? {});
  const customQuestions = formConfig.questions.filter((q) => !q.builtin && q.enabled);

  const addM = useMutation({
    mutationFn: addClient,
    onSuccess: () => {
      toast.success("Client added");
      setOpen(false);
      setSelectedGoals([]);
      setPostingMethod("");
      setCustomValues({});
      refresh();
    },
    onError: () => toast.error("Could not add client"),
  });

  const editM = useMutation({
    mutationFn: editClient,
    onSuccess: () => {
      toast.success("Client updated");
      setOpen(false);
      refresh();
    },
    onError: () => toast.error("Could not update client"),
  });

  const pending = addM.isPending || editM.isPending;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant={triggerVariant}>
          {triggerLabel}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{mode === "add" ? "Add client" : `Edit ${client?.name}`}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const g = (k: string) => String(f.get(k) ?? "");
            const payload = {
              name: g("name"),
              designation: g("designation"),
              phone: g("phone"),
              email: g("email"),
              communication_channel: g("communication_channel"),
              purpose: selectedGoals,
              target_90_days: g("target_90_days"),
              approval_hours: g("approval_hours"),
              not_approved_action: g("not_approved_action"),
              posting_method: postingMethod,
              inspired_creators: g("inspired_creators"),
              target_audience: g("target_audience"),
              deliverables: g("deliverables"),
              custom_answers: customValues,
            };
            if (mode === "edit" && client) {
              editM.mutate({ data: { id: client.id, client: payload } });
            } else {
              addM.mutate({ data: payload });
            }
          }}
        >
          <div>
            <Label htmlFor={`name-${client?.id ?? "new"}`}>Name *</Label>
            <Input
              id={`name-${client?.id ?? "new"}`}
              name="name"
              required
              defaultValue={client?.name ?? ""}
              maxLength={200}
              className="mt-1.5"
            />
          </div>
          <div>
            <Label htmlFor={`des-${client?.id ?? "new"}`}>Designation</Label>
            <Input
              id={`des-${client?.id ?? "new"}`}
              name="designation"
              defaultValue={client?.designation ?? ""}
              maxLength={200}
              className="mt-1.5"
            />
          </div>
          <div>
            <Label htmlFor={`phone-${client?.id ?? "new"}`}>Personal number</Label>
            <Input
              id={`phone-${client?.id ?? "new"}`}
              name="phone"
              defaultValue={client?.phone ?? ""}
              maxLength={40}
              className="mt-1.5"
            />
          </div>
          <div>
            <Label htmlFor={`email-${client?.id ?? "new"}`}>Personal email</Label>
            <Input
              id={`email-${client?.id ?? "new"}`}
              name="email"
              type="email"
              defaultValue={client?.email ?? ""}
              maxLength={200}
              className="mt-1.5"
            />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor={`chan-${client?.id ?? "new"}`}>Primary communication channel</Label>
            <Input
              id={`chan-${client?.id ?? "new"}`}
              name="communication_channel"
              defaultValue={client?.communication_channel ?? ""}
              maxLength={200}
              className="mt-1.5"
            />
          </div>
          <fieldset className="sm:col-span-2">
            <legend className="text-sm font-medium">Purpose</legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              {goalOptions.map((goal) => (
                <Label
                  key={goal}
                  className="flex items-center gap-2 rounded-md border px-2.5 py-2 font-normal"
                >
                  <Checkbox
                    checked={selectedGoals.includes(goal)}
                    onCheckedChange={(checked) =>
                      setSelectedGoals((cur) =>
                        checked === true ? [...cur, goal] : cur.filter((x) => x !== goal),
                      )
                    }
                  />
                  {goal}
                </Label>
              ))}
            </div>
          </fieldset>
          <div className="sm:col-span-2">
            <Label htmlFor={`t90-${client?.id ?? "new"}`}>90-day target</Label>
            <Textarea
              id={`t90-${client?.id ?? "new"}`}
              name="target_90_days"
              rows={2}
              defaultValue={client?.target_90_days ?? ""}
              maxLength={3000}
              className="mt-1.5"
            />
          </div>
          <div>
            <Label htmlFor={`hrs-${client?.id ?? "new"}`}>Approval hours</Label>
            <Input
              id={`hrs-${client?.id ?? "new"}`}
              name="approval_hours"
              type="number"
              min="1"
              defaultValue={client?.approval_hours ?? ""}
              className="mt-1.5"
            />
          </div>
          <div>
            <Label>Posting method</Label>
            <RadioGroup
              value={postingMethod}
              onValueChange={setPostingMethod}
              className="mt-2 flex flex-wrap gap-4"
            >
              {postingOptions.map((opt) => (
                <Label key={opt} className="flex items-center gap-2 font-normal">
                  <RadioGroupItem value={opt} />
                  {opt}
                </Label>
              ))}
            </RadioGroup>
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor={`late-${client?.id ?? "new"}`}>If not approved in time</Label>
            <Input
              id={`late-${client?.id ?? "new"}`}
              name="not_approved_action"
              defaultValue={client?.not_approved_action ?? ""}
              maxLength={2000}
              className="mt-1.5"
            />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor={`creators-${client?.id ?? "new"}`}>Up to 5 creators / founders</Label>
            <Textarea
              id={`creators-${client?.id ?? "new"}`}
              name="inspired_creators"
              rows={2}
              defaultValue={client?.inspired_creators ?? ""}
              maxLength={1500}
              className="mt-1.5"
            />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor={`icp-${client?.id ?? "new"}`}>Ideal audience (ICP)</Label>
            <Textarea
              id={`icp-${client?.id ?? "new"}`}
              name="target_audience"
              rows={2}
              defaultValue={client?.target_audience ?? ""}
              maxLength={3000}
              className="mt-1.5"
            />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor={`deliv-${client?.id ?? "new"}`}>Expected deliverables (optional)</Label>
            <Textarea
              id={`deliv-${client?.id ?? "new"}`}
              name="deliverables"
              rows={2}
              defaultValue={client?.deliverables ?? ""}
              maxLength={3000}
              className="mt-1.5"
            />
          </div>
          {customQuestions.map((q) => (
            <div key={q.id} className="sm:col-span-2">
              <Label htmlFor={`custom-${client?.id ?? "new"}-${q.id}`}>{q.label}</Label>
              {q.type === "textarea" ? (
                <Textarea
                  id={`custom-${client?.id ?? "new"}-${q.id}`}
                  rows={2}
                  value={customValues[q.id] ?? ""}
                  onChange={(e) => setCustomValues((cur) => ({ ...cur, [q.id]: e.target.value }))}
                  className="mt-1.5"
                />
              ) : (
                <Input
                  id={`custom-${client?.id ?? "new"}-${q.id}`}
                  value={customValues[q.id] ?? ""}
                  placeholder={q.options.length > 0 ? q.options.join(" / ") : q.placeholder}
                  onChange={(e) => setCustomValues((cur) => ({ ...cur, [q.id]: e.target.value }))}
                  className="mt-1.5"
                />
              )}
            </div>
          ))}
          <Button type="submit" className="sm:col-span-2" disabled={pending}>
            {pending ? "Saving…" : mode === "add" ? "Add client" : "Save changes"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Clients({ data }: { data: Dash }) {
  const refresh = useRefresh();
  const del = useServerFn(deleteRecord);
  const genInv = useServerFn(generateInvoiceFromTemplate);
  const delM = useMutation({ mutationFn: del, onSuccess: refresh });
  const genInvM = useMutation({
    mutationFn: genInv,
    onSuccess: (res) => {
      toast.success(`Invoice ${res.number} generated from template`);
      refresh();
    },
    onError: () => toast.error("Could not generate invoice"),
  });
  const customQuestions = data.formConfig.questions.filter((q) => !q.builtin);

  return (
    <div className="mt-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-4">
        <h2 className="font-display text-lg font-bold">Clients</h2>
        <ClientFormDialog mode="add" formConfig={data.formConfig} triggerLabel="Add client" />
      </div>
      {data.clients.length === 0 ? (
        <p className="rounded-xl border bg-card p-8 text-center text-muted-foreground">
          No clients yet. Share your form link:{" "}
          <span className="font-medium text-foreground">/onboard</span> or set up a client here.
        </p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {data.clients.map((c) => {
            const mou = data.mouRecords?.[c.id];
            const cAnswers = data.customAnswersByClient?.[c.id] ?? {};
            return (
              <div key={c.id} className="rounded-xl border bg-card p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="truncate font-display text-lg font-bold">{c.name}</h3>
                      {mou && (
                        <Badge className="bg-success text-primary-foreground">MOU Signed</Badge>
                      )}
                    </div>
                    <p className="text-sm text-muted-foreground">{c.designation}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <ClientFormDialog
                      mode="edit"
                      client={c}
                      formConfig={data.formConfig}
                      customAnswers={cAnswers}
                      triggerLabel="Edit"
                      triggerVariant="outline"
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={genInvM.isPending}
                      onClick={() => genInvM.mutate({ data: { client_id: c.id } })}
                    >
                      + Invoice
                    </Button>
                    <Button size="sm" variant="outline" asChild>
                      <Link to="/mou/$id" params={{ id: c.id }}>
                        {mou ? "MOU PDF" : "MOU"}
                      </Link>
                    </Button>
                    <DeleteButton
                      onConfirm={() => delM.mutate({ data: { table: "clients", id: c.id } })}
                    />
                  </div>
                </div>
                <dl className="mt-4 space-y-2 text-sm">
                  {(
                    [
                      [
                        "Contact",
                        [c.email, c.phone, c.communication_channel].filter(Boolean).join(" · "),
                      ],
                      ["Purpose", c.purpose],
                      ["90-day target", c.target_90_days],
                      [
                        "Workflow",
                        [
                          c.posting_method,
                          c.approval_hours ? `${c.approval_hours}h approval` : "",
                          c.not_approved_action,
                        ]
                          .filter(Boolean)
                          .join(" · "),
                      ],
                      ["Inspired by", c.inspired_creators],
                      ["Ideal audience (ICP)", c.target_audience],
                      ["Expected deliverables", c.deliverables],
                      ...customQuestions.map((q) => [q.label, cAnswers[q.id] ?? ""] as const),
                    ] as const
                  ).map(([k, v]) =>
                    v ? (
                      <div key={k}>
                        <dt className="font-medium">{k}</dt>
                        <dd className="whitespace-pre-wrap break-words text-muted-foreground">
                          {v}
                        </dd>
                      </div>
                    ) : null,
                  )}
                </dl>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Settings({
  settings,
  agencyConfig,
  onboardingAmountPaise,
  razorpayConfigured,
}: {
  settings: Dash["settings"];
  agencyConfig: Dash["agencyConfig"];
  onboardingAmountPaise: number;
  razorpayConfigured: boolean;
}) {
  const refresh = useRefresh();
  const save = useServerFn(saveSettings);
  const [qr, setQr] = useState(settings.qr_data_url);
  const m = useMutation({
    mutationFn: save,
    onSuccess: () => {
      toast.success("Saved");
      refresh();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not save"),
  });
  const f = [
    ["business_name", "Business name"],
    ["business_email", "Business email"],
    ["business_phone", "Business phone"],
    ["account_name", "Account holder name"],
    ["bank_name", "Bank name"],
    ["account_number", "Account number"],
    ["ifsc", "IFSC code"],
    ["upi_id", "UPI ID"],
  ] as const;

  return (
    <form
      className="mt-4 grid gap-6 rounded-xl border bg-card p-6 md:grid-cols-[minmax(0,1fr)_16rem]"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        const g = (k: string) => String(fd.get(k) ?? "");
        const onboardRupees = Number(g("onboarding_amount") || 0);
        const gstPct = Number(g("gst_percent") || 0);
        m.mutate({
          data: {
            business_name: g("business_name"),
            business_email: g("business_email"),
            business_phone: g("business_phone"),
            account_name: g("account_name"),
            bank_name: g("bank_name"),
            account_number: g("account_number"),
            ifsc: g("ifsc"),
            upi_id: g("upi_id"),
            qr_data_url: qr,
            onboarding_amount_paise: rupeesToPaise(Math.max(0, onboardRupees)),
            gst_number: g("gst_number").trim().toUpperCase(),
            gst_percent: Math.max(0, Math.min(100, gstPct)),
            business_address: g("business_address").trim(),
          },
        });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {f.map(([k, l]) => (
          <div key={k}>
            <Label htmlFor={k}>{l}</Label>
            <Input id={k} name={k} defaultValue={settings[k]} className="mt-1.5" />
          </div>
        ))}
        <div>
          <Label htmlFor="gst_number">GST NO. (GSTIN)</Label>
          <Input
            id="gst_number"
            name="gst_number"
            defaultValue={agencyConfig.gst_number}
            placeholder="e.g. 29ABCDE1234F1Z5"
            maxLength={40}
            className="mt-1.5 uppercase"
          />
        </div>
        <div>
          <Label htmlFor="gst_percent">Default GST (%)</Label>
          <Input
            id="gst_percent"
            name="gst_percent"
            type="number"
            min="0"
            max="100"
            step="0.5"
            defaultValue={agencyConfig.gst_percent}
            className="mt-1.5"
          />
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor="business_address">
            Business address (shown under "From:" on invoices)
          </Label>
          <Input
            id="business_address"
            name="business_address"
            defaultValue={agencyConfig.business_address}
            placeholder="Street, City, State, PIN"
            maxLength={500}
            className="mt-1.5"
          />
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor="onboarding_amount">
            Default onboarding base amount (₹){" "}
            <span className="text-muted-foreground">
              (optional, 0 = client enters amount; GST added on top)
            </span>
          </Label>
          <Input
            id="onboarding_amount"
            name="onboarding_amount"
            type="number"
            min="0"
            step="1"
            defaultValue={onboardingAmountPaise > 0 ? onboardingAmountPaise / 100 : ""}
            placeholder="e.g. 15000"
            className="mt-1.5 max-w-xs"
          />
        </div>
        <div className="sm:col-span-2 rounded-lg border bg-background p-4 text-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">Razorpay payment gateway</span>
            <Badge className={razorpayConfigured ? "bg-success text-primary-foreground" : ""}>
              {razorpayConfigured ? "Connected" : "Awaiting API keys"}
            </Badge>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {razorpayConfigured
              ? "RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are active on the server."
              : "Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Settings → Secrets to activate live Razorpay Checkout."}
          </p>
        </div>
        <Button type="submit" className="sm:col-span-2" disabled={m.isPending}>
          Save details
        </Button>
      </div>
      <div>
        <Label htmlFor="qr">Payment QR scanner</Label>
        <div className="mt-1.5 flex aspect-square items-center justify-center overflow-hidden rounded-lg border bg-muted">
          {qr ? (
            <img src={qr} alt="Payment QR code" className="h-full w-full object-contain" />
          ) : (
            <span className="text-sm text-muted-foreground">No QR uploaded</span>
          )}
        </div>
        <Input
          id="qr"
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          className="mt-2"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            if (file.size > 1_000_000) {
              toast.error("Please use an image under 1 MB");
              return;
            }
            const r = new FileReader();
            r.onload = () => setQr(String(r.result));
            r.readAsDataURL(file);
          }}
        />
        <Label htmlFor="qr-url" className="mt-3 block text-xs text-muted-foreground">
          Or paste QR image URL
        </Label>
        <Input
          id="qr-url"
          type="url"
          placeholder="https://..."
          value={qr.startsWith("data:") ? "" : qr}
          onChange={(e) => setQr(e.target.value)}
          className="mt-1"
        />
        {qr && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mt-1"
            onClick={() => setQr("")}
          >
            Remove QR
          </Button>
        )}
        <p className="mt-1 text-xs text-muted-foreground">Click "Save details" after updating.</p>
      </div>
    </form>
  );
}

function TemplatesEditor({ config }: { config: Dash["agencyConfig"] }) {
  const refresh = useRefresh();
  const saveTemplates = useServerFn(saveAgencyTemplates);

  const [ownerName, setOwnerName] = useState(config.owner_signer_name);
  const [ownerTitle, setOwnerTitle] = useState(config.owner_signer_title);
  const [ownerSignature, setOwnerSignature] = useState(config.owner_signature_data_url);

  const [gstNumber, setGstNumber] = useState(config.gst_number);
  const [gstPercent, setGstPercent] = useState(String(config.gst_percent ?? 18));
  const [businessAddress, setBusinessAddress] = useState(config.business_address);
  const [invoicePayMethod, setInvoicePayMethod] = useState(
    config.invoice_payment_method || "Razorpay / UPI / Bank Transfer",
  );

  const [templateItems, setTemplateItems] = useState(
    config.invoice_template_items.map((it) => {
      const norm = normalizeInvoiceItem(it);
      return {
        description: norm.description,
        quantity: String(norm.quantity),
        unitPrice: norm.unit_price > 0 ? String(norm.unit_price / 100) : "",
      };
    }),
  );
  const [dueDays, setDueDays] = useState(String(config.invoice_due_days));
  const [templateNotes, setTemplateNotes] = useState(config.invoice_template_notes);

  const [mouIntro, setMouIntro] = useState(config.mou_terms_intro);
  const [mouSections, setMouSections] = useState<MouTermClause[]>(config.mou_terms_sections);
  const [mouTagline, setMouTagline] = useState(config.mou_tagline);

  const m = useMutation({
    mutationFn: saveTemplates,
    onSuccess: () => {
      toast.success("Signature & templates updated");
      refresh();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not save templates"),
  });

  const templateSubtotalPaise = templateItems.reduce((s, it) => {
    const qty = Math.max(1, Math.round(Number(it.quantity) || 1));
    const unitPaise = rupeesToPaise(Math.max(0, Number(it.unitPrice) || 0));
    return s + qty * unitPaise;
  }, 0);
  const templateGst = calculateGstBreakdown(templateSubtotalPaise, Number(gstPercent) || 0);

  return (
    <form
      className="mt-4 space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        const cleanedItems = templateItems
          .filter((it) => it.description.trim())
          .map((it) => {
            const qty = Math.max(1, Math.round(Number(it.quantity) || 1));
            const unitPricePaise = rupeesToPaise(Math.max(0, Number(it.unitPrice) || 0));
            return {
              description: it.description.trim(),
              quantity: qty,
              unit_price: unitPricePaise,
              amount: qty * unitPricePaise,
            };
          });
        if (cleanedItems.length === 0) {
          toast.error("Add at least one invoice template item.");
          return;
        }
        const cleanedSections = mouSections.filter((s) => s.title.trim() && s.body.trim());
        if (cleanedSections.length === 0) {
          toast.error("Keep at least one MOU Terms & Conditions clause.");
          return;
        }
        m.mutate({
          data: {
            owner_signer_name: ownerName.trim() || "Authorized Signatory",
            owner_signer_title: ownerTitle.trim() || "RIGHTMETHOD",
            owner_signature_data_url: ownerSignature,
            gst_number: gstNumber.trim().toUpperCase(),
            gst_percent: Math.max(0, Math.min(100, Number(gstPercent) || 0)),
            business_address: businessAddress.trim(),
            invoice_payment_method: invoicePayMethod.trim() || "Razorpay / UPI / Bank Transfer",
            invoice_template_items: cleanedItems,
            invoice_template_notes: templateNotes,
            invoice_due_days: Math.max(0, Math.round(Number(dueDays) || 0)),
            mou_terms_intro: mouIntro.trim(),
            mou_terms_sections: cleanedSections,
            mou_tagline: mouTagline.trim(),
          },
        });
      }}
    >
      {/* Owner Signature */}
      <section className="rounded-xl border bg-card p-6">
        <h2 className="font-display text-lg font-bold">
          RIGHTMETHOD Signature (for MOUs & Invoices)
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Upload or draw your authorized signature. It appears automatically under "For RIGHTMETHOD"
          on every MOU PDF and invoice.
        </p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="owner-signer-name">Signatory name</Label>
            <Input
              id="owner-signer-name"
              value={ownerName}
              onChange={(e) => setOwnerName(e.target.value)}
              className="mt-1.5"
              required
            />
          </div>
          <div>
            <Label htmlFor="owner-signer-title">Title / Company</Label>
            <Input
              id="owner-signer-title"
              value={ownerTitle}
              onChange={(e) => setOwnerTitle(e.target.value)}
              className="mt-1.5"
              required
            />
          </div>
        </div>
        <div className="mt-4">
          <SignaturePad
            value={ownerSignature}
            onChange={setOwnerSignature}
            label="Owner signature (draw or upload transparent/PNG signature)"
          />
        </div>
      </section>

      {/* Ready-Mode Invoice Template */}
      <section className="rounded-xl border bg-card p-6">
        <h2 className="font-display text-lg font-bold">Ready-Mode GST Invoice Template</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Used automatically when clients generate their invoice after signing the MOU, or when you
          click "+ Invoice" on a client.
        </p>

        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <div>
            <Label htmlFor="tpl-gst-number">GST NO. (GSTIN)</Label>
            <Input
              id="tpl-gst-number"
              value={gstNumber}
              onChange={(e) => setGstNumber(e.target.value.toUpperCase())}
              placeholder="e.g. 29ABCDE1234F1Z5"
              maxLength={40}
              className="mt-1.5 uppercase"
            />
          </div>
          <div>
            <Label htmlFor="tpl-gst-percent">Default GST (%)</Label>
            <Input
              id="tpl-gst-percent"
              type="number"
              min="0"
              max="100"
              step="0.5"
              value={gstPercent}
              onChange={(e) => setGstPercent(e.target.value)}
              className="mt-1.5"
            />
          </div>
          <div>
            <Label htmlFor="tpl-pay-method">Default payment method</Label>
            <Input
              id="tpl-pay-method"
              value={invoicePayMethod}
              onChange={(e) => setInvoicePayMethod(e.target.value)}
              placeholder="Razorpay / UPI / Bank Transfer"
              className="mt-1.5"
            />
          </div>
          <div className="sm:col-span-3">
            <Label htmlFor="tpl-business-address">Business address ("From:" section)</Label>
            <Input
              id="tpl-business-address"
              value={businessAddress}
              onChange={(e) => setBusinessAddress(e.target.value)}
              placeholder="Street, City, State, PIN"
              maxLength={500}
              className="mt-1.5"
            />
          </div>
        </div>

        <div className="mt-5 space-y-2">
          <div className="grid grid-cols-[minmax(0,1fr)_5rem_8rem_auto] gap-2 text-xs font-medium text-muted-foreground">
            <span>Item</span>
            <span>Quantity</span>
            <span>Price (₹)</span>
            <span />
          </div>
          {templateItems.map((it, idx) => (
            <div key={idx} className="grid grid-cols-[minmax(0,1fr)_5rem_8rem_auto] gap-2">
              <Input
                placeholder="Line item description"
                value={it.description}
                onChange={(e) =>
                  setTemplateItems(
                    templateItems.map((x, j) =>
                      j === idx ? { ...x, description: e.target.value } : x,
                    ),
                  )
                }
              />
              <Input
                type="number"
                min="1"
                step="1"
                value={it.quantity}
                onChange={(e) =>
                  setTemplateItems(
                    templateItems.map((x, j) =>
                      j === idx ? { ...x, quantity: e.target.value } : x,
                    ),
                  )
                }
              />
              <Input
                type="number"
                min="0"
                step="0.01"
                placeholder="₹ Price"
                value={it.unitPrice}
                onChange={(e) =>
                  setTemplateItems(
                    templateItems.map((x, j) =>
                      j === idx ? { ...x, unitPrice: e.target.value } : x,
                    ),
                  )
                }
              />
              {templateItems.length > 1 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setTemplateItems(templateItems.filter((_, j) => j !== idx))}
                >
                  Remove
                </Button>
              ) : (
                <span />
              )}
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() =>
                setTemplateItems([
                  ...templateItems,
                  { description: "", quantity: "1", unitPrice: "" },
                ])
              }
            >
              + Add template item
            </Button>
            {templateSubtotalPaise > 0 && (
              <p className="text-xs text-muted-foreground tabular-nums">
                Subtotal {formatINR(templateGst.subtotalPaise)}
                {templateGst.gstPercent > 0
                  ? ` + GST (${templateGst.gstPercent}%) ${formatINR(templateGst.gstPaise)}`
                  : ""}{" "}
                ={" "}
                <span className="font-semibold text-foreground">
                  Total {formatINR(templateGst.totalPaise)}
                </span>
              </p>
            )}
          </div>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-[12rem_minmax(0,1fr)]">
          <div>
            <Label htmlFor="tpl-due-days">Default due in (days)</Label>
            <Input
              id="tpl-due-days"
              type="number"
              min="0"
              max="365"
              value={dueDays}
              onChange={(e) => setDueDays(e.target.value)}
              className="mt-1.5"
            />
          </div>
          <div>
            <Label htmlFor="tpl-notes">Default invoice note</Label>
            <Input
              id="tpl-notes"
              value={templateNotes}
              onChange={(e) => setTemplateNotes(e.target.value)}
              className="mt-1.5"
            />
          </div>
        </div>
      </section>

      {/* Editable MOU Terms & Conditions */}
      <section className="rounded-xl border bg-card p-6 space-y-4">
        <div>
          <h2 className="font-display text-lg font-bold">MOU Terms & Conditions (Editable)</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Keep only necessary clauses. Changes appear immediately on new and downloadable MOUs.
          </p>
        </div>
        <div>
          <Label htmlFor="mou-intro">Introductory statement</Label>
          <Textarea
            id="mou-intro"
            rows={2}
            value={mouIntro}
            onChange={(e) => setMouIntro(e.target.value)}
            className="mt-1.5"
          />
        </div>
        <div className="space-y-3">
          {mouSections.map((sec, idx) => (
            <div key={idx} className="space-y-2 rounded-lg border bg-background p-3">
              <div className="flex items-center gap-2">
                <Input
                  value={sec.title}
                  onChange={(e) =>
                    setMouSections(
                      mouSections.map((x, j) => (j === idx ? { ...x, title: e.target.value } : x)),
                    )
                  }
                  placeholder="Clause title"
                />
                {mouSections.length > 1 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setMouSections(mouSections.filter((_, j) => j !== idx))}
                  >
                    Remove
                  </Button>
                )}
              </div>
              <Textarea
                rows={2}
                value={sec.body}
                onChange={(e) =>
                  setMouSections(
                    mouSections.map((x, j) => (j === idx ? { ...x, body: e.target.value } : x)),
                  )
                }
                placeholder="Concise clause text"
              />
            </div>
          ))}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() =>
              setMouSections([
                ...mouSections,
                { title: `${mouSections.length + 1}. New Clause`, body: "" },
              ])
            }
          >
            + Add clause
          </Button>
        </div>
        <div>
          <Label htmlFor="mou-tagline">Closing tagline</Label>
          <Input
            id="mou-tagline"
            value={mouTagline}
            onChange={(e) => setMouTagline(e.target.value)}
            className="mt-1.5"
          />
        </div>
      </section>

      <Button type="submit" size="lg" disabled={m.isPending}>
        {m.isPending ? "Saving…" : "Save signature & templates"}
      </Button>
    </form>
  );
}

const QUESTION_TYPE_LABELS: Array<{ value: FormQuestionType; label: string }> = [
  { value: "text", label: "Short text" },
  { value: "textarea", label: "Long answer" },
  { value: "number", label: "Number" },
  { value: "email", label: "Email" },
  { value: "tel", label: "Phone" },
  { value: "checkbox_group", label: "Checkboxes (multi-select)" },
  { value: "radio_group", label: "Multiple choice (single-select)" },
];

function FormEditor({ formConfig }: { formConfig: Dash["formConfig"] }) {
  const qc = useQueryClient();
  const refresh = useRefresh();
  const saveForm = useServerFn(saveFormTemplate);
  const resetForm = useServerFn(resetFormTemplate);

  const [formTitle, setFormTitle] = useState(formConfig.form_title);
  const [formSubtitle, setFormSubtitle] = useState(formConfig.form_subtitle);
  const [submitLabel, setSubmitLabel] = useState(formConfig.submit_button_label);
  const [questions, setQuestions] = useState<FormQuestionConfig[]>(formConfig.questions);
  const [confirmReset, setConfirmReset] = useState(false);

  const saveM = useMutation({
    mutationFn: saveForm,
    onSuccess: async () => {
      toast.success("Client form questions saved");
      await Promise.all([refresh(), qc.invalidateQueries({ queryKey: ["public-form-config"] })]);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not save form"),
  });

  const resetM = useMutation({
    mutationFn: resetForm,
    onSuccess: async () => {
      setConfirmReset(false);
      setFormTitle(DEFAULT_FORM_CONFIG.form_title);
      setFormSubtitle(DEFAULT_FORM_CONFIG.form_subtitle);
      setSubmitLabel(DEFAULT_FORM_CONFIG.submit_button_label);
      setQuestions(structuredClone(DEFAULT_FORM_CONFIG.questions));
      toast.success("Form restored to default questions");
      await Promise.all([refresh(), qc.invalidateQueries({ queryKey: ["public-form-config"] })]);
    },
    onError: () => toast.error("Could not reset form"),
  });

  function updateQuestion(index: number, patch: Partial<FormQuestionConfig>) {
    setQuestions((cur) => cur.map((q, i) => (i === index ? { ...q, ...patch } : q)));
  }

  function moveQuestion(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= questions.length) return;
    setQuestions((cur) => {
      const copy = [...cur];
      const item = copy[index];
      const swap = copy[target];
      if (!item || !swap) return cur;
      copy[index] = swap;
      copy[target] = item;
      return copy;
    });
  }

  function addNewQuestion() {
    const id = `q_${Date.now().toString(36)}_${questions.length + 1}`;
    setQuestions((cur) => [
      ...cur,
      {
        id,
        label: "New question",
        type: "text",
        placeholder: "",
        required: false,
        enabled: true,
        options: [],
        builtin: false,
        section: "strategy",
        width: "full",
      },
    ]);
  }

  return (
    <form
      className="mt-4 space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        for (const q of questions) {
          if (!q.label.trim()) {
            toast.error("Every question must have a label.");
            return;
          }
          if ((q.type === "checkbox_group" || q.type === "radio_group") && q.options.length === 0) {
            toast.error(`Add at least one option for "${q.label}".`);
            return;
          }
        }
        saveM.mutate({
          data: {
            form_title: formTitle.trim() || "Tell us about your brand",
            form_subtitle: formSubtitle.trim(),
            submit_button_label: submitLabel.trim() || "Submit details & continue to payment",
            questions,
          },
        });
      }}
    >
      <section className="rounded-xl border bg-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold">Client Form Header & Questions</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Add new questions, edit wording or options, reorder fields, or hide optional items.
              Updates apply immediately on{" "}
              <Link to="/onboard" className="underline">
                CLIENT FORM
              </Link>
              .
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {confirmReset ? (
              <span className="inline-flex items-center gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={resetM.isPending}
                  onClick={() => resetM.mutate({})}
                >
                  Confirm reset
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setConfirmReset(false)}
                >
                  Cancel
                </Button>
              </span>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setConfirmReset(true)}
              >
                Reset defaults
              </Button>
            )}
            <Button type="button" size="sm" onClick={addNewQuestion}>
              + Add question
            </Button>
          </div>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="form-title">Form heading</Label>
            <Input
              id="form-title"
              value={formTitle}
              onChange={(e) => setFormTitle(e.target.value)}
              className="mt-1.5"
              required
            />
          </div>
          <div>
            <Label htmlFor="form-submit-label">Submit button label</Label>
            <Input
              id="form-submit-label"
              value={submitLabel}
              onChange={(e) => setSubmitLabel(e.target.value)}
              className="mt-1.5"
              required
            />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="form-subtitle">Form subtitle</Label>
            <Input
              id="form-subtitle"
              value={formSubtitle}
              onChange={(e) => setFormSubtitle(e.target.value)}
              className="mt-1.5"
            />
          </div>
        </div>
      </section>

      <section className="space-y-3">
        {questions.map((q, idx) => {
          const isNameField = q.id === "name";
          const isChoice = q.type === "checkbox_group" || q.type === "radio_group";

          return (
            <div
              key={q.id}
              className={`rounded-xl border bg-card p-5 ${!q.enabled ? "opacity-65" : ""}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Q{idx + 1}
                  </span>
                  <Badge variant={q.builtin ? "secondary" : "default"}>
                    {q.builtin ? "Core field" : "Custom question"}
                  </Badge>
                  {!q.enabled && <Badge variant="outline">Hidden</Badge>}
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={idx === 0}
                    onClick={() => moveQuestion(idx, -1)}
                  >
                    Up
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={idx === questions.length - 1}
                    onClick={() => moveQuestion(idx, 1)}
                  >
                    Down
                  </Button>
                  {!q.builtin && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setQuestions((cur) => cur.filter((_, j) => j !== idx))}
                    >
                      Remove
                    </Button>
                  )}
                </div>
              </div>

              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <Label htmlFor={`q-label-${q.id}`}>Question label</Label>
                  <Input
                    id={`q-label-${q.id}`}
                    value={q.label}
                    onChange={(e) => updateQuestion(idx, { label: e.target.value })}
                    className="mt-1.5"
                    required
                  />
                </div>

                <div>
                  <Label htmlFor={`q-type-${q.id}`}>Answer type</Label>
                  <select
                    id={`q-type-${q.id}`}
                    value={q.type}
                    disabled={q.builtin}
                    onChange={(e) => {
                      const nextType = e.target.value as FormQuestionType;
                      updateQuestion(idx, {
                        type: nextType,
                        options:
                          (nextType === "checkbox_group" || nextType === "radio_group") &&
                          q.options.length === 0
                            ? ["Option 1", "Option 2"]
                            : q.options,
                      });
                    }}
                    className="mt-1.5 h-9 w-full rounded-md border bg-background px-3 text-sm disabled:opacity-60"
                  >
                    {QUESTION_TYPE_LABELS.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label htmlFor={`q-width-${q.id}`}>Layout width</Label>
                    <select
                      id={`q-width-${q.id}`}
                      value={q.width}
                      onChange={(e) =>
                        updateQuestion(idx, { width: e.target.value as "half" | "full" })
                      }
                      className="mt-1.5 h-9 w-full rounded-md border bg-background px-3 text-sm"
                    >
                      <option value="half">Half row</option>
                      <option value="full">Full row</option>
                    </select>
                  </div>
                  <div>
                    <Label htmlFor={`q-sec-${q.id}`}>MOU section</Label>
                    <select
                      id={`q-sec-${q.id}`}
                      value={q.section}
                      disabled={q.builtin}
                      onChange={(e) =>
                        updateQuestion(idx, { section: e.target.value as FormSection })
                      }
                      className="mt-1.5 h-9 w-full rounded-md border bg-background px-3 text-sm disabled:opacity-60"
                    >
                      <option value="profile">Profile</option>
                      <option value="strategy">Strategy</option>
                    </select>
                  </div>
                </div>

                {isChoice ? (
                  <div className="sm:col-span-2">
                    <Label htmlFor={`q-opts-${q.id}`}>Options (one per line)</Label>
                    <Textarea
                      id={`q-opts-${q.id}`}
                      rows={3}
                      value={q.options.join("\n")}
                      onChange={(e) =>
                        updateQuestion(idx, {
                          options: e.target.value.split(/\r?\n/),
                        })
                      }
                      placeholder="One choice per line"
                      className="mt-1.5"
                    />
                  </div>
                ) : (
                  <div className="sm:col-span-2">
                    <Label htmlFor={`q-ph-${q.id}`}>Placeholder / helper hint</Label>
                    <Input
                      id={`q-ph-${q.id}`}
                      value={q.placeholder}
                      onChange={(e) => updateQuestion(idx, { placeholder: e.target.value })}
                      placeholder="Optional hint shown inside the input"
                      className="mt-1.5"
                    />
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-6 sm:col-span-2">
                  <Label className="flex items-center gap-2 font-normal">
                    <Checkbox
                      checked={q.required}
                      disabled={isNameField}
                      onCheckedChange={(checked) =>
                        updateQuestion(idx, { required: checked === true })
                      }
                    />
                    Required field
                  </Label>
                  <Label className="flex items-center gap-2 font-normal">
                    <Checkbox
                      checked={q.enabled}
                      disabled={isNameField}
                      onCheckedChange={(checked) =>
                        updateQuestion(idx, { enabled: checked === true })
                      }
                    />
                    Show on client form
                  </Label>
                </div>
              </div>
            </div>
          );
        })}
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button type="button" variant="outline" onClick={addNewQuestion}>
          + Add another question
        </Button>
        <Button type="submit" size="lg" disabled={saveM.isPending}>
          {saveM.isPending ? "Saving…" : "Save form questions"}
        </Button>
      </div>
    </form>
  );
}
