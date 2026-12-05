import "server-only";
import { and, asc, eq, getTableColumns, gte, lte, ne, or, sql, type Column, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  Attendance,
  AttendanceMark,
  Department,
  Designation,
  Expense,
  LeaveRequest,
  LeaveType,
  PayrollRun,
  Payslip,
  SalaryAdvance,
  User,
  type Id,
  type IPayslip,
  type Internship,
  type PayKind,
  type PayLine,
  type PayrollKind,
  type PayrollRunKind,
  type PayslipOverride,
  type SalaryStructure,
} from "@/lib/models";
import { inList, jsonHasField, jsonPath, notInList } from "@/lib/sql";
import { getSettings } from "@/lib/settings";
import { dayCode, dayValue, type LeaveSpanForCode } from "@/lib/domain/attendance-codes";
import { calendarFor, workCalendar } from "@/lib/domain/calendar";
import { EXITED_STATUSES } from "@/lib/people";
import { eachDay, fmtDate, todayKey, monthRange } from "@/lib/time";
import { round2 } from "@/lib/format";
import {
  computePay,
  countDays,
  employmentWindow,
  type AdvanceInput,
  type DayCountInput,
  type ManualLines,
  type PayResult,
  type ReimbursementInput,
  type Window,
} from "./calc";

/** Everything needed to write one Payslip document, as produced by `buildPayslips`. */
export interface PayslipCalc extends PayResult {
  userId: string;
  /** Salary or stipend: an "all" run holds both. */
  kind: PayrollKind;
  override: PayslipOverride | null;
  snapshot: IPayslip["snapshot"];
  workingDays: number;
  payableDays: number;
  lopDays: number;
  presentDays: number;
  leaveDays: number;
}

export interface SkippedPerson {
  userId: string;
  name: string;
  reason: string;
}

export interface BuildResult {
  /** Pay-basis days of the month (shown on the run). */
  workingDays: number;
  calcs: PayslipCalc[];
  skipped: SkippedPerson[];
  /** People employed in the month whose salary / stipend is not set: no run is created while there are any. */
  missingPay: SkippedPerson[];
}

/**
 * How a person is paid: the pay set on the record (salary / stipend / unpaid), else a stipend or salary recorded before
 * pay was unified. Null = not set (or set to an amount of zero), so payroll can't pay them yet.
 */
export function payKindOf(u: { salary: SalaryStructure | null; internship: Internship | null }): PayKind | null {
  const s = u.salary;
  if (s?.kind === "unpaid") return "unpaid";
  if (s?.kind) return s.basic > 0 ? s.kind : null;
  if (s && s.basic > 0) return "salary";
  const st = u.internship?.stipend;
  return st?.eligible && st.amount > 0 ? "stipend" : null;
}

/** The stipend a payslip pays: the pay on the record, or a one-time / older stipend kept on the internship. */
function stipendFor(u: { salary: SalaryStructure | null; internship: Internship | null }): { amount: number; period: "monthly" | "one_time" } | undefined {
  if (u.salary?.kind === "stipend" && u.salary.basic > 0) return { amount: u.salary.basic + (u.salary.allowances ?? []).reduce((t, l) => t + l.amount, 0), period: "monthly" };
  const st = u.internship?.stipend;
  return st?.eligible && st.amount > 0 ? { amount: st.amount, period: st.period } : undefined;
}

/** Internships still running. Only their dates limit a stipend: a finished internship's dates are history. */
const RUNNING_INTERNSHIP = new Set(["registered", "active", "extended"]);

interface PayPerson {
  personType: string;
  joiningDate: string | null;
  salary: SalaryStructure | null;
  internship: Internship | null;
  exit: { lastWorkingDay?: string } | null;
}

/**
 * What a run of `runKind` does with a person employed in the month: a payslip of `kind` for the days of `window`, or
 * no payslip and why (`missing` = pay not set). Null = not paid in this kind of run (unpaid, or paid the other kind).
 */
