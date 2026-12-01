import type { AppSettings, AttendanceCode, AttendanceCodeKind } from "@/lib/config-defaults";
import type { AttendanceStatus } from "@/lib/models/attendance";

/**
 * Muster-roll codes (P, WO, CL, LOP …, Settings → Attendance codes). Every day of a person resolves to one code: the
 * admin's mark when there is one, otherwise a code filled in from check-ins, approved leave, holidays and weekly offs
 * (`settings.attendanceCodes.auto`). The monthly summary and payroll both count days through `KIND_VALUES`, so they agree.
 * Pure functions, shared by server and client.
 */

export type CodeConfig = AppSettings["attendanceCodes"];

export const KIND_INFO: Record<AttendanceCodeKind, { label: string; hint: string; half: boolean }> = {
  present: { label: "Present", hint: "Worked; paid", half: false },
  leave: { label: "Paid leave", hint: "Paid, counted as leave", half: false },
  half_leave: { label: "Half-day paid leave", hint: "Half leave, half present; paid", half: true },
  unpaid: { label: "Loss of pay", hint: "Unpaid day", half: false },
  half_unpaid: { label: "Half-day loss of pay", hint: "Half unpaid, half present", half: true },
  off: { label: "Paid day off", hint: "Not a working day; paid", half: false },
};

/** What one day of each kind adds to the present / leave / loss-of-pay totals. */
export const KIND_VALUES: Record<AttendanceCodeKind, { present: number; leave: number; lop: number }> = {
  present: { present: 1, leave: 0, lop: 0 },
  leave: { present: 0, leave: 1, lop: 0 },
  half_leave: { present: 0.5, leave: 0.5, lop: 0 },
  unpaid: { present: 0, leave: 0, lop: 1 },
  half_unpaid: { present: 0.5, leave: 0, lop: 0.5 },
  off: { present: 0, leave: 0, lop: 0 },
};

const LEAVE_KINDS: AttendanceCodeKind[] = ["leave", "half_leave", "unpaid", "half_unpaid"];

/** Which code kinds each auto-fill slot accepts (keeps payroll meaning sane: an absence must be loss of pay, …). */
export const AUTO_SLOTS: { key: keyof CodeConfig["auto"]; label: string; hint: string; kinds: AttendanceCodeKind[] }[] = [
  { key: "present", label: "Checked in", hint: "A working day with a check-in.", kinds: ["present"] },
  { key: "halfDay", label: "Half day", hint: "Worked under full-day hours, or a half-day leave without a check-in.", kinds: ["half_unpaid", "half_leave", "present"] },
  { key: "absent", label: "Absent", hint: "A past working day with no check-in and no leave.", kinds: ["unpaid"] },
  { key: "weeklyOff", label: "Weekly off", hint: "Days off in Working days & attendance.", kinds: ["off"] },
  { key: "holiday", label: "Holiday", hint: "Company holidays (not optional ones).", kinds: ["off"] },
  { key: "leave", label: "Paid leave", hint: "Full-day paid leave whose leave type has no linked code.", kinds: ["leave"] },
  { key: "halfLeave", label: "Half-day paid leave", hint: "Half-day paid leave whose leave type has no linked code.", kinds: ["half_leave"] },
];

export interface CodeDayLeave {
  half: boolean;
  paid: boolean;
  /** Leave type code (CL, SL …). */
  typeCode?: string | null;
}

export interface CodeDay {
  date: string;
  today: string;
  /** Working weekday by the company calendar (not a weekly off), holidays aside. */
  workingWeekday: boolean;
  holiday: boolean;
  /** Stored attendance status, when the day has a record. */
  status?: AttendanceStatus | null;
  checkedIn?: boolean;
  /** Approved leave covering the day. */
  leave?: CodeDayLeave | null;
  /** Attendance go-live day ("" = always); earlier days without a record are not absences. */
  trackingStartDate?: string;
}

