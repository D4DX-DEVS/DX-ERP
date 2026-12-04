import { desc, eq } from "drizzle-orm";
import { Lock } from "lucide-react";
import { db } from "@/lib/db";
import { CertificateRequest, Resignation, type ExitInfo } from "@/lib/models";
import { diffDays, fmtDate } from "@/lib/time";
import { ActionButton } from "@/components/ui/actions";
import { Card, CardBody, CardHeader, DetailList } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { missingForCertificate, type ProfileCompletion } from "../staff/_lib/completion";
import { cancelCertificateRequest, withdrawResignation } from "../staff/exits/actions";
import { RequestCertificateButton, SubmitResignationButton } from "./resignation-forms";

/**
 * The staff member's own resignation and experience certificate: resign through the ERP, follow HR's decision and the
 * notice period, then request the certificate — available only once the profile is complete.
 */
export async function ResignationCard({ userId, exit, completion, today }: { userId: string; exit: ExitInfo | null; completion: ProfileCompletion; today: string }) {
  const [[latest], [certificate]] = await Promise.all([
    db()
      .select({ _id: Resignation._id, status: Resignation.status, reason: Resignation.reason, submittedOn: Resignation.submittedOn, preferredLastDay: Resignation.preferredLastDay, decisionNote: Resignation.decisionNote })
      .from(Resignation)
      .where(eq(Resignation.user, userId))
      .orderBy(desc(Resignation.createdAt))
      .limit(1),
    db()
      .select({ _id: CertificateRequest._id, status: CertificateRequest.status, createdAt: CertificateRequest.createdAt, decidedAt: CertificateRequest.decidedAt, decisionNote: CertificateRequest.decisionNote })
      .from(CertificateRequest)
      .where(eq(CertificateRequest.user, userId))
      .orderBy(desc(CertificateRequest.createdAt))
      .limit(1),
  ]);
  const resigned = exit?.stage === "notice" || exit?.stage === "completed";

  if (!resigned) {
    return (
      <Card id="resignation" className="scroll-mt-20">
        <CardHeader title="Resignation" />
        <CardBody className="flex flex-col gap-3 text-[13px]">
          {latest?.status === "pending" ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-ink">Submitted on {fmtDate(latest.submittedOn)}</span>
                <Chip tone="amber" size="sm">
                  Awaiting HR
                </Chip>
              </div>
              <p className="whitespace-pre-line text-ink-2">{latest.reason}</p>
              {latest.preferredLastDay && <p className="text-muted">Asked for {fmtDate(latest.preferredLastDay)} as the last working day.</p>}
              <ActionButton
                action={withdrawResignation.bind(null, latest._id)}
                variant="secondary"
                size="sm"
                className="self-start"
                confirm="HR and your manager will see that you withdrew it. You can resign again later."
                confirmTitle="Withdraw your resignation?"
                confirmLabel="Withdraw"
                successMessage="Resignation withdrawn"
              >
                Withdraw resignation
              </ActionButton>
            </>
          ) : (
            <>
              {latest?.status === "rejected" && (
                <p className="text-ink-2">
                  <strong className="text-ink">Your resignation of {fmtDate(latest.submittedOn)} was not accepted.</strong>
                  {latest.decisionNote ? ` ${latest.decisionNote}` : ""}
                </p>
              )}
              <p className="text-muted">Resigning? Submit it here with the reason. HR confirms your notice period and last working day.</p>
              <div>
                <SubmitResignationButton today={today} again={latest?.status === "rejected"} />
              </div>
            </>
          )}
        </CardBody>
      </Card>
    );
  }

  const daysLeft = exit?.stage === "notice" && exit.lastWorkingDay ? diffDays(today, exit.lastWorkingDay) : null;
  const missing = missingForCertificate(completion);
  return (
    <Card id="resignation" className="scroll-mt-20">
      <CardHeader title="Resignation & certificate" />
      <CardBody className="flex flex-col gap-4 text-[13px]">
        <DetailList
          columns={1}
          items={[
            { label: "Resignation date", value: fmtDate(exit?.resignationDate) },
            ...(exit?.noticeDays !== undefined ? [{ label: "Notice period", value: `${exit.noticeDays} days` }] : []),
            {
              label: "Last working day",
              value: (
                <span className="flex flex-wrap items-center gap-2">
                  <strong>{fmtDate(exit?.lastWorkingDay)}</strong>
                  {daysLeft !== null && daysLeft >= 0 && (
                    <Chip tone={daysLeft <= 7 ? "amber" : "blue"} size="sm">
                      {daysLeft === 0 ? "Today" : `${daysLeft} ${daysLeft === 1 ? "day" : "days"} left`}
                    </Chip>
                  )}
                </span>
              ),
            },
          ]}
        />

        <div className="flex flex-col gap-2 border-t border-line-soft pt-3">
          <div className="text-xs font-semibold text-ink-2">Experience certificate</div>
          {certificate?.status === "approved" ? (
            <p className="text-ink-2">
              <Chip tone="green" size="sm" className="mr-2">
                Approved
              </Chip>
              {certificate.decidedAt ? `on ${fmtDate(certificate.decidedAt)} — ` : ""}collect the certificate from HR.
              {certificate.decisionNote ? ` ${certificate.decisionNote}` : ""}
            </p>
          ) : certificate?.status === "pending" ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-ink-2">
                <Chip tone="amber" size="sm" className="mr-2">
                  Requested
                </Chip>
                {fmtDate(certificate.createdAt)} · awaiting HR
              </span>
              <ActionButton
                action={cancelCertificateRequest.bind(null, certificate._id)}
                variant="ghost"
                size="sm"
                confirm="You can request it again later."
                confirmTitle="Cancel the request?"
                confirmLabel="Cancel request"
                successMessage="Request cancelled"
              >
                Cancel
              </ActionButton>
            </div>
          ) : (
            <>
              {certificate?.status === "rejected" && (
                <p className="text-ink-2">
                  Your last request was not approved{certificate.decisionNote ? `: ${certificate.decisionNote}` : "."}
                </p>
              )}
              {missing.length === 0 ? (
                <div>
                  <RequestCertificateButton />
                </div>
              ) : (
                // The request stays locked until every item the person fills in is on file.
                <div className="flex flex-col gap-2 rounded-xl border border-line bg-field px-3 py-2.5">
                  <span className="flex items-center gap-2 font-semibold text-ink">
                    <Lock className="size-4 text-muted" aria-hidden /> Complete your profile to request the certificate
                  </span>
                  <ul className="list-disc pl-5 text-ink-2">
                    {missing.slice(0, 8).map((m) => (
                      <li key={`${m.section}-${m.label}`}>
                        {m.label} <span className="text-muted">· {m.section}</span>
                      </li>
                    ))}
                    {missing.length > 8 && <li className="text-muted">and {missing.length - 8} more</li>}
                  </ul>
                  <span className="text-xs text-muted">If a document or bank detail is locked for you, ask HR to open document upload.</span>
                  <a href="#completion" className="text-xs font-semibold text-brand-600 hover:underline">
                    See what&apos;s missing →
                  </a>
                </div>
              )}
            </>
          )}
        </div>
      </CardBody>
    </Card>
  );
}
