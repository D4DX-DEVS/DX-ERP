import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import type { AppSettings } from "@/lib/config-defaults";
import { db } from "@/lib/db";
import type { DocContext, DocTable } from "@/lib/documents/placeholders";
import { renderTemplate } from "@/lib/documents/render";
import { inr } from "@/lib/format";
import { STARTER_CLAUSES } from "@/lib/documents/starters";
import { AmcDocument, Client, DocClause, DocTemplate, Project, type IAmc } from "@/lib/models";
import type { DocBlock } from "@/lib/models/amc";
import { rupeesInWords } from "@/lib/payroll/words";
import { addressLines } from "@/lib/pdf/boxes";
import { getSettings } from "@/lib/settings";
import { inList } from "@/lib/sql";
import { fmtDate, todayKey } from "@/lib/time";
import { pricedOf, termLabel } from "./content";
import { BILLING_LABEL, CHARGING_LABEL, FREQUENCY_LABEL, SYSTEM_KIND_LABEL } from "./pricing";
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
  /** Empty for the AMC's own document. */
  template: string | null;
  templateVersion: number;
  title: string;
  blocks: DocBlock[];
}

/** The PDF route's name for the AMC's own document (instead of a stored document or template id). */
export const AMC_DOC = "contract";
export const AMC_DOC_TITLE = "Annual Maintenance Contract";

/**
 * The AMC's own document, written in the template language so it renders like any template. Extra tables, lists and
 * flags (`doc.*`, `table.parties|summary|support`, `list.included`) are added by `contractBlocks`.
 */
const CONTRACT_BODY = [
  "<p>This document sets out the Annual Maintenance Contract (AMC) between {{company.legalName}} and {{client.name}} for the maintenance and support of the systems described below.</p>",
  "<p>{{table.parties}}</p>",
  "<h2>Summary</h2>",
  "<p>{{table.summary}}</p>",
  "<p>{{#if doc.systems}}</p><h2>Systems covered</h2><p>{{table.systems}}</p><p>{{/if}}</p>",
  "<h2>What the AMC fee covers</h2>",
  "<p>{{list.included}}</p>",
  "<p>{{#if doc.services}}</p><p><strong>Support services</strong></p><p>{{list.services}}</p><p>{{/if}}</p>",
  "<p>{{#if doc.maintenance}}</p><p><strong>Preventive maintenance</strong></p><p>{{list.maintenance}}</p><p>{{/if}}</p>",
  "<p>{{#if amc.hasActuals}}</p><p><strong>Charged separately</strong></p><p>These are billed at actuals or paid by the client directly, and are not part of the AMC fee.</p><p>{{table.actuals}}</p><p>{{/if}}</p>",
  "<p>{{#if doc.exclusions}}</p><h2>Not covered</h2><p>{{list.exclusions}}</p><p>{{/if}}</p>",
  "<h2>Support and response times</h2>",
  "<p>{{table.support}}</p>",
  "<p>{{#if doc.severities}}</p><p>{{table.severities}}</p><p>Response time is how quickly the team starts work on a request; resolution time is the target for fixing it or giving a workaround.</p><p>{{/if}}</p>",
  "<h2>Price</h2>",
  "<p>{{table.price}}</p>",
  "<p>Amount in words: {{amc.totalInWords}}</p>",
  "<h2>Payment schedule</h2>",
  "<p>{{table.schedule}}</p>",
  "<p>Each instalment is invoiced on the date shown and is payable within {{amc.paymentTerms}} of the invoice date.{{#if amc.hasOneTime}} One-time charges are included in the first instalment.{{/if}}</p>",
].join("");

const CLOSING = "<p>By signing below, both parties agree to this AMC and its terms.</p>";

/** Lines for one party in the parties table. */
const party = (...lines: string[]) => lines.filter(Boolean).join("\n");

