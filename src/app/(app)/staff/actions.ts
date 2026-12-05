"use server";

import { and, eq, isNotNull, ne, type SQL } from "drizzle-orm";
import { z } from "zod";
import { actionPermission, ActionError, parse, runAction, type ActionResult } from "@/lib/actions";
import { audit, diff } from "@/lib/audit";
import { can, revokeUserSessions, type CurrentUser } from "@/lib/auth/session";
import { nextStaffCode, withCodeYear } from "@/lib/counters";
import { db } from "@/lib/db";
import {
  Department,
  Designation,
  LeaveRequest,
  Role,
  User,
  newId,
  type Address,
  type EmergencyContact,
  type Internship,
  type LifecycleEvent,
  type NewUser,
  type WorkType,
} from "@/lib/models";
import { notify, notifyMany, notifyPermission } from "@/lib/notify";
import { getSettings } from "@/lib/settings";
import { inList, jsonPush } from "@/lib/sql";
import { EXITED_STATUS_KEYS } from "@/lib/staff-status";
import { fmtDate, todayKey } from "@/lib/time";
import { zs } from "@/lib/validation";
import { inr } from "@/lib/format";
import { DEFAULT_ROLE_FOR, employmentLabel, payKindLabel, payOf, personTypeFor, TIME_TYPE_KEYS, WORK_TYPE_KEYS } from "./_lib/constants";
import { analyseImport, importSchema, type ImportPreviewRow } from "./_lib/import";
import {
  autoCompleteSteps,
  contractPeriod,
  createPeopleBulk,
  createPersonRecord,
  createPersonSchema,
  emailMatch,
  lifecycleEvent,
  optGender,
  optPayKind,
  orNull,
  roleOptionsFor,
  salaryFor,
  stipendMirror,
  superAdminEmail,
} from "./_lib/person";

const OWN_RECORD = "You can't change your own employment record or pay. Ask another HR administrator.";

/** /staff/new — creates the person, checklist, joined event, audit and notifications. */
export async function createPerson(input: Record<string, unknown>): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await actionPermission("staff.create");
    const data = parse(createPersonSchema, input);
    const personType = personTypeFor(data.workType);
    const internLike = personType !== "employee";
    // Pay is confidential: the submitted values are ignored without `staff.confidential`.
    let pay;
    if (can(user, "staff.confidential") && data.payKind) {
      const monthly = data.payKind === "unpaid" ? 0 : (data.payMonthly ?? 0);
      if (data.payKind !== "unpaid" && monthly <= 0) throw new ActionError("Enter the amount per month, or choose Unpaid.", { payMonthly: "Enter the amount per month" });
      pay = { kind: data.payKind, monthly, effectiveFrom: data.payEffectiveFrom ?? data.joiningDate };
    }

    const created = await createPersonRecord(user, {
      name: data.name,
      email: data.email,
      phone: data.phone,
      whatsapp: data.whatsapp,
      personalEmail: data.personalEmail,
      dob: data.dob,
      gender: data.gender,
      bloodGroup: data.bloodGroup,
      personType,
      workType: data.workType,
      role: data.role,
      department: data.department,
      designation: data.designation,
      employmentType: data.employmentType,
      joiningDate: data.joiningDate,
      contractStart: data.contractStart,
      contractEnd: data.contractEnd,
      contractTerms: data.contractTerms,
      appraisalDate: data.appraisalDate,
      documentUploadOpen: data.documentUploadOpen,
      reportingManager: data.reportingManager,
      reportsToSelf: data.reportsToSelf,
      team: data.team,
      internship: internLike
        ? {
            startDate: data.internStartDate ?? data.joiningDate,
            endDate: data.internEndDate,
            college: data.college,
            course: data.course,
            mentor: data.mentor,
            assignedRole: data.assignedRole,
          }
        : undefined,
      pay,
      accountActive: can(user, "users.manage") && data.loginAccess,
    });
    return { id: created.id };
  }, "Person added");
}

