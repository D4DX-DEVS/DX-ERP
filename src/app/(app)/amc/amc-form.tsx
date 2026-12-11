"use client";

import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, ArrowRight, Check, Plus, Trash2 } from "lucide-react";
import { ActionForm, Field, FormActions, FormGrid, SubmitButton, useFormState } from "@/components/ui/form";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/input";
import { PeoplePicker, type PickerOption } from "@/components/ui/people-picker";
import { cn } from "@/lib/cn";
import { inr, round2 } from "@/lib/format";
import type { AmcBillingFrequency, AmcCharging, AmcCurrency, AmcFrequency, AmcSystemKind } from "@/lib/models/amc";
import { SupportEditor } from "./_components/support-editor";
import { supportNumbers, type SupportDraft, type SupportOptions } from "./_lib/support-draft";
import { BILLING_LABEL, CHARGING_LABEL, FREQUENCY_LABEL, SYSTEM_KIND_LABEL, clientPriceRows, costInInr, defaultUnitPrice, priceAmc } from "./_lib/pricing";
import type { AmcTaxOption } from "./_lib/taxes";
import { termLabel } from "./_lib/content";
import { createAmc, updateAmc } from "./actions";

export interface SystemDraft {
  key: string;
  _id?: string;
  kind: AmcSystemKind;
  name: string;
  stack: string;
  environment: string;
  ownership: "client" | "d4dx";
  credentialsAt: string;
}

export interface LineDraft {
  key: string;
  _id?: string;
  catalogItem?: string;
  name: string;
  details: string;
  category: string;
  frequency: AmcFrequency;
  unit: string;
  quantity: string;
  answer: string;
  /** "" for people without `amc.costs` (the server keeps the stored cost). */
  unitCost: string;
  costCurrency: AmcCurrency;
  markupPercent: string;
  unitPrice: string;
  charging: AmcCharging;
  sac: string;
  vendor: string;
  plan: string;
  quantityQuestion?: string;
  noteQuestion?: string;
}

/** A catalog item offered in the builder; `cost` only for `amc.costs` holders. */
export interface CatalogOption {
  id: string;
  name: string;
  details: string;
  category: string;
  frequency: AmcFrequency;
  unit: string;
  charging: AmcCharging;
  sac: string;
  quantityQuestion: string;
  noteQuestion: string;
  /** Selling price at today's dollar rate. */
  unitPrice: number;
  cost?: { cost: number; currency: AmcCurrency; markup: number; sellPrice: number | null };
}

export interface AmcFormData {
  clients: { id: string; name: string; clientNo: string }[];
  projects: { id: string; label: string; client: string; budget?: number }[];
  people: PickerOption[];
  catalog: CatalogOption[];
  templates: { id: string; name: string; defaultForAmc: boolean }[];
  taxOptions: AmcTaxOption[];
  supportOptions: SupportOptions;
  showCosts: boolean;
  /** Can open the cost catalog to add items (`amc.catalog`). */
  canManageCatalog: boolean;
  minMarginPercent: number;
}

export interface AmcFormInitial {
  id?: string;
  /** The client has seen this AMC: saving keeps the previous version. */
  sent: boolean;
  title: string;
  client: string;
  projects: string[];
  owner: string;
  validUntil: string;
  systems: SystemDraft[];
  lines: LineDraft[];
  support: SupportDraft;
  startDate: string;
  termMonths: string;
  billingFrequency: AmcBillingFrequency;
  discountPercent: string;
  contingencyPercent: string;
  taxKey: string;
  fxRate: string;
  escalationPercent: string;
  noticeDays: string;
  paymentTermDays: string;
  vendorPriceChange: "absorb" | "pass_on";
  documents: string[];
}

const n = (v: string) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
let keySeq = 0;
const newKey = () => `k${Date.now().toString(36)}${(keySeq++).toString(36)}`;

/** Form-level error for a list that has no input of its own. */
function ErrorText({ name }: { name: string }) {
  const { errors } = useFormState();
  return errors[name] ? <p className="text-xs font-medium text-danger">{errors[name]}</p> : null;
}

const STEPS = [
  { title: "Client and systems", text: "Who the AMC is for and which websites, apps or servers it looks after." },
  { title: "Services and costs", text: "The running services those systems need, such as hosting, domains, email and licences. Skip this step if the AMC is support only." },
  { title: "Support", text: "What the D4DX team provides, whether or not the client uses it: hours, response times and the work included." },
  { title: "Price and terms", text: "When it starts, how long it runs, how often it is invoiced and the contract terms." },
  { title: "Documents", text: "The AMC PDF is always made. Tick any extra documents to print with it, then save. You can check the PDF before it is final." },
] as const;