/** Starter clauses first, in their intended order; others after them, oldest first. */
const STARTER_ORDER = new Map(STARTER_CLAUSES.map((c, i) => [c.key, i]));

/**
 * The AMC's own document: parties, summary, systems, what the fee covers, support and response times, price,
 * payment schedule, then every active clause as its terms and conditions. Needs no templates.
 */
function contractBlocks(amc: IAmc, ctx: DocContext, clauses: { key: string; title: string; body: string; createdAt: Date }[]): DocBlock[] {
  const { priced } = pricedOf(amc);
  const sc = ctx.scalars;
  const s = amc.support;
  const open = ["draft", "sent", "negotiation"].includes(amc.status);
  const included = amc.lines.flatMap((l, i) => (priced.lines[i].inFee ? [`${l.name} (${l.quantity} ${l.unit}, ${FREQUENCY_LABEL[l.frequency].toLowerCase()})`] : []));
  const extraHours = s.pricing === "fixed" ? `${sc["support.hourlyRate"]} an hour beyond the included hours, with prior approval` : `${sc["support.hourlyRate"]} an hour, with prior approval`;
  const doc: DocContext = {
    scalars: sc,
    lists: {
      ...ctx.lists,
      "list.included": [`Support and maintenance by the ${sc["company.name"]} team, as set out under Support and response times`, ...included],
    },
    tables: {
      ...ctx.tables,
      "table.parties": {
        head: ["Service provider", "Client"],
        rows: [
          [
            party(sc["company.legalName"], sc["company.address"], sc["company.gstin"] && `GSTIN ${sc["company.gstin"]}`, [sc["company.email"], sc["company.phone"]].filter(Boolean).join(" · ")),
            party(sc["client.name"], sc["client.address"], sc["client.gstin"] && `GSTIN ${sc["client.gstin"]}`, sc["client.attention"] && `Attention: ${sc["client.attention"]}`),
          ],
        ],
      },
      "table.summary": {
        head: [],
        rows: [
          ["Reference", `${amc.amcNo}, version ${amc.version}`],
          ["Title", amc.title],
          ["Term", `${sc["amc.startDate"]} to ${sc["amc.endDate"]} (${sc["amc.term"]})`],
          ["Billing", `${BILLING_LABEL[amc.billingFrequency]} in advance, in ${amc.instalments.length} instalment${amc.instalments.length === 1 ? "" : "s"}`],
          ["Payment", `Within ${sc["amc.paymentTerms"]} of each invoice`],
          ["Total value", `${sc["amc.total"]} including GST`],
          ["Renewal price increase", `Up to ${sc["amc.escalation"]}`],
          ["Notice to end early", `${sc["amc.notice"]}, in writing`],
          ["Third-party prices", sc["amc.vendorPriceChange"]],
          ...(open && amc.validUntil ? [["Quotation valid until", sc["amc.validUntil"]]] : []),
        ],
      },
      "table.support": {
        head: [],
        rows: [
          ["Support hours", sc["support.window"]],
          ...(s.holidays ? [["Holidays", s.holidays]] : []),
          ...(s.channels.length ? [["How to raise a request", s.channels.join(", ")]] : []),
          [
            "Included support",
            `${s.includedHours} hours a month${s.pricing === "fixed" ? ` for a fixed fee of ${sc["support.monthlyFee"]} a month` : ""}. ${sc["support.carryForward"]}`,
          ],
          ["Extra hours", extraHours],
          ...(s.uptime ? [["Uptime commitment", s.uptime]] : []),
          ["On-site visits", sc["support.onsiteVisits"]],
          ...(s.serviceCredits ? [["Service credits", s.serviceCredits]] : []),
        ],
      },
    },
    flags: {
      ...ctx.flags,
      "doc.systems": amc.systems.length > 0,
      "doc.services": s.services.length > 0,
      "doc.maintenance": s.maintenance.length > 0,
      "doc.exclusions": s.exclusions.length > 0,
      "doc.severities": s.severities.length > 0,
    },
  };

  const blocks = renderTemplate(CONTRACT_BODY, doc, new Map());
  const shown = new Set(blocks.flatMap((b) => (b.type === "table" ? [b.key] : [])));
  const ordered = [...clauses].sort(
    (a, b) => (STARTER_ORDER.get(a.key) ?? Infinity) - (STARTER_ORDER.get(b.key) ?? Infinity) || a.createdAt.getTime() - b.createdAt.getTime() || a.title.localeCompare(b.title),
  );
  // A clause that repeats a table already printed above (such as the response times) leaves it out.
  const terms = ordered.flatMap((c) => renderTemplate(c.body, doc, new Map())).filter((b) => b.type !== "table" || !shown.has(b.key));
  return [...blocks, ...(terms.length ? [{ type: "html" as const, html: "<h2>Terms and conditions</h2>" }, ...terms] : []), ...renderTemplate(CLOSING, doc, new Map())];
}