/** Columns the edit form reads and compares (never the history JSON columns). */
const editableColumns = {
  _id: User._id,
  employeeId: User.employeeId,
  name: User.name,
  email: User.email,
  phone: User.phone,
  whatsapp: User.whatsapp,
  personalEmail: User.personalEmail,
  personType: User.personType,
  workType: User.workType,
  role: User.role,
  dob: User.dob,
  gender: User.gender,
  bloodGroup: User.bloodGroup,
  address: User.address,
  emergencyContact: User.emergencyContact,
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
  internship: User.internship,
  salary: User.salary,
};

const optWorkType = z.preprocess((v) => (v === "" || v == null ? undefined : v), z.enum(WORK_TYPE_KEYS as [WorkType, ...WorkType[]], { error: "Choose a work type" }).optional());

const updateSchema = z.object({
  userId: zs.id("Person"),
  name: zs.text("Name", 120),
  email: zs.optEmail(),
  phone: zs.optText(30),
  whatsapp: zs.optText(30),
  personalEmail: zs.optEmail(),
  dob: zs.optDate(),
  gender: optGender,
  bloodGroup: zs.optText(5),
  addrLine1: zs.optText(150),
  addrLine2: zs.optText(150),
  city: zs.optText(80),
  state: zs.optText(80),
  postalCode: zs.optText(20),
  country: zs.optText(80),
  emergencyName: zs.optText(100),
  emergencyRelation: zs.optText(50),
  emergencyPhone: zs.optText(30),
  workType: optWorkType,
  employmentType: zs.optText(30),
  department: zs.optId(),
  designation: zs.optId(),
  reportingManager: zs.optId(),
  reportsToSelf: zs.bool(),
  status: zs.optText(40),
  team: zs.optText(80),
  joiningDate: zs.date("Joining date"),
  contractStart: zs.optDate(),
  contractEnd: zs.optDate(),
  contractTerms: zs.optText(5000),
  appraisalDate: zs.optDate(),
  internStartDate: zs.optDate(),
  internEndDate: zs.optDate(),
  college: zs.optText(150),
  course: zs.optText(150),
  assignedRole: zs.optText(100),
  mentor: zs.optId(),
  payKind: optPayKind,
  payMonthly: zs.optNum({ min: 0, max: 100_000_000 }),
  payEffectiveFrom: zs.optDate(),
  payNote: zs.optText(500),
});

/** /staff/[id]/edit — the one form for every detail of a person, pay included. */
export async function updatePerson(input: Record<string, unknown>): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => savePerson(await actionPermission("staff.edit"), input), "Details saved");
}

type Target = NonNullable<Awaited<ReturnType<typeof loadTarget>>>;

async function loadTarget(id: string) {
  const [target] = await db().select(editableColumns).from(User).where(eq(User._id, id)).limit(1);
  return target;
}

/** Validates a new mentor / reporting manager: an active staff member other than the person. */
async function activeStaffName(id: string, self: string, field: string, label: string): Promise<string> {
  if (id === self) throw new ActionError(`A person can't be their own ${label}.`, { [field]: "Invalid" });
  const [row] = await db().select({ name: User.name, personType: User.personType, status: User.status }).from(User).where(eq(User._id, id)).limit(1);
  if (!row || row.personType === "admin" || EXITED_STATUS_KEYS.includes(row.status)) throw new ActionError(`Choose an active staff member as ${label}.`, { [field]: "Not available" });
  return row.name;
}

