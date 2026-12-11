import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { CalendarClock, Download, Eye, FileText, History, LayoutList, Wallet } from "lucide-react";
import { can, requirePagePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { AmcDocument, Client, Contract, Invoice, Project } from "@/lib/models";
import { namesFor } from "@/lib/people";
import { param, type SearchParams } from "@/lib/query";
import { getSettings } from "@/lib/settings";
import { inList } from "@/lib/sql";
import { inr } from "@/lib/format";
import { fmtDate, fmtDateTime, todayKey } from "@/lib/time";
import { cn } from "@/lib/cn";
import { Card, CardBody, CardHeader, DetailList } from "@/components/ui/card";
import { StatusChip, Tag } from "@/components/ui/chip";
import { Alert, PageBody, PageHeader } from "@/components/ui/page";
import { LinkTabs } from "@/components/ui/tabs";
import { EmptyRow, TableWrap, THead, Th, Td, Tr } from "@/components/ui/table";
import { Timeline, type TimelineItem } from "@/components/ui/timeline";
import { AmcActions, InstalmentInvoiceButton } from "../amc-actions";
import { AmcGuide } from "../_components/amc-guide";
import { pageAmc } from "../_lib/access";
import { pricedOf, termLabel } from "../_lib/content";
import { currentVersionSent } from "../_lib/documents";
import { BILLING_LABEL, CHARGING_LABEL, FREQUENCY_LABEL, SYSTEM_KIND_LABEL } from "../_lib/pricing";
import { taxesLabel } from "../_lib/taxes";

export const metadata = { title: "AMC" };

const HISTORY_TITLES: Record<string, string> = {
  created: "Created",
  edited: "Edited",
  revised: "Revised",
  margin_approved: "Margin approved",
  sent: "Finalised for the client",
  negotiation: "Moved to negotiation",
  accepted: "Accepted by the client",
  activated: "Started",
  rejected: "Rejected",
  terminated: "Terminated",
  invoice: "Instalment invoice created",
};

type Tab = "overview" | "documents" | "costing" | "schedule" | "history";

function Row({ label, value, strong, muted }: { label: React.ReactNode; value: React.ReactNode; strong?: boolean; muted?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-3", strong && "font-semibold text-ink", muted && "text-ink-2")}>
      <span className="min-w-0">{label}</span>
      <span className="shrink-0 tabular">{value}</span>
    </div>
  );
}

function Bullets({ items }: { items: string[] }) {
  if (!items.length) return <p className="text-sm text-muted">None listed.</p>;
  return (
    <ul className="list-disc pl-5 text-sm text-ink-2">
      {items.map((x) => (
        <li key={x}>{x}</li>
      ))}
    </ul>
  );
}

export default async function AmcPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SearchParams> }) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requirePagePermission("amc.view");
  const amc = await pageAmc(user, id);
  const canCosts = can(user, "amc.costs");
  const canManage = can(user, "amc.manage");
  const canApprove = can(user, "amc.approve");
  const canInvoice = can(user, "invoices.manage") && (amc.status === "accepted" || amc.status === "active");
  const requested = param(sp, "tab") as Tab;
  const tab: Tab = ["documents", "schedule", "history"].includes(requested) || (requested === "costing" && canCosts) ? requested : "overview";

  const invoiceIds = amc.instalments.flatMap((i) => (i.invoice ? [i.invoice] : []));
  const [settings, client, projects, contract, invoices, names, sentDocs, pdfFinal] = await Promise.all([
    getSettings(),
    db().select({ _id: Client._id, name: Client.name, clientNo: Client.clientNo }).from(Client).where(eq(Client._id, amc.client)).limit(1).then((r) => r[0]),
    amc.projects.length ? db().select({ _id: Project._id, name: Project.title, projectNo: Project.projectNo }).from(Project).where(inList(Project._id, amc.projects)) : [],
    amc.contract ? db().select({ _id: Contract._id, contractNo: Contract.contractNo, status: Contract.status }).from(Contract).where(eq(Contract._id, amc.contract)).limit(1).then((r) => r[0]) : undefined,
    invoiceIds.length ? db().select({ _id: Invoice._id, invoiceNo: Invoice.invoiceNo, draftNo: Invoice.draftNo, status: Invoice.status }).from(Invoice).where(inList(Invoice._id, invoiceIds)) : [],
    namesFor([amc.owner, amc.createdBy]),
    tab === "documents"
      ? db()
          .select({ _id: AmcDocument._id, title: AmcDocument.title, amcVersion: AmcDocument.amcVersion, templateVersion: AmcDocument.templateVersion, createdAt: AmcDocument.createdAt })
          .from(AmcDocument)
          .where(eq(AmcDocument.amc, amc._id))
          .orderBy(desc(AmcDocument.amcVersion), desc(AmcDocument.createdAt))
          .limit(100)
      : [],
    currentVersionSent(amc),
  ]);
  const invoiceById = new Map(invoices.map((i) => [i._id, i]));
  const { priced, rows } = pricedOf(amc);
  const s = amc.support;
  const minMargin = settings.amc.minMarginPercent;
  const belowMargin = amc.marginPercent < minMargin;
  const needsMarginApproval = belowMargin && !amc.marginApprovedAt && (amc.status === "draft" || amc.status === "negotiation");
  const outside = amc.lines.map((l, i) => ({ l, f: priced.lines[i] })).filter((x) => !x.f.inFee);

  const tabs = [
    { key: "overview", label: "Overview", icon: <LayoutList className="size-[18px]" /> },
    { key: "documents", label: "Documents", icon: <FileText className="size-[18px]" />, count: amc.documents.length || undefined },
    ...(canCosts ? [{ key: "costing", label: "Costing", icon: <Wallet className="size-[18px]" /> }] : []),
    { key: "schedule", label: "Schedule", icon: <CalendarClock className="size-[18px]" />, count: amc.instalments.length || undefined },
    { key: "history", label: "History", icon: <History className="size-[18px]" /> },
  ];

  const historyItems: TimelineItem[] = [...amc.history]
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .map((h, i) => ({
      id: h._id ?? String(i),
      title: HISTORY_TITLES[h.action] ?? h.action,
      meta: h.byName,
      at: h.at,
      body: h.note,
      tone: h.action === "accepted" || h.action === "activated" || h.action === "margin_approved" ? "success" : h.action === "rejected" || h.action === "terminated" ? "danger" : "default",
    }));

  return (
    <PageBody>
      <PageHeader
        back={{ href: "/amc", label: "AMC" }}
        title={amc.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] text-muted">{amc.amcNo}</span>
            <StatusChip domain="amc" value={amc.status} />
            <Tag tone="gray">v{amc.version}</Tag>
          </span>
        }
        actions={<AmcActions id={id} status={amc.status} neverSent={!amc.sentAt} pdfFinal={pdfFinal} canManage={canManage} canApprove={canApprove} needsMarginApproval={needsMarginApproval} today={todayKey()} />}
      />

      <AmcGuide amc={amc} clientName={client?.name ?? "the client"} today={todayKey()} needsApproval={needsMarginApproval} canApprove={canApprove} leadDays={settings.amc.invoiceLeadDays} />

      {canCosts && belowMargin && ["draft", "negotiation"].includes(amc.status) && (
        <Alert tone={amc.marginApprovedAt ? "info" : "warning"} title={`Margin ${amc.marginPercent}% is below the ${minMargin}% minimum.`}>
          {amc.marginApprovedAt
            ? `Approved by ${amc.marginApprovedByName ?? "an approver"} on ${fmtDateTime(amc.marginApprovedAt)}.`
            : canApprove
              ? "Approve the margin before it is finalised, or revise the prices."
              : "Someone with AMC approval access must approve it before it is finalised."}
        </Alert>
      )}
      {amc.status === "terminated" && amc.decisionNote && <Alert tone="info" title="Terminated.">{amc.decisionNote}</Alert>}
      {amc.status === "rejected" && amc.decisionNote && <Alert tone="info" title="Rejected by the client.">{amc.decisionNote}</Alert>}

      <LinkTabs items={tabs.map((t) => ({ href: t.key === "overview" ? `/amc/${id}` : `/amc/${id}?tab=${t.key}`, label: t.label, icon: t.icon, count: t.count, active: tab === t.key }))} />

      {tab === "overview" && (
        <div className="grid items-start gap-4 lg:grid-cols-3">
          <div className="flex min-w-0 flex-col gap-4 lg:col-span-2">
            <Card>
              <CardHeader title="Price" subtitle={`${termLabel(amc.termMonths)} · billed ${BILLING_LABEL[amc.billingFrequency].toLowerCase()} in advance`} />
              <CardBody className="flex flex-col gap-1.5 text-sm">
                {rows.map((r, i) => (
                  <Row
                    key={i}
                    muted
                    label={
                      <>
                        {r.label}
                        <span className="block text-xs text-muted">{r.detail}</span>
                      </>
                    }
                    value={inr(r.amount, true)}
                  />
                ))}
                {amc.discount > 0 && <Row muted label={`Discount (${amc.discountPercent}%)`} value={`−${inr(amc.discount, true)}`} />}
                <div className="border-t border-line-soft pt-1.5">
                  <Row strong label="AMC fee" value={inr(amc.net, true)} />
                </div>
                <Row muted label={taxesLabel(amc.taxes)} value={inr(amc.taxTotal, true)} />
                <Row strong label="Total" value={inr(amc.total, true)} />
                {outside.length > 0 && (
                  <div className="mt-3 flex flex-col gap-1.5 border-t border-line-soft pt-3">
                    <div className="text-xs font-semibold text-ink-2">Not in the fee</div>
                    {outside.map(({ l, f }) => (
                      <Row
                        key={l._id ?? l.name}
                        muted
                        label={
                          <>
                            {l.name}
                            <span className="block text-xs text-muted">{CHARGING_LABEL[l.charging]}</span>
                          </>
                        }
                        value={l.frequency === "per_use" ? `${inr(l.unitPrice, true)} / ${l.unit}` : `~${inr(f.price, true)}`}
                      />
                    ))}
                  </div>
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Support coverage" />
              <CardBody className="flex flex-col gap-4">
                <DetailList
                  columns={3}
                  items={[
                    { label: "Window", value: s.window === "24x7" ? "24×7" : `${s.days}, ${s.hours}` },
                    { label: "Included hours", value: `${s.includedHours} a month${s.carryForward ? ", unused hours carry forward" : ""}` },
                    { label: s.pricing === "fixed" ? "Extra hours" : "Hourly rate", value: `${inr(s.hourlyRate)} / hour` },
                    ...(s.pricing === "fixed" ? [{ label: "Monthly support fee", value: inr(s.fixedMonthly) }] : []),
                    ...(s.uptime ? [{ label: "Uptime target", value: s.uptime }] : []),
                    ...(s.onsiteVisits ? [{ label: "On-site visits", value: `${s.onsiteVisits} in the term` }] : []),
                    ...(s.holidays ? [{ label: "Holidays", value: s.holidays }] : []),
                    { label: "Channels", value: s.channels.join(", ") || "—" },
                  ]}
                />
                {s.severities.length > 0 && (
                  <TableWrap>
                    <THead>
                      <Th>Severity</Th>
                      <Th>Response</Th>
                      <Th>Resolution</Th>
                    </THead>
                    <tbody>
                      {s.severities.map((v) => (
                        <tr key={v.level} className="border-t border-line-soft">
                          <Td>
                            <span className="font-semibold">{v.level}</span> · {v.label}
                          </Td>
                          <Td>{v.response}</Td>
                          <Td>{v.resolution}</Td>
                        </tr>
                      ))}
                    </tbody>
                  </TableWrap>
                )}
                <div className="grid gap-4 sm:grid-cols-3">
                  <div>
                    <div className="mb-1.5 text-xs font-semibold text-ink-2">Services</div>
                    <Bullets items={s.services} />
                  </div>
                  <div>
                    <div className="mb-1.5 text-xs font-semibold text-ink-2">Preventive maintenance</div>
                    <Bullets items={s.maintenance} />
                  </div>
                  <div>
                    <div className="mb-1.5 text-xs font-semibold text-ink-2">Not covered</div>
                    <Bullets items={s.exclusions} />
                  </div>
                </div>
                {s.serviceCredits && <p className="text-sm text-ink-2">Service credits: {s.serviceCredits}</p>}
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Systems covered" />
              <CardBody>
                {amc.systems.length === 0 ? (
                  <p className="text-sm text-muted">No systems listed.</p>
                ) : (
                  <ul className="flex flex-col gap-2 text-sm">
                    {amc.systems.map((x) => (
                      <li key={x._id ?? x.name} className="flex flex-wrap items-baseline gap-x-2">
                        <span className="font-semibold text-ink">{x.name}</span>
                        <Tag tone="gray">{SYSTEM_KIND_LABEL[x.kind]}</Tag>
                        <span className="text-xs text-muted">
                          {[x.stack, x.environment, x.ownership === "d4dx" ? "accounts with D4DX" : "accounts with the client"].filter(Boolean).join(" · ")}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardBody>
            </Card>
          </div>

          <Card>
            <CardHeader title="Details" />
            <CardBody>
              <DetailList
                columns={1}
                items={[
                  { label: "Client", value: client ? <Link href={`/crm/clients/${client._id}`} className="font-medium text-brand-600 hover:underline">{client.name}</Link> : "—" },
                  { label: "Account manager", value: (amc.owner && names.get(amc.owner)) || "—" },
                  { label: "Term", value: `${fmtDate(amc.startDate)} – ${fmtDate(amc.endDate)}` },
                  { label: "Billing", value: `${BILLING_LABEL[amc.billingFrequency]} in advance, due in ${amc.paymentTermDays} days` },
                  { label: "Renewal increase", value: `${amc.escalationPercent}%` },
                  { label: "Notice period", value: `${amc.noticeDays} days` },
                  { label: "Vendor price changes", value: amc.vendorPriceChange === "pass_on" ? "Passed on to the client" : "Absorbed by D4DX" },
                  ...(amc.validUntil ? [{ label: "Quotation valid until", value: fmtDate(amc.validUntil) }] : []),
                  ...(projects.length
                    ? [
                        {
                          label: "Projects",
                          value: (
                            <span className="flex flex-col">
                              {projects.map((p) => (
                                <Link key={p._id} href={`/projects/${p._id}`} className="text-brand-600 hover:underline">
                                  {p.name} · {p.projectNo}
                                </Link>
                              ))}
                            </span>
                          ),
                        },
                      ]
                    : []),
                  ...(contract ? [{ label: "Contract", value: <Link href={`/contracts/${contract._id}`} className="text-brand-600 hover:underline">{contract.contractNo}</Link> }] : []),
                  ...(amc.acceptance
                    ? [
                        {
                          label: "Accepted",
                          value: `${amc.acceptance.method === "online" ? "Online" : "Signed copy"} by ${amc.acceptance.name}${amc.acceptance.designation ? `, ${amc.acceptance.designation}` : ""} on ${fmtDate(amc.acceptance.on)} (v${amc.acceptance.version})`,
                        },
                      ]
                    : []),
                  ...(amc.sentAt ? [{ label: "Finalised", value: fmtDateTime(amc.sentAt) }] : []),
                  { label: "Created by", value: names.get(amc.createdBy ?? "") ?? "—" },
                ]}
              />
            </CardBody>
          </Card>
        </div>
      )}

      {tab === "documents" && (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader title="Final documents" subtitle="Frozen when finalised: later edits to templates or clauses never change them." />
            <CardBody>
              {sentDocs.length === 0 ? (
                <p className="text-sm text-muted">Nothing finalised yet. Until then, Draft PDF shows the AMC as it reads now.</p>
              ) : (
                <ul className="flex flex-col gap-2 text-sm">
                  {sentDocs.map((d) => (
                    <li key={d._id} className="flex items-center justify-between gap-3">
                      <span className="min-w-0">
                        <span className="font-medium text-ink">{d.title}</span>
                        <span className="block text-xs text-muted">
                          AMC v{d.amcVersion}
                          {d.templateVersion ? ` · template v${d.templateVersion}` : ""} · {fmtDateTime(d.createdAt)}
                        </span>
                      </span>
                      <a href={`/api/pdf/amc/${id}/${d._id}`} target="_blank" rel="noopener noreferrer" className="flex shrink-0 items-center gap-1.5 font-medium text-brand-600 hover:underline">
                        <Download className="size-4" aria-hidden />
                        PDF
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Extra documents" subtitle={["draft", "negotiation"].includes(amc.status) ? "Printed alongside the AMC. Preview how they read with its details." : "Edit the AMC to change them."} />
            <CardBody>
              {amc.documents.length === 0 ? (
                <p className="text-sm text-muted">None. The AMC PDF already has everything; extra documents, such as a separate quotation, are optional.</p>
              ) : (
                <ul className="flex flex-col gap-2 text-sm">
                  {amc.documents.map((d) => (
                    <li key={d.template} className="flex items-center justify-between gap-3">
                      <span className="flex min-w-0 items-center gap-2">
                        <FileText className="size-4 shrink-0 text-muted" aria-hidden />
                        {d.title}
                      </span>
                      <a href={`/api/pdf/amc/${id}/${d.template}`} target="_blank" rel="noopener noreferrer" className="flex shrink-0 items-center gap-1.5 font-medium text-brand-600 hover:underline">
                        <Eye className="size-4" aria-hidden />
                        Preview
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        </div>
      )}

      {tab === "costing" && canCosts && (
        <Card>
          <CardHeader title="Costing" subtitle={`Internal · over ${termLabel(amc.termMonths)}${amc.fxRate ? ` · $1 = ₹${amc.fxRate}` : ""}`} />
          <TableWrap phone={[1, 5, 6]} tablet={[1, 2, 4, 5, 6]}>
            <THead>
              <Th>Item</Th>
              <Th>Qty × periods</Th>
              <Th align="right">Unit cost</Th>
              <Th align="right">Unit price</Th>
              <Th align="right">Cost</Th>
              <Th align="right">Price</Th>
            </THead>
            <tbody>
              {amc.lines.map((l, i) => {
                const f = priced.lines[i];
                return (
                  <tr key={l._id ?? i} className="border-t border-line-soft">
                    <Td>
                      <span className="font-medium text-ink">{l.name}</span>
                      <span className="block text-xs text-muted">
                        {FREQUENCY_LABEL[l.frequency]} · {CHARGING_LABEL[l.charging]}
                        {l.vendor ? ` · ${l.vendor}` : ""}
                      </span>
                    </Td>
                    <Td>
                      {l.quantity} {l.unit} × {f.periods}
                    </Td>
                    <Td align="right">{l.costCurrency === "USD" ? `$${l.unitCost}` : inr(l.unitCost, true)}</Td>
                    <Td align="right">
                      {inr(l.unitPrice, true)}
                      <span className="block text-xs text-muted">{l.markupPercent}% markup</span>
                    </Td>
                    <Td align="right">{f.inFee ? inr(f.cost, true) : "—"}</Td>
                    <Td align="right">{f.inFee ? inr(f.price, true) : <span className="text-muted">~{inr(f.price, true)}</span>}</Td>
                  </tr>
                );
              })}
              <tr className="border-t border-line-soft">
                <Td>
                  <span className="font-medium text-ink">Support</span>
                  <span className="block text-xs text-muted">
                    {s.includedHours} h a month at {inr(s.costPerHour)} cost / hour
                  </span>
                </Td>
                <Td>{amc.termMonths} months</Td>
                <Td align="right">{inr(s.costPerHour, true)}</Td>
                <Td align="right">{s.pricing === "fixed" ? `${inr(s.fixedMonthly, true)} / month` : inr(s.hourlyRate, true)}</Td>
                <Td align="right">{inr(priced.supportCost, true)}</Td>
                <Td align="right">{inr(priced.supportPrice, true)}</Td>
              </tr>
            </tbody>
          </TableWrap>
          <CardBody className="ml-auto flex w-full max-w-sm flex-col gap-1.5 pt-4 text-sm">
            <Row muted label="Subtotal" value={inr(priced.subtotal, true)} />
            <Row muted label={`Contingency (${amc.contingencyPercent}%)`} value={inr(amc.contingency, true)} />
            <Row muted label={`Discount (${amc.discountPercent}%)`} value={`−${inr(amc.discount, true)}`} />
            <Row strong label="Net fee" value={inr(amc.net, true)} />
            <Row muted label="Cost" value={inr(amc.costTotal, true)} />
            <div className={cn(belowMargin ? "text-danger" : "text-ink")}>
              <Row strong label="Margin" value={`${inr(amc.margin, true)} · ${amc.marginPercent}%`} />
            </div>
            <p className="text-xs text-muted">Minimum margin {minMargin}%. Items billed at actuals or paid directly are outside the fee and the cost.</p>
          </CardBody>
        </Card>
      )}

      {tab === "schedule" && (
        <Card>
          <CardHeader title="Billing schedule" subtitle={amc.status === "active" || amc.status === "accepted" ? "Frozen on acceptance." : "Recalculated on every edit until the client accepts."} />
          <TableWrap phone={[1, 3, 5]} tablet={[1, 2, 3, 4, 5]}>
            <THead>
              <Th>#</Th>
              <Th>Period</Th>
              <Th>Invoice date</Th>
              <Th align="right">Amount</Th>
              <Th align="right">GST</Th>
              <Th align="right">Total</Th>
              <Th>Invoice</Th>
            </THead>
            <tbody>
              {amc.instalments.length === 0 && <EmptyRow colSpan={7}>No instalments.</EmptyRow>}
              {amc.instalments.map((i) => {
                const inv = i.invoice ? invoiceById.get(i.invoice) : undefined;
                return (
                  <Tr key={i._id ?? i.seq}>
                    <Td>{i.seq}</Td>
                    <Td className="whitespace-nowrap">
                      {fmtDate(i.periodStart)} – {fmtDate(i.periodEnd)}
                    </Td>
                    <Td className="whitespace-nowrap">{fmtDate(i.dueOn)}</Td>
                    <Td align="right">
                      {inr(i.amount, true)}
                      {i.oneTime > 0 && <span className="block text-xs text-muted">incl. {inr(i.oneTime, true)} one-time</span>}
                    </Td>
                    <Td align="right">{inr(i.tax, true)}</Td>
                    <Td align="right" className="font-semibold">
                      {inr(i.total, true)}
                    </Td>
                    <Td>
                      {inv ? (
                        <Link href={`/invoices/${inv._id}`} className="text-brand-600 hover:underline">
                          {inv.invoiceNo ?? inv.draftNo}
                        </Link>
                      ) : canInvoice ? (
                        <InstalmentInvoiceButton id={id} seq={i.seq} />
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </TableWrap>
        </Card>
      )}

      {tab === "history" && (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader title="History" />
            <CardBody>
              <Timeline items={historyItems} />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Earlier versions" subtitle="Kept when an AMC the client had seen was edited." />
            <CardBody>
              {amc.revisions.length === 0 ? (
                <p className="text-sm text-muted">No earlier versions.</p>
              ) : (
                <ul className="flex flex-col gap-2 text-sm">
                  {[...amc.revisions]
                    .sort((a, b) => b.version - a.version)
                    .map((r) => (
                      <li key={r._id ?? r.version} className="flex flex-wrap items-baseline justify-between gap-2">
                        <span>
                          <span className="font-semibold">v{r.version}</span> · {inr(r.snapshot.total)} total
                          {r.note && <span className="block text-xs text-muted">{r.note}</span>}
                        </span>
                        <span className="text-xs text-muted">
                          {r.byName} · {fmtDateTime(r.at)}
                        </span>
                      </li>
                    ))}
                </ul>
              )}
            </CardBody>
          </Card>
        </div>
      )}
    </PageBody>
  );
}