/**
 * The AMC's own document (unless `only` names a template) and its chosen extra documents, rendered now from the
 * published templates (or a per-AMC override) and the active clauses. Templates archived or never published since
 * they were chosen are skipped. `only` = one template id, or `AMC_DOC` for the AMC's own document.
 */
export async function renderAmcDocuments(amc: IAmc, only?: string): Promise<RenderedDocument[]> {
  const withContract = !only || only === AMC_DOC;
  const choices = amc.documents.filter((d) => !only || d.template === only);
  if (!choices.length && !withContract) return [];
  const [settings, [client], projects, templates, clauses] = await Promise.all([
    getSettings(),
    db().select().from(Client).where(eq(Client._id, amc.client)).limit(1),
    amc.projects.length ? db().select({ title: Project.title, projectNo: Project.projectNo }).from(Project).where(inList(Project._id, amc.projects)) : [],
    choices.length
      ? db()
          .select({ id: DocTemplate._id, name: DocTemplate.name, body: DocTemplate.body, version: DocTemplate.version, status: DocTemplate.status })
          .from(DocTemplate)
          .where(inList(DocTemplate._id, choices.map((d) => d.template)))
      : [],
    db().select({ key: DocClause.key, title: DocClause.title, body: DocClause.body, createdAt: DocClause.createdAt }).from(DocClause).where(eq(DocClause.active, true)),
  ]);
  const ctx = amcContext(amc, client, projects, settings.company);
  const clauseMap = new Map(clauses.map((c) => [c.key, c.body]));
  const docs = choices.flatMap((d) => {
    const t = templates.find((x) => x.id === d.template);
    if (!t || t.status !== "active" || !t.version) return [];
    return [{ template: t.id, templateVersion: t.version, title: t.name, blocks: renderTemplate(d.bodyOverride || t.body, ctx, clauseMap) }];
  });
  return withContract ? [{ template: null, templateVersion: 0, title: AMC_DOC_TITLE, blocks: contractBlocks(amc, ctx, clauses) }, ...docs] : docs;
}

/** The AMC's own document as frozen when its current version was finalised, if it was. */
export async function storedContract(amc: IAmc) {
  const [d] = await db()
    .select()
    .from(AmcDocument)
    .where(and(eq(AmcDocument.amc, amc._id), eq(AmcDocument.amcVersion, amc.version), isNull(AmcDocument.template)))
    .limit(1);
  return d;
}

/** Whether the AMC's current version reached the client (its documents were frozen when it was finalised). */
export async function currentVersionSent(amc: IAmc): Promise<boolean> {
  if (!amc.sentAt) return false;
  const [doc] = await db()
    .select({ id: AmcDocument._id })
    .from(AmcDocument)
    .where(and(eq(AmcDocument.amc, amc._id), eq(AmcDocument.amcVersion, amc.version)))
    .limit(1);
  return Boolean(doc);
}