async function savePerson(user: CurrentUser, input: Record<string, unknown>): Promise<{ id: string }> {
  const data = parse(updateSchema, input);
  const target = await loadTarget(data.userId);
  if (!target || target.personType === "admin") throw new ActionError("Person not found.");
  const settings = await getSettings();
  const today = todayKey();
  const self = target._id === user.id;
  const events: LifecycleEvent[] = [];
  const after: (() => Promise<unknown>)[] = [];
  const own = (field: string) => {
    if (self) throw new ActionError(OWN_RECORD, { [field]: "Not allowed" });
  };

  // --- identity, contact, personal -------------------------------------------------------------------------
  const address: Address = { line1: data.addrLine1, line2: data.addrLine2, city: data.city, state: data.state, postalCode: data.postalCode, country: data.country };
  const emergencyContact: EmergencyContact = { name: data.emergencyName, relation: data.emergencyRelation, phone: data.emergencyPhone };
  // `null` clears a column; nested objects are rebuilt from the form fields.
  const set: Partial<Omit<NewUser, "salaryHistory">> & { salaryHistory?: SQL } = {
    name: data.name,
    phone: data.phone ?? null,
    whatsapp: data.whatsapp ?? null,
    personalEmail: data.personalEmail ?? null,
    dob: data.dob ?? null,
    gender: data.gender ?? null,
    bloodGroup: data.bloodGroup ?? null,
    team: data.team ?? null,
    address: orNull(address),
    emergencyContact: orNull(emergencyContact),
  };

  // --- joining date ----------------------------------------------------------------------------------------
  if (data.joiningDate !== target.joiningDate) {
    own("joiningDate");
    set.joiningDate = data.joiningDate;
  }

  // --- work type / time type (the work type decides the person type and the employee-code series) -----------
  const workType: WorkType = data.workType ?? target.workType;
  const employmentType = data.employmentType ?? target.employmentType;
  if (!TIME_TYPE_KEYS.includes(employmentType)) throw new ActionError("Choose full-time or part-time.", { employmentType: "Invalid" });
  const personType = personTypeFor(workType);
  const typeChanged = personType !== target.personType;
  if (workType !== target.workType || employmentType !== target.employmentType) {
    own("workType");
    set.workType = workType;
    set.employmentType = employmentType;
    const from = employmentLabel(target.workType, target.employmentType);
    const to = employmentLabel(workType, employmentType);
    events.push(lifecycleEvent(user, { type: "employment_type_change", summary: `Employment type changed to ${to}`, from, to }));
  }
  let newRole: string | undefined;
  if (typeChanged) {
    set.personType = personType;
    // The person keeps a custom role; the default role of the old type follows the type (when the actor may assign it).
    const oldDefault = DEFAULT_ROLE_FOR[target.personType as keyof typeof DEFAULT_ROLE_FOR];
    const nextDefault = DEFAULT_ROLE_FOR[personType];
    if (target.role === oldDefault && nextDefault !== oldDefault && (await roleOptionsFor(user)).some((r) => r.key === nextDefault)) {
      newRole = nextDefault;
      set.role = nextDefault;
    }
  }

  // --- department / designation -------------------------------------------------------------------------
  const deptChanged = (data.department ?? null) !== target.department;
  const desigChanged = (data.designation ?? null) !== target.designation;
  if (deptChanged || desigChanged) {
    own(deptChanged ? "department" : "designation");
    const [depts, desigs] = await Promise.all([
      deptChanged ? db().select({ _id: Department._id, name: Department.name }).from(Department).where(inList(Department._id, [data.department, target.department].filter((x): x is string => Boolean(x)))) : [],
      desigChanged ? db().select({ _id: Designation._id, name: Designation.name }).from(Designation).where(inList(Designation._id, [data.designation, target.designation].filter((x): x is string => Boolean(x)))) : [],
    ]);
    const name = (rows: { _id: string; name: string }[], id: string | null | undefined) => (id ? rows.find((r) => r._id === id)?.name : undefined);
    if (deptChanged) {
      const next = name(depts, data.department);
      if (data.department && !next) throw new ActionError("Department not found.", { department: "Not found" });
      set.department = data.department ?? null;
      events.push(lifecycleEvent(user, { type: "department_change", summary: next ? `Transferred to ${next}` : "Department removed", from: name(depts, target.department), to: next }));
      if (next) after.push(() => notify([target._id], { type: "system", title: "Your department was updated", body: `You are now part of ${next}.`, link: "/profile" }, [user._id]));
    }
    if (desigChanged) {
      const next = name(desigs, data.designation);
      if (data.designation && !next) throw new ActionError("Designation not found.", { designation: "Not found" });
      set.designation = data.designation ?? null;
      events.push(lifecycleEvent(user, { type: "designation_change", summary: next ? `Designation changed to ${next}` : "Designation removed", from: name(desigs, target.designation), to: next }));
      if (next) after.push(() => notify([target._id], { type: "system", title: "Your designation was updated", body: `Your designation is now ${next}.`, link: "/profile" }, [user._id]));
    }
  }

  // --- reporting manager ---------------------------------------------------------------------------------
  const wantedManager = data.reportsToSelf ? null : (data.reportingManager ?? null);
  const managerChanged = wantedManager !== target.reportingManager || data.reportsToSelf !== target.reportsToSelf;
  if (managerChanged) {
    own("reportingManager");
    let nextName: string | undefined;
    if (wantedManager) {
      nextName = await activeStaffName(wantedManager, target._id, "reportingManager", "reporting manager");
      // Walk up the chain so the new manager does not (transitively) report to this person — one read of the links.
      const links = await db().select({ id: User._id, manager: User.reportingManager }).from(User).where(isNotNull(User.reportingManager));
      const managerOf = new Map(links.map((l) => [l.id, l.manager]));
      let cursor: string | null | undefined = wantedManager;
      for (let depth = 0; cursor && depth < 50; depth++) {
        if (cursor === target._id) throw new ActionError("That would create a reporting loop.", { reportingManager: "Creates a loop" });
        cursor = managerOf.get(cursor);
      }
    }
    const [prev] = target.reportingManager ? await db().select({ name: User.name }).from(User).where(eq(User._id, target.reportingManager)).limit(1) : [];
    set.reportingManager = wantedManager;
    set.reportsToSelf = data.reportsToSelf;
    const summary = data.reportsToSelf ? "Now reports to self" : nextName ? `Reporting manager changed to ${nextName}` : "Reporting manager removed";
    events.push(lifecycleEvent(user, { type: "manager_change", summary, from: prev?.name ?? (target.reportsToSelf ? "Self" : undefined), to: data.reportsToSelf ? "Self" : nextName }));
    after.push(async () => {
      // Leave requests still waiting for the manager move with the person: to the new manager, or to HR when there is none.
      const moved = await db()
        .update(LeaveRequest)
        .set(wantedManager ? { manager: wantedManager } : { manager: null, status: "pending_hr" })
        .where(and(eq(LeaveRequest.user, target._id), eq(LeaveRequest.status, "pending_manager")))
        .returning({ id: LeaveRequest._id });
      const type = personType === "employee" ? "system" : "internship";
      if (wantedManager) {
        await notify([wantedManager], { type, title: `${data.name} now reports to you`, body: moved.length ? `${moved.length} leave request${moved.length === 1 ? " is" : "s are"} waiting for your approval.` : undefined, link: moved.length ? "/leave/approvals" : `/staff/${target._id}` }, [user._id]);
      } else if (moved.length) {
        await notifyPermission("leave.approve", { type: "leave", title: `Leave awaiting HR approval · ${data.name}`, body: `${data.name} no longer has a reporting manager, so pending requests moved to HR.`, link: "/leave/approvals", actionable: true }, [target._id, user._id]);
      }
      if (target.reportingManager) await notify([target.reportingManager], { type, title: `${data.name} no longer reports to you`, link: `/staff/${target._id}` }, [user._id, wantedManager]);
      await notify([target._id], { type: "system", title: "Your reporting manager changed", body: summary, link: "/profile" }, [user._id]);
    });
  }

  // --- status (exits and notice periods keep their own lifecycle flows) --------------------------------------
  let revokeForInactive = false;
  if (data.status && data.status !== target.status) {
    own("status");
    const option = settings.employmentStatuses.find((s) => s.key === data.status);
    if (!option) throw new ActionError("Choose a valid status.", { status: "Invalid" });
    if (option.category === "exited" || option.category === "notice") throw new ActionError("Use Lifecycle action → Record resignation / Complete exit for notice periods and exits.", { status: "Use Lifecycle action" });
    if (target.exit?.stage && target.exit.stage !== "none") throw new ActionError(`${target.name} is serving notice or has left. Use Lifecycle action → Change status to withdraw the resignation or re-activate them.`, { status: "Use Lifecycle action" });
    const prevLabel = settings.employmentStatuses.find((s) => s.key === target.status)?.label ?? target.status;
    set.status = option.key;
    events.push(lifecycleEvent(user, { type: "status_change", summary: `Status changed to ${option.label}`, from: prevLabel, to: option.label }));
    revokeForInactive = option.category === "inactive";
  }

  // --- contract, appraisal ---------------------------------------------------------------------------------
  const contract = contractPeriod(data.contractStart, data.contractEnd, data.joiningDate);
  set.contractStart = contract.start ?? null;
  set.contractEnd = contract.end ?? null;
  // Agreement terms are HR's: the history records that they changed, never the text.
  set.contractTerms = data.contractTerms ?? null;
  const periodChanged = (contract.start ?? null) !== target.contractStart || (contract.end ?? null) !== target.contractEnd;
  const termsChanged = (data.contractTerms ?? null) !== (target.contractTerms ?? null);
  if (periodChanged || termsChanged) {
    const period = (start?: string | null, end?: string | null) => (start || end ? `${fmtDate(start)} – ${end ? fmtDate(end) : "open-ended"}` : "none");
    const summary = periodChanged
      ? `${contract.start || contract.end ? `Contract period set: ${period(contract.start, contract.end)}` : "Contract period removed"}${termsChanged ? " · agreement terms updated" : ""}`
      : data.contractTerms
        ? "Contract agreement terms updated"
        : "Contract agreement terms removed";
    events.push(lifecycleEvent(user, { type: "contract_change", summary, ...(periodChanged ? { from: period(target.contractStart, target.contractEnd), to: period(contract.start, contract.end) } : {}) }));
  }
  if (data.appraisalDate && data.appraisalDate < data.joiningDate) throw new ActionError("The appraisal can't be before the joining date.", { appraisalDate: "Before the joining date" });
  set.appraisalDate = data.appraisalDate ?? null;

  // --- work email --------------------------------------------------------------------------------------------
  let emailChanged = false;
  if (data.email && data.email !== target.email) {
    if (!can(user, "users.manage")) throw new ActionError("Only users who manage access can change the work email.", { email: "Not allowed" });
    if (self) throw new ActionError("You can't change your own work email. Ask another administrator.", { email: "Not allowed" });
    if (!user.isSuperAdmin) {
      // The next Google sign-in with the new email binds that Google account to this record and its role,
      // so a delegated admin may only re-point accounts whose role is within their own ceiling.
      const [role] = await db().select({ permissions: Role.permissions }).from(Role).where(eq(Role.key, target.role)).limit(1);
      const mine = new Set<string>(user.permissions);
      if (!role || role.permissions.some((p) => !mine.has(p))) {
        throw new ActionError(`${target.name}'s role has permissions you don't hold, so you can't change their work email. Ask the super admin.`, { email: "Not allowed" });
      }
    }
    const adminEmail = superAdminEmail();
    if (adminEmail && data.email === adminEmail) throw new ActionError("This email belongs to the super admin account.", { email: "Reserved for the super admin" });
    const [clash] = await db().select({ id: User._id }).from(User).where(and(ne(User._id, target._id), emailMatch(data.email))).limit(1);
    if (clash) throw new ActionError("A person with this email already exists.", { email: "Already in use" });
    set.email = data.email;
    set.googleSub = null;
    emailChanged = true;
    events.push(lifecycleEvent(user, { type: "access_change", summary: "Work email changed — Google sign-in re-links on next login", from: target.email, to: data.email }));
  }

  // --- internship (interns and trainees) -------------------------------------------------------------------
  let internship = target.internship;
  let mentorChanged = false;
  if (personType !== "employee") {
    const start = data.internStartDate ?? internship?.startDate;
    const end = data.internEndDate ?? internship?.endDate;
    if (start && end && end < start) throw new ActionError("End date must be after the start date.", { internEndDate: "Must be after start" });
    if ((data.mentor ?? "") !== (internship?.mentor ?? "")) {
      const [previous] = internship?.mentor ? await db().select({ name: User.name }).from(User).where(eq(User._id, internship.mentor)).limit(1) : [];
      if (data.mentor) {
        const mentorName = await activeStaffName(data.mentor, target._id, "mentor", "mentor");
        events.push(lifecycleEvent(user, { type: "manager_change", summary: `Mentor changed to ${mentorName}`, from: previous?.name, to: mentorName }));
      } else {
        events.push(lifecycleEvent(user, { type: "manager_change", summary: "Mentor removed", from: previous?.name }));
      }
      mentorChanged = true;
    }
    const base: Internship = internship ?? {
      objectives: [],
      status: (data.internStartDate ?? today) <= today ? "active" : "registered",
      stipend: { eligible: false, amount: 0, period: "monthly" },
      stipendHistory: [],
      certificateStatus: "none",
    };
    internship = { ...base, startDate: data.internStartDate ?? (internship ? undefined : data.joiningDate), endDate: data.internEndDate, college: data.college, course: data.course, assignedRole: data.assignedRole, mentor: data.mentor };
  } else if (typeChanged && internship && ["registered", "active", "extended"].includes(internship.status)) {
    // An intern or trainee taken on as an employee has completed the internship.
    internship = { ...internship, status: "completed", completedAt: new Date() };
  }

  // --- pay (confidential) ----------------------------------------------------------------------------------
  let salary = target.salary;
  if (Object.hasOwn(input, "payKind") && can(user, "staff.confidential")) {
    const kind = data.payKind;
    const monthly = kind === "unpaid" ? 0 : (data.payMonthly ?? 0);
    const current = payOf(target.salary);
    if (kind && (kind !== current.kind || Math.abs(monthly - current.monthly) > 0.004)) {
      own("payMonthly");
      if (kind !== "unpaid" && monthly <= 0) throw new ActionError("Enter the amount per month, or choose Unpaid.", { payMonthly: "Enter the amount per month" });
      const effectiveFrom = data.payEffectiveFrom ?? today;
      salary = salaryFor({ kind, monthly, effectiveFrom }, target.salary);
      set.salary = salary;
      set.salaryHistory = jsonPush(User.salaryHistory, { ...salary, _id: newId(), note: data.payNote, by: user._id, byName: user.name, at: new Date() });
      const amount = (n: number, k: string | null) => (k === "unpaid" ? "Unpaid" : `${inr(n)} / month`);
      events.push(
        lifecycleEvent(user, {
          type: kind === "stipend" ? "stipend_revision" : "salary_revision",
          date: effectiveFrom,
          summary: kind === "unpaid" ? "Pay set to unpaid" : `${payKindLabel(kind)} set to ${inr(monthly)} / month (${inr(monthly * 12)} a year)`,
          from: current.kind ? `${payKindLabel(current.kind)} · ${amount(current.monthly, current.kind)}` : undefined,
          to: `${payKindLabel(kind)} · ${amount(monthly, kind)}`,
          note: data.payNote,
          confidential: true,
        }),
      );
    }
  }
  if (internship) {
    const mirror = salary ? stipendMirror(salary) : internship.stipend;
    set.internship = { ...internship, stipend: mirror };
  }

  // --- employee code: a new series when the person type changes, the joining year otherwise --------------------
  let employeeId = target.employeeId;
  if (typeChanged) {
    employeeId = await nextStaffCode(personType, data.joiningDate);
    events.push(lifecycleEvent(user, { type: "note", summary: `Employee code changed to ${employeeId}`, from: target.employeeId, to: employeeId }));
  } else {
    employeeId = withCodeYear(target.employeeId, data.joiningDate);
  }
  if (employeeId !== target.employeeId) set.employeeId = employeeId;

  await db()
    .update(User)
    .set({ ...set, ...(events.length > 0 ? { history: jsonPush(User.history, ...events) } : {}) })
    .where(eq(User._id, target._id));

  if (emailChanged) await revokeUserSessions(target._id, "email changed");
  else if (revokeForInactive) await revokeUserSessions(target._id, "status set to inactive");
  if (mentorChanged || deptChanged || desigChanged || managerChanged) await autoCompleteSteps(target._id);
  if (mentorChanged && data.mentor) {
    await notify([data.mentor], { type: "internship", title: `You are now the mentor for ${data.name}`, link: `/interns/${data.userId}`, actionable: false }, [user._id]);
  }
  for (const run of after) await run();

  await audit(user, {
    action: "update",
    entity: "user",
    entityId: target._id,
    ref: employeeId,
    summary: `Updated details of ${data.name} (${employeeId})${set.salary ? " including pay" : ""}`,
    changes: diff(
      auditView(target),
      {
        ...auditView(target),
        name: data.name,
        email: data.email ?? target.email,
        phone: data.phone,
        whatsapp: data.whatsapp,
        personalEmail: data.personalEmail,
        dob: data.dob,
        gender: data.gender,
        bloodGroup: data.bloodGroup,
        team: data.team,
        employeeId,
        workType,
        employmentType,
        role: newRole ?? target.role,
        status: set.status ?? target.status,
        joiningDate: data.joiningDate,
        contractStart: contract.start,
        contractEnd: contract.end,
        contractTerms: data.contractTerms,
        appraisalDate: data.appraisalDate,
      },
      AUDIT_FIELDS,
      ["phone", "whatsapp", "personalEmail", "dob", "contractTerms"],
    ),
  });
  return { id: data.userId };
}

