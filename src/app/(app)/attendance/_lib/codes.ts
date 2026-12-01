import "server-only";
import { and, gte, lte } from "drizzle-orm";
import { db } from "@/lib/db";
import type { LeaveSpanForCode } from "@/lib/domain/attendance-codes";
import { AttendanceMark, LeaveType } from "@/lib/models";
import { inList } from "@/lib/sql";

export interface MarkInfo {
  code: string;
  /** Second half's code when the halves differ. */
  code2?: string;
  note?: string;
  byName?: string;
}

/** user id → day → the admin's mark, for [from, to]. One query. */
export async function marksIn(ids: string[], from: string, to: string): Promise<Map<string, Map<string, MarkInfo>>> {
  const map = new Map<string, Map<string, MarkInfo>>();
  if (ids.length === 0) return map;
  const rows = await db()
    .select({ user: AttendanceMark.user, date: AttendanceMark.date, code: AttendanceMark.code, code2: AttendanceMark.code2, note: AttendanceMark.note, byName: AttendanceMark.byName })
    .from(AttendanceMark)
    .where(and(inList(AttendanceMark.user, ids), gte(AttendanceMark.date, from), lte(AttendanceMark.date, to)));
  for (const r of rows) {
    const perUser = map.get(r.user) ?? new Map<string, MarkInfo>();
    perUser.set(r.date, { code: r.code, code2: r.code2 ?? undefined, note: r.note ?? undefined, byName: r.byName ?? undefined });
    map.set(r.user, perUser);
  }
  return map;
}

/** Leave type id → its code and whether it is paid. One query. */
export async function leaveTypeInfo(): Promise<Map<string, { code: string; paid: boolean }>> {
  const rows = await db().select({ _id: LeaveType._id, code: LeaveType.code, paid: LeaveType.paid }).from(LeaveType);
  return new Map(rows.map((t) => [t._id, { code: t.code, paid: t.paid }]));
}

/** Approved leave rows → per-user spans the code resolver understands. */
export function leaveSpansByUser(
  leaves: { user: string; startDate: string; endDate: string; halfDay: boolean; leaveType: string }[],
  types: Map<string, { code: string; paid: boolean }>,
): Map<string, LeaveSpanForCode[]> {
  const map = new Map<string, LeaveSpanForCode[]>();
  for (const l of leaves) {
    const t = types.get(l.leaveType);
    const span: LeaveSpanForCode = { start: l.startDate, end: l.endDate, halfDay: l.halfDay, paid: t?.paid ?? true, typeCode: t?.code };
    map.set(l.user, [...(map.get(l.user) ?? []), span]);
  }
  return map;
}
