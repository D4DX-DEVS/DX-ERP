import type { ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { forbidden, notFound } from "next/navigation";
import { CalendarDays, FileText, GraduationCap, History, LayoutDashboard, Pencil, ShieldCheck, Wallet } from "lucide-react";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { can, requireUser } from "@/lib/auth/session";
import { cn } from "@/lib/cn";
import { db } from "@/lib/db";
import { Asset, CertificateRequest, Department, Designation, Resignation, User } from "@/lib/models";
import { peopleOptions } from "@/lib/people";
import { param, type SearchParams } from "@/lib/query";
import { getSettings } from "@/lib/settings";
import { jsonPath } from "@/lib/sql";
import { statusTone } from "@/lib/status";
import { diffDays, fmtDate, monthKey, todayKey } from "@/lib/time";
import { isObjectId } from "@/lib/validation";
import { BackLink } from "@/components/ui/back-link";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Chip, OptionChip, StatusChip, Tag } from "@/components/ui/chip";
import { Alert, PageBody } from "@/components/ui/page";
import { LinkTabs } from "@/components/ui/tabs";
import { DeletePersonButton } from "../_components/access-controls";
import { CompleteExitShortcut, LifecycleActions, LifecycleProvider, type LifecycleProps } from "../_components/lifecycle-actions";
import { PhotoUpload } from "../_components/photo-upload";
import { AcceptResignationButton, CertificateDecision, RecordCertificateButton, RejectResignationButton } from "../exits/_components/exit-buttons";
import { ProfileCompletionBar } from "../_components/profile-completion";
import { loadProfileCompletion } from "../_lib/completion-data";
import { contractStatus, tenureLabel } from "../_lib/constants";
import { personProfileColumns } from "../_lib/columns";
import { personAccess } from "../_lib/people-access";
import { AccessTab } from "./_tabs/access";
import { AttendanceTab } from "./_tabs/attendance";
import { currentTime } from "../../attendance/_lib/clock";
import { validMonthParam } from "../../attendance/_lib/params";
import { DocumentsTab } from "./_tabs/documents";
import { HistoryTab } from "./_tabs/history";
import { OverviewTab } from "./_tabs/overview";
import { SalaryTab } from "./_tabs/salary";
import type { PersonRef } from "./_tabs/types";

export const metadata: Metadata = { title: "Staff profile" };