function payslipPlan(u: PayPerson, period: string, runKind: PayrollRunKind): { kind: PayrollKind; window: Window } | { reason: string; missing?: true } | null {
  const pay = payKindOf(u);
  if (pay === null) return { reason: "Salary / stipend not set", missing: true };
  if (pay === "unpaid" || (runKind !== "all" && pay !== runKind)) return null;
  const noun = u.personType === "trainee" ? "Traineeship" : "Internship";
  const internship = pay === "stipend" && u.internship && RUNNING_INTERNSHIP.has(u.internship.status) ? u.internship : undefined;
  if (internship?.status === "registered") return { reason: `${noun} has not started` };
  const left = u.exit?.lastWorkingDay;
  const window = employmentWindow(period, { joined: u.joiningDate, left, startDate: internship?.startDate, endDate: internship?.endDate });
  if (window) return { kind: pay, window };
  const { from, to } = monthRange(period);
  if (left && left < from) return { reason: `Left on ${fmtDate(left)}` };
  if (internship?.startDate && internship.startDate > to) return { reason: `${noun} starts on ${fmtDate(internship.startDate)}` };
  if (internship?.endDate && internship.endDate < from) return { reason: `${noun} ended on ${fmtDate(internship.endDate)}` };
  return { reason: "Not employed in this month" };
}

/** People employed at some point of the month (joined by its end, not left before its start). */
function employedIn(period: string) {
  const { from, to } = monthRange(period);
  return and(
    inList(User.personType, ["employee", "trainee", "intern"]),
    or(notInList(User.status, EXITED_STATUSES), gte(jsonPath(User.exit, "lastWorkingDay"), from)),
    or(sql`${User.joiningDate} is null`, lte(User.joiningDate, to)),
  );
}

/** Current staff whose salary / stipend is not set yet (for the payroll page's warning, before anyone starts a run). */
export async function peopleWithoutPay(period: string): Promise<{ userId: string; name: string; employeeId: string }[]> {
  const rows = await db()
    .select({ _id: User._id, name: User.name, employeeId: User.employeeId, salary: User.salary, internship: User.internship })
    .from(User)
    .where(employedIn(period))
    .orderBy(asc(User.name));
  return rows.filter((u) => payKindOf(u) === null).map((u) => ({ userId: u._id, name: u.name, employeeId: u.employeeId }));
}

/**
 * People employed in the run's month who have no payslip in it, and why: their pay or dates, or a change to their
 * record after the run was last calculated (a recalculation adds them).
 */
export async function peopleLeftOut(run: { period: string; kind: PayrollRunKind }, inRun: Set<string>): Promise<SkippedPerson[]> {
  const users = await db()
    .select({ _id: User._id, name: User.name, personType: User.personType, joiningDate: User.joiningDate, salary: User.salary, internship: User.internship, exit: User.exit })
    .from(User)
    .where(employedIn(run.period))
    .orderBy(asc(User.name));
  const out: SkippedPerson[] = [];
  for (const u of users) {
    if (inRun.has(u._id)) continue;
    const plan = payslipPlan(u, run.period, run.kind);
    if (!plan) continue;
    const reason = "reason" in plan ? plan.reason : plan.kind === "stipend" && stipendFor(u)?.period === "one_time" ? "One-time stipend (paid once)" : "Not in the last calculation: recalculate to add";
    out.push({ userId: u._id, name: u.name, reason });
  }
  return out;
}

const trunc = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/**
 * Works out the payslips of a run for a period (read-only). `runId` is the run being recalculated, so its own
 * reimbursements and one-time stipends are not treated as "already taken". `manual` carries the manual lines of
 * existing payslips so they survive a recalculation, `overrides` the super admin's corrected paid days. `only` limits
 * the calculation to some people. An "all" run pays everyone: salaries and stipends, each payslip of its own kind.
 */
