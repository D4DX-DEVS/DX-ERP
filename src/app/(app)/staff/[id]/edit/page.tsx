import type { Metadata } from "next";
import { forbidden, notFound } from "next/navigation";
import { asc, eq, or } from "drizzle-orm";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { Department, Designation, User } from "@/lib/models";
import { peopleOptions } from "@/lib/people";
import { getSettings } from "@/lib/settings";
import { todayKey } from "@/lib/time";
import { isObjectId } from "@/lib/validation";
import { PageBody, PageHeader } from "@/components/ui/page";
import { payOf } from "../../_lib/constants";
import { personAccess } from "../../_lib/people-access";
import { EditPersonForm } from "./edit-form";

export const metadata: Metadata = { title: "Edit person" };

export default async function EditPersonPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!isObjectId(id)) notFound();
  const [target] = await db()
    .select({
      _id: User._id,
      employeeId: User.employeeId,
      name: User.name,
      email: User.email,
      phone: User.phone,
      whatsapp: User.whatsapp,
      personalEmail: User.personalEmail,
      dob: User.dob,
      gender: User.gender,
      bloodGroup: User.bloodGroup,
      address: User.address,
      emergencyContact: User.emergencyContact,
      workType: User.workType,
      employmentType: User.employmentType,
      department: User.department,
      designation: User.designation,
      reportingManager: User.reportingManager,
      reportsToSelf: User.reportsToSelf,
      status: User.status,
      exit: User.exit,
      team: User.team,
      joiningDate: User.joiningDate,
      contractStart: User.contractStart,
      contractEnd: User.contractEnd,
      contractTerms: User.contractTerms,
      appraisalDate: User.appraisalDate,
      personType: User.personType,
      internship: User.internship,
      salary: User.salary,
    })
    .from(User)
    .where(eq(User._id, id))
    .limit(1);
  if (!target || target.personType === "admin") notFound();
  const access = personAccess(user, target);
  if (!access.canEdit) forbidden();

  // Inactive departments / designations stay listed while the person still holds them.
  const [settings, people, departments, designations] = await Promise.all([
    getSettings(),
    peopleOptions(),
    db()
      .select({ _id: Department._id, name: Department.name })
      .from(Department)
      .where(target.department ? or(eq(Department.active, true), eq(Department._id, target.department)) : eq(Department.active, true))
      .orderBy(asc(Department.name)),
    db()
      .select({ _id: Designation._id, name: Designation.name, department: Designation.department })
      .from(Designation)
      .where(target.designation ? or(eq(Designation.active, true), eq(Designation._id, target.designation)) : eq(Designation.active, true))
      .orderBy(asc(Designation.name)),
  ]);
  const i = target.internship;
  // Pay is confidential: it is only sent to the page for people who may see and change it.
  const canPay = can(user, "staff.confidential") && !access.isSelf;
  const pay = canPay ? payOf(target.salary) : null;
  const status = settings.employmentStatuses.find((s) => s.key === target.status);
  // Notice periods and exits change through Lifecycle action, so the status is only editable while the person is working.
  const statusEditable = !access.isSelf && (target.exit?.stage ?? "none") === "none" && status?.category !== "exited" && status?.category !== "notice";

  return (
    <PageBody>
      <PageHeader back={{ href: `/staff/${id}`, label: target.name }} title={`Edit ${target.name}`} description={`${target.employeeId} · every detail of the record, pay included, is saved from this page.`} />
      <EditPersonForm
        today={todayKey()}
        self={access.isSelf}
        canEmail={can(user, "users.manage")}
        people={people.filter((p) => p.id !== id)}
        departments={departments.map((d) => ({ id: d._id, name: d.name }))}
        designations={designations.map((d) => ({ id: d._id, name: d.name, department: d.department ?? undefined }))}
        statuses={statusEditable ? settings.employmentStatuses.filter((s) => s.category === "active" || s.category === "leave" || s.category === "inactive").map((s) => ({ key: s.key, label: s.label })) : null}
        statusLabel={status?.label ?? target.status}
        pay={pay ? { kind: pay.kind ?? "", monthly: pay.monthly, allowances: pay.kind === "salary" ? (target.salary?.allowances ?? []).reduce((sum, l) => sum + l.amount, 0) : 0 } : null}
        person={{
          id,
          employeeId: target.employeeId,
          name: target.name,
          email: target.email,
          phone: target.phone ?? undefined,
          whatsapp: target.whatsapp ?? undefined,
          personalEmail: target.personalEmail ?? undefined,
          dob: target.dob ?? undefined,
          gender: target.gender ?? undefined,
          bloodGroup: target.bloodGroup ?? undefined,
          addrLine1: target.address?.line1,
          addrLine2: target.address?.line2,
          city: target.address?.city,
          state: target.address?.state,
          postalCode: target.address?.postalCode,
          country: target.address?.country,
          emergencyName: target.emergencyContact?.name,
          emergencyRelation: target.emergencyContact?.relation,
          emergencyPhone: target.emergencyContact?.phone,
          workType: target.workType,
          employmentType: target.employmentType,
          department: target.department ?? undefined,
          designation: target.designation ?? undefined,
          reportingManager: target.reportingManager ?? undefined,
          reportsToSelf: target.reportsToSelf,
          status: target.status,
          team: target.team ?? undefined,
          joiningDate: target.joiningDate ?? undefined,
          contractStart: target.contractStart ?? undefined,
          contractEnd: target.contractEnd ?? undefined,
          contractTerms: target.contractTerms ?? undefined,
          appraisalDate: target.appraisalDate ?? undefined,
          internship: i
            ? { startDate: i.startDate, endDate: i.endDate, college: i.college, course: i.course, assignedRole: i.assignedRole, mentor: i.mentor }
            : undefined,
        }}
      />
    </PageBody>
  );
}
