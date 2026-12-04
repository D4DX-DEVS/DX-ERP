import "server-only";
import { and, eq, gte, lte } from "drizzle-orm";
import { db } from "@/lib/db";
import { Holiday, User, type StaffPolicy } from "@/lib/models";
import type { AppSettings } from "@/lib/config-defaults";
import { inList } from "@/lib/sql";
import { eachDay, isWorkingWeekday } from "@/lib/time";
import { activePolicy, attendanceFor } from "./staff-policy";

export interface WorkCalendar {
  /** Mandatory (non-optional) holidays in range, keyed by day. */
  holidays: Map<string, string>;
  workingDays: Set<number>;
  isHoliday(day: string): boolean;
  isWeekend(day: string): boolean;
  isWorkingDay(day: string): boolean;
  /** Working days in [from, to] (inclusive). */
  workingDaysBetween(from: string, to: string): string[];
}

type Week = { workingDays: number[]; saturdaysOff: number[] };

/** `before`: the week of days before `from` (a special policy that starts mid-way keeps the company week until then). */
function buildCalendar(holidays: Map<string, string>, week: Week, before?: { from: string; week: Week }): WorkCalendar {
  const weekOf = (day: string) => (before && day < before.from ? before.week : week);
  const cal: WorkCalendar = {
    holidays,
    workingDays: new Set(week.workingDays),
    isHoliday: (day) => holidays.has(day),
    isWeekend: (day) => !isWorkingWeekday(day, weekOf(day)),
    isWorkingDay: (day) => isWorkingWeekday(day, weekOf(day)) && !holidays.has(day),
    workingDaysBetween: (a, b) => eachDay(a, b).filter((d) => cal.isWorkingDay(d)),
  };
  return cal;
}

/** Loads holidays for a date range and returns working-day helpers (FRS §7.2 configurable calendar). */
export async function workCalendar(settings: AppSettings, from: string, to: string): Promise<WorkCalendar> {
  const rows = await db()
    .select({ date: Holiday.date, name: Holiday.name })
    .from(Holiday)
    .where(and(gte(Holiday.date, from), lte(Holiday.date, to), eq(Holiday.optional, false)));
  return buildCalendar(new Map(rows.map((h) => [h.date, h.name])), settings.attendance);
}

/**
 * The same calendar (company holidays) with a person's own working week when they have a special policy — from the
 * policy's start date; days before it keep the company week.
 */
export function calendarFor(cal: WorkCalendar, settings: AppSettings, policy: StaffPolicy | null | undefined): WorkCalendar {
  const p = activePolicy(policy);
  if (!p) return cal;
  return buildCalendar(cal.holidays, attendanceFor(settings.attendance, p), p.from ? { from: p.from, week: settings.attendance } : undefined);
}

/** Special policies (switched on) of some people, by user id. One query. */
export async function policiesFor(ids: string[]): Promise<Map<string, StaffPolicy>> {
  if (ids.length === 0) return new Map();
  const rows = await db().select({ id: User._id, policy: User.policy }).from(User).where(inList(User._id, ids));
  return new Map(rows.flatMap((r) => (activePolicy(r.policy) ? [[r.id, r.policy!] as const] : [])));
}

/** One person's special policy (switched on), or null. */
export async function policyOf(userId: string): Promise<StaffPolicy | null> {
  return (await policiesFor([userId])).get(userId) ?? null;
}
