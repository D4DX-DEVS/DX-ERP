import "server-only";
import { and, eq } from "drizzle-orm";
import type { AppSettings } from "@/lib/config-defaults";
import { db } from "@/lib/db";
import type { DocContext, DocTable } from "@/lib/documents/placeholders";
import { renderTemplate } from "@/lib/documents/render";
import { inr } from "@/lib/format";
import { AmcDocument, Client, DocClause, DocTemplate, Project, type IAmc } from "@/lib/models";
import type { DocBlock } from "@/lib/models/amc";
import { rupeesInWords } from "@/lib/payroll/words";
import { addressLines } from "@/lib/pdf/boxes";
import { getSettings } from "@/lib/settings";
import { inList } from "@/lib/sql";
import { fmtDate, todayKey } from "@/lib/time";
import { pricedOf, termLabel } from "./content";
import { BILLING_LABEL, CHARGING_LABEL, SYSTEM_KIND_LABEL } from "./pricing";
import { taxesLabel } from "./taxes";

const amountFmt = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const amount = (n: number) => amountFmt.format(n);
const money = (n: number) => inr(n, true);

type ClientInfo = Pick<typeof Client.$inferSelect, "name" | "contactPerson" | "contactDesignation" | "email" | "phone" | "address" | "gstin">;

/** Placeholder values for one AMC (see `lib/documents/placeholders`). */
export function amcContext(amc: IAmc, client: ClientInfo | undefined, projects: { title: string; projectNo: string }[], company: AppSettings["company"]): DocContext {
  const { priced, rows } = pricedOf(amc);
  const s = amc.support;
  const outside = amc.lines.map((l, i) => ({ l, f: priced.lines[i] })).filter((x) => !x.f.inFee);
  const last = amc.instalments[amc.instalments.length - 1];

  const price: DocTable = {
    head: ["Item", "Detail", "Amount (Rs.)"],
    rows: [
      ...rows.map((r) => [r.label, r.detail, amount(r.amount)]),
      ...(amc.discount > 0 ? [[`Discount (${amc.discountPercent}%)`, "", `-${amount(amc.discount)}`]] : []),
      ["AMC fee", "", amount(amc.net)],
      [taxesLabel(amc.taxes), "", amount(amc.taxTotal)],
      ["Total", "", amount(amc.total)],
    ],
    align: ["left", "left", "right"],
  };
  const schedule: DocTable = {
    head: ["#", "Period", "Invoice date", "Amount (Rs.)", "GST (Rs.)", "Total (Rs.)"],
    rows: amc.instalments.map((i) => [String(i.seq), `${fmtDate(i.periodStart)} – ${fmtDate(i.periodEnd)}`, fmtDate(i.dueOn), amount(i.amount), amount(i.tax), amount(i.total)]),
    align: ["left", "left", "left", "right", "right", "right"],
  };

  return {
    scalars: {
      "company.name": company.name,
      "company.legalName": company.legalName || company.name,
      "company.address": company.address,
      "company.email": company.email,
      "company.phone": company.phone,
      "company.website": company.website,
      "company.gstin": company.gstin,
      "company.pan": company.pan,
      "client.name": client?.name ?? "",
      "client.contactPerson": client?.contactPerson ?? "",
      "client.contactDesignation": client?.contactDesignation ?? "",
      "client.attention": [client?.contactPerson, client?.contactDesignation].filter(Boolean).join(", "),
      "client.email": client?.email ?? "",
      "client.phone": client?.phone ?? "",
      "client.address": addressLines(client?.address ?? undefined).join(", "),
      "client.gstin": client?.gstin ?? "",
      "amc.number": amc.amcNo,
      "amc.version": String(amc.version),
      "amc.title": amc.title,
      "amc.startDate": fmtDate(amc.startDate),
      "amc.endDate": fmtDate(amc.endDate),
      "amc.term": termLabel(amc.termMonths),
      "amc.billing": `${BILLING_LABEL[amc.billingFrequency].toLowerCase()} in advance`,
      "amc.validUntil": amc.validUntil ? fmtDate(amc.validUntil) : "",
      "amc.fee": money(amc.net),
      "amc.discount": money(amc.discount),
      "amc.tax": money(amc.taxTotal),
      "amc.taxes": taxesLabel(amc.taxes),
      "amc.total": money(amc.total),
      "amc.totalInWords": rupeesInWords(amc.total),
      "amc.annualFee": money(priced.annualFee),
      "amc.instalments": String(amc.instalments.length),
      "amc.instalmentAmount": last ? money(last.total) : "",
      "amc.paymentTerms": `${amc.paymentTermDays} days`,
      "amc.escalation": `${amc.escalationPercent}%`,
      "amc.notice": `${amc.noticeDays} days`,
      "amc.vendorPriceChange":
        amc.vendorPriceChange === "pass_on"
          ? "Changes in third-party prices during the term are passed on to the client, with notice."
          : `${company.name} absorbs changes in third-party prices for the rest of the term.`,
      "support.window": s.window === "24x7" ? "24×7" : [s.days, s.hours].filter(Boolean).join(", "),
      "support.holidays": s.holidays,
      "support.includedHours": String(s.includedHours),
      "support.hourlyRate": money(s.hourlyRate),
      "support.monthlyFee": money(s.fixedMonthly),
      "support.uptime": s.uptime,
      "support.carryForward": s.carryForward ? "Unused hours carry forward to the next month within the term." : "Unused hours lapse at the end of each month.",
      "support.onsiteVisits": s.onsiteVisits ? `${s.onsiteVisits} in the term` : "None",
      "support.serviceCredits": s.serviceCredits,
      today: fmtDate(todayKey()),
    },
    lists: {
      "list.services": s.services,
      "list.maintenance": s.maintenance,
      "list.exclusions": s.exclusions,
      "list.systems": amc.systems.map((x) => `${x.name} (${SYSTEM_KIND_LABEL[x.kind]})`),
      "list.channels": s.channels,
      "list.projects": projects.map((p) => `${p.title} · ${p.projectNo}`),
    },
    tables: {
      "table.price": price,
      "table.schedule": schedule,
      "table.systems": {
        head: ["System", "Type", "Stack", "Accounts held by"],
        rows: amc.systems.map((x) => [x.name, SYSTEM_KIND_LABEL[x.kind], x.stack ?? "", x.ownership === "d4dx" ? company.name : "Client"]),
      },
      "table.severities": { head: ["Severity", "Meaning", "Response", "Resolution"], rows: s.severities.map((v) => [v.level, v.label, v.response, v.resolution]) },
      "table.actuals": {
        head: ["Item", "How it is charged", "Rate"],
        rows: outside.map(({ l, f }) => [l.name, CHARGING_LABEL[l.charging], l.frequency === "per_use" ? `Rs. ${amount(l.unitPrice)} / ${l.unit}` : `About Rs. ${amount(f.price)} over the term`]),
      },
    },
    flags: {
      ...Object.fromEntries(Object.keys(SYSTEM_KIND_LABEL).map((k) => [`covers.${k}`, amc.systems.some((x) => x.kind === k)])),
      "support.24x7": s.window === "24x7",
      "support.uptime": Boolean(s.uptime),
      "support.carryForward": s.carryForward,
      "support.fixed": s.pricing === "fixed",
      "amc.hasActuals": outside.length > 0,
      "amc.hasOneTime": amc.oneTimeFee > 0,
      "amc.hasDiscount": amc.discount > 0,
      [`billing.${amc.billingFrequency}`]: true,
    },
  };
}