const AUDIT_FIELDS = ["name", "email", "phone", "whatsapp", "personalEmail", "dob", "gender", "bloodGroup", "team", "employeeId", "workType", "employmentType", "role", "status", "joiningDate", "contractStart", "contractEnd", "contractTerms", "appraisalDate"];

/** The audited fields of a person as they are now (amounts are never audited: the trail is readable without staff.confidential). */
function auditView(t: Target): Record<string, unknown> {
  return {
    name: t.name,
    email: t.email,
    phone: t.phone,
    whatsapp: t.whatsapp,
    personalEmail: t.personalEmail,
    dob: t.dob,
    gender: t.gender,
    bloodGroup: t.bloodGroup,
    team: t.team,
    employeeId: t.employeeId,
    workType: t.workType,
    employmentType: t.employmentType,
    role: t.role,
    status: t.status,
    joiningDate: t.joiningDate,
    contractStart: t.contractStart,
    contractEnd: t.contractEnd,
    contractTerms: t.contractTerms,
    appraisalDate: t.appraisalDate,
  };
}


/* ------------------------------------------------------------------ */
/* CSV import                                                          */
/* ------------------------------------------------------------------ */

export async function previewImport(input: Record<string, unknown>): Promise<ActionResult<{ rows: ImportPreviewRow[] }>> {
  return runAction(async () => {
    const user = await actionPermission("staff.create");
    const data = parse(importSchema, input);
    const { preview } = await analyseImport(user, data.rows);
    return { rows: preview };
  });
}

