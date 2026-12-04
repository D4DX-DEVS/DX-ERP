"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Popover } from "radix-ui";
import { Plus, Trash2 } from "lucide-react";
import { ActionForm, Field, FormActions, FormGrid, SubmitButton, useFormState } from "@/components/ui/form";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/input";
import { Button, buttonClass } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/page";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import { taxLabel, type TaxRate } from "@/lib/config-defaults";
import { cn } from "@/lib/cn";
import { inr } from "@/lib/format";
import { richTextHtml } from "@/lib/rich-text";
import { addDays, fmtDate } from "@/lib/time";
import { saveInvoice } from "./actions";
import type { BillingInfo } from "./billing-info";
import { computeTotals, CUSTOM_TERM, gstComboError, isIgst } from "./totals";

export interface ClientOption {
  id: string;
  name: string;
  clientNo: string;
  state?: string;
  gstin?: string;
}

export interface MilestoneOption {
  id: string;
  title: string;
  amount: number;
}

export interface ProjectOption {
  id: string;
  client: string;
  label: string;
  contract?: string;
  milestones: MilestoneOption[];
}

export interface ContractOption {
  id: string;
  client: string;
  label: string;
}

export interface InvoiceFormInitial {
  id?: string;
  /** "" on a draft that takes the next automatic number when issued. */
  invoiceNo: string;
  client: string;
  project: string;
  contract: string;
  milestone: string;
  issueDate: string;
  paymentTerm: string;
  dueDate: string;
  discount: string;
  placeOfSupply: string;
  clientGstin: string;
  notes: string;
  terms: string;
  items: { description: string; details?: string; quantity: string; rate: string; taxes: TaxRate[] }[];
}

interface Line {
  description: string;
  /** Optional longer description printed under the item. */
  details: string;
  quantity: string;
  rate: string;
  /** Labels of the ticked taxes, e.g. ["CGST 9%", "SGST 9%"]; empty = no tax. */
  taxes: string[];
}

/** Tax tick-boxes: Settings → Taxes plus any tax a saved line still uses, so editing never changes it silently. */
function taxChoices(taxes: TaxRate[], items: InvoiceFormInitial["items"]): TaxRate[] {
  const options = [...taxes];
  for (const t of items.flatMap((it) => it.taxes)) if (!options.some((o) => taxLabel(o) === taxLabel(t))) options.push(t);
  return options;
}