export async function buildPayslips(opts: {
  period: string;
  kind: PayrollRunKind;
  runId?: string;
  manual?: Map<string, ManualLines>;
  overrides?: Map<string, PayslipOverride>;
  only?: string[];
}): Promise<BuildResult> {
  const { period, kind } = opts;
  const { from, to } = monthRange(period);
  const today = todayKey();
  const settings = await getSettings();
  const calendar = await workCalendar(settings, from, to);
  const basis = settings.payroll.lopBasis;
  const emptyDays = {
    period,
    today,
    window: null,
    basis,
    isWorkingDay: calendar.isWorkingDay,
    days: new Map() as DayCountInput["days"],
  };
  const codes = settings.attendanceCodes;
  const workingDays = countDays(emptyDays).totalDays;

  const users = await db()
    .select({
      _id: User._id,
      name: User.name,
      employeeId: User.employeeId,
      personType: User.personType,
      department: User.department,
      designation: User.designation,
      joiningDate: User.joiningDate,
      salary: User.salary,
      bank: User.bank,
      exit: User.exit,
      internship: User.internship,
      policy: User.policy,
    })
    .from(User)
    .where(and(employedIn(period), opts.only ? inList(User._id, opts.only) : undefined))
    .orderBy(asc(User.name));

  const skipped: SkippedPerson[] = [];
  const missingPay: SkippedPerson[] = [];

  // Decide who belongs to this kind of run, what each person's payslip pays and for which days.
  const plans = new Map<string, { kind: PayrollKind; window: Window }>();
  const included = users.filter((u) => {
    const plan = payslipPlan(u, period, kind);
    if (!plan) return false;
    if ("reason" in plan) {
      (plan.missing ? missingPay : skipped).push({ userId: u._id, name: u.name, reason: plan.reason });
      return false;
    }
    plans.set(u._id, plan);
    return true;
  });
  const ids = included.map((u) => u._id);

  const cutoff = today < to ? today : to;
  const [leaveTypes, leaves, attendance, marks, advances, expenses, designations, departments, activeRuns, stipendRuns] = await Promise.all([
    db().select({ _id: LeaveType._id, paid: LeaveType.paid, code: LeaveType.code }).from(LeaveType),
    db()
      .select({ user: LeaveRequest.user, startDate: LeaveRequest.startDate, endDate: LeaveRequest.endDate, halfDay: LeaveRequest.halfDay, leaveType: LeaveRequest.leaveType })
      .from(LeaveRequest)
      .where(and(inList(LeaveRequest.user, ids), eq(LeaveRequest.status, "approved"), lte(LeaveRequest.startDate, to), gte(LeaveRequest.endDate, from))),
    db()
      .select({ user: Attendance.user, date: Attendance.date, status: Attendance.status, checkIn: Attendance.checkIn })
      .from(Attendance)
      .where(and(inList(Attendance.user, ids), gte(Attendance.date, from), lte(Attendance.date, cutoff))),
    db()
      .select({ user: AttendanceMark.user, date: AttendanceMark.date, code: AttendanceMark.code, code2: AttendanceMark.code2 })
      .from(AttendanceMark)
      .where(and(inList(AttendanceMark.user, ids), gte(AttendanceMark.date, from), lte(AttendanceMark.date, cutoff))),
    db()
      .select()
      .from(SalaryAdvance)
      .where(and(inList(SalaryAdvance.user, ids), eq(SalaryAdvance.status, "open"), lte(SalaryAdvance.date, to))),
    db()
      .select({ _id: Expense._id, user: Expense.user, description: Expense.description, amount: Expense.amount })
      .from(Expense)
      .where(and(inList(Expense.user, ids), eq(Expense.status, "approved"), eq(Expense.type, "reimbursable")))
      .orderBy(asc(Expense.date)),
    db().select({ _id: Designation._id, name: Designation.name }).from(Designation),
    db().select({ _id: Department._id, name: Department.name }).from(Department),
    db()
      .select({ _id: PayrollRun._id })
      .from(PayrollRun)
      .where(and(inList(PayrollRun.status, ["draft", "verified", "approved"]), opts.runId ? ne(PayrollRun._id, opts.runId) : undefined)),
    kind !== "salary"
      ? db()
          .select({ _id: PayrollRun._id })
          .from(PayrollRun)
          .where(and(inList(PayrollRun.kind, ["stipend", "all"]), ne(PayrollRun.status, "cancelled"), opts.runId ? ne(PayrollRun._id, opts.runId) : undefined))
      : Promise.resolve([]),
  ]);

  // Expenses and advance recoveries already picked up by another unfinished run (they only hit the books when that
  // run is paid), and one-time stipends paid before.
  const takenExpenses = new Set<string>();
  const reservedAdvance = new Map<string, number>();
  if (activeRuns.length > 0) {
    const others = await db()
      .select({ reimbursedExpenses: Payslip.reimbursedExpenses, advanceRecoveries: Payslip.advanceRecoveries })
      .from(Payslip)
      .where(inList(Payslip.run, activeRuns.map((r) => r._id)));
    for (const p of others) {
      for (const e of p.reimbursedExpenses) takenExpenses.add(e);
      for (const a of p.advanceRecoveries) reservedAdvance.set(a.advance, round2((reservedAdvance.get(a.advance) ?? 0) + a.amount));
    }
  }
  const paidOneTime = new Set<string>();
  if (stipendRuns.length > 0) {
    const prior = await db()
      .select({ user: Payslip.user })
      .from(Payslip)
      .where(and(inList(Payslip.run, stipendRuns.map((r) => r._id)), inList(Payslip.user, ids), jsonHasField(Payslip.earnings, "key", "stipend")));
    for (const p of prior) paidOneTime.add(p.user);
  }

  const typeOf = new Map(leaveTypes.map((t) => [t._id, t]));
  const designationName = new Map(designations.map((d) => [d._id, d.name]));
  const departmentName = new Map(departments.map((d) => [d._id, d.name]));
  const group = <T extends { user: Id }>(rows: T[]) => {
    const map = new Map<string, T[]>();
    for (const r of rows) map.set(r.user, [...(map.get(r.user) ?? []), r]);
    return map;
  };
  const leavesBy = group(leaves);
  const attendanceBy = group(attendance);
  const marksBy = group(marks);
  const advancesBy = group(advances);
  const expensesBy = group(expenses);

  const calcs: PayslipCalc[] = [];
  for (const u of included) {
    const id = u._id;
    const plan = plans.get(id);
    if (!plan) continue;
    const { kind: slipKind, window } = plan;
    const stipend = slipKind === "stipend" ? stipendFor(u) : undefined;
    if (stipend?.period === "one_time" && paidOneTime.has(id)) {
      skipped.push({ userId: id, name: u.name, reason: "One-time stipend already paid" });
      continue;
    }

    const spans: LeaveSpanForCode[] = (leavesBy.get(id) ?? []).map((l) => ({
      start: l.startDate,
      end: l.endDate,
      halfDay: l.halfDay,
      paid: typeOf.get(l.leaveType)?.paid ?? true,
      typeCode: typeOf.get(l.leaveType)?.code,
    }));
    // Each day's attendance code (marked, or filled in from attendance / leave / calendar) decides what it costs.
    const attByDay = new Map((attendanceBy.get(id) ?? []).map((a) => [a.date, a]));
    const markByDay = new Map((marksBy.get(id) ?? []).map((m) => [m.date, m]));
    const days: DayCountInput["days"] = new Map();
    const examineTo = window.end < cutoff ? window.end : cutoff;
    // A special policy (own weekly offs) decides the person's working days.
    const ucal = calendarFor(calendar, settings, u.policy);
    for (const day of window.start <= examineTo ? eachDay(window.start, examineTo) : []) {
      const r = dayCode(codes, {
        date: day,
        today,
        cal: ucal,
        countWeekendsInLeave: settings.leave.countWeekendsInLeave,
        trackingStartDate: settings.attendance.trackingStartDate,
        att: attByDay.get(day),
        leaves: spans,
        mark: markByDay.get(day),
      });
      const value = dayValue(codes, r);
      if (value) days.set(day, { value, marked: r.marked });
    }
    const counted = countDays({ ...emptyDays, isWorkingDay: ucal.isWorkingDay, window, days });
    // The super admin's corrected paid days replace the attendance figure until the payslip is re-synced.
    const override = opts.overrides?.get(id) ?? null;
    const counts = override
      ? { ...counted, payableDays: Math.min(override.payableDays, counted.totalDays), lopDays: round2(Math.max(0, counted.windowDays - override.payableDays)) }
      : counted;

    const advanceInputs: AdvanceInput[] = (advancesBy.get(id) ?? [])
      .map((a) => ({ a, remaining: round2(a.amount - a.recovered - (reservedAdvance.get(a._id) ?? 0)) }))
      .filter(({ a, remaining }) => a.monthlyRecovery > 0 && remaining > 0 && !a.recoveries.some((r) => r.period === period))
      .map(({ a, remaining }) => ({ id: a._id, label: `Advance recovery · ${fmtDate(a.date)}`, monthlyRecovery: a.monthlyRecovery, remaining }));
    const reimbursements: ReimbursementInput[] = (expensesBy.get(id) ?? [])
      .filter((e) => !takenExpenses.has(e._id))
      .map((e) => ({ id: e._id, label: `Reimbursement · ${trunc(e.description, 48)}`, amount: e.amount }));

    const pay = computePay({
      kind: slipKind,
      personType: u.personType,
      counts,
      salary:
        slipKind === "salary" && u.salary
          ? { basic: u.salary.basic, allowances: u.salary.allowances ?? [], deductions: u.salary.deductions ?? [] }
          : // A stipend has no allowances, but keeps any fixed deductions set with it.
            { basic: 0, allowances: [], deductions: u.salary?.kind === "stipend" ? (u.salary.deductions ?? []) : [] },
      stipend,
      components: settings.payroll.components,
      advances: advanceInputs,
      reimbursements,
      manual: opts.manual?.get(id) ?? { earnings: [], deductions: [] },
    });

    calcs.push({
      ...pay,
      userId: id,
      kind: slipKind,
      override,
      snapshot: {
        name: u.name,
        employeeId: u.employeeId,
        designation: u.designation ? designationName.get(u.designation) : undefined,
        department: u.department ? departmentName.get(u.department) : undefined,
        joiningDate: u.joiningDate ?? undefined,
        bankAccount: u.bank?.accountNumber,
        ifsc: u.bank?.ifsc,
        bankName: u.bank?.bankName,
        pan: u.bank?.pan,
      },
      workingDays: counts.totalDays,
      payableDays: counts.payableDays,
      lopDays: counts.lopDays,
      presentDays: counts.presentDays,
      leaveDays: counts.leaveDays,
    });
  }
  return { workingDays, calcs, skipped, missingPay };
}

