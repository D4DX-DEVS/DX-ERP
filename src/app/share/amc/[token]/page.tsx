import type { Metadata } from "next";
import type { ReactNode } from "react";
import Image from "next/image";
import { and, asc, eq } from "drizzle-orm";
import { CheckCircle2, Download } from "lucide-react";
import { DocBlocks } from "@/components/doc-blocks";
import { db } from "@/lib/db";
import { inr } from "@/lib/format";
import { Amc, AmcDocument, Client } from "@/lib/models";
import { getSettings } from "@/lib/settings";
import { verifyShareToken } from "@/lib/share-link";
import { fmtDate, todayKey } from "@/lib/time";
import { pricedOf, termLabel } from "@/app/(app)/amc/_lib/content";
import { BILLING_LABEL } from "@/app/(app)/amc/_lib/pricing";
import { taxesLabel } from "@/app/(app)/amc/_lib/taxes";
import { AcceptForm } from "./accept-form";

export const metadata: Metadata = { title: "Annual maintenance contract", robots: { index: false, follow: false } };

function Shell({ company, children }: { company: string; children: ReactNode }) {
  return (
    <main className="min-h-dvh bg-ground px-4 py-8 sm:py-12">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
        <div className="flex items-center gap-3">
          <Image src="/brand/d4dx-logo.png" alt="" width={45} height={48} className="h-10 w-auto" priority />
          <span className="font-display text-lg font-semibold text-ink">{company}</span>
        </div>
        {children}
      </div>
    </main>
  );
}

function Panel({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="rounded-[20px] border border-line bg-white p-5 shadow-card sm:p-7">
      {title && <h2 className="mb-4 font-display text-lg font-semibold text-ink">{title}</h2>}
      {children}
    </section>
  );
}

/**
 * Where a client reviews an AMC and accepts it. No sign-in: the signed link names the AMC. Only what was sent is shown
 * (selling prices, the frozen documents), never costs or drafts.
 */
export default async function ShareAmcPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const settings = await getSettings();
  const company = settings.company.name;
  const id = verifyShareToken("amc", token);
  const [amc] = id ? await db().select().from(Amc).where(eq(Amc._id, id)).limit(1) : [];
  if (!amc || !amc.sentAt || amc.status === "draft" || amc.status === "terminated") {
    return (
      <Shell company={company}>
        <Panel title="This link is not available">
          <p className="text-sm text-muted">The link is invalid or has expired, or the AMC was withdrawn. Please ask {company} for a new link.</p>
        </Panel>
      </Shell>
    );
  }

  const [[client], docs] = await Promise.all([
    db().select({ name: Client.name }).from(Client).where(eq(Client._id, amc.client)).limit(1),
    db()
      .select({ _id: AmcDocument._id, title: AmcDocument.title, blocks: AmcDocument.blocks })
      .from(AmcDocument)
      .where(and(eq(AmcDocument.amc, amc._id), eq(AmcDocument.amcVersion, amc.version)))
      .orderBy(asc(AmcDocument.createdAt)),
  ]);
  const clientName = client?.name ?? "your organisation";

  if (amc.status === "negotiation" || amc.status === "rejected" || !docs.length) {
    return (
      <Shell company={company}>
        <Panel title={amc.title}>
          <p className="text-sm text-muted">
            {amc.status === "rejected" ? "This AMC was closed." : "This AMC is being revised. You'll receive the updated version shortly."} For questions, contact {company}
            {settings.company.email ? ` at ${settings.company.email}` : ""}.
          </p>
        </Panel>
      </Shell>
    );
  }

  const { rows } = pricedOf(amc);
  const accepted = amc.acceptance;
  const expired = amc.status === "sent" && Boolean(amc.validUntil && amc.validUntil < todayKey());
  const last = amc.instalments[amc.instalments.length - 1];

  return (
    <Shell company={company}>
      <Panel>
        <p className="text-xs font-semibold tracking-wide text-muted uppercase">Annual maintenance contract · {amc.amcNo}</p>
        <h1 className="mt-1 font-display text-2xl font-bold text-ink">{amc.title}</h1>
        <p className="mt-1 text-sm text-muted">
          For {clientName} · {fmtDate(amc.startDate)} – {fmtDate(amc.endDate)} ({termLabel(amc.termMonths)})
          {amc.status === "sent" && amc.validUntil ? ` · valid until ${fmtDate(amc.validUntil)}` : ""}
        </p>
        {accepted && (
          <p className="mt-4 flex items-start gap-2 rounded-xl bg-success-bg px-3.5 py-2.5 text-sm text-success">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
            Accepted by {accepted.name}
            {accepted.designation ? `, ${accepted.designation}` : ""} on {fmtDate(accepted.on)}. Thank you.
          </p>
        )}
      </Panel>

      <Panel title="Price">
        <div className="flex flex-col gap-1.5 text-sm">
          {rows.map((r, i) => (
            <div key={i} className="flex justify-between gap-3 text-ink-2">
              <span>
                {r.label}
                <span className="block text-xs text-muted">{r.detail}</span>
              </span>
              <span className="tabular">{inr(r.amount, true)}</span>
            </div>
          ))}
          {amc.discount > 0 && (
            <div className="flex justify-between gap-3 text-ink-2">
              <span>Discount</span>
              <span className="tabular">−{inr(amc.discount, true)}</span>
            </div>
          )}
          <div className="flex justify-between gap-3 border-t border-line-soft pt-1.5 font-medium">
            <span>AMC fee</span>
            <span className="tabular">{inr(amc.net, true)}</span>
          </div>
          <div className="flex justify-between gap-3 text-ink-2">
            <span>{taxesLabel(amc.taxes)}</span>
            <span className="tabular">{inr(amc.taxTotal, true)}</span>
          </div>
          <div className="flex justify-between gap-3 font-display text-lg font-semibold text-ink">
            <span>Total</span>
            <span className="tabular">{inr(amc.total, true)}</span>
          </div>
          {last && (
            <p className="text-xs text-muted">
              Invoiced {BILLING_LABEL[amc.billingFrequency].toLowerCase()} in advance: {amc.instalments.length} × about {inr(last.total, true)} incl. GST, payable within {amc.paymentTermDays} days.
            </p>
          )}
        </div>
      </Panel>

      {docs.map((d) => (
        <Panel key={d._id}>
          <details className="group">
            <summary className="flex cursor-pointer items-center justify-between gap-3">
              <span className="font-display text-lg font-semibold text-ink">{d.title}</span>
              <span className="text-xs font-medium text-brand-600 group-open:hidden">Read</span>
            </summary>
            <DocBlocks blocks={d.blocks} className="mt-4" />
          </details>
          <a href={`/api/share/amc/${token}/${d._id}`} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-brand-600 hover:underline">
            <Download className="size-4" aria-hidden />
            Download PDF
          </a>
        </Panel>
      ))}

      {amc.status === "sent" && !expired && (
        <Panel title="Accept this AMC">
          <AcceptForm token={token} clientName={clientName} />
        </Panel>
      )}
      {expired && (
        <Panel title="This quotation has expired">
          <p className="text-sm text-muted">Please contact {company} for an updated quotation.</p>
        </Panel>
      )}
    </Shell>
  );
}
