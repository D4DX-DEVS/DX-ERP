import "server-only";
import { and, asc, eq, gt } from "drizzle-orm";
import { can, type CurrentUser } from "@/lib/auth/session";
import type { AppSettings } from "@/lib/config-defaults";
import { db } from "@/lib/db";
import { AmcCatalogItem, Client, DocTemplate, Project, type IAmc } from "@/lib/models";
import type { AmcLine, AmcSupport } from "@/lib/models/amc";
import { peopleOptions } from "@/lib/people";
import { clientScope } from "@/app/(app)/crm/_lib/access";
import { supportDraft, type SupportDraft } from "./support-draft";
import type { AmcFormData, AmcFormInitial, LineDraft } from "../amc-form";
import { supportOptions } from "./defaults";
import { defaultUnitPrice } from "./pricing";
import { amcTaxOptions, taxKeyOf } from "./taxes";

/** Everything the builder needs besides the AMC itself. Costs are left out without `amc.costs`. */
export async function amcFormData(user: CurrentUser, settings: AppSettings, fxRate: number): Promise<AmcFormData> {
  const showCosts = can(user, "amc.costs");
  const [clients, projects, people, catalog, templates] = await Promise.all([
    db().select({ id: Client._id, name: Client.name, clientNo: Client.clientNo }).from(Client).where(clientScope(user)).orderBy(asc(Client.name)).limit(1000),
    db()
      .select({ id: Project._id, name: Project.title, projectNo: Project.projectNo, client: Project.client, budget: Project.budget })
      .from(Project)
      .innerJoin(Client, eq(Client._id, Project.client))
      .where(clientScope(user))
      .orderBy(asc(Project.title))
      .limit(2000),
    peopleOptions(),
    db().select().from(AmcCatalogItem).where(eq(AmcCatalogItem.active, true)).orderBy(asc(AmcCatalogItem.category), asc(AmcCatalogItem.name)).limit(500),
    db()
      .select({ id: DocTemplate._id, name: DocTemplate.name, defaultForAmc: DocTemplate.defaultForAmc })
      .from(DocTemplate)
      .where(and(eq(DocTemplate.appliesTo, "amc"), eq(DocTemplate.status, "active"), gt(DocTemplate.version, 0)))
      .orderBy(asc(DocTemplate.name))
      .limit(100),
  ]);
  const showBudget = showCosts && can(user, "projects.financials");
  return {
    clients,
    projects: projects.flatMap((p) => (p.client ? [{ id: p.id, label: `${p.name} · ${p.projectNo}`, client: p.client, ...(showBudget ? { budget: p.budget } : {}) }] : [])),
    people: people.map((p) => ({ id: p.id, name: p.name, employeeId: p.employeeId, designation: p.designation, personType: p.personType, photo: p.photo })),
    catalog: catalog.map((c) => ({
      id: c._id,
      name: c.name,
      details: c.description ?? "",
      category: c.category,
      frequency: c.frequency,
      unit: c.unit,
      charging: c.charging,
      sac: c.sac ?? "",
      quantityQuestion: c.quantityQuestion ?? "",
      noteQuestion: c.noteQuestion ?? "",
      unitPrice: defaultUnitPrice(c.cost, c.costCurrency, fxRate, c.markupPercent, c.sellPrice),
      ...(showCosts ? { cost: { cost: c.cost, currency: c.costCurrency, markup: c.markupPercent, sellPrice: c.sellPrice } } : {}),
    })),
    templates,
    taxOptions: amcTaxOptions(settings.taxes),
    supportOptions: supportOptions(settings),
    showCosts,
    canManageCatalog: can(user, "amc.catalog"),
    minMarginPercent: settings.amc.minMarginPercent,
  };
}

let seq = 0;
const key = () => `s${(seq++).toString(36)}`;

export function lineDraft(l: AmcLine, data: AmcFormData): LineDraft {
  const c = l.catalogItem ? data.catalog.find((x) => x.id === l.catalogItem) : undefined;
  return {
    key: key(),
    _id: l._id,
    catalogItem: l.catalogItem,
    name: l.name,
    details: l.details ?? "",
    category: l.category,
    frequency: l.frequency,
    unit: l.unit,
    quantity: String(l.quantity),
    answer: l.answer ?? "",
    unitCost: data.showCosts ? String(l.unitCost) : "",
    costCurrency: data.showCosts ? l.costCurrency : "INR",
    markupPercent: data.showCosts ? String(l.markupPercent) : "",
    unitPrice: String(l.unitPrice),
    charging: l.charging,
    sac: l.sac ?? "",
    vendor: l.vendor ?? "",
    plan: l.plan ?? "",
    quantityQuestion: c?.quantityQuestion || undefined,
    noteQuestion: c?.noteQuestion || undefined,
  };
}

/** Support as a form draft; the internal cost per hour stays out of the page without `amc.costs`. */
export function supportFor(s: AmcSupport, showCosts: boolean): SupportDraft {
  const d = supportDraft(s);
  return showCosts ? d : { ...d, costPerHour: "" };
}

/** The builder's starting values for an existing AMC. */
export function amcInitial(a: IAmc, data: AmcFormData): AmcFormInitial {
  return {
    id: a._id,
    sent: false,
    title: a.title,
    client: a.client,
    projects: a.projects,
    owner: a.owner ?? "",
    validUntil: a.validUntil ?? "",
    systems: a.systems.map((s) => ({ key: key(), _id: s._id, kind: s.kind, name: s.name, stack: s.stack ?? "", environment: s.environment ?? "", ownership: s.ownership, credentialsAt: s.credentialsAt ?? "" })),
    lines: a.lines.map((l) => lineDraft(l, data)),
    support: supportFor(a.support, data.showCosts),
    startDate: a.startDate,
    termMonths: String(a.termMonths),
    billingFrequency: a.billingFrequency,
    discountPercent: String(a.discountPercent),
    // Kept for everyone: it is folded into the client's price, so the live totals need it (the field is cost-only).
    contingencyPercent: String(a.contingencyPercent),
    taxKey: taxKeyOf(data.taxOptions, a.taxes),
    fxRate: data.showCosts ? String(a.fxRate || "") : "",
    escalationPercent: String(a.escalationPercent),
    noticeDays: String(a.noticeDays),
    paymentTermDays: String(a.paymentTermDays),
    vendorPriceChange: a.vendorPriceChange,
    documents: a.documents.map((d) => d.template),
  };
}
