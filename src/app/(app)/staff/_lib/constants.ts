/**
 * Client-safe constants and small pure helpers shared by the People module
 * (staff, interns, learning, profile). No server-only imports here.
 */
import type { Tone } from "@/lib/config-defaults";
import { addDays, diffDays, todayKey } from "@/lib/time";

export type NewPersonType = "employee" | "trainee" | "intern";

export const NEW_PERSON_TYPES: { value: NewPersonType; label: string; hint: string }[] = [
  { value: "employee", label: "Employee", hint: "Salary, probation" },
  { value: "trainee", label: "Trainee", hint: "Stipend, mentor, end date" },
  { value: "intern", label: "Intern", hint: "Objectives, certificate" },
];

/** Same keys as EMPLOYMENT_TYPES in the User model (kept here so client code never imports Mongoose). */
export const EMPLOYMENT_TYPE_OPTIONS: { value: string; label: string }[] = [
  { value: "full_time", label: "Full-time" },
  { value: "part_time", label: "Part-time" },
  { value: "contract", label: "Contract" },
  { value: "consultant", label: "Consultant" },
  { value: "trainee", label: "Trainee" },
  { value: "internship", label: "Internship" },
];

export const EMPLOYMENT_TYPE_KEYS = EMPLOYMENT_TYPE_OPTIONS.map((o) => o.value);

export function employmentTypeLabel(value: string | null | undefined): string {
  return EMPLOYMENT_TYPE_OPTIONS.find((o) => o.value === value)?.label ?? (value ? value.replace(/_/g, " ") : "—");
}

export const DEFAULT_EMPLOYMENT_TYPE: Record<NewPersonType, string> = {
  employee: "full_time",
  trainee: "trainee",
  intern: "internship",
};

/** Role key preselected for each person type. */
export const DEFAULT_ROLE_FOR: Record<NewPersonType, string> = {
  employee: "employee",
  trainee: "trainee",
  intern: "intern",
};

/** Gender is recorded as male or female only (same keys as GENDERS in the User model). */
export const GENDER_OPTIONS: { value: "male" | "female"; label: string }[] = [
  { value: "male", label: "Male" },
  { value: "female", label: "Female" },
];

export const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];

export function genderLabel(value: string | null | undefined): string {
  return GENDER_OPTIONS.find((o) => o.value === value)?.label ?? "—";
}

export const STIPEND_PERIODS: { value: "monthly" | "one_time"; label: string }[] = [
  { value: "monthly", label: "Per month" },
  { value: "one_time", label: "One-time" },
];

/** Onboarding checklist (FRS §24.1). `first_login` is marked automatically by the Google callback. */
export const ONBOARDING_STEPS: { key: string; label: string; hint: string }[] = [
  { key: "record_created", label: "Record created", hint: "Basic details captured" },
  { key: "dept_role", label: "Department & role assigned", hint: "Department and designation set" },
  { key: "documents", label: "Documents collected", hint: "All required documents on file" },
  { key: "manager", label: "Reporting manager assigned", hint: "Manager or mentor linked, or reports to self" },
  { key: "access", label: "Login access activated", hint: "Can sign in with Google" },
  { key: "first_login", label: "First sign-in", hint: "Marked automatically" },
];

export const AUTO_ONBOARDING_KEY = "first_login";

export const RELATIONS = ["Parent", "Spouse", "Sibling", "Guardian", "Friend", "Other"];

/** "2 y 8 m", "5 m", "" when the date is missing / in the future. */
export function tenureLabel(from: string | null | undefined, to: string = todayKey()): string {
  if (!from) return "";
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  let months = (ty - fy) * 12 + (tm - fm);
  if (td < fd) months -= 1;
  if (months < 0) return "";
  const years = Math.floor(months / 12);
  const rest = months % 12;
  if (years === 0) return rest === 0 ? "< 1 m" : `${rest} m`;
  return `${years} y ${rest} m`;
}

/** Internship progress: share of the period elapsed (clamped to 0–100). */
export function internshipProgress(start?: string, end?: string, today: string = todayKey()) {
  if (!start || !end || end < start) return { pct: 0, elapsed: 0, total: 0, daysLeft: null as number | null, started: false, finished: false };
  const total = Math.max(1, diffDays(start, end));
  const elapsed = diffDays(start, today);
  const pct = Math.max(0, Math.min(100, Math.round((elapsed / total) * 100)));
  return { pct, elapsed: Math.max(0, elapsed), total, daysLeft: diffDays(today, end), started: elapsed >= 0, finished: today > end };
}

/** First name for certificate / greeting text. */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}

