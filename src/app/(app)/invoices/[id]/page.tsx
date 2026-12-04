import Link from "next/link";
import { forbidden, notFound } from "next/navigation";
import { Copy, Download, Pencil } from "lucide-react";
import { desc, eq } from "drizzle-orm";
import { can, requirePagePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { Client, Contract, Invoice, Payment, Project } from "@/lib/models";
import { inr, plural, round2 } from "@/lib/format";
import { fmtDate, fmtDateTime, diffDays, todayKey } from "@/lib/time";
import { getSettings } from "@/lib/settings";
import { env } from "@/lib/env";
import { invoiceShareUrl, SHARE_LINK_DAYS } from "@/lib/share-link";
import { isObjectId } from "@/lib/validation";
import { rupeesInWords } from "@/lib/payroll/words";
import { Alert, PageBody, PageHeader, Progress } from "@/components/ui/page";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { buttonClass, ButtonLink } from "@/components/ui/button";
import { StatusChip } from "@/components/ui/chip";
import { cn } from "@/lib/cn";
import { canSeeClient } from "@/app/(app)/crm/_lib/access";
import { billingInfo } from "../billing-info";
import { computeTotals, effectiveStatus, lineTaxLabel } from "../totals";
import { AdjustmentDialog, CancelInvoiceButton, DeleteInvoiceButton, IssueInvoiceButton, RecordPaymentDialog, RefundDialog } from "../invoice-actions";
import { ShareInvoice } from "../share-invoice";
import { richTextHtml } from "@/lib/rich-text";

export const metadata = { title: "Invoice" };

function formatAddress(a?: { line1?: string; line2?: string; city?: string; state?: string; postalCode?: string; country?: string }): string[] {
  if (!a) return [];
  const cityLine = [a.city, [a.state, a.postalCode].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return [a.line1, a.line2, cityLine, a.country].filter((x): x is string => Boolean(x));
}

interface TimelineEvent {
  at: number;
  title: string;
  sub?: string;
  amount?: string;
  tone?: "green" | "red" | "purple";
}

const HISTORY_TITLES: Record<string, string> = { created: "Draft created", edited: "Edited", issued: "Issued", cancelled: "Cancelled", emailed: "Emailed" };

export default async function InvoiceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePagePermission("invoices.view");
  const { id } = await params;
  if (!isObjectId(id)) notFound();
  const [inv] = await db().select().from(Invoice).where(eq(Invoice._id, id)).limit(1);
  if (!inv) notFound();

  const [settings, [client], [project], [contract], payments] = await Promise.all([
    getSettings(),
    db()
      .select({
        name: Client.name,
        clientNo: Client.clientNo,
        contactPerson: Client.contactPerson,
        address: Client.address,
        gstin: Client.gstin,
        email: Client.email,
        phone: Client.phone,
        confidential: Client.confidential,
        owner: Client.owner,
      })
      .from(Client)
      .where(eq(Client._id, inv.client))
      .limit(1),
    inv.project
      ? db().select({ _id: Project._id, projectNo: Project.projectNo, title: Project.title, milestones: Project.milestones }).from(Project).where(eq(Project._id, inv.project)).limit(1)
      : [],
    inv.contract && can(user, "contracts.view")
      ? db().select({ contractNo: Contract.contractNo, title: Contract.title }).from(Contract).where(eq(Contract._id, inv.contract)).limit(1)
      : [],
    db().select().from(Payment).where(eq(Payment.invoice, inv._id)).orderBy(desc(Payment.createdAt)),
  ]);
  if (client && !canSeeClient(user, client)) forbidden();

  const today = todayKey();
  const status = effectiveStatus(inv, today);
  const manage = can(user, "invoices.manage");
  const money = can(user, "invoices.payments");
  const isDraft = inv.status === "draft";
  const cancelled = inv.status === "cancelled";
  const payable = ["issued", "partially_paid", "overdue"].includes(inv.status);
  const netPaid = round2(inv.amountPaid - inv.amountRefunded);
  const label = inv.invoiceNo ?? inv.draftNo;
  const totals = computeTotals(inv.items, inv.discount);
  // GST and bank details are shown only when a line is taxed.
  const taxed = totals.items.some((i) => i.taxParts.length > 0);
  const info = billingInfo(settings);
  const milestone = project?.milestones.find((m) => m._id === inv.milestone);

  const snap = inv.billingSnapshot;
  const billing = snap
    ? { name: snap.name, contactPerson: snap.contactPerson, lines: snap.address ? [snap.address] : [], gstin: snap.gstin, email: snap.email, phone: snap.phone }
    : {
        name: client?.name ?? "Unknown client",
        contactPerson: client?.contactPerson ?? undefined,
        lines: formatAddress(client?.address ?? undefined),
        gstin: (inv.clientGstin ?? client?.gstin) || undefined,
        email: client?.email ?? undefined,
        phone: client?.phone ?? undefined,
      };

  const events: TimelineEvent[] = [
    ...payments.map<TimelineEvent>((p) => ({
      at: new Date(p.createdAt).getTime(),
      title: p.type === "payment" ? `Payment · ${p.method}` : p.type === "refund" ? `Refund · ${p.method}` : "Adjustment / write-off",
      sub: [fmtDate(p.date), p.reference ? `ref ${p.reference}` : undefined, p.note, p.receiptNo ? `Receipt ${p.receiptNo}` : p.paymentNo, p.recordedByName ? `by ${p.recordedByName}` : undefined].filter(Boolean).join(" · "),
      amount: `${p.type === "refund" ? "−" : ""}${inr(p.amount, true)}`,
      tone: p.type === "payment" ? "green" : p.type === "refund" ? "red" : "purple",
    })),
    ...inv.history.map<TimelineEvent>((h) => ({
      at: new Date(h.at).getTime(),
      title: `${HISTORY_TITLES[h.action] ?? h.action}${h.action === "issued" && h.note ? ` · ${h.note}` : ""}`,
      sub: [fmtDateTime(h.at), h.byName ? `by ${h.byName}` : undefined, h.action === "cancelled" ? h.note : undefined, h.action === "emailed" && h.note ? `to ${h.note}` : undefined].filter(Boolean).join(" · "),
    })),
  ].sort((a, b) => b.at - a.at);

  const canRefund = money && netPaid > 0 && !isDraft && !cancelled;
  const canAdjust = money && payable;
  const canCancel = manage && !isDraft && !cancelled && netPaid <= 0;
  // Drafts: anyone who manages invoices. Issued, paid or cancelled invoices: the super admin only.
  const canDelete = manage && (isDraft || user.isSuperAdmin);
  const overdueDays = status === "overdue" ? diffDays(inv.dueDate, today) : 0;

  return (
    <PageBody>
      <PageHeader
        back={{ href: "/invoices", label: "Invoices" }}
        title={
          <span className="flex flex-wrap items-center gap-3">
            <span className="font-mono text-[22px] sm:text-2xl">{label}</span>
            <StatusChip domain="invoice" value={status} />
          </span>
        }
        actions={
          <>
            {isDraft ? (
              <a href={`/api/pdf/invoice/${id}`} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary")}>
                <Download className="size-4" aria-hidden /> Invoice PDF
              </a>
            ) : (
              <ShareInvoice
                id={id}
                label={label}
                shareUrl={invoiceShareUrl(id)}
                linkDays={SHARE_LINK_DAYS}
                company={settings.company.legalName || settings.company.name}
                client={{ name: billing.name, contact: billing.contactPerson, email: billing.email ?? client?.email ?? undefined, phone: billing.phone ?? client?.phone ?? undefined }}
                summary={{
                  date: fmtDate(inv.issueDate),
                  total: inr(inv.total, true),
                  due: cancelled ? undefined : fmtDate(inv.dueDate),
                  balance: !cancelled && inv.balance > 0 && inv.balance < inv.total ? inr(inv.balance, true) : undefined,
                }}
                canEmail={manage && env.smtp.configured}
              />
            )}
            {!isDraft && inv.amountPaid > 0 && (
              <a href={`/api/pdf/receipt/${id}`} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary")}>
                <Download className="size-4" aria-hidden /> Receipt PDF
              </a>
            )}
            {manage && (
              <ButtonLink variant="secondary" href={`/invoices/${id}/edit`} icon={<Pencil className="size-4" aria-hidden />}>
                Edit
              </ButtonLink>
            )}
            {manage && (
              <ButtonLink variant="secondary" href={`/invoices/new?clone=${id}`} icon={<Copy className="size-4" aria-hidden />}>
                Clone
              </ButtonLink>
            )}
            {manage && isDraft && <IssueInvoiceButton id={id} invoiceNo={inv.invoiceNo} />}
            {money && payable && <RecordPaymentDialog id={id} balance={inv.balance} today={today} />}
          </>
        }
      />

      {isDraft && <Alert tone="info" title="Draft.">This invoice has not been issued yet.</Alert>}
      {cancelled && (
        <Alert tone="danger" title="Cancelled.">
          {inv.cancelReason ? `Reason: ${inv.cancelReason}` : "This invoice was cancelled."}
          {inv.cancelledAt ? ` (${fmtDate(inv.cancelledAt)})` : ""}
        </Alert>
      )}
      {overdueDays > 0 && (
        <Alert tone="warning" title={`Overdue by ${plural(overdueDays, "day")}.`}>
          Balance due {inr(inv.balance, true)} since {fmtDate(inv.dueDate)}.
        </Alert>
      )}

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <article className="flex min-w-0 flex-col gap-6 rounded-[14px] border border-line bg-white p-5 shadow-popover sm:p-8">
          <div className="flex flex-wrap justify-between gap-6">
            <div className="flex items-center gap-3.5">
              {settings.company.logo && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={settings.company.logo} alt="" className="h-14 w-auto object-contain" />
              )}
              <div className="text-xs leading-relaxed text-ink-2">
                <strong className="text-sm text-ink">{settings.company.legalName || settings.company.name}</strong>
                {settings.company.address && <div className="whitespace-pre-line">{settings.company.address}</div>}
                {taxed && settings.company.gstin && <div>GSTIN {settings.company.gstin}</div>}
              </div>
            </div>
            <div className="text-right">
              <div className="font-display text-[22px] font-bold tracking-[0.06em] text-brand-600">{isDraft ? "DRAFT INVOICE" : taxed ? "TAX INVOICE" : "INVOICE"}</div>
              <div className="mt-1 text-xs leading-relaxed text-ink-2">
                {label}
                <br />
                {isDraft ? `Date ${fmtDate(inv.issueDate)}` : `Issued ${fmtDate(inv.issueDate)}`} · Due {fmtDate(inv.dueDate)}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap justify-between gap-6 border-y border-line-soft py-4">
            <div className="text-xs leading-relaxed text-ink-2">
              <div className="text-[11px] font-semibold tracking-[0.08em] text-muted uppercase">Bill to</div>
              <strong className="text-sm text-ink">{billing.name}</strong>
              {billing.contactPerson && <div>Attn: {billing.contactPerson}</div>}
              {billing.lines.map((l, i) => (
                <div key={i}>{l}</div>
              ))}
              {billing.phone && <div>{billing.phone}</div>}
              {billing.email && <div>{billing.email}</div>}
              {billing.gstin && <div>GSTIN {billing.gstin}</div>}
            </div>
            <div className="text-xs leading-relaxed text-ink-2 sm:text-right">
              <div className="text-[11px] font-semibold tracking-[0.08em] text-muted uppercase">Reference</div>
              {project && (
                <div>
                  Project{" "}
                  <Link href={`/projects/${project._id}`} className="font-medium text-brand-600 hover:text-brand-800">
                    {project.projectNo}
                  </Link>
                  {contract ? ` · Contract ${contract.contractNo}` : ""}
                </div>
              )}
              {!project && contract && <div>Contract {contract.contractNo}</div>}
              {milestone && <div>Milestone: {milestone.title}</div>}
              {inv.placeOfSupply && <div>Place of supply: {inv.placeOfSupply}</div>}
              {!project && !contract && !inv.placeOfSupply && <div>—</div>}
            </div>
          </div>

          <div className="relative overflow-x-clip">
            {/* Fits any width: Rate and Tax are hidden on phones (the amount already includes them). */}
            <table className="w-full border-collapse text-xs sm:text-[13px] [&_tr>*:nth-child(3)]:max-sm:hidden [&_tr>*:nth-child(4)]:max-sm:hidden">
              <thead>
                <tr className="border-b border-line text-left text-xs font-semibold text-muted">
                  <th className="py-2 pr-2">Description</th>
                  <th className="px-2 py-2 text-right">Qty</th>
                  <th className="px-2 py-2 text-right">Rate</th>
                  <th className="px-2 py-2 text-right">Tax</th>
                  <th className="py-2 pl-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {inv.items.map((i, idx) => (
                  <tr key={idx} className="border-b border-line-soft align-top">
                    <td className="py-3 pr-2 break-words whitespace-pre-line">
                      {i.description}
                      {i.details && <div className="mt-0.5 text-xs leading-relaxed text-muted">{i.details}</div>}
                    </td>
                    <td className="px-2 py-3 text-right tabular">{i.quantity}</td>
                    <td className="px-2 py-3 text-right tabular">{inr(i.rate, true)}</td>
                    <td className="px-2 py-3 text-right tabular">{lineTaxLabel(i) ?? "—"}</td>
                    <td className="py-3 pl-2 text-right tabular">{inr(i.amount, true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex justify-end">
            <dl className="flex w-full max-w-[320px] flex-col gap-1.5 text-[13px]">
              <Row label="Subtotal" value={inr(inv.subtotal, true)} />
              {inv.discount > 0 && <Row label="Discount" value={`−${inr(inv.discount, true)}`} />}
              {totals.taxLines.map((t) => (
                <Row key={t.label} label={t.label} value={inr(t.amount, true)} />
              ))}
              <div className="mt-1 flex justify-between border-t border-line pt-2 text-[15px] font-bold">
                <dt>Total</dt>
                <dd className="tabular">{inr(inv.total, true)}</dd>
              </div>
              <div className="text-right text-[11px] text-muted">{rupeesInWords(inv.total)}</div>
              {!isDraft && !cancelled && (
                <>
                  <Row label="Received" value={inr(inv.amountPaid, true)} tone="text-success" />
                  {inv.amountRefunded > 0 && <Row label="Refunded" value={`−${inr(inv.amountRefunded, true)}`} />}
                  {inv.adjustments > 0 && <Row label="Adjustments" value={`−${inr(inv.adjustments, true)}`} />}
                  <div className="flex justify-between border-t border-line-soft pt-2 text-sm font-bold">
                    <dt>Balance due</dt>
                    <dd className="tabular">{inr(inv.balance, true)}</dd>
                  </div>
                </>
              )}
            </dl>
          </div>

          {taxed && (info.gst.length > 0 || info.bank.length > 0 || info.note) && (
            <div className="grid gap-4 border-t border-line-soft pt-4 text-xs leading-relaxed text-muted sm:grid-cols-2">
              {info.gst.length > 0 && <DetailRows title="GST details" rows={info.gst} />}
              {(info.bank.length > 0 || info.note) && <DetailRows title="Bank details" rows={info.bank} note={info.note} />}
            </div>
          )}
          {(inv.notes || inv.terms) && (
            <div className="grid gap-4 border-t border-line-soft pt-4 text-xs leading-relaxed text-muted sm:grid-cols-2">
              {inv.notes && (
                <div>
                  <div className="mb-1 text-[11px] font-semibold tracking-[0.08em] uppercase">Notes</div>
                  {/* Cleaned to the editor's small HTML subset (see lib/rich-text) before it is shown. */}
                  <div className="rich-text text-[13px] text-ink-2" dangerouslySetInnerHTML={{ __html: richTextHtml(inv.notes) }} />
                </div>
              )}
              {inv.terms && (
                <div>
                  <div className="mb-1 text-[11px] font-semibold tracking-[0.08em] uppercase">Terms</div>
                  <div className="whitespace-pre-line">{inv.terms}</div>
                </div>
              )}
            </div>
          )}
        </article>

        <aside className="flex min-w-0 flex-col gap-4">
          <Card>
            <CardBody className="flex flex-col gap-3 pt-5">
              <div className="flex justify-between text-[13px]">
                <span className="text-muted">Invoice total</span>
                <strong className="tabular">{inr(inv.total, true)}</strong>
              </div>
              {!isDraft && !cancelled && (
                <>
                  <div className="flex justify-between text-[13px]">
                    <span className="text-muted">Received (net of refunds)</span>
                    <strong className="text-success tabular">{inr(netPaid, true)}</strong>
                  </div>
                  <Progress value={inv.total > 0 ? ((netPaid + inv.adjustments) / inv.total) * 100 : 0} tone="green" />
                  <div className="flex items-baseline justify-between">
                    <span className="text-[13px] text-muted">Balance due</span>
                    <span className="font-display text-[22px] font-semibold tabular">{inr(inv.balance, true)}</span>
                  </div>
                  {inv.dueDate && <div className="text-xs text-muted">Due {fmtDate(inv.dueDate)}</div>}
                </>
              )}
              {(isDraft || cancelled) && <div className="text-xs text-muted">{isDraft ? "Totals are final once issued." : "No balance — invoice cancelled."}</div>}
            </CardBody>
          </Card>

          {(canRefund || canAdjust || canCancel || canDelete) && (
            <Card>
              <CardHeader title="More actions" />
              <CardBody className="flex flex-wrap gap-2">
                {canRefund && <RefundDialog id={id} maxAmount={netPaid} today={today} />}
                {canAdjust && <AdjustmentDialog id={id} balance={inv.balance} today={today} />}
                {canCancel && <CancelInvoiceButton id={id} />}
                {canDelete && <DeleteInvoiceButton id={id} label={label} draft={isDraft} payments={payments.length} />}
              </CardBody>
            </Card>
          )}
          {manage && !isDraft && !cancelled && netPaid > 0 && <p className="px-1 text-xs text-muted">To cancel this invoice, refund the {inr(netPaid, true)} received first.</p>}

          <Card>
            <CardHeader title="History" />
            <CardBody className="flex flex-col">
              {events.length === 0 && <p className="text-[13px] text-muted">Nothing recorded yet.</p>}
              {events.map((e, i) => (
                <div key={i} className="flex items-start justify-between gap-3 border-t border-line-soft py-2.5 text-[13px] first:border-t-0">
                  <span className="min-w-0">
                    <strong className="block font-semibold text-ink">{e.title}</strong>
                    {e.sub && <span className="block text-xs break-words text-muted">{e.sub}</span>}
                  </span>
                  {e.amount && <strong className={cn("shrink-0 tabular", e.tone === "green" && "text-success", e.tone === "red" && "text-danger", e.tone === "purple" && "text-tone-purple")}>{e.amount}</strong>}
                </div>
              ))}
            </CardBody>
          </Card>
        </aside>
      </div>
    </PageBody>
  );
}

function Row({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="flex justify-between">
      <dt className="text-muted">{label}</dt>
      <dd className={cn("tabular", tone)}>{value}</dd>
    </div>
  );
}

function DetailRows({ title, rows, note }: { title: string; rows: [string, string][]; note?: string }) {
  return (
    <div>
      <div className="mb-1 text-[11px] font-semibold tracking-[0.08em] uppercase">{title}</div>
      {rows.map(([k, v]) => (
        <div key={k}>
          {k}: <span className="text-ink-2">{v}</span>
        </div>
      ))}
      {note && <div className="mt-1 whitespace-pre-line">{note}</div>}
    </div>
  );
}
