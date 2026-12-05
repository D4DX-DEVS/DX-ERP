import "server-only";
import { and, eq, gte, lte, ne } from "drizzle-orm";
import type { AppSettings } from "@/lib/config-defaults";
import { db } from "@/lib/db";
import { calendarFor, workCalendar } from "@/lib/domain/calendar";
import { settingsFor } from "@/lib/domain/staff-policy";
import { dayCode, tallyCodes, type CodeTally } from "@/lib/domain/attendance-codes";
import { Attendance, LeaveRequest, Movement, User, type IAttendance } from "@/lib/models";
import { inList } from "@/lib/sql";
import { eachDay, monthRange } from "@/lib/time";
import { classifyDay, provisionalWork, summarizeDays, type DayClass, type DaySummary } from "./day";
import { inNotice, LAST_WORKING_DAY, NOTICE_START } from "./access";
import { leaveSpansByUser, leaveTypeInfo, marksIn } from "./codes";
import { buildLeaveDayMap } from "./leave-days";

export interface LogMovement {
  id: string;
  no: string;
  minutes: number;
  official: boolean;
  open: boolean;
}

export type LogAttendance = Pick<
  IAttendance,
  "date" | "checkIn" | "checkOut" | "breaks" | "breakMinutes" | "workMinutes" | "status" | "late" | "lateMinutes" | "earlyDeparture" | "earlyMinutes"
>;

export interface LogDay {
  date: string;
  att?: LogAttendance;
  cls: DayClass;
  holidayName?: string;
  leaveLabel?: string;
  moves: LogMovement[];
  worked: number | null;
  /** Today while the clock runs (checked in, not on a break or a movement that stops it): `worked` was measured at this epoch ms and keeps counting. */
  runningAt: number | null;
  /** Muster-roll code (admin's mark, else automatic); `code: null` before joining or when there is nothing to show yet. */
  code: { code: string | null; code2: string | null; marked: boolean; note?: string; byName?: string };
  /** In the person's notice period (resignation date up to the day before the last working day); display only. */
  notice: boolean;
}

export interface MonthLog {
  from: string;
  to: string;
  days: LogDay[];
  /** Days up to today (or the whole month when it is over). */
  elapsed: LogDay[];
  stats: DaySummary;
  /** Codes of the elapsed days (what payroll counts). */
  codes: CodeTally;
}

/**
 * One person's attendance month: every day classified (present / late / leave / holiday / absent …) with worked
 * minutes, movements and its muster-roll code. Seven queries, whatever the month length. Shared by My attendance and the staff profile.
 */
