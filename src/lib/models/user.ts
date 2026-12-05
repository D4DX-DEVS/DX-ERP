import { sql } from "drizzle-orm";
import { index, sqliteTable, uniqueIndex } from "drizzle-orm/sqlite-core";
import { bool, date, json, pk, ref, text, timestamps, type Address, type Id } from "./_base";

export type PersonType = "employee" | "trainee" | "intern" | "admin";
export const GENDERS = ["male", "female"] as const;
export type Gender = (typeof GENDERS)[number];
export const PERSON_TYPES: PersonType[] = ["employee", "trainee", "intern"];

/**
 * Work type: what kind of engagement the person has. It decides the person type (intern → intern, trainee → trainee,
 * everything else → employee) and with it the employee-code series (INT / TRN / EMP).
 */
export const WORK_TYPES = ["permanent", "contract", "consultant", "trainee", "intern"] as const;
export type WorkType = (typeof WORK_TYPES)[number];

/** Time type, stored in `users.employmentType`: every work type is full-time or part-time. */
export const EMPLOYMENT_TYPES = ["full_time", "part_time"] as const;

/** How a person is paid: a salary, a stipend, or nothing (unpaid internships). */
export const PAY_KINDS = ["salary", "stipend", "unpaid"] as const;
export type PayKind = (typeof PAY_KINDS)[number];

export type LifecycleType =
  | "joined"
  | "promotion"
  | "designation_change"
  | "department_change"
  | "manager_change"
  | "role_change"
  | "salary_revision"
  | "stipend_revision"
  | "status_change"
  | "access_change"
  | "employment_type_change"
  | "contract_change"
  | "appraisal"
  | "policy_change"
  | "resignation"
  | "exit"
  | "certificate"
  | "note";

export interface LifecycleEvent {
  _id?: Id;
  type: LifecycleType;
  date: string;
  summary: string;
  from?: string;
  to?: string;
  note?: string;
  confidential?: boolean;
  by?: Id;
  byName?: string;
  at: Date;
}

export interface MoneyLine {
  name: string;
  amount: number;
}

export interface SalaryStructure {
  /** Salary (default when absent), stipend or unpaid — decides which payroll run pays the person. */
  kind?: PayKind;
  basic: number;
  allowances: MoneyLine[];
  deductions: MoneyLine[];
  effectiveFrom?: string;
}

export interface SalaryRevision extends SalaryStructure {
  _id?: Id;
  note?: string;
  by?: Id;
  byName?: string;
  at: Date;
}

export interface InternObjective {
  _id?: Id;
  text: string;
  status: "open" | "in_progress" | "achieved" | "dropped";
  note?: string;
  updatedAt?: Date;
}

export interface Internship {
  startDate?: string;
  endDate?: string;
  college?: string;
  course?: string;
  assignedRole?: string;
  mentor?: Id;
  objectives: InternObjective[];
  status: "registered" | "active" | "extended" | "completed" | "terminated";
  stipend: { eligible: boolean; amount: number; period: "monthly" | "one_time" };
  stipendHistory: { _id?: Id; amount: number; effectiveFrom?: string; note?: string; by?: Id; at: Date }[];
  certificateStatus: "none" | "requested" | "approved" | "issued";
  certificateNo?: string;
  certificateIssuedAt?: Date;
  certificateApprovedBy?: Id;
  completionNote?: string;
  completedAt?: Date;
}

export interface OnboardingStep {
  key: string;
  label: string;
  done: boolean;
  doneAt?: Date;
  doneBy?: Id;
}

export interface EmergencyContact {
  name?: string;
  relation?: string;
  phone?: string;
}

export interface BankDetails {
  accountName?: string;
  accountNumber?: string;
  ifsc?: string;
  bankName?: string;
  pan?: string;
  uan?: string;
}

export interface ExitInfo {
  resignationDate?: string;
  noticeDays?: number;
  lastWorkingDay?: string;
  reason?: string;
  stage: "none" | "notice" | "completed";
  clearanceNote?: string;
  /** The staff member's resignation request this exit came from (`resignations` row). */
  requestId?: Id;
}

/**
 * Special treatment: a person whose working week, hours or leave differ from the company policy. When `enabled`, these
 * values replace Settings → Attendance for the person everywhere days are classified (muster roll, register, payroll,
 * leave day counts, late / early marks), and `leaveQuotas` replace the leave types' annual quotas.
 */