function linkedCode(cfg: CodeConfig, leave: CodeDayLeave): AttendanceCode | undefined {
  if (!leave.typeCode) return undefined;
  const code = leave.typeCode.toUpperCase();
  return cfg.codes.find((c) => c.active && c.leaveType?.toUpperCase() === code && LEAVE_KINDS.includes(c.kind) && KIND_INFO[c.kind].half === leave.half);
}

/** Code key a day gets when nobody marked it (null: nothing to show yet, e.g. today before a check-in, or before go-live). */
export function autoCodeKey(cfg: CodeConfig, d: CodeDay): string | null {
  const a = cfg.auto;
  const working = d.workingWeekday && !d.holiday;
  const tracked = !d.trackingStartDate || d.date >= d.trackingStartDate;
  const attended = Boolean(d.checkedIn) || d.status === "present" || d.status === "half_day";

  if (d.leave) {
    const linked = linkedCode(cfg, d.leave);
    if (!d.leave.half) return linked?.key ?? (d.leave.paid ? a.leave : a.absent);
    // Half-day leave: the other half is worked, unless the person never came (or left under half-day hours).
    const noShow = d.status === "absent" || (!attended && d.date < d.today && tracked);
    if (noShow) return d.leave.paid ? a.halfDay : a.absent;
    return linked?.key ?? (d.leave.paid ? a.halfLeave : a.halfDay);
  }
  if (attended) {
    if (!working) return a.present;
    if (d.status === "half_day") return a.halfDay;
    if (d.status === "absent") return a.absent;
    return a.present;
  }
  if (d.status === "on_leave") return a.leave;
  if (d.holiday) return a.holiday;
  if (!d.workingWeekday) return a.weeklyOff;
  if (d.status === "absent") return a.absent;
  if (d.date >= d.today) return null;
  return tracked ? a.absent : null;
}

export interface ResolvedCode {
  key: string;
  /** Set by the admin (otherwise filled in automatically). */
  marked: boolean;
}

/** The admin's mark (when it is still a configured code), otherwise the automatic code. */
export function resolveCode(cfg: CodeConfig, d: CodeDay, mark?: string | null): ResolvedCode | null {
  if (mark && cfg.codes.some((c) => c.key === mark)) return { key: mark, marked: true };
  const key = autoCodeKey(cfg, d);
  return key && cfg.codes.some((c) => c.key === key) ? { key, marked: false } : null;
}

export interface DayValue {
  present: number;
  leave: number;
  lop: number;
}

/** Half-day codes (HL, HLOP, HML) describe a whole day; only the other codes can fill one half. */
export function fitsHalf(kind: AttendanceCodeKind): boolean {
  return !KIND_INFO[kind].half;
}

/** What a day adds to the present / leave / loss-of-pay totals: its code's value, or the average of its two halves. */
export function dayValue(cfg: CodeConfig, day: { code: string | null; code2?: string | null }): DayValue | null {
  const kindOf = (key: string | null | undefined) => (key ? cfg.codes.find((c) => c.key === key)?.kind : undefined);
  const first = kindOf(day.code);
  if (!first) return null;
  const second = kindOf(day.code2);
  if (!second) return KIND_VALUES[first];
  const a = KIND_VALUES[first];
  const b = KIND_VALUES[second];
  return { present: (a.present + b.present) / 2, leave: (a.leave + b.leave) / 2, lop: (a.lop + b.lop) / 2 };
}

export interface CodeTally {
  /** Days per code key (a code on one half of a day counts 0.5). */
  counts: Record<string, number>;
  present: number;
  leave: number;
  lop: number;
}

/**
 * Days per code plus present / leave / loss-of-pay totals (half-day codes add 0.5 to each half's total). Like payroll, a
 * day that is not a working day only adds to the totals when the admin marked it (a weekly off is never an absence).
 */