export default async function StaffProfilePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SearchParams> }) {
  const user = await requireUser();
  const { id } = await params;
  const sp = await searchParams;
  if (!isObjectId(id)) notFound();

  // Salary, salary history, bank details and the Google subject are never loaded here.
  const [person] = await db().select(personProfileColumns).from(User).where(eq(User._id, id)).limit(1);
  if (!person || person.personType === "admin") notFound();
  const access = personAccess(user, person);
  if (!access.canView) forbidden();

  const settings = await getSettings();
  const today = todayKey();
  const mentorId = person.internship?.mentor;
  const personRow = (userId: string) =>
    db().select({ _id: User._id, name: User.name, photo: User.photo, employeeId: User.employeeId }).from(User).where(eq(User._id, userId)).limit(1).then((r) => r[0]);
  // Resignation awaiting HR and the latest experience-certificate request (shown to HR, the person and their manager).
  const seesExit = access.canEdit || access.isSelf || access.isManager;
  const [department, designation, managerDoc, mentorDoc, completion, pendingResignation, certificate] = await Promise.all([
    person.department ? db().select({ name: Department.name }).from(Department).where(eq(Department._id, person.department)).limit(1).then((r) => r[0]) : undefined,
    person.designation ? db().select({ name: Designation.name }).from(Designation).where(eq(Designation._id, person.designation)).limit(1).then((r) => r[0]) : undefined,
    person.reportingManager ? personRow(person.reportingManager) : undefined,
    mentorId ? personRow(mentorId) : undefined,
    // Completion reflects personal details, so it is shown to the people who may see them.
    access.canSeePersonal ? loadProfileCompletion(person, settings) : undefined,
    seesExit
      ? db()
          .select({ _id: Resignation._id, reason: Resignation.reason, submittedOn: Resignation.submittedOn, preferredLastDay: Resignation.preferredLastDay })
          .from(Resignation)
          .where(and(eq(Resignation.user, person._id), eq(Resignation.status, "pending")))
          .limit(1)
          .then((r) => r[0])
      : undefined,
    seesExit
      ? db()
          .select({ _id: CertificateRequest._id, status: CertificateRequest.status, note: CertificateRequest.note, decidedAt: CertificateRequest.decidedAt })
          .from(CertificateRequest)
          .where(and(eq(CertificateRequest.user, person._id), inArray(CertificateRequest.status, ["pending", "approved"])))
          .orderBy(desc(CertificateRequest.createdAt))
          .limit(1)
          .then((r) => r[0])
      : undefined,
  ]);
  const toRef = (u: { _id: string; name: string; photo: string | null; employeeId: string } | undefined): PersonRef | undefined =>
    u ? { id: u._id, name: u.name, photo: u.photo ?? undefined, sub: u.employeeId } : undefined;
  const manager = toRef(managerDoc);
  const mentor = toRef(mentorDoc);

  // Attendance & leave: the person, their manager / mentor, and people with org-wide attendance or leave access.
  const canSeeAttendance = access.isSelf || access.isManager || access.isMentor || can(user, "attendance.view_all") || can(user, "leave.view_all");
  const tabKeys = [
    "overview",
    ...(canSeeAttendance ? ["attendance"] : []),
    ...(access.canSeeRecords ? ["documents"] : []),
    ...(access.canConfidential ? ["salary"] : []),
    ...(access.canSeeRecords ? ["history"] : []),
    ...(access.canManageUsers ? ["access"] : []),
  ];
  const requested = param(sp, "tab");
  const tab = tabKeys.includes(requested) ? requested : "overview";
  const tabIcon = "size-[18px]";
  const tabMeta: Record<string, { label: string; icon: ReactNode }> = {
    overview: { label: "Overview", icon: <LayoutDashboard className={tabIcon} /> },
    attendance: { label: "Attendance & leave", icon: <CalendarDays className={tabIcon} /> },
    documents: { label: "Documents", icon: <FileText className={tabIcon} /> },
    salary: { label: "Salary", icon: <Wallet className={tabIcon} /> },
    history: { label: "History", icon: <History className={tabIcon} /> },
    access: { label: "Access", icon: <ShieldCheck className={tabIcon} /> },
  };
  const tabItems = tabKeys.map((key) => ({ href: key === "overview" ? `/staff/${id}` : `/staff/${id}?tab=${key}`, ...tabMeta[key], active: tab === key }));

  let lifecycle: LifecycleProps | null = null;
  if (access.canEdit) {
    const [designations, departments, people, assets, reports, mentees] = await Promise.all([
      db().select({ _id: Designation._id, name: Designation.name }).from(Designation).where(eq(Designation.active, true)).orderBy(asc(Designation.name)),
      db().select({ _id: Department._id, name: Department.name }).from(Department).where(eq(Department.active, true)).orderBy(asc(Department.name)),
      peopleOptions(),
      db().$count(Asset, and(eq(Asset.assignedTo, person._id), eq(Asset.status, "assigned"))),
      db().$count(User, eq(User.reportingManager, person._id)),
      db().$count(User, eq(jsonPath(User.internship, "mentor"), person._id)),
    ]);
    lifecycle = {
      userId: id,
      name: person.name,
      today,
      status: person.status,
      exitStage: person.exit?.stage ?? "none",
      lastWorkingDay: person.exit?.lastWorkingDay,
      appraisalDate: person.appraisalDate ?? undefined,
      currentDesignation: designation?.name,
      currentDepartment: department?.name,
      currentManager: manager?.name,
      reportsToSelf: person.reportsToSelf,
      designations: designations.map((d) => ({ id: d._id, name: d.name })),
      departments: departments.map((d) => ({ id: d._id, name: d.name })),
      people,
      statuses: settings.employmentStatuses.map((s) => ({ key: s.key, label: s.label, category: s.category })),
      counts: { assets, reports, mentees },
    };
  }

  const tabProps = { user, person, access, settings, today };
  const thisMonth = monthKey(currentTime());
  const requestedMonth = validMonthParam(sp, "month") ?? thisMonth;
  const month = requestedMonth > thisMonth ? thisMonth : requestedMonth;
  const tenure = tenureLabel(person.joiningDate, today);
  const contract = contractStatus(person.contractStart, person.contractEnd, today);
  const noticeDaysLeft = person.exit?.stage === "notice" && person.exit.lastWorkingDay ? diffDays(today, person.exit.lastWorkingDay) : null;
  const typeLabel = person.personType === "employee" ? "Employee" : person.personType === "trainee" ? "Trainee" : "Intern";

  const page = (
    <PageBody>
      <BackLink href={can(user, "staff.view") ? "/staff" : "/dashboard"} label={can(user, "staff.view") ? "Staff" : "Dashboard"} />

      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-5">
          <PhotoUpload userId={id} name={person.name} photo={person.photo ?? undefined} canEdit={access.isSelf || access.canEdit} />
          <div className="flex min-w-0 flex-1 basis-72 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-[24px] leading-tight font-semibold text-ink sm:text-[26px]">{person.name}</h1>
              <OptionChip options={settings.employmentStatuses} value={person.status} />
              <Tag tone={statusTone("personType", person.personType)}>{typeLabel}</Tag>
              <StatusChip domain="account" value={person.accountActive ? "active" : "inactive"} size="sm" />
              {person.policy?.enabled && (
                <Chip tone="purple" size="sm">
                  Special policy
                </Chip>
              )}
              {contract && contract.state !== "active" && contract.state !== "open" && (
                <Chip tone={contract.tone} size="sm">
                  {contract.label}
                </Chip>
              )}
            </div>
            <div className="text-sm text-ink-2">{[designation?.name, department?.name, person.employeeId].filter(Boolean).join(" · ")}</div>
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-muted">
              {manager && (
                <span>
                  Reports to{" "}
                  <Link href={`/staff/${manager.id}`} className="font-semibold text-brand-600 hover:underline">
                    {manager.name}
                  </Link>
                </span>
              )}
              {!manager && person.reportsToSelf && <span>Reports to self</span>}
              {person.joiningDate && (
                <span>
                  Joined {fmtDate(person.joiningDate)}
                  {tenure ? ` · ${tenure}` : ""}
                </span>
              )}
              <a href={`mailto:${person.email}`} className="hover:text-brand-600">
                {person.email}
              </a>
              {person.phone && <span>{person.phone}</span>}
            </div>
          </div>
          {/* Editors see up to four actions: on phones the secondary ones show only their icon so they stay on one row. */}
          <div className="flex flex-wrap items-center gap-2">
            {access.internLike && (
              <ButtonLink
                href={`/interns/${id}`}
                variant="secondary"
                icon={<GraduationCap className={cn("size-4", access.canEdit && "sm:hidden")} aria-hidden />}
                className={cn(access.canEdit && "max-sm:w-9 max-sm:px-0")}
              >
                <span className={cn(access.canEdit && "max-sm:sr-only")}>{person.personType === "intern" ? "Internship" : "Traineeship"}</span>
              </ButtonLink>
            )}
            {access.canEdit && (
              <ButtonLink href={`/staff/${id}/edit`} variant="secondary" icon={<Pencil className="size-4" aria-hidden />} className="max-sm:w-9 max-sm:px-0">
                <span className="max-sm:sr-only">Edit</span>
              </ButtonLink>
            )}
            {lifecycle && <LifecycleActions />}
            {can(user, "staff.delete") && !access.isSelf && <DeletePersonButton userId={id} name={person.name} />}
          </div>
        </div>
        {completion && (
          <div className="mt-4 border-t border-line-soft pt-3">
            <ProfileCompletionBar completion={completion} href={`/staff/${id}#completion`} />
          </div>
        )}
      </Card>

      {pendingResignation && (
        <Alert
          tone="warning"
          title={`Resignation submitted on ${fmtDate(pendingResignation.submittedOn)}.`}
          action={
            access.canEdit && !access.isSelf ? (
              <span className="flex flex-wrap gap-2">
                <AcceptResignationButton id={pendingResignation._id} name={person.name} submittedOn={pendingResignation.submittedOn} preferredLastDay={pendingResignation.preferredLastDay} />
                <RejectResignationButton id={pendingResignation._id} name={person.name} />
              </span>
            ) : undefined
          }
        >
          {access.canSeePersonal ? <span className="whitespace-pre-line">{pendingResignation.reason}</span> : "Awaiting HR."}
          {pendingResignation.preferredLastDay ? ` Asked for ${fmtDate(pendingResignation.preferredLastDay)} as the last working day.` : ""}
        </Alert>
      )}
      {certificate?.status === "pending" && (
        <Alert tone="info" title="Experience certificate requested." action={access.canEdit && !access.isSelf ? <CertificateDecision id={certificate._id} name={person.name} /> : undefined}>
          {certificate.note || "Awaiting HR."}
        </Alert>
      )}
      {person.exit?.stage === "notice" && (
        <Alert tone="warning" title="Notice period." action={access.canEdit && !access.isSelf ? <CompleteExitShortcut /> : undefined}>
          Last working day {fmtDate(person.exit.lastWorkingDay)}
          {noticeDaysLeft !== null ? (noticeDaysLeft >= 0 ? ` — ${noticeDaysLeft} ${noticeDaysLeft === 1 ? "day" : "days"} left.` : ` — ${Math.abs(noticeDaysLeft)} ${noticeDaysLeft === -1 ? "day" : "days"} ago; complete the exit.`) : "."}
        </Alert>
      )}
      {person.exit?.stage === "completed" && (
        <Alert
          tone="info"
          title="Exit completed."
          action={access.canEdit && !access.isSelf && !certificate ? <RecordCertificateButton userId={id} name={person.name} /> : undefined}
        >
          Left on {fmtDate(person.exit.lastWorkingDay)}. Login access is revoked.
          {certificate?.status === "approved" ? ` Experience certificate approved${certificate.decidedAt ? ` on ${fmtDate(certificate.decidedAt)}` : ""}.` : ""}
        </Alert>
      )}

      <LinkTabs items={tabItems} />

      {tab === "overview" && (
        <OverviewTab {...tabProps} department={department?.name} designation={designation?.name} manager={manager} mentor={mentor} people={lifecycle?.people} completion={completion} />
      )}
      {tab === "attendance" && <AttendanceTab {...tabProps} month={month} thisMonth={thisMonth} />}
      {tab === "documents" && <DocumentsTab {...tabProps} />}
      {tab === "salary" && <SalaryTab {...tabProps} />}
      {tab === "history" && <HistoryTab {...tabProps} />}
      {tab === "access" && <AccessTab {...tabProps} />}
    </PageBody>
  );
  // One set of lifecycle dialogs serves the header menu and the inline ✎ buttons in the tabs.
  return lifecycle ? <LifecycleProvider {...lifecycle}>{page}</LifecycleProvider> : page;
}