export function InvoiceForm({
  initial,
  clients,
  projects,
  contracts,
  taxes,
  paymentTerms,
  billing,
  nextInvoiceNo,
  issued = false,
}: {
  initial: InvoiceFormInitial;
  clients: ClientOption[];
  projects: ProjectOption[];
  /** null when the user cannot see contracts. */
  contracts: ContractOption[] | null;
  taxes: TaxRate[];
  paymentTerms: { label: string; days: number }[];
  billing: BillingInfo & { canConfigure: boolean };
  /** The automatic number a draft left blank would take if issued now. */
  nextInvoiceNo: string;
  /** Editing an invoice that has already been issued (or paid, or cancelled). */
  issued?: boolean;
}) {
  const router = useRouter();
  const [options] = useState(() => taxChoices(taxes, initial.items));
  const lineItem = (l: Line) => ({
    description: l.description,
    details: l.details,
    quantity: Number(l.quantity) || 0,
    rate: Number(l.rate) || 0,
    taxes: options.filter((o) => l.taxes.includes(taxLabel(o))),
  });
  const [client, setClient] = useState(initial.client);
  const [project, setProject] = useState(initial.project);
  const [contract, setContract] = useState(initial.contract);
  const [milestone, setMilestone] = useState(initial.milestone);
  const [issueDate, setIssueDate] = useState(initial.issueDate);
  const [term, setTerm] = useState(initial.paymentTerm);
  const [dueDate, setDueDate] = useState(initial.dueDate);
  const [discount, setDiscount] = useState(initial.discount);
  const [placeOfSupply, setPlaceOfSupply] = useState(initial.placeOfSupply);
  const [clientGstin, setClientGstin] = useState(initial.clientGstin);
  const [lines, setLines] = useState<Line[]>(() =>
    initial.items.map((it) => ({ description: it.description, details: it.details ?? "", quantity: it.quantity, rate: it.rate, taxes: it.taxes.map(taxLabel) })),
  );
  // New lines start with the taxes of the last line.
  const newLine = (patch: Partial<Line> = {}): Line => ({ description: "", details: "", quantity: "1", rate: "", taxes: lines[lines.length - 1]?.taxes ?? [], ...patch });

  const clientProjects = projects.filter((p) => p.client === client);
  const clientContracts = (contracts ?? []).filter((c) => c.client === client);
  const selectedProject = clientProjects.find((p) => p.id === project);
  const milestones = selectedProject?.milestones ?? [];

  const totals = computeTotals(lines.map(lineItem), Number(discount) || 0);
  const taxed = totals.items.some((i) => i.taxParts.length > 0);
  const termDays = term === CUSTOM_TERM ? null : Number(term);
  const computedDue = termDays !== null && issueDate ? addDays(issueDate, termDays) : null;

  const updateLine = (index: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, i) => (i === index ? { ...l, ...patch } : l)));

  function pickClient(id: string) {
    setClient(id);
    setProject("");
    setContract("");
    setMilestone("");
    if (!placeOfSupply) setPlaceOfSupply(clients.find((c) => c.id === id)?.state ?? "");
    setClientGstin(clients.find((c) => c.id === id)?.gstin ?? "");
  }

  function pickProject(id: string) {
    setProject(id);
    setMilestone("");
    const p = clientProjects.find((x) => x.id === id);
    if (p?.contract && clientContracts.some((c) => c.id === p.contract)) setContract(p.contract);
  }

  function pickMilestone(id: string) {
    setMilestone(id);
    const m = milestones.find((x) => x.id === id);
    if (!m) return;
    const line = newLine({ description: m.title, rate: m.amount ? String(m.amount) : "" });
    setLines((ls) => (ls.length === 1 && !ls[0].description && !ls[0].rate ? [line] : [...ls, line]));
  }

  return (
    <ActionForm
      action={saveInvoice}
      values={{
        id: initial.id,
        items: lines.map(lineItem),
      }}
      onSuccess={(d) => router.push(`/invoices/${d.id}`)}
      successMessage="Draft saved"
      refresh={false}
      className="gap-5"
    >
      <Card>
        <CardHeader title="Billing details" subtitle="Who is being billed and what the invoice relates to." />
        <CardBody>
          <FormGrid>
            <Field label="Client" name="client" required>
              <Select id="client" name="client" value={client} onChange={(e) => pickClient(e.target.value)}>
                <option value="">Select client</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · {c.clientNo}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Project" name="project" hint={client && clientProjects.length === 0 ? "This client has no projects yet." : undefined}>
              <Select id="project" name="project" value={project} onChange={(e) => pickProject(e.target.value)} disabled={!client}>
                <option value="">No project</option>
                {clientProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </Select>
            </Field>
            {contracts && (
              <Field label="Contract" name="contract">
                <Select id="contract" name="contract" value={contract} onChange={(e) => setContract(e.target.value)} disabled={!client}>
                  <option value="">No contract</option>
                  {clientContracts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label="Milestone" name="milestone" hint={project && milestones.length === 0 ? "No un-invoiced milestones on this project." : "Picking one adds a line with its title and amount."}>
              <Select id="milestone" name="milestone" value={milestone} onChange={(e) => pickMilestone(e.target.value)} disabled={!project}>
                <option value="">No milestone</option>
                {milestones.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title}
                    {m.amount ? ` · ${inr(m.amount)}` : ""}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Invoice number"
              name="invoiceNo"
              required={issued}
              hint={issued ? "Up to 16 letters, digits, - or /." : "Leave blank to take the next number when issued. Up to 16 letters, digits, - or /."}
            >
              <Input id="invoiceNo" name="invoiceNo" defaultValue={initial.invoiceNo} placeholder={issued ? undefined : `${nextInvoiceNo} (automatic)`} maxLength={16} className="uppercase placeholder:normal-case" autoComplete="off" />
            </Field>
            <Field label="Issue date" name="issueDate" required>
              <Input id="issueDate" name="issueDate" type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
            </Field>
            <Field
              label="Payment term"
              name="paymentTerm"
              required
              hint={computedDue ? `Due on ${fmtDate(computedDue)}` : undefined}
            >
              <Select id="paymentTerm" name="paymentTerm" value={term} onChange={(e) => setTerm(e.target.value)}>
                {paymentTerms.map((t, i) => (
                  <option key={i} value={String(t.days)}>
                    {t.label}
                  </option>
                ))}
                <option value={CUSTOM_TERM}>Custom due date</option>
              </Select>
            </Field>
            {term === CUSTOM_TERM && (
              <Field label="Due date" name="dueDate" required>
                <Input id="dueDate" name="dueDate" type="date" value={dueDate} min={issueDate} onChange={(e) => setDueDate(e.target.value)} />
              </Field>
            )}
            <Field label="Place of supply" name="placeOfSupply" hint="State used for GST, e.g. Kerala.">
              <Input id="placeOfSupply" name="placeOfSupply" value={placeOfSupply} onChange={(e) => setPlaceOfSupply(e.target.value)} maxLength={100} />
            </Field>
            <Field label="Client GSTIN" name="clientGstin" hint="Optional. Printed on the invoice; filled in from the client record when it has one.">
              <Input
                id="clientGstin"
                name="clientGstin"
                value={clientGstin}
                onChange={(e) => setClientGstin(e.target.value.toUpperCase())}
                maxLength={15}
                placeholder="e.g. 32ABCDE1234F1Z5"
                className="uppercase"
                autoComplete="off"
              />
            </Field>
          </FormGrid>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Line items"
          subtitle="Amounts are before tax. Totals are recalculated on the server when you save."
          action={
            <Button variant="secondary" size="sm" icon={<Plus className="size-4" />} onClick={() => setLines((ls) => [...ls, newLine()])}>
              Add line
            </Button>
          }
        />
        <CardBody className="flex flex-col gap-4">
          <LineEditor lines={lines} computed={totals.items.map((i) => i.amount)} onChange={updateLine} onRemove={(i) => setLines((ls) => (ls.length > 1 ? ls.filter((_, idx) => idx !== i) : ls))} taxes={options} />

          <div className="grid gap-5 border-t border-line-soft pt-4 xl:grid-cols-[1fr_320px]">
            <div className="flex flex-col gap-4">
              <Field label="Notes" name="notes">
                <RichTextEditor name="notes" label="Notes" defaultValue={richTextHtml(initial.notes)} />
              </Field>
              <Field label="Terms" name="terms">
                <Textarea id="terms" name="terms" defaultValue={initial.terms} rows={3} maxLength={4000} />
              </Field>
            </div>
            <dl className="flex flex-col gap-2 self-start rounded-xl bg-field p-4 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted">Subtotal</dt>
                <dd className="tabular">{inr(totals.subtotal, true)}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted">
                  <label htmlFor="discount">Discount (₹)</label>
                </dt>
                <dd className="w-32">
                  <DiscountInput value={discount} onChange={setDiscount} />
                </dd>
              </div>
              {totals.taxLines.map((t) => (
                <div key={t.label} className="flex justify-between">
                  <dt className="text-muted">{t.label}</dt>
                  <dd className="tabular">{inr(t.amount, true)}</dd>
                </div>
              ))}
              {totals.taxLines.length === 0 && (
                <div className="flex justify-between">
                  <dt className="text-muted">Tax</dt>
                  <dd className="tabular">{inr(0, true)}</dd>
                </div>
              )}
              <div className="mt-1 flex justify-between border-t border-line pt-3 text-[15px] font-bold text-ink">
                <dt>Total</dt>
                <dd className="tabular">{inr(totals.total, true)}</dd>
              </div>
            </dl>
          </div>
        </CardBody>
      </Card>

      <BillingCard billing={billing} taxed={taxed} />

      <FormActions>
        <Link href={initial.id ? `/invoices/${initial.id}` : "/invoices"} className={buttonClass("secondary")}>
          Cancel
        </Link>
        <SubmitButton>{issued ? "Save changes" : "Save draft"}</SubmitButton>
      </FormActions>
    </ActionForm>
  );
}

function DiscountInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { errors } = useFormState();
  return (
    <>
      <Input id="discount" name="discount" type="number" inputMode="decimal" min={0} step="0.01" value={value} onChange={(e) => onChange(e.target.value)} className="h-9 text-right" aria-invalid={Boolean(errors.discount)} />
      {errors.discount && <p className="mt-1 text-xs font-medium text-danger">{errors.discount}</p>}
    </>
  );
}

/** The supplier GST and bank details the PDF will print (only when a line is taxed), read from Configuration. */
function BillingCard({ billing, taxed }: { billing: BillingInfo & { canConfigure: boolean }; taxed: boolean }) {
  const configure = billing.canConfigure ? (
    <Link href="/settings?section=gst" className="font-semibold text-brand-600 hover:text-brand-800">
      Configuration → GST &amp; bank details
    </Link>
  ) : (
    "Configuration → GST & bank details (ask an administrator)"
  );
  return (
    <Card>
      <CardHeader title="GST & bank details" subtitle={taxed ? "Printed on this tax invoice, from Configuration." : "No line is taxed, so the invoice leaves out GST and bank details."} />
      {taxed && (
        <CardBody className="flex flex-col gap-4">
          {(billing.gst.length === 0 || billing.bank.length === 0) && (
            <Alert tone="warning">
              {billing.gst.length === 0 ? "No GSTIN" : "No bank account"} is set up yet. Add it under {configure}.
            </Alert>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <DetailList title="GST" rows={billing.gst} />
            <DetailList title="Bank" rows={billing.bank} note={billing.note} />
          </div>
          {billing.canConfigure && billing.gst.length > 0 && billing.bank.length > 0 && <p className="text-xs text-muted">Change these under {configure}.</p>}
        </CardBody>
      )}
    </Card>
  );
}

function DetailList({ title, rows, note }: { title: string; rows: [string, string][]; note?: string }) {
  return (
    <div className="rounded-xl bg-field p-4 text-sm">
      <div className="mb-2 text-[11px] font-semibold tracking-[0.08em] text-muted uppercase">{title}</div>
      {rows.length === 0 && !note && <p className="text-muted">Not set up</p>}
      <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted">{k}</dt>
            <dd className="font-medium break-words text-ink">{v}</dd>
          </div>
        ))}
      </dl>
      {note && <p className="mt-2 whitespace-pre-line text-muted">{note}</p>}
    </div>
  );
}

/**
 * Tick-boxes for a line's taxes: none (No tax), CGST 9% + SGST 9% within the state, or IGST 18% across states.
 * IGST is charged alone: ticking it clears the other taxes, and while it is ticked the others can't be ticked.
 */
function TaxPicker({ label, value, options, onChange }: { label: string; value: string[]; options: TaxRate[]; onChange: (taxes: string[]) => void }) {
  const igstTicked = options.some((o) => isIgst(o) && value.includes(taxLabel(o)));
  const toggle = (o: TaxRate, on: boolean) => {
    const key = taxLabel(o);
    if (on && isIgst(o)) return onChange([key]);
    onChange(options.map(taxLabel).filter((k) => (k === key ? on : value.includes(k))));
  };
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={label}
          title={value.join(" + ") || undefined}
          className="field-chevron h-10 w-full truncate rounded-[10px] border border-line-strong bg-white pr-9 pl-3 text-left text-base text-ink focus:border-brand-500 focus:ring-[3px] focus:ring-brand-100 focus:outline-none sm:pl-3.5 sm:text-sm"
        >
          {value.length ? value.join(" + ") : "No tax"}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={6} className="z-50 flex min-w-52 animate-fade-in flex-col gap-1 rounded-xl border border-line bg-white p-2 shadow-popover">
          <TaxOptionRow label="No tax" checked={value.length === 0} onChange={() => onChange([])} />
          {options.map((o) => {
            const checked = value.includes(taxLabel(o));
            return <TaxOptionRow key={taxLabel(o)} label={taxLabel(o)} checked={checked} disabled={igstTicked && !checked} onChange={(on) => toggle(o, on)} />;
          })}
          <p className="max-w-52 px-2 pt-1 text-xs text-muted">Within the state: CGST + SGST. Another state: IGST alone.</p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function TaxOptionRow({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void }) {
  return (
    <div className={cn("rounded-lg px-2 py-1.5 [&>label]:w-full", disabled ? "opacity-45 [&_*]:cursor-not-allowed" : "hover:bg-field")}>
      <Checkbox label={label} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </div>
  );
}

function LineEditor({
  lines,
  computed,
  onChange,
  onRemove,
  taxes,
}: {
  lines: Line[];
  computed: number[];
  onChange: (index: number, patch: Partial<Line>) => void;
  onRemove: (index: number) => void;
  taxes: TaxRate[];
}) {
  const { errors } = useFormState();
  const err = (i: number, key: string) => errors[`items.${i}.${key}`];
  // Shown while editing, before the server would refuse the save.
  const taxError = (l: Line) => gstComboError(taxes.filter((o) => l.taxes.includes(taxLabel(o))));
  return (
    <div className="flex flex-col gap-3">
      {errors.items && <p className="text-xs font-medium text-danger">{errors.items}</p>}
      <div className="hidden grid-cols-[minmax(0,1fr)_76px_112px_200px_110px_36px] gap-2 px-1 text-xs font-semibold text-muted md:grid">
        <span>Item &amp; description</span>
        <span>Qty</span>
        <span>Rate (₹)</span>
        <span>Tax</span>
        <span className="text-right">Amount</span>
        <span />
      </div>
      {lines.map((l, i) => (
        <div key={i} className="grid grid-cols-2 gap-2 rounded-xl border border-line-soft p-3 md:grid-cols-[minmax(0,1fr)_76px_112px_200px_110px_36px] md:items-start md:border-0 md:p-0">
          <div className="col-span-2 flex flex-col gap-1.5 md:col-span-1">
            <Input aria-label={`Line ${i + 1} item`} placeholder="Item" value={l.description} onChange={(e) => onChange(i, { description: e.target.value })} maxLength={500} aria-invalid={Boolean(err(i, "description"))} />
            {err(i, "description") && <p className="text-xs font-medium text-danger">{err(i, "description")}</p>}
            <Textarea
              aria-label={`Line ${i + 1} description`}
              placeholder="Description (optional)"
              value={l.details}
              onChange={(e) => onChange(i, { details: e.target.value })}
              rows={2}
              maxLength={1000}
              className="min-h-0 resize-y text-[13px]"
              aria-invalid={Boolean(err(i, "details"))}
            />
            {err(i, "details") && <p className="text-xs font-medium text-danger">{err(i, "details")}</p>}
          </div>
          <div>
            <Input aria-label={`Line ${i + 1} quantity`} type="number" inputMode="decimal" min={0} step="0.01" value={l.quantity} onChange={(e) => onChange(i, { quantity: e.target.value })} aria-invalid={Boolean(err(i, "quantity"))} />
            {err(i, "quantity") && <p className="mt-1 text-xs font-medium text-danger">{err(i, "quantity")}</p>}
          </div>
          <div>
            <Input aria-label={`Line ${i + 1} rate`} type="number" inputMode="decimal" min={0} step="0.01" placeholder="0.00" value={l.rate} onChange={(e) => onChange(i, { rate: e.target.value })} aria-invalid={Boolean(err(i, "rate"))} />
            {err(i, "rate") && <p className="mt-1 text-xs font-medium text-danger">{err(i, "rate")}</p>}
          </div>
          <div>
            <TaxPicker label={`Line ${i + 1} tax`} value={l.taxes} options={taxes} onChange={(t) => onChange(i, { taxes: t })} />
            {(taxError(l) ?? err(i, "taxes")) && <p className="mt-1 text-xs font-medium text-danger">{taxError(l) ?? err(i, "taxes")}</p>}
          </div>
          <div className="flex h-10 items-center justify-end text-sm font-semibold text-ink tabular">{inr(computed[i] ?? 0, true)}</div>
          <button
            type="button"
            aria-label={`Remove line ${i + 1}`}
            disabled={lines.length === 1}
            onClick={() => onRemove(i)}
            className="flex size-10 items-center justify-center justify-self-end rounded-lg text-muted hover:bg-danger-bg hover:text-danger disabled:pointer-events-none disabled:opacity-40 md:size-9"
          >
            <Trash2 className="size-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