export interface StaffPolicy {
  enabled: boolean;
  /** 0 = Sunday … 6 = Saturday. */
  workingDays: number[];
  /** Saturdays of the month that are off (1 = first … 5 = fifth) when Saturday is a working day. */
  saturdaysOff: number[];
  officeStart: string;
  officeEnd: string;
  graceMinutes: number;
  fullDayMinutes: number;
  halfDayMinutes: number;
  /** Leave type id → annual quota for this person (types not listed keep the company quota). */
  leaveQuotas: Record<string, number>;
  /** First day the own working week applies ("yyyy-MM-dd"); earlier days keep the company week, so past muster rolls don't change. */
  from?: string;
  note?: string;
}

/** Writes must store `email`/`personalEmail` lowercased and trimmed (see `normalizeEmail`). */
export const User = sqliteTable(
  "users",
  {
    _id: pk(),
    employeeId: text().notNull(),
    name: text().notNull(),
    email: text().notNull(),
    personalEmail: text(),
    phone: text(),
    whatsapp: text(),
    photo: text(),
    personType: text().$type<PersonType>().notNull().default("employee"),
    role: text().notNull(),
    isSuperAdmin: bool().notNull().default(false),
    department: ref(),
    designation: ref(),
    /** Permanent, contract, consultant, trainee or intern (`WORK_TYPES`); kept in step with `personType`. */
    workType: text().$type<WorkType>().notNull().default("permanent"),
    /** Time type: "full_time" | "part_time" (`EMPLOYMENT_TYPES`). */
    employmentType: text().notNull().default("full_time"),
    joiningDate: text(),
    /** Employment contract period ("yyyy-MM-dd"); no end date = open-ended. */
    contractStart: text(),
    contractEnd: text(),
    /** Agreement terms of the current contract (HR's notes: notice, bond, probation, special clauses). */
    contractTerms: text(),
    /** Last appraisal held and the next one due ("yyyy-MM-dd"). */
    lastAppraisalDate: text(),
    appraisalDate: text(),
    status: text().notNull().default("active"),
    accountActive: bool().notNull().default(false),
    reportingManager: ref(),
    /** Heads of a reporting line (team leads, managers): they are their own reporting manager, so none is needed. */
    reportsToSelf: bool().notNull().default(false),
    team: text(),
    dob: text(),
    /** "male" | "female" (the only values accepted). */
    gender: text().$type<Gender>(),
    bloodGroup: text(),
    address: json<Address>(),
    emergencyContact: json<EmergencyContact>(),
    salary: json<SalaryStructure>(),
    salaryHistory: json<SalaryRevision[]>().notNull().$defaultFn(() => []),
    bank: json<BankDetails>(),
    exit: json<ExitInfo>().notNull().$defaultFn(() => ({ stage: "none" })),
    /** Special treatment (own working days, hours, leave); null or `enabled: false` = company policy. */
    policy: json<StaffPolicy>(),
    internship: json<Internship>(),
    onboarding: json<OnboardingStep[]>().notNull().$defaultFn(() => []),
    /** HR opened restricted document categories for the person to upload themself. */
    documentUploadOpen: bool().notNull().default(false),
    history: json<LifecycleEvent[]>().notNull().$defaultFn(() => []),
    googleSub: text(),
    lastLoginAt: date(),
    createdBy: ref(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("users_employee_id").on(t.employeeId),
    uniqueIndex("users_email").on(t.email),
    // Exactly one super admin row can exist.
    uniqueIndex("users_single_super_admin").on(t.isSuperAdmin).where(sql`"isSuperAdmin" = 1`),
    index("users_person_type").on(t.personType),
    index("users_role").on(t.role),
    index("users_department").on(t.department),
    index("users_status").on(t.status),
    index("users_reporting_manager").on(t.reportingManager),
    index("users_contract_end").on(t.contractEnd),
    index("users_appraisal_date").on(t.appraisalDate),
  ],
);

export type IUser = typeof User.$inferSelect;
export type NewUser = typeof User.$inferInsert;

/** Fields never sent to users without `staff.confidential`. */
export const CONFIDENTIAL_USER_FIELDS = ["salary", "salaryHistory", "bank"] as const;