/** Step that holds a field, so a server error opens the step where it can be fixed. */
function stepOfField(name: string): number {
  const root = name.split(".")[0];
  if (["title", "client", "owner", "validUntil", "projects", "systems"].includes(root)) return 0;
  if (root === "lines") return 1;
  if (root === "support") return 2;
  if (root === "documents" || root === "revisionNote") return 4;
  return 3;
}

/** What each way of charging means, under the "Charged" choice. */
const CHARGING_HELP: Record<AmcCharging, string> = {
  included: "Part of the AMC fee, inside “Maintenance and support”.",
  pass_through: "Part of the AMC fee, shown as its own line so the client sees it.",
  actuals: "Not in the fee: invoiced later for what is actually used. The price here is an estimate.",
  client_direct: "Not in the fee: the client pays the provider directly. Listed for information.",
};

/** Clickable step headers; a step holding a server error is marked red. */
function WizardSteps({ step, onStep }: { step: number; onStep: (i: number) => void }) {
  const { errors } = useFormState();
  const bad = new Set(Object.keys(errors).map(stepOfField));
  return (
    <ol className="flex items-center gap-1 rounded-card border border-line bg-white p-1.5 shadow-card">
      {STEPS.map((s, i) => (
        <li key={s.title} className={cn("min-w-0", i === step ? "flex-[2_1_0%]" : "flex-1")}>
          <button
            type="button"
            onClick={() => onStep(i)}
            aria-current={i === step ? "step" : undefined}
            title={s.title}
            className={cn("flex w-full items-center justify-center gap-2 rounded-lg px-2 py-2 text-[13px] font-semibold transition-colors xl:justify-start", i === step ? "bg-brand-50 text-brand-700" : "text-ink-2 hover:bg-field")}
          >
            <span
              className={cn(
                "flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold",
                bad.has(i) ? "bg-danger text-white" : i === step ? "bg-brand-500 text-white" : i < step ? "bg-brand-100 text-brand-700" : "bg-field text-muted",
              )}
            >
              {bad.has(i) ? "!" : i < step ? <Check className="size-3.5" aria-hidden /> : i + 1}
            </span>
            <span className={cn("truncate", i !== step && "max-xl:hidden")}>{s.title}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

/** One wizard step: every step stays mounted (hidden when not current) so the form posts all of it. */
function Section({ index, step, children }: { index: number; step: number; children: ReactNode }) {
  const s = STEPS[index];
  return (
    <Card className={index === step ? undefined : "hidden"}>
      <CardHeader title={`${index + 1}. ${s.title}`} subtitle={s.text} />
      <CardBody className="flex flex-col gap-4">{children}</CardBody>
    </Card>
  );
}

export function AmcForm({ initial, data }: { initial: AmcFormInitial; data: AmcFormData }) {
  const router = useRouter();
  const { showCosts } = data;
  const [client, setClient] = useState(initial.client);
  const [projects, setProjects] = useState(initial.projects);
  const [systems, setSystems] = useState(initial.systems);
  const [lines, setLines] = useState(initial.lines);
  const [support, setSupport] = useState(initial.support);
  const [startDate, setStartDate] = useState(initial.startDate);
  const [termMonths, setTermMonths] = useState(initial.termMonths);
  const [billing, setBilling] = useState(initial.billingFrequency);
  const [discount, setDiscount] = useState(initial.discountPercent);
  const [contingency, setContingency] = useState(initial.contingencyPercent);
  const [taxKey, setTaxKey] = useState(initial.taxKey);
  const [fxRate, setFxRate] = useState(initial.fxRate);
  const [documents, setDocuments] = useState(initial.documents);
  const [pick, setPick] = useState("");
  const [step, setStep] = useState(0);
  const [stepError, setStepError] = useState("");
  const topRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  const goTo = (i: number) => {
    setStepError("");
    setStep(i);
    topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const next = () => {
    if (step === 0 && !titleRef.current?.value.trim()) {
      setStepError("Give the AMC a title first, e.g. “Website maintenance 2027”.");
      return;
    }
    if (step === 0 && !client) {
      setStepError("Choose the client first.");
      return;
    }
    goTo(step + 1);
  };

  const taxes = data.taxOptions.find((o) => o.key === taxKey)?.taxes ?? [];
  const pricingInput = {
    lines: lines.map((l) => ({ name: l.name, frequency: l.frequency, quantity: n(l.quantity), unit: l.unit, unitCost: n(l.unitCost), costCurrency: l.costCurrency, unitPrice: n(l.unitPrice), charging: l.charging })),
    support: supportNumbers(support),
    termMonths: Math.round(n(termMonths)),
    billingFrequency: billing,
    startDate,
    contingencyPercent: n(contingency),
    discountPercent: n(discount),
    taxRates: taxes.map((t) => t.rate),
    fxRate: n(fxRate),
  };
  const priced = priceAmc(pricingInput);
  const rows = clientPriceRows(pricingInput, priced, termLabel(pricingInput.termMonths || 12));
  // How "Maintenance & support" and the cost are worked out, in words, so the starting figures make sense.
  const months = pricingInput.termMonths || 12;
  const hours = n(support.includedHours);
  const supportHow = support.pricing === "fixed" ? `${inr(n(support.fixedMonthly))} a month` : `${hours} hrs a month × ${inr(n(support.hourlyRate))}`;
  const servicesInFee = round2(priced.bundledFee - priced.supportPrice);
  const bundleHow = [priced.supportPrice > 0 ? `Support: ${supportHow} × ${months} months` : "", servicesInFee > 0 ? `Services: ${inr(servicesInFee, true)}` : ""].filter(Boolean);
  const servicesCost = round2(priced.costTotal - priced.supportCost);
  const costHow = [priced.supportCost > 0 ? `Team time: ${hours} hrs a month × ${inr(n(support.costPerHour))} × ${months} months` : "", servicesCost > 0 ? `Services: ${inr(servicesCost, true)}` : ""].filter(Boolean);
  const clientProjects = data.projects.filter((p) => p.client === client);
  const projectValue = clientProjects.filter((p) => projects.includes(p.id)).reduce((s, p) => s + (p.budget ?? 0), 0);
  const usesUsd = lines.some((l) => l.costCurrency === "USD");

  const setLine = (key: string, patch: Partial<LineDraft>) =>
    setLines((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l;
        const next = { ...l, ...patch };
        // Cost, currency or markup changed: the price follows. Price typed: the markup follows.
        if (showCosts && ("unitCost" in patch || "costCurrency" in patch || "markupPercent" in patch)) {
          next.unitPrice = String(defaultUnitPrice(n(next.unitCost), next.costCurrency, n(fxRate), n(next.markupPercent)));
        } else if (showCosts && "unitPrice" in patch) {
          const costInr = costInInr(n(next.unitCost), next.costCurrency, n(fxRate));
          if (costInr > 0) next.markupPercent = String(round2((n(next.unitPrice) / costInr - 1) * 100));
        }
        return next;
      }),
    );

  const changeFx = (value: string) => {
    setFxRate(value);
    // Dollar costs are re-priced at the new rate, keeping their markup.
    setLines((prev) => prev.map((l) => (l.costCurrency === "USD" ? { ...l, unitPrice: String(defaultUnitPrice(n(l.unitCost), "USD", n(value), n(l.markupPercent))) } : l)));
  };

  const addFromCatalog = (id: string) => {
    const c = data.catalog.find((x) => x.id === id);
    if (!c) return;
    const cost = c.cost;
    const price = cost ? defaultUnitPrice(cost.cost, cost.currency, n(fxRate), cost.markup, cost.sellPrice) : c.unitPrice;
    const costInr = cost ? costInInr(cost.cost, cost.currency, n(fxRate)) : 0;
    setLines((prev) => [
      ...prev,
      {
        key: newKey(),
        catalogItem: c.id,
        name: c.name,
        details: c.details,
        category: c.category,
        frequency: c.frequency,
        unit: c.unit,
        quantity: "1",
        answer: "",
        unitCost: cost ? String(cost.cost) : "",
        costCurrency: cost?.currency ?? "INR",
        markupPercent: cost ? String(cost.sellPrice != null && costInr > 0 ? round2((price / costInr - 1) * 100) : cost.markup) : "",
        unitPrice: String(price),
        charging: c.charging,
        sac: c.sac,
        vendor: "",
        plan: "",
        quantityQuestion: c.quantityQuestion || undefined,
        noteQuestion: c.noteQuestion || undefined,
      },
    ]);
  };

  const addCustom = () =>
    setLines((prev) => [
      ...prev,
      { key: newKey(), name: "", details: "", category: "Other", frequency: "monthly", unit: "unit", quantity: "1", answer: "", unitCost: showCosts ? "0" : "", costCurrency: "INR", markupPercent: showCosts ? "0" : "", unitPrice: "", charging: "pass_through", sac: "", vendor: "", plan: "" },
    ]);

  const setSystem = (key: string, patch: Partial<SystemDraft>) => setSystems((prev) => prev.map((s) => (s.key === key ? { ...s, ...patch } : s)));

  const belowMargin = showCosts && priced.net > 0 && priced.marginPercent < data.minMarginPercent;

  return (
    <ActionForm<{ id: string }>
      action={(input) => (initial.id ? updateAmc(initial.id, input) : createAmc(input))}
      values={{
        client,
        projects,
        // Form-only keys (key, catalog questions) are dropped by the server's schema.
        systems,
        lines,
        support,
        startDate,
        termMonths,
        billingFrequency: billing,
        discountPercent: discount,
        contingencyPercent: contingency,
        taxes,
        fxRate,
        documents,
      }}
      successMessage="AMC saved"
      refresh={false}
      onSuccess={(d) => router.push(`/amc/${d.id}`)}
      onFieldErrors={(fe) => {
        const steps = Object.keys(fe).map(stepOfField);
        if (steps.length) goTo(Math.min(...steps));
      }}
      className="gap-4"
    >
      <div ref={topRef} className="scroll-mt-20">
        <WizardSteps step={step} onStep={goTo} />
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px] xl:items-start">
        <div className="flex min-w-0 flex-col gap-4">
          <Section index={0} step={step}>
            <FormGrid>
              <Field label="Title" name="title" required className="sm:col-span-2">
                <Input ref={titleRef} id="title" name="title" defaultValue={initial.title} maxLength={200} placeholder="e.g. Website and mobile app maintenance 2027" />
              </Field>
              <Field label="Client" name="client" required>
                <Select
                  id="client"
                  value={client}
                  onChange={(e) => {
                    setClient(e.target.value);
                    setProjects([]);
                  }}
                >
                  <option value="">Choose a client</option>
                  {data.clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {c.clientNo}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Account manager" name="owner" hint="The client’s main contact at D4DX. They get the reminders.">
                <PeoplePicker name="owner" options={data.people} defaultValue={initial.owner || null} placeholder="Choose a person" />
              </Field>
              <Field label="Quotation valid until" name="validUntil" hint="The price holds until this date. After it, set a new date before finalising.">
                <Input id="validUntil" name="validUntil" type="date" defaultValue={initial.validUntil} />
              </Field>
              <Field label="Linked projects" name="projects" className="sm:col-span-2" hint="The projects this AMC looks after. For reference only.">
                {!client ? (
                  <p className="text-sm text-muted">Choose the client first.</p>
                ) : clientProjects.length === 0 ? (
                  <p className="text-sm text-muted">This client has no projects.</p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {clientProjects.map((p) => (
                      <Checkbox key={p.id} label={p.label} checked={projects.includes(p.id)} onChange={(e) => setProjects(e.target.checked ? [...projects, p.id] : projects.filter((x) => x !== p.id))} />
                    ))}
                  </div>
                )}
              </Field>
            </FormGrid>
            <div className="flex flex-col gap-2">
              <div>
                <div className="text-xs font-semibold text-ink-2 sm:text-[13px]">Systems covered</div>
                <p className="text-xs text-muted">Each website, app or server this AMC looks after, and where its passwords are kept.</p>
              </div>
              {systems.map((s, i) => (
                <div key={s.key} className="grid gap-2 rounded-xl border border-line-soft p-3 sm:grid-cols-2 lg:grid-cols-3">
                  <Field name={`systems.${i}.kind`}>
                    <Select aria-label="Kind" value={s.kind} onChange={(e) => setSystem(s.key, { kind: e.target.value as AmcSystemKind })}>
                      {(Object.keys(SYSTEM_KIND_LABEL) as AmcSystemKind[]).map((k) => (
                        <option key={k} value={k}>
                          {SYSTEM_KIND_LABEL[k]}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field name={`systems.${i}.name`}>
                    <Input aria-label="Name" value={s.name} onChange={(e) => setSystem(s.key, { name: e.target.value })} maxLength={200} placeholder="Name or URL" />
                  </Field>
                  <Field name={`systems.${i}.stack`}>
                    <Input aria-label="Technology stack" value={s.stack} onChange={(e) => setSystem(s.key, { stack: e.target.value })} maxLength={200} placeholder="Stack, e.g. Next.js + Postgres" />
                  </Field>
                  <Field name={`systems.${i}.environment`}>
                    <Input aria-label="Environments" value={s.environment} onChange={(e) => setSystem(s.key, { environment: e.target.value })} maxLength={200} placeholder="Environments, e.g. production, staging" />
                  </Field>
                  <Field name={`systems.${i}.ownership`}>
                    <Select aria-label="Account owner" value={s.ownership} onChange={(e) => setSystem(s.key, { ownership: e.target.value as SystemDraft["ownership"] })}>
                      <option value="client">Accounts owned by the client</option>
                      <option value="d4dx">Accounts owned by D4DX</option>
                    </Select>
                  </Field>
                  <div className="flex gap-2">
                    <Input aria-label="Where credentials are kept" value={s.credentialsAt} onChange={(e) => setSystem(s.key, { credentialsAt: e.target.value })} maxLength={200} placeholder="Credentials kept in…" />
                    <Button variant="ghost" size="icon" aria-label="Remove system" icon={<Trash2 className="size-4" aria-hidden />} onClick={() => setSystems(systems.filter((x) => x.key !== s.key))} />
                  </div>
                </div>
              ))}
              <Button
                variant="secondary"
                size="sm"
                className="self-start"
                icon={<Plus className="size-4" aria-hidden />}
                onClick={() => setSystems([...systems, { key: newKey(), kind: "website", name: "", stack: "", environment: "", ownership: "client", credentialsAt: "" }])}
              >
                Add system
              </Button>
            </div>
          </Section>

          <Section index={1} step={step}>
            {showCosts && (
              <p className="rounded-xl bg-field px-3.5 py-2.5 text-[13px] leading-relaxed text-ink-2">
                <strong className="text-ink">Cost</strong> is what D4DX pays the provider. <strong className="text-ink">Markup</strong> is the percentage added on top: a ₹1,000 cost
                with 20% markup is priced at ₹1,200. Change the markup or the price and the other follows. The client never sees costs or markups.
              </p>
            )}
            <div className="flex flex-col gap-2 sm:flex-row">
              {data.catalog.length > 0 ? (
                <Select
                  aria-label="Add from catalog"
                  value={pick}
                  onChange={(e) => {
                    addFromCatalog(e.target.value);
                    setPick("");
                  }}
                  className="min-w-0 flex-1"
                >
                  <option value="">Add from the cost catalog…</option>
                  {data.catalog.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.category} · {c.name}
                    </option>
                  ))}
                </Select>
              ) : (
                <p className="min-w-0 flex-1 rounded-xl border border-dashed border-line px-3.5 py-2.5 text-[13px] leading-relaxed text-ink-2">
                  <strong className="text-ink">The cost catalog is empty.</strong> Hosting, domains, email and licences are set up once in the cost catalog, with what D4DX pays and the
                  markup, and then show up here for every AMC.{" "}
                  {data.canManageCatalog ? (
                    <Link href="/amc/catalog" target="_blank" className="font-medium text-brand-600 hover:underline">
                      Open the cost catalog
                    </Link>
                  ) : (
                    "Ask finance to add them."
                  )}{" "}
                  For now, use Custom item.
                </p>
              )}
              <Button variant="secondary" onClick={addCustom} icon={<Plus className="size-4" aria-hidden />}>
                Custom item
              </Button>
            </div>
            <ErrorText name="lines" />
            {lines.length === 0 && (
              <p className="text-sm text-muted">
                No items yet. {data.catalog.length > 0 ? "Pick one from the catalog above, add your own," : "Add your own"} or go to the next step if the AMC is support only.
              </p>
            )}
            {lines.map((l, i) => {
              const f = priced.lines[i];
              return (
                <div key={l.key} className="flex flex-col gap-2 rounded-xl border border-line-soft p-3">
                  <div className="flex items-start gap-2">
                    <Field name={`lines.${i}.name`} className="flex-1">
                      <Input aria-label="Item name" value={l.name} onChange={(e) => setLine(l.key, { name: e.target.value })} maxLength={200} placeholder="Item name" className="font-medium" />
                    </Field>
                    <Button variant="ghost" size="icon" aria-label="Remove item" icon={<Trash2 className="size-4" aria-hidden />} onClick={() => setLines(lines.filter((x) => x.key !== l.key))} />
                  </div>
                  <div className={cn("grid gap-2 sm:grid-cols-2", showCosts ? "lg:grid-cols-4" : "lg:grid-cols-3")}>
                    <Field label="Frequency" name={`lines.${i}.frequency`}>
                      <Select aria-label="Frequency" value={l.frequency} onChange={(e) => setLine(l.key, { frequency: e.target.value as AmcFrequency, ...(e.target.value === "per_use" ? { charging: "actuals" as const } : {}) })}>
                        {(Object.keys(FREQUENCY_LABEL) as AmcFrequency[]).map((k) => (
                          <option key={k} value={k}>
                            {FREQUENCY_LABEL[k]}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label={l.quantityQuestion ?? "Quantity"} name={`lines.${i}.quantity`}>
                      <div className="flex items-center gap-1.5">
                        <Input aria-label="Quantity" type="number" inputMode="decimal" min={0} step="any" value={l.quantity} onChange={(e) => setLine(l.key, { quantity: e.target.value })} />
                        <Input aria-label="Unit" value={l.unit} onChange={(e) => setLine(l.key, { unit: e.target.value })} maxLength={40} className="w-24" />
                      </div>
                    </Field>
                    {showCosts && (
                      <Field label="Cost / unit" name={`lines.${i}.unitCost`}>
                        <div className="flex gap-1.5">
                          <Select aria-label="Cost currency" value={l.costCurrency} onChange={(e) => setLine(l.key, { costCurrency: e.target.value as AmcCurrency })} className="w-20 shrink-0">
                            <option value="INR">₹</option>
                            <option value="USD">$</option>
                          </Select>
                          <Input aria-label="Cost per unit" type="number" inputMode="decimal" min={0} step="0.01" value={l.unitCost} onChange={(e) => setLine(l.key, { unitCost: e.target.value })} />
                        </div>
                      </Field>
                    )}
                    {showCosts && (
                      <Field label="Markup %" name={`lines.${i}.markupPercent`}>
                        <Input aria-label="Markup percent" type="number" inputMode="decimal" step="0.01" value={l.markupPercent} onChange={(e) => setLine(l.key, { markupPercent: e.target.value })} />
                      </Field>
                    )}
                    <Field label="Price / unit (₹)" name={`lines.${i}.unitPrice`}>
                      <Input aria-label="Price per unit" type="number" inputMode="decimal" min={0} step="0.01" value={l.unitPrice} onChange={(e) => setLine(l.key, { unitPrice: e.target.value })} />
                    </Field>
                    <Field label="Charged" name={`lines.${i}.charging`} className={showCosts ? "lg:col-span-2" : undefined} hint={CHARGING_HELP[l.charging]}>
                      <Select aria-label="How it is charged" value={l.charging} onChange={(e) => setLine(l.key, { charging: e.target.value as AmcCharging })}>
                        {(Object.keys(CHARGING_LABEL) as AmcCharging[]).map((k) => (
                          <option key={k} value={k} disabled={l.frequency === "per_use" && (k === "included" || k === "pass_through")}>
                            {CHARGING_LABEL[k]}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <div className={cn("flex flex-col justify-end text-sm", showCosts ? "lg:col-span-2" : undefined)}>
                      <span className="text-xs text-muted">{f?.inFee ? (l.frequency === "one_time" ? "One-time" : `Over ${termLabel(pricingInput.termMonths || 12)}`) : l.frequency === "per_use" ? "Per use, at actuals" : "Estimate, not in the fee"}</span>
                      <span className="font-semibold text-ink tabular">{l.frequency === "per_use" ? `${inr(n(l.unitPrice), true)} / ${l.unit}` : inr(f?.price ?? 0, true)}</span>
                      {showCosts && f?.inFee && <span className="text-xs text-muted">Cost {inr(f.cost, true)}</span>}
                    </div>
                  </div>
                  <details className="group text-sm">
                    <summary className="cursor-pointer text-xs font-medium text-brand-600">More details: vendor, plan, tax code, notes</summary>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      {l.noteQuestion && (
                        <Field label={l.noteQuestion} name={`lines.${i}.answer`} className="sm:col-span-2">
                          <Input aria-label={l.noteQuestion} value={l.answer} onChange={(e) => setLine(l.key, { answer: e.target.value })} maxLength={300} />
                        </Field>
                      )}
                      <Field label="Category" name={`lines.${i}.category`}>
                        <Input aria-label="Category" value={l.category} onChange={(e) => setLine(l.key, { category: e.target.value })} maxLength={100} />
                      </Field>
                      <Field label="SAC code" name={`lines.${i}.sac`} hint="Tax code printed on invoices, e.g. 998315 for hosting. Finance can tell you.">
                        <Input aria-label="SAC code" value={l.sac} onChange={(e) => setLine(l.key, { sac: e.target.value })} maxLength={20} />
                      </Field>
                      <Field label="Vendor" name={`lines.${i}.vendor`}>
                        <Input aria-label="Vendor" value={l.vendor} onChange={(e) => setLine(l.key, { vendor: e.target.value })} maxLength={100} placeholder="e.g. AWS" />
                      </Field>
                      <Field label="Plan" name={`lines.${i}.plan`}>
                        <Input aria-label="Plan" value={l.plan} onChange={(e) => setLine(l.key, { plan: e.target.value })} maxLength={100} placeholder="e.g. t3.medium, Business Starter" />
                      </Field>
                      <Field label="Details" name={`lines.${i}.details`} className="sm:col-span-2">
                        <Textarea aria-label="Details" rows={2} value={l.details} onChange={(e) => setLine(l.key, { details: e.target.value })} maxLength={1000} />
                      </Field>
                    </div>
                  </details>
                </div>
              );
            })}
          </Section>

          <Section index={2} step={step}>
            <SupportEditor value={support} onChange={setSupport} options={data.supportOptions} showCosts={showCosts} />
          </Section>

          <Section index={3} step={step}>
            <FormGrid cols={3}>
              <Field label="Start date" name="startDate" required>
                <Input id="startDate" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
              </Field>
              <Field label="Term (months)" name="termMonths" required hint={`How long it runs: 12 is one year.${priced.endDate ? ` Ends ${priced.endDate.split("-").reverse().join("-")}.` : ""}`}>
                <Input id="termMonths" type="number" inputMode="numeric" min={1} max={120} step={1} value={termMonths} onChange={(e) => setTermMonths(e.target.value)} />
              </Field>
              <Field label="Billing" name="billingFrequency" required hint="How often the client is invoiced, each time for the period ahead.">
                <Select id="billingFrequency" value={billing} onChange={(e) => setBilling(e.target.value as AmcBillingFrequency)}>
                  {(Object.keys(BILLING_LABEL) as AmcBillingFrequency[]).map((k) => (
                    <option key={k} value={k}>
                      {BILLING_LABEL[k]} in advance
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="GST" name="taxes" required hint="CGST + SGST when the client is in the same state as D4DX; IGST when in another state.">
                <Select id="taxes" value={taxKey} onChange={(e) => setTaxKey(e.target.value)}>
                  {data.taxOptions.map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Discount %" name="discountPercent" hint="For example, for paying the year upfront.">
                <Input id="discountPercent" type="number" inputMode="decimal" min={0} max={100} step="0.01" value={discount} onChange={(e) => setDiscount(e.target.value)} />
              </Field>
              {showCosts && (
                <Field label="Contingency %" name="contingencyPercent" hint="A safety buffer for price rises or extra work, added into the prices. The client does not see it as its own line.">
                  <Input id="contingencyPercent" type="number" inputMode="decimal" min={0} max={100} step="0.01" value={contingency} onChange={(e) => setContingency(e.target.value)} />
                </Field>
              )}
              {showCosts && (
                <Field label="Dollar rate (₹ per $1)" name="fxRate" required={usesUsd} hint="Today’s rate. Turns dollar costs (such as AWS) into rupees.">
                  <Input id="fxRate" type="number" inputMode="decimal" min={0} step="0.0001" value={fxRate} onChange={(e) => changeFx(e.target.value)} />
                </Field>
              )}
              <Field label="Renewal price increase %" name="escalationPercent" hint="How much the price goes up if the AMC is renewed. Written into the agreement.">
                <Input id="escalationPercent" name="escalationPercent" type="number" inputMode="decimal" min={0} max={100} step="0.01" defaultValue={initial.escalationPercent} />
              </Field>
              <Field label="Notice period (days)" name="noticeDays" hint="Written notice needed to end the AMC early.">
                <Input id="noticeDays" name="noticeDays" type="number" inputMode="numeric" min={0} max={365} step={1} defaultValue={initial.noticeDays} />
              </Field>
              <Field label="Invoice payment term (days)" name="paymentTermDays" hint="Days the client has to pay each invoice.">
                <Input id="paymentTermDays" name="paymentTermDays" type="number" inputMode="numeric" min={0} max={365} step={1} defaultValue={initial.paymentTermDays} />
              </Field>
              <Field label="Vendor price changes" name="vendorPriceChange" className="sm:col-span-2 lg:col-span-1" hint="If a provider raises its price during the term, who pays the difference.">
                <Select id="vendorPriceChange" name="vendorPriceChange" defaultValue={initial.vendorPriceChange}>
                  <option value="pass_on">Passed on to the client</option>
                  <option value="absorb">Absorbed by D4DX for the term</option>
                </Select>
              </Field>
            </FormGrid>
          </Section>

          <Section index={4} step={step}>
            {data.templates.length === 0 ? (
              <p className="text-sm text-muted">No extra documents are published, and none are needed: the AMC PDF already has the price, support, payment schedule and your terms and conditions.</p>
            ) : (
              <Field label="Extra documents to print with the AMC (optional)" name="documents" hint="The AMC PDF already has everything; tick one only if the client needs it as a separate document.">
                <div className="flex flex-col gap-2">
                  {data.templates.map((t) => (
                    <Checkbox key={t.id} label={t.name} checked={documents.includes(t.id)} onChange={(e) => setDocuments(e.target.checked ? [...documents, t.id] : documents.filter((x) => x !== t.id))} />
                  ))}
                </div>
              </Field>
            )}
            {initial.sent && (
              <Field label="What changed" name="revisionNote" hint="The client has seen this AMC: the previous version is kept in its history.">
                <Input id="revisionNote" name="revisionNote" maxLength={500} placeholder="e.g. Reduced support hours to 6 per month" />
              </Field>
            )}
            {!initial.id && <p className="text-[13px] text-ink-2">Saving keeps it as a draft. On the next page, check the Draft PDF, then click Finalise for client.</p>}
          </Section>

          <div className="flex flex-col gap-2">
            {stepError && (
              <p role="alert" className="text-sm font-medium text-danger">
                {stepError}
              </p>
            )}
            <div className="flex items-center justify-between gap-2">
              {step > 0 ? (
                <Button variant="secondary" icon={<ArrowLeft className="size-4" aria-hidden />} onClick={() => goTo(step - 1)}>
                  Back
                </Button>
              ) : (
                <span />
              )}
              {step < STEPS.length - 1 ? (
                <Button onClick={next}>
                  Next: {STEPS[step + 1].title}
                  <ArrowRight className="size-4" aria-hidden />
                </Button>
              ) : (
                <SubmitButton>{initial.id ? "Save changes" : "Save draft"}</SubmitButton>
              )}
            </div>
          </div>
        </div>

        <aside className="flex flex-col gap-4 xl:sticky xl:top-20">
          <Card>
            <CardHeader title="Price" subtitle={`${termLabel(pricingInput.termMonths || 12)} · billed ${BILLING_LABEL[billing].toLowerCase()}`} />
            <CardBody className="flex flex-col gap-1.5 text-sm">
              {rows.map((r, i) => {
                // The first row is "Maintenance & support" whenever the bundled fee is above zero.
                const bundle = i === 0 && priced.bundledFee > 0;
                return (
                  <div key={i} className="flex justify-between gap-3">
                    <span className="min-w-0 text-ink-2">
                      {r.label}
                      {(bundle ? bundleHow : [r.detail]).map((d) => (
                        <span key={d} className="block text-xs text-muted">
                          {d}
                        </span>
                      ))}
                      {bundle && priced.supportPrice > 0 && step !== 2 && (
                        <button type="button" onClick={() => goTo(2)} className="text-xs font-medium text-brand-600 hover:underline">
                          Change support hours or rate
                        </button>
                      )}
                    </span>
                    <span className="tabular">{inr(r.amount, true)}</span>
                  </div>
                );
              })}
              {priced.discount > 0 && (
                <div className="flex justify-between gap-3 text-ink-2">
                  <span>Discount ({n(discount)}%)</span>
                  <span className="tabular">−{inr(priced.discount, true)}</span>
                </div>
              )}
              <div className="flex justify-between gap-3 border-t border-line-soft pt-1.5 font-medium">
                <span>AMC fee</span>
                <span className="tabular">{inr(priced.net, true)}</span>
              </div>
              <div className="flex justify-between gap-3 text-ink-2">
                <span>GST</span>
                <span className="tabular">{inr(priced.taxTotal, true)}</span>
              </div>
              <div className="flex justify-between gap-3 font-display text-lg font-semibold text-ink">
                <span>Total</span>
                <span className="tabular">{inr(priced.total, true)}</span>
              </div>
              {priced.instalments.length > 0 && (
                <p className="text-xs text-muted">
                  {priced.instalments.length} × {inr(priced.instalments[priced.instalments.length - 1].total, true)} incl. GST
                  {priced.oneTimeFee > 0 ? " (first one includes one-time charges)" : ""}
                </p>
              )}
              {priced.outsideFee > 0 && <p className="text-xs text-muted">Plus about {inr(priced.outsideFee, true)} billed at actuals or paid directly.</p>}
              {priced.errors.map((e) => (
                <p key={e} className="text-xs font-medium text-danger">
                  {e}
                </p>
              ))}
            </CardBody>
          </Card>
          {showCosts && (
            <Card>
              <CardHeader title="Margin" subtitle="Internal" />
              <CardBody className="flex flex-col gap-1.5 text-sm">
                <div className="flex justify-between gap-3 text-ink-2">
                  <span className="min-w-0">
                    Cost
                    {costHow.map((d) => (
                      <span key={d} className="block text-xs text-muted">
                        {d}
                      </span>
                    ))}
                  </span>
                  <span className="tabular">{inr(priced.costTotal, true)}</span>
                </div>
                {priced.contingency > 0 && (
                  <div className="flex justify-between gap-3 text-ink-2">
                    <span>Contingency</span>
                    <span className="tabular">{inr(priced.contingency, true)}</span>
                  </div>
                )}
                <div className={cn("flex justify-between gap-3 font-semibold", belowMargin ? "text-danger" : "text-ink")}>
                  <span>Margin</span>
                  <span className="tabular">
                    {inr(priced.margin, true)} · {priced.marginPercent}%
                  </span>
                </div>
                {belowMargin && (
                  <p className="flex items-start gap-1.5 text-xs text-danger">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                    Below the {data.minMarginPercent}% minimum: needs approval before it is finalised.
                  </p>
                )}
                {projectValue > 0 && priced.annualFee > 0 && (
                  <p className="text-xs text-muted">
                    Annual fee is {Math.round((priced.annualFee / projectValue) * 1000) / 10}% of the linked projects’ value ({inr(projectValue)}).
                  </p>
                )}
              </CardBody>
            </Card>
          )}
          <FormActions className="xl:justify-stretch">
            <Button variant="secondary" onClick={() => router.back()}>
              Cancel
            </Button>
            <SubmitButton>{initial.id ? "Save changes" : "Save draft"}</SubmitButton>
          </FormActions>
        </aside>
      </div>
    </ActionForm>
  );
}