export interface SalaryLike {
  basic: number;
  allowances: { name: string; amount: number }[];
  deductions: { name: string; amount: number }[];
}

/** Gross = basic + allowances; net = gross − deductions. */
export function salaryTotals(s: SalaryLike): { gross: number; deductions: number; net: number } {
  const gross = s.basic + s.allowances.reduce((sum, l) => sum + l.amount, 0);
  const deductions = s.deductions.reduce((sum, l) => sum + l.amount, 0);
  return { gross, deductions, net: gross - deductions };
}

/* ------------------------------------------------------------------ */
/* Contract period                                                     */
/* ------------------------------------------------------------------ */

/** Quick-pick contract lengths (months) offered in the forms. */
export const CONTRACT_DURATIONS = [3, 6, 11, 12, 24, 36];
export const CONTRACT_WARNING_DAYS = 30;

/** Last day of a contract of `months` months starting on `start` (2026-01-15 + 12 → 2027-01-14). */
export function contractEndFor(start: string, months: number): string {
  const [y, m, d] = start.split("-").map(Number);
  const total = m - 1 + months;
  const ey = y + Math.floor(total / 12);
  const em = (total % 12) + 1;
  const lastDay = new Date(Date.UTC(ey, em, 0)).getUTCDate();
  const month = `${ey}-${String(em).padStart(2, "0")}`;
  // 31 Jan + 1 month ends on the last day of February; otherwise the day before the anniversary.
  return d > lastDay ? `${month}-${String(lastDay).padStart(2, "0")}` : addDays(`${month}-${String(d).padStart(2, "0")}`, -1);
}

/** "12 months", "2 years", "1 y 6 m", "45 days" — the length of [start, end] (both days included). */
export function contractLengthLabel(start: string | null | undefined, end: string | null | undefined): string {
  if (!start || !end || end < start) return "";
  const after = addDays(end, 1);
  const [sy, sm, sd] = start.split("-").map(Number);
  const [ay, am, ad] = after.split("-").map(Number);
  let months = (ay - sy) * 12 + (am - sm);
  if (ad < sd) months -= 1;
  if (months < 1) {
    const days = diffDays(start, after);
    return `${days} ${days === 1 ? "day" : "days"}`;
  }
  const years = Math.floor(months / 12);
  const rest = months % 12;
  if (years === 0) return `${rest} ${rest === 1 ? "month" : "months"}`;
  if (rest === 0) return `${years} ${years === 1 ? "year" : "years"}`;
  return `${years} y ${rest} m`;
}

export interface ContractStatus {
  state: "upcoming" | "active" | "open" | "ending" | "ended";
  /** Short chip text: "Contract ends in 12 days", "Contract ended". */
  label: string;
  tone: Tone;
  /** Days until the last contract day (negative once ended); null for open-ended contracts. */
  daysLeft: number | null;
}

/** Where a person stands in their contract period; null when no contract period is recorded. */
export function contractStatus(start: string | null | undefined, end: string | null | undefined, today: string = todayKey()): ContractStatus | null {
  if (!start && !end) return null;
  if (start && start > today) {
    const days = diffDays(today, start);
    return { state: "upcoming", label: `Contract starts in ${days} ${days === 1 ? "day" : "days"}`, tone: "blue", daysLeft: end ? diffDays(today, end) : null };
  }
  if (!end) return { state: "open", label: "Contract · open-ended", tone: "gray", daysLeft: null };
  const days = diffDays(today, end);
  if (days < 0) return { state: "ended", label: `Contract ended ${Math.abs(days)} ${Math.abs(days) === 1 ? "day" : "days"} ago`, tone: "red", daysLeft: days };
  if (days <= CONTRACT_WARNING_DAYS) return { state: "ending", label: days === 0 ? "Contract ends today" : `Contract ends in ${days} ${days === 1 ? "day" : "days"}`, tone: "amber", daysLeft: days };
  const months = Math.floor(days / 30.44);
  return { state: "active", label: `Contract · ${months} ${months === 1 ? "month" : "months"} left`, tone: "green", daysLeft: days };
}

/** WhatsApp chat link for a phone number (digits only; a 10-digit Indian number gets the 91 prefix). */
export function whatsappLink(number: string | null | undefined): string | null {
  const digits = (number ?? "").replace(/\D/g, "");
  if (digits.length < 8) return null;
  return `https://wa.me/${digits.length === 10 ? `91${digits}` : digits}`;
}

/** The same day `years` later (29 Feb falls on 1 Mar in other years). */
export function addYears(day: string, years: number): string {
  return addDays(contractEndFor(day, 12 * years), 1);
}