/** Calculated fields of a payslip (everything that changes when it is recalculated). */
export function payslipFields(calc: PayslipCalc) {
  return {
    snapshot: calc.snapshot,
    workingDays: calc.workingDays,
    payableDays: calc.payableDays,
    lopDays: calc.lopDays,
    presentDays: calc.presentDays,
    leaveDays: calc.leaveDays,
    basic: calc.basic,
    earnings: calc.earnings as PayLine[],
    deductions: calc.deductions as PayLine[],
    gross: calc.gross,
    totalDeductions: calc.totalDeductions,
    net: calc.net,
    advanceRecoveries: calc.advanceRecoveries.map((a) => ({ advance: a.advance, amount: a.amount })),
    reimbursedExpenses: [...calc.reimbursedExpenses],
    override: calc.override,
  };
}

/** Full Payslip row (without status) for a calculation. */
export function payslipDoc(calc: PayslipCalc, run: { id: string; period: string }) {
  return {
    run: run.id,
    user: calc.userId,
    period: run.period,
    kind: calc.kind,
    ...payslipFields(calc),
  };
}

const insertPayslips = (rows: (typeof Payslip.$inferInsert)[]) => db().insert(Payslip).values(rows);

/**
 * INSERT statements for payslip rows, split to stay under D1's 100-bound-parameter limit. Run them with
 * `db().batch([...])` so a whole run is written in one round trip and one transaction.
 */
