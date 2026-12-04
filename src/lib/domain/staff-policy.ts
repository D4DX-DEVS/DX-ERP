/**
 * Special treatment of a staff member (`User.policy`): own working days, Saturdays off, office hours and full / half-day
 * thresholds, plus own leave quotas. Pure helpers, shared by server and client: everything that classifies days takes
 * the person's settings from `settingsFor` and the person's calendar from `calendarFor` (see lib/domain/calendar.ts), so
 * the muster roll, register, payroll and leave counts agree.
 */
import type { AppSettings } from "@/lib/config-defaults";
import type { StaffPolicy } from "@/lib/models/user";

export type AttendancePolicy = AppSettings["attendance"];

/** The policy when it is switched on, otherwise null (company policy). */
export function activePolicy(policy: StaffPolicy | null | undefined): StaffPolicy | null {
  return policy?.enabled ? policy : null;
}

/** Settings → Attendance with the person's own week and hours applied. */
export function attendanceFor(attendance: AttendancePolicy, policy: StaffPolicy | null | undefined): AttendancePolicy {
  const p = activePolicy(policy);
  if (!p) return attendance;
  return {
    ...attendance,
    workingDays: [...p.workingDays],
    saturdaysOff: [...p.saturdaysOff],
    officeStart: p.officeStart,
    officeEnd: p.officeEnd,
    graceMinutes: p.graceMinutes,
    earlyLeaveGraceMinutes: p.graceMinutes,
    fullDayMinutes: p.fullDayMinutes,
    halfDayMinutes: p.halfDayMinutes,
  };
}

/** App settings as they apply to one person (the same object when they follow the company policy). */
export function settingsFor(settings: AppSettings, policy: StaffPolicy | null | undefined): AppSettings {
  return activePolicy(policy) ? { ...settings, attendance: attendanceFor(settings.attendance, policy) } : settings;
}

/** A person's annual quota for a leave type: their own when the policy sets one, otherwise the type's. */
export function quotaFor(policy: StaffPolicy | null | undefined, leaveTypeId: string, companyQuota: number): number {
  const own = activePolicy(policy)?.leaveQuotas?.[leaveTypeId];
  return typeof own === "number" && Number.isFinite(own) && own >= 0 ? own : companyQuota;
}

/** New policy form values: a copy of the company policy (what HR then adjusts). */
export function defaultPolicy(attendance: AttendancePolicy): StaffPolicy {
  return {
    enabled: true,
    workingDays: [...attendance.workingDays],
    saturdaysOff: [...attendance.saturdaysOff],
    officeStart: attendance.officeStart,
    officeEnd: attendance.officeEnd,
    graceMinutes: attendance.graceMinutes,
    fullDayMinutes: attendance.fullDayMinutes,
    halfDayMinutes: attendance.halfDayMinutes,
    leaveQuotas: {},
  };
}

const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const ORDINAL = ["", "1st", "2nd", "3rd", "4th", "5th"];

/** "Mon–Sat · 1st & 3rd Sat off" style summary of a working week. */
export function weekLabel(a: { workingDays: number[]; saturdaysOff: number[] }): string {
  const days = [1, 2, 3, 4, 5, 6, 0].filter((d) => a.workingDays.includes(d));
  const runs: string[] = [];
  let i = 0;
  while (i < days.length) {
    let j = i;
    while (j + 1 < days.length && (days[j + 1] === days[j] + 1 || (days[j] === 6 && days[j + 1] === 0))) j++;
    runs.push(j - i >= 2 ? `${DAY_SHORT[days[i]]}–${DAY_SHORT[days[j]]}` : days.slice(i, j + 1).map((d) => DAY_SHORT[d]).join(", "));
    i = j + 1;
  }
  const sat = a.workingDays.includes(6) && a.saturdaysOff.length ? ` · ${[...a.saturdaysOff].sort().map((n) => ORDINAL[n]).join(" & ")} Sat off` : "";
  return `${runs.join(", ") || "No working days"}${sat}`;
}

/** One line describing a policy: week, hours and day thresholds. */
export function policySummary(p: StaffPolicy): string {
  const h = (m: number) => (m % 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m / 60}h`);
  return `${weekLabel(p)} · ${p.officeStart}–${p.officeEnd} · full day ${h(p.fullDayMinutes)}, half day ${h(p.halfDayMinutes)}`;
}