export async function loadMonthLog(userId: string, month: string, company: AppSettings, today: string, now: Date): Promise<MonthLog> {
  const { from, to } = monthRange(month);
  const last = to < today ? to : today;
  const [records, movements, leaves, cal, marks, types, [person]] = await Promise.all([
    db()
      .select({
        date: Attendance.date,
        checkIn: Attendance.checkIn,
        checkOut: Attendance.checkOut,
        breaks: Attendance.breaks,
        breakMinutes: Attendance.breakMinutes,
        workMinutes: Attendance.workMinutes,
        status: Attendance.status,
        late: Attendance.late,
        lateMinutes: Attendance.lateMinutes,
        earlyDeparture: Attendance.earlyDeparture,
        earlyMinutes: Attendance.earlyMinutes,
      })
      .from(Attendance)
      .where(and(eq(Attendance.user, userId), gte(Attendance.date, from), lte(Attendance.date, to))),
    db()
      .select({
        _id: Movement._id,
        movementNo: Movement.movementNo,
        date: Movement.date,
        status: Movement.status,
        durationMinutes: Movement.durationMinutes,
        official: Movement.official,
        outTime: Movement.outTime,
      })
      .from(Movement)
      .where(and(eq(Movement.user, userId), gte(Movement.date, from), lte(Movement.date, to), inList(Movement.status, ["out", "returned"]), ne(Movement.approvalStatus, "rejected"))),
    db()
      .select({
        _id: LeaveRequest._id,
        user: LeaveRequest.user,
        startDate: LeaveRequest.startDate,
        endDate: LeaveRequest.endDate,
        halfDay: LeaveRequest.halfDay,
        leaveTypeName: LeaveRequest.leaveTypeName,
        leaveType: LeaveRequest.leaveType,
      })
      .from(LeaveRequest)
      .where(and(eq(LeaveRequest.user, userId), eq(LeaveRequest.status, "approved"), lte(LeaveRequest.startDate, to), gte(LeaveRequest.endDate, from))),
    workCalendar(company, from, to),
    marksIn([userId], from, to),
    leaveTypeInfo(),
    db().select({ joiningDate: User.joiningDate, policy: User.policy, lastWorkingDay: LAST_WORKING_DAY, noticeStart: NOTICE_START }).from(User).where(eq(User._id, userId)).limit(1),
  ]);
  // A special policy (own week and hours) replaces the company's for this person.
  const settings = settingsFor(company, person?.policy);
  const ucal = calendarFor(cal, company, person?.policy);
  const spans = leaveSpansByUser(leaves, types).get(userId) ?? [];
  const userMarks = marks.get(userId);

  const leaveMap = buildLeaveDayMap(leaves, settings, ucal, from, to).get(userId);
  const recByDate = new Map(records.map((r) => [r.date, r]));
  const movesByDate = new Map<string, typeof movements>();
  for (const m of movements) movesByDate.set(m.date, [...(movesByDate.get(m.date) ?? []), m]);

  const days: LogDay[] = eachDay(from, to).map((date) => {
    const att = recByDate.get(date);
    const l = leaveMap?.get(date);
    const cls = classifyDay({ date, today, now, att, leave: l ? (l.half ? "half" : "full") : null, holiday: cal.isHoliday(date), settings });
    const dayMoves = movesByDate.get(date) ?? [];
    let worked: number | null = null;
    let runningAt: number | null = null;
    if (att?.checkIn) {
      if (att.checkOut) worked = att.workMinutes;
      else if (date === today && cls.key === "in_progress") {
        worked = provisionalWork({ date, checkIn: att.checkIn, checkOut: null, breaks: att.breaks }, dayMoves, settings, now);
        const a = settings.attendance;
        const stopped = att.breaks.some((b) => !b.end) || dayMoves.some((m) => m.status === "out" && (m.official ? !a.officialMovementCountsAsWork : a.personalMovementDeducted));
        if (!stopped) runningAt = now.getTime();
      }
    }
    const mark = userMarks?.get(date);
    const employed = (!person?.joiningDate || date >= person.joiningDate) && (!person?.lastWorkingDay || date <= person.lastWorkingDay);
    const resolved = employed
      ? dayCode(settings.attendanceCodes, {
          date,
          today,
          cal: ucal,
          countWeekendsInLeave: settings.leave.countWeekendsInLeave,
          trackingStartDate: settings.attendance.trackingStartDate,
          att,
          leaves: spans,
          mark,
        })
      : { code: null, code2: null, marked: false, working: ucal.isWorkingDay(date) };
    return {
      date,
      att,
      cls,
      code: { code: resolved.code, code2: resolved.code2, marked: resolved.marked, note: resolved.marked ? mark?.note : undefined, byName: resolved.marked ? mark?.byName : undefined },
      notice: employed && inNotice(person?.noticeStart, person?.lastWorkingDay, date),
      holidayName: cal.holidays.get(date),
      leaveLabel: l?.typeName,
      worked,
      runningAt,
      moves: dayMoves.map((m) => ({ id: m._id, no: m.movementNo, minutes: m.durationMinutes ?? 0, official: m.official, open: m.status === "out" })),
    };
  });
  // A leaver's month ends on their last working day.
  const end = person?.lastWorkingDay && person.lastWorkingDay < last ? person.lastWorkingDay : last;
  const elapsed = days.filter((d) => d.date <= end);
  return {
    from,
    to,
    days,
    elapsed,
    stats: summarizeDays(elapsed.map((d) => ({ key: d.cls.key, att: d.att }))),
    codes: tallyCodes(
      settings.attendanceCodes,
      elapsed.map((d) => ({ code: d.code.code, code2: d.code.code2, marked: d.code.marked, working: ucal.isWorkingDay(d.date) })),
    ),
  };
}
