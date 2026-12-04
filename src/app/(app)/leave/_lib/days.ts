import "server-only";
import { calendarFor, policyOf, workCalendar } from "@/lib/domain/calendar";
import type { AppSettings } from "@/lib/config-defaults";
import { leaveDaysIn } from "../../attendance/_lib/leave-days";

/** Days of [start, end] that count as leave days for a person (their working days, or every day when weekends count). */
export async function leaveDayList(settings: AppSettings, start: string, end: string, userId: string): Promise<string[]> {
  const [cal, policy] = await Promise.all([workCalendar(settings, start, end), policyOf(userId)]);
  return leaveDaysIn(settings, calendarFor(cal, settings, policy), start, end);
}