export function tallyCodes(cfg: CodeConfig, days: ({ code: string | null; code2?: string | null; marked: boolean; working: boolean } | null)[]): CodeTally {
  const t: CodeTally = { counts: {}, present: 0, leave: 0, lop: 0 };
  for (const d of days) {
    const v = d ? dayValue(cfg, d) : null;
    if (!d?.code || !v) continue;
    if (d.code2) {
      t.counts[d.code] = (t.counts[d.code] ?? 0) + 0.5;
      t.counts[d.code2] = (t.counts[d.code2] ?? 0) + 0.5;
    } else {
      t.counts[d.code] = (t.counts[d.code] ?? 0) + 1;
    }
    if (!d.working && !d.marked) continue;
    t.present += v.present;
    t.leave += v.leave;
    t.lop += v.lop;
  }
  return t;
}

export interface LeaveSpanForCode {
  start: string;
  end: string;
  halfDay: boolean;
  paid: boolean;
  typeCode?: string | null;
}

export interface DayCodeInput {
  date: string;
  today: string;
  cal: { isWeekend(day: string): boolean; isHoliday(day: string): boolean; isWorkingDay(day: string): boolean };
  /** settings.leave.countWeekendsInLeave: leave also covers weekly offs and holidays. */
  countWeekendsInLeave: boolean;
  trackingStartDate?: string;
  att?: { status: AttendanceStatus; checkIn?: Date | null } | null;
  /** The person's approved leave overlapping the day. */
  leaves: LeaveSpanForCode[];
  /** The admin's mark: one code for the day, or `code` (first half) + `code2` (second half). */
  mark?: { code: string; code2?: string | null } | null;
}

export interface DayCode {
  /** The whole day's code, or the first half's when `code2` is set. */
  code: string | null;
  /** Second half's code when the halves differ. */
  code2: string | null;
  marked: boolean;
  /** Working day by the company calendar (not a weekly off or holiday). */
  working: boolean;
}

/** One person's day → its code(s). The single place that turns calendar, attendance, leave and marks into codes. */
export function dayCode(cfg: CodeConfig, d: DayCodeInput): DayCode {
  const working = d.cal.isWorkingDay(d.date);
  const leave = d.countWeekendsInLeave || working ? leaveOnDay(d.leaves, d.date) : null;
  const r = resolveCode(
    cfg,
    { date: d.date, today: d.today, workingWeekday: !d.cal.isWeekend(d.date), holiday: d.cal.isHoliday(d.date), status: d.att?.status, checkedIn: Boolean(d.att?.checkIn), leave, trackingStartDate: d.trackingStartDate },
    d.mark?.code,
  );
  const second = d.mark?.code2;
  const code2 = r?.marked && second && second !== r.key && cfg.codes.some((c) => c.key === second) ? second : null;
  return { code: r?.key ?? null, code2, marked: r?.marked ?? false, working };
}

/**
 * Approved leave per day from leave spans: a full-day span wins; two half-day spans on one day (first + second half)
 * make a full day, paid only when both are.
 */
export function leaveOnDay(spans: LeaveSpanForCode[], day: string): CodeDayLeave | null {
  const covering = spans.filter((s) => s.start <= day && day <= s.end);
  if (covering.length === 0) return null;
  const full = covering.find((s) => !s.halfDay);
  if (full) return { half: false, paid: full.paid, typeCode: full.typeCode };
  if (covering.length >= 2) return { half: false, paid: covering.every((s) => s.paid), typeCode: covering[0].typeCode };
  return { half: true, paid: covering[0].paid, typeCode: covering[0].typeCode };
}

/** Readable text colour (dark or white) on a code's background. */
export function textOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return "#ffffff";
  const n = parseInt(m[1], 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? "#111827" : "#ffffff";
}

/** Plain view of a code for client components. */
export interface CodeView {
  key: string;
  code: string;
  label: string;
  color: string;
  kind: AttendanceCodeKind;
  active: boolean;
}

export function codeViews(cfg: CodeConfig): CodeView[] {
  return cfg.codes.map((c) => ({ key: c.key, code: c.code, label: c.label, color: c.color, kind: c.kind, active: c.active }));
}