export function payslipInserts(rows: (typeof Payslip.$inferInsert)[]) {
  const size = Math.max(1, Math.floor(100 / Object.keys(getTableColumns(Payslip)).length));
  const statements: ReturnType<typeof insertPayslips>[] = [];
  for (let i = 0; i < rows.length; i += size) statements.push(insertPayslips(rows.slice(i, i + size)));
  return statements;
}

/**
 * UPDATE that recomputes the run's headcount and money totals from its payslips. Returned as a statement so it can
 * run inside a `db().batch` after the payslip writes it summarises.
 */
export function runTotalsUpdate(runId: Id, workingDays?: number) {
  const agg = (expr: SQL) => sql`(select ${expr} from ${Payslip} where ${Payslip.run} = ${runId})`;
  const money = (col: Column) => agg(sql`round(coalesce(sum(${col}), 0), 2)`);
  return db()
    .update(PayrollRun)
    .set({
      totals: sql`json_object('count', ${agg(sql`count(*)`)}, 'gross', ${money(Payslip.gross)}, 'deductions', ${money(Payslip.totalDeductions)}, 'net', ${money(Payslip.net)})`,
      ...(workingDays !== undefined ? { workingDays } : {}),
    })
    .where(eq(PayrollRun._id, runId));
}

/** Recomputes the run's headcount and money totals from its payslips. */
export async function refreshRunTotals(runId: Id, workingDays?: number): Promise<void> {
  await runTotalsUpdate(runId, workingDays);
}
