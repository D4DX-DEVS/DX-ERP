"use server";

import { and, eq, gte, lte } from "drizzle-orm";
import { z } from "zod";
import { actionPermission, ActionError, parse, runAction, type ActionResult } from "@/lib/actions";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { recalcAttendanceDays } from "@/lib/domain/attendance-calc";
import { policySummary } from "@/lib/domain/staff-policy";
import { Attendance, LeaveType, User, type StaffPolicy } from "@/lib/models";
import { jsonPush } from "@/lib/sql";
import { addMonths, hmToMinutes, monthKey, monthRange, todayKey } from "@/lib/time";
import { isObjectId, zs } from "@/lib/validation";
import { lifecycleEvent } from "../_lib/person";

function fieldError(field: string, message: string): never {
  throw new ActionError(message, { [field]: message });
}

const days = (min: number, max: number) => z.preprocess((v) => (Array.isArray(v) ? v : v ? [v] : []).map(Number), z.array(z.number().int().min(min).max(max)));

const policySchema = z.object({
  workingDays: days(0, 6).refine((d) => d.length > 0, "Select at least one working day"),
  saturdaysOff: days(1, 5),
  officeStart: zs.time("Office start"),
  officeEnd: zs.time("Office end"),
  graceMinutes: zs.num("Late grace", { min: 0, max: 240 }),
  fullDayMinutes: zs.num("Full day", { min: 30, max: 1440 }),
  halfDayMinutes: zs.num("Half day", { min: 15, max: 1440 }),
  from: zs.date("Applies from"),
  note: zs.optText(500),
});

/**
 * Switches a person's special treatment on or off, or changes it (staff.edit): own working week, office hours, day
 * thresholds and leave quotas. Switching off keeps the values for later. Attendance from the policy's start date is
 * recalculated (late marks, half days) so the muster roll and payroll agree with it.
 */
export async function saveStaffPolicy(input: Record<string, unknown>): Promise<ActionResult<null>> {
  return runAction(async () => {
    const user = await actionPermission("staff.edit");
    const { userId, enabled } = parse(z.object({ userId: zs.id("Person"), enabled: zs.bool() }), input);
    if (!isObjectId(userId)) throw new ActionError("Person not found.");
    const [target] = await db()
      .select({ _id: User._id, name: User.name, employeeId: User.employeeId, personType: User.personType, policy: User.policy })
      .from(User)
      .where(eq(User._id, userId))
      .limit(1);
    if (!target || target.personType === "admin") throw new ActionError("Person not found.");
    if (target._id === user.id) throw new ActionError("You can't change your own employment record. Ask another HR administrator.");
    const prev = target.policy;
    const prevOn = Boolean(prev?.enabled);
    const today = todayKey();

    let next: StaffPolicy | null;
    let summary: string;
    if (!enabled) {
      if (!prev || !prevOn) throw new ActionError(`${target.name} already follows the company policy.`);
      next = { ...prev, enabled: false };
      summary = "Special policy switched off — follows the company policy";
    } else {
      const data = parse(policySchema, input);
      if (hmToMinutes(data.officeEnd) <= hmToMinutes(data.officeStart)) fieldError("officeEnd", "Office end must be after office start");
      if (data.halfDayMinutes >= data.fullDayMinutes) fieldError("halfDayMinutes", "Half day must be shorter than a full day");

      // Own quotas: "quota_<leave type id>" fields; empty keeps the company quota.
      const types = await db()
        .select({ _id: LeaveType._id, name: LeaveType.name, applicableTo: LeaveType.applicableTo })
        .from(LeaveType)
        .where(and(eq(LeaveType.active, true), eq(LeaveType.kind, "standard")));
      const leaveQuotas: Record<string, number> = {};
      for (const t of types) {
        if (!t.applicableTo.includes(target.personType)) continue;
        const raw = input[`quota_${t._id}`];
        if (raw === undefined || raw === null || String(raw).trim() === "") continue;
        const n = Number(String(raw).trim());
        if (!Number.isFinite(n) || n < 0 || n > 365 || Math.round(n * 2) !== n * 2) fieldError(`quota_${t._id}`, "Enter 0–365 days, in half days");
        leaveQuotas[t._id] = n;
      }
      const workingDays = [...new Set(data.workingDays)].sort((a, b) => a - b);
      next = {
        enabled: true,
        workingDays,
        // Saturdays off only mean something when Saturday is a working day.
        saturdaysOff: workingDays.includes(6) ? [...new Set(data.saturdaysOff)].sort((a, b) => a - b) : [],
        officeStart: data.officeStart,
        officeEnd: data.officeEnd,
        graceMinutes: Math.round(data.graceMinutes),
        fullDayMinutes: Math.round(data.fullDayMinutes),
        halfDayMinutes: Math.round(data.halfDayMinutes),
        leaveQuotas,
        from: data.from,
        ...(data.note ? { note: data.note } : {}),
      };
      if (prevOn && JSON.stringify({ ...prev, note: prev?.note ?? undefined }) === JSON.stringify({ ...next, note: next.note ?? undefined })) {
        throw new ActionError("Nothing changed.");
      }
      summary = `${prevOn ? "Special policy updated" : "Special policy switched on"} — ${policySummary(next)}`;
    }

    await db()
      .update(User)
      .set({
        policy: next,
        history: jsonPush(User.history, lifecycleEvent(user, { type: "policy_change", date: today, summary, note: enabled ? next.note : undefined })),
      })
      .where(eq(User._id, target._id));

    // Re-derive late marks / half days with the hours now in force, from the earlier of the old and new start dates
    // (at most the last two months, which is what payroll and the muster roll still work on).
    const floor = monthRange(addMonths(monthKey(today), -1)).from;
    const startOf = (p: StaffPolicy | null | undefined) => (p?.enabled ? (p.from ?? floor) : undefined);
    const earliest = [startOf(prev), startOf(next)].filter((d): d is string => Boolean(d)).sort()[0] ?? floor;
    const from = earliest < floor ? floor : earliest;
    const dates = await db()
      .select({ date: Attendance.date })
      .from(Attendance)
      .where(and(eq(Attendance.user, target._id), gte(Attendance.date, from), lte(Attendance.date, today)));
    if (dates.length) await recalcAttendanceDays(target._id, dates.map((d) => d.date));

    await audit(user, {
      action: "update",
      entity: "user",
      entityId: target._id,
      ref: target.employeeId,
      summary: `${summary} — ${target.name}`,
      changes: [{ field: "policy", from: prevOn && prev ? policySummary(prev) : "Company policy", to: next.enabled ? policySummary(next) : "Company policy" }],
    });
    return null;
  }, isOn(input.enabled) ? "Special policy saved" : "Back on the company policy");
}

const isOn = (v: unknown) => v === true || v === "true" || v === "on" || v === "1";
