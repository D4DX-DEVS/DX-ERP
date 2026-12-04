import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, count, desc, eq, gte, inArray, ne } from "drizzle-orm";
import { requirePagePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { Asset, CertificateRequest, Designation, Resignation, User } from "@/lib/models";
import { getSettings } from "@/lib/settings";
import { inList, jsonPath } from "@/lib/sql";
import { addDays, diffDays, fmtDate, timeAgo, todayKey } from "@/lib/time";
import { PersonCell } from "@/components/ui/avatar";
import { BackLink } from "@/components/ui/back-link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Chip, OptionChip } from "@/components/ui/chip";
import { PageBody, PageHeader, StatCard } from "@/components/ui/page";
import { EmptyRow, TableWrap, Td, Th, THead, Tr } from "@/components/ui/table";
import { AcceptResignationButton, CertificateDecision, CompleteExitButton, RecordCertificateButton, RejectResignationButton } from "./_components/exit-buttons";

export const metadata: Metadata = { title: "Resignations & exits" };

const CERT_TONE = { pending: "amber", approved: "green", rejected: "red", cancelled: "gray" } as const;
const RESIGNATION_TONE = { pending: "amber", accepted: "green", rejected: "red", withdrawn: "gray" } as const;

/**
 * HR's exit desk (staff.edit): resignations awaiting a decision, people serving notice, experience certificate
 * requests, and who left in the last year — with the last working days the muster roll lists.
 */
export default async function ExitsPage() {
  await requirePagePermission("staff.edit");
  const today = todayKey();
  const yearAgo = addDays(today, -365);
  const settings = await getSettings();
  const personCols = { id: User._id, name: User.name, photo: User.photo, employeeId: User.employeeId, designation: Designation.name };
  const stage = jsonPath(User.exit, "stage");
  const lwd = jsonPath(User.exit, "lastWorkingDay");

  const [pending, onNotice, certificates, left, decided] = await Promise.all([
    db()
      .select({ ...personCols, _id: Resignation._id, reason: Resignation.reason, submittedOn: Resignation.submittedOn, preferredLastDay: Resignation.preferredLastDay })
      .from(Resignation)
      .innerJoin(User, eq(User._id, Resignation.user))
      .leftJoin(Designation, eq(Designation._id, User.designation))
      .where(eq(Resignation.status, "pending"))
      .orderBy(asc(Resignation.submittedOn)),
    db()
      .select({ ...personCols, exit: User.exit, status: User.status })
      .from(User)
      .leftJoin(Designation, eq(Designation._id, User.designation))
      .where(eq(stage, "notice"))
      .orderBy(asc(lwd)),
    db()
      .select({ ...personCols, _id: CertificateRequest._id, note: CertificateRequest.note, createdAt: CertificateRequest.createdAt, exit: User.exit })
      .from(CertificateRequest)
      .innerJoin(User, eq(User._id, CertificateRequest.user))
      .leftJoin(Designation, eq(Designation._id, User.designation))
      .where(eq(CertificateRequest.status, "pending"))
      .orderBy(asc(CertificateRequest.createdAt)),
    db()
      .select({ ...personCols, exit: User.exit, status: User.status })
      .from(User)
      .leftJoin(Designation, eq(Designation._id, User.designation))
      .where(and(eq(stage, "completed"), gte(lwd, yearAgo)))
      .orderBy(desc(lwd))
      .limit(100),
    db()
      .select({ ...personCols, _id: Resignation._id, status: Resignation.status, submittedOn: Resignation.submittedOn, lastWorkingDay: Resignation.lastWorkingDay, decidedByName: Resignation.decidedByName, decisionNote: Resignation.decisionNote, decidedAt: Resignation.decidedAt })
      .from(Resignation)
      .innerJoin(User, eq(User._id, Resignation.user))
      .leftJoin(Designation, eq(Designation._id, User.designation))
      .where(ne(Resignation.status, "pending"))
      .orderBy(desc(Resignation.updatedAt))
      .limit(30),
  ]);

  // Certificate state of everyone who resigned (approved / pending / none) for the "left" and "on notice" lists, and
  // what each person on notice still holds (assets, direct reports, mentees) for the "Complete exit" form.
  const exitedIds = [...left, ...onNotice].map((p) => p.id);
  const noticeIds = onNotice.map((p) => p.id);
  const mentor = jsonPath<string>(User.internship, "mentor");
  const [certRows, assetRows, reportRows, menteeRows] = await Promise.all([
    exitedIds.length
      ? db()
          .select({ user: CertificateRequest.user, status: CertificateRequest.status })
          .from(CertificateRequest)
          .where(and(inList(CertificateRequest.user, exitedIds), inArray(CertificateRequest.status, ["pending", "approved"])))
      : [],
    noticeIds.length
      ? db().select({ id: Asset.assignedTo, n: count() }).from(Asset).where(and(inList(Asset.assignedTo, noticeIds), eq(Asset.status, "assigned"))).groupBy(Asset.assignedTo)
      : [],
    noticeIds.length ? db().select({ id: User.reportingManager, n: count() }).from(User).where(inList(User.reportingManager, noticeIds)).groupBy(User.reportingManager) : [],
    noticeIds.length ? db().select({ id: mentor, n: count() }).from(User).where(inList(mentor, noticeIds)).groupBy(mentor) : [],
  ]);
  const tally = (rows: { id: string | null; n: number }[]) => new Map(rows.map((r) => [r.id ?? "", r.n]));
  const [assetsOf, reportsOf, menteesOf] = [tally(assetRows), tally(reportRows), tally(menteeRows)];
  const statuses = settings.employmentStatuses.map((s) => ({ key: s.key, label: s.label, category: s.category }));
  const certOf = new Map<string, "pending" | "approved">();
  for (const c of certRows) if (c.status === "approved" || !certOf.has(c.user)) certOf.set(c.user, c.status as "pending" | "approved");

  const person = (p: { id: string; name: string; photo: string | null; employeeId: string; designation: string | null }) => (
    <PersonCell name={p.name} photo={p.photo} sub={[p.designation, p.employeeId].filter(Boolean).join(" · ")} href={`/staff/${p.id}`} />
  );
  const certCell = (id: string, name: string) => {
    const c = certOf.get(id);
    if (c) return <Chip tone={CERT_TONE[c]} size="sm">{c === "approved" ? "Certificate approved" : "Requested"}</Chip>;
    return <RecordCertificateButton userId={id} name={name} />;
  };

  return (
    <PageBody>
      <BackLink href="/staff" label="Staff" />
      <PageHeader overline="People" title="Resignations & exits" description="Accept resignations and set notice periods, track last working days and hand over experience certificates." />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Awaiting decision" value={pending.length} tone={pending.length ? "alert" : "default"} />
        <StatCard label="Serving notice" value={onNotice.length} />
        <StatCard label="Certificate requests" value={certificates.length} tone={certificates.length ? "alert" : "default"} />
        <StatCard label="Left in the last year" value={left.length} />
      </div>

      <Card>
        <CardHeader title="Resignations awaiting a decision" subtitle="Accepting starts the notice period; the default is 30 days." />
        <TableWrap phone={[1, "last"]} tablet={[1, 2, 4, "last"]}>
          <THead>
            <Th>Person</Th>
            <Th>Submitted</Th>
            <Th>Reason</Th>
            <Th>Asked-for last day</Th>
            <Th align="right">Decision</Th>
          </THead>
          <tbody>
            {pending.length === 0 && <EmptyRow colSpan={5}>No resignations awaiting a decision.</EmptyRow>}
            {pending.map((r) => (
              <Tr key={r._id}>
                <Td>{person(r)}</Td>
                <Td className="whitespace-nowrap">{fmtDate(r.submittedOn)}</Td>
                <Td className="max-w-md whitespace-pre-line text-ink-2">{r.reason}</Td>
                <Td className="whitespace-nowrap">{r.preferredLastDay ? fmtDate(r.preferredLastDay) : "—"}</Td>
                <Td align="right">
                  <span className="flex flex-wrap justify-end gap-2">
                    <AcceptResignationButton id={r._id} name={r.name} submittedOn={r.submittedOn} preferredLastDay={r.preferredLastDay} />
                    <RejectResignationButton id={r._id} name={r.name} />
                  </span>
                </Td>
              </Tr>
            ))}
          </tbody>
        </TableWrap>
      </Card>

      <Card>
        <CardHeader title="Experience certificate requests" subtitle="HR hands over a physical certificate — approve the request once it is ready." />
        <TableWrap phone={[1, "last"]} tablet={[1, 2, "last"]}>
          <THead>
            <Th>Person</Th>
            <Th>Requested</Th>
            <Th>Last working day</Th>
            <Th>Note</Th>
            <Th align="right">Decision</Th>
          </THead>
          <tbody>
            {certificates.length === 0 && <EmptyRow colSpan={5}>No pending requests.</EmptyRow>}
            {certificates.map((c) => (
              <Tr key={c._id}>
                <Td>{person(c)}</Td>
                <Td className="whitespace-nowrap">{timeAgo(c.createdAt)}</Td>
                <Td className="whitespace-nowrap">{c.exit?.lastWorkingDay ? fmtDate(c.exit.lastWorkingDay) : "—"}</Td>
                <Td className="text-ink-2">{c.note || "—"}</Td>
                <Td align="right">
                  <CertificateDecision id={c._id} name={c.name} />
                </Td>
              </Tr>
            ))}
          </tbody>
        </TableWrap>
      </Card>

      <Card>
        <CardHeader title="Serving notice" subtitle="Complete the exit on or after the last working day — it closes the employment and revokes login access." />
        <TableWrap phone={[1, 3, "last"]} tablet={[1, 2, 3, 4, "last"]}>
          <THead>
            <Th>Person</Th>
            <Th>Resigned</Th>
            <Th>Last working day</Th>
            <Th>Notice</Th>
            <Th>Certificate</Th>
            <Th className="text-right">Exit</Th>
          </THead>
          <tbody>
            {onNotice.length === 0 && <EmptyRow colSpan={6}>Nobody is serving notice.</EmptyRow>}
            {onNotice.map((p) => {
              const last = p.exit?.lastWorkingDay;
              const left = last ? diffDays(today, last) : null;
              return (
                <Tr key={p.id} href={`/staff/${p.id}`}>
                  <Td>{person(p)}</Td>
                  <Td className="whitespace-nowrap">{fmtDate(p.exit?.resignationDate)}</Td>
                  <Td className="whitespace-nowrap font-semibold">{fmtDate(last)}</Td>
                  <Td className="whitespace-nowrap">
                    {left === null ? (
                      "—"
                    ) : left >= 0 ? (
                      <Chip tone={left <= 7 ? "amber" : "blue"} size="sm">
                        {left === 0 ? "Last day today" : `${left} ${left === 1 ? "day" : "days"} left`}
                      </Chip>
                    ) : (
                      <Chip tone="red" size="sm">
                        Ended {Math.abs(left)}d ago
                      </Chip>
                    )}
                    {p.exit?.noticeDays !== undefined && <span className="ml-2 text-xs text-muted">{p.exit.noticeDays} days&apos; notice</span>}
                  </Td>
                  <Td>{certCell(p.id, p.name)}</Td>
                  <Td className="text-right">
                    <CompleteExitButton
                      userId={p.id}
                      name={p.name}
                      today={today}
                      lastWorkingDay={last}
                      statuses={statuses}
                      counts={{ assets: assetsOf.get(p.id) ?? 0, reports: reportsOf.get(p.id) ?? 0, mentees: menteesOf.get(p.id) ?? 0 }}
                    />
                  </Td>
                </Tr>
              );
            })}
          </tbody>
        </TableWrap>
      </Card>

      <Card>
        <CardHeader title="Left in the last 12 months" />
        <TableWrap phone={[1, 2]} tablet={[1, 2, 3, "last"]}>
          <THead>
            <Th>Person</Th>
            <Th>Last working day</Th>
            <Th>Outcome</Th>
            <Th>Certificate</Th>
          </THead>
          <tbody>
            {left.length === 0 && <EmptyRow colSpan={4}>Nobody left in the last 12 months.</EmptyRow>}
            {left.map((p) => (
              <Tr key={p.id} href={`/staff/${p.id}`}>
                <Td>{person(p)}</Td>
                <Td className="whitespace-nowrap font-semibold">{fmtDate(p.exit?.lastWorkingDay)}</Td>
                <Td>
                  <OptionChip options={settings.employmentStatuses} value={p.status} />
                </Td>
                <Td>{certCell(p.id, p.name)}</Td>
              </Tr>
            ))}
          </tbody>
        </TableWrap>
      </Card>

      <Card>
        <CardHeader title="Resignation history" subtitle="Every resignation is kept, whatever happened to it." />
        <CardBody className="pt-0">
          {decided.length === 0 ? (
            <p className="text-[13px] text-muted">No decided resignations yet.</p>
          ) : (
            <ul className="flex flex-col">
              {decided.map((r) => (
                <li key={r._id} className="flex flex-wrap items-start justify-between gap-3 border-t border-line-soft py-2.5 text-[13px] first:border-t-0">
                  <span className="min-w-0">
                    <Link href={`/staff/${r.id}`} className="font-semibold text-ink hover:text-brand-600">
                      {r.name}
                    </Link>
                    <span className="block text-xs text-muted">
                      Submitted {fmtDate(r.submittedOn)}
                      {r.lastWorkingDay && r.status === "accepted" ? ` · last working day ${fmtDate(r.lastWorkingDay)}` : ""}
                      {r.decidedByName ? ` · ${r.decidedByName}` : ""}
                      {r.decisionNote ? ` · ${r.decisionNote}` : ""}
                    </span>
                  </span>
                  <Chip tone={RESIGNATION_TONE[r.status]} size="sm">
                    {r.status === "accepted" ? "Accepted" : r.status === "rejected" ? "Not accepted" : "Withdrawn"}
                  </Chip>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </PageBody>
  );
}