export interface RenderedDocument {
  template: string;
  templateVersion: number;
  title: string;
  blocks: DocBlock[];
}

/**
 * The AMC's chosen documents, rendered now from the published templates (or a per-AMC override) and the active
 * clauses. Templates archived or never published since they were chosen are skipped.
 */
export async function renderAmcDocuments(amc: IAmc, only?: string): Promise<RenderedDocument[]> {
  const choices = amc.documents.filter((d) => !only || d.template === only);
  if (!choices.length) return [];
  const [settings, [client], projects, templates, clauses] = await Promise.all([
    getSettings(),
    db().select().from(Client).where(eq(Client._id, amc.client)).limit(1),
    amc.projects.length ? db().select({ title: Project.title, projectNo: Project.projectNo }).from(Project).where(inList(Project._id, amc.projects)) : [],
    db()
      .select({ id: DocTemplate._id, name: DocTemplate.name, body: DocTemplate.body, version: DocTemplate.version, status: DocTemplate.status })
      .from(DocTemplate)
      .where(inList(DocTemplate._id, choices.map((d) => d.template))),
    db().select({ key: DocClause.key, body: DocClause.body }).from(DocClause).where(eq(DocClause.active, true)),
  ]);
  const ctx = amcContext(amc, client, projects, settings.company);
  const clauseMap = new Map(clauses.map((c) => [c.key, c.body]));
  return choices.flatMap((d) => {
    const t = templates.find((x) => x.id === d.template);
    if (!t || t.status !== "active" || !t.version) return [];
    return [{ template: t.id, templateVersion: t.version, title: t.name, blocks: renderTemplate(d.bodyOverride || t.body, ctx, clauseMap) }];
  });
}

/** Whether the AMC's current version reached the client (its documents were frozen when it was sent). */
export async function currentVersionSent(amc: IAmc): Promise<boolean> {
  if (!amc.sentAt) return false;
  const [doc] = await db()
    .select({ id: AmcDocument._id })
    .from(AmcDocument)
    .where(and(eq(AmcDocument.amc, amc._id), eq(AmcDocument.amcVersion, amc.version)))
    .limit(1);
  return Boolean(doc);
}