export async function importPeople(
  input: Record<string, unknown>,
): Promise<ActionResult<{ created: number; skipped: number; failed: { line: number; error: string }[] }>> {
  return runAction(async () => {
    const user = await actionPermission("staff.create");
    const data = parse(importSchema, input);
    const { preview, people } = await analyseImport(user, data.rows);
    const enableLogin = Boolean(data.enableLogin) && can(user, "users.manage");

    const failed: { line: number; error: string }[] = [];
    const perManager = new Map<string, number>();
    let created = 0;
    // One bulk write (see `createPeopleBulk`): the rows go in atomically, so a failure fails every row.
    const valid = people.flatMap((person, i) => (person ? [{ person: { ...person, accountActive: enableLogin }, line: preview[i].line }] : []));
    try {
      await createPeopleBulk(user, valid.map((v) => v.person));
      created = valid.length;
      for (const { person } of valid) {
        if (person.reportingManager) perManager.set(person.reportingManager, (perManager.get(person.reportingManager) ?? 0) + 1);
      }
    } catch (error) {
      console.error("[import] bulk create failed", error);
      for (const { line } of valid) failed.push({ line, error: error instanceof ActionError ? error.message : "Could not be saved" });
    }

    await notifyMany(
      [...perManager].map(([managerId, count]) => ({
        recipients: [managerId],
        input: { type: "system", title: `${count} ${count === 1 ? "person was" : "people were"} added to your team`, link: "/staff" },
        exclude: [user._id],
      })),
    );

    const skipped = preview.filter((r) => !r.valid).length;
    await audit(user, { action: "import", entity: "user", summary: `Imported ${created} ${created === 1 ? "person" : "people"} from CSV (${skipped} skipped, ${failed.length} failed)` });
    return { created, skipped, failed };
  }, "Import finished");
}
