import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { Counter } from "@/lib/models";
import { monthKey, todayKey } from "@/lib/time";

/** Atomically increments and returns the next value of a named sequence. */
export async function nextSeq(name: string): Promise<number> {
  const [row] = await db()
    .insert(Counter)
    .values({ _id: name, seq: 1 })
    .onConflictDoUpdate({ target: Counter._id, set: { seq: sql`${Counter.seq} + 1` } })
    .returning({ seq: Counter.seq });
  return row.seq;
}

/** e.g. nextNumber("movement", "MOV-", 6) → "MOV-000124" */
export async function nextNumber(name: string, prefix: string, pad = 4): Promise<string> {
  const seq = await nextSeq(name);
  return `${prefix}${String(seq).padStart(pad, "0")}`;
}

/** Employee-code series of each person type. */
export const STAFF_CODE_SERIES = { employee: "EMP", trainee: "TRN", intern: "INT" } as const;
export type StaffCodeType = keyof typeof STAFF_CODE_SERIES;

const STAFF_CODE = /^D4DX-([A-Z]{3})-(\d{4})-(\d+)$/;

/** Serials start at 050: the counters count from 1, so the code adds this offset (migration 0023 moved older codes up). */
const STAFF_SERIAL_OFFSET = 49;

/** "D4DX-EMP-2026-056": the person type's series, the joining year and the serial number (counter value + 49). */
export function staffCode(type: StaffCodeType, seq: number, joiningDate?: string | null): string {
  return `D4DX-${STAFF_CODE_SERIES[type]}-${(joiningDate || todayKey()).slice(0, 4)}-${String(seq + STAFF_SERIAL_OFFSET).padStart(3, "0")}`;
}

/** Next code of a person type's series (the counters are named after the person type). */
export async function nextStaffCode(type: StaffCodeType, joiningDate?: string | null): Promise<string> {
  return staffCode(type, await nextSeq(type), joiningDate);
}

/** The same code with the year of a (changed) joining date; codes in another format are returned unchanged. */
export function withCodeYear(code: string, joiningDate: string | null | undefined): string {
  const m = STAFF_CODE.exec(code);
  if (!m || !joiningDate) return code;
  return `D4DX-${m[1]}-${joiningDate.slice(0, 4)}-${m[3]}`;
}

/** The series of a staff code ("EMP" / "TRN" / "INT"), or null for codes in another format. */
export function codeSeries(code: string): string | null {
  return STAFF_CODE.exec(code)?.[1] ?? null;
}

/** Indian fiscal year label for a date, e.g. "2026-27" (April–March). */
export function fiscalYear(date = new Date()): string {
  const [y, m] = monthKey(date).split("-").map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** Standard human-readable ID prefixes used across modules. */
export const ID_PREFIX = {
  admin: "ADM-",
  movement: "MOV-",
  leave: "LV-",
  compOff: "CO-",
  project: "PRJ-",
  task: "TSK-",
  issue: "BUG-",
  client: "CLT-",
  lead: "LEAD-",
  contract: "CTR-",
  amc: "AMC-",
  invoiceDraft: "DRAFT-",
  payment: "PAY-",
  expense: "EXP-",
  asset: "AST-",
  payroll: "PR-",
} as const;
