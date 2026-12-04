import "server-only";
import { and, count, gte, lte } from "drizzle-orm";
import type { AppSettings } from "@/lib/config-defaults";
import { db } from "@/lib/db";
import { DailyUpdate } from "@/lib/models";
import { inList } from "@/lib/sql";
import { monthRange } from "@/lib/time";
import type { SummaryRow } from "./register";

/**
 * One day of the daily-updates muster roll:
 * - `done`: an update was posted (any day, also off days); `missed`: a working day passed with no update;
 * - `pending`: today, nothing posted yet; `leave` / `absent` / `off`: no update expected (leave, loss of pay, weekly off or
 *   holiday — the person's own weekly offs under a special policy); `upcoming`: later this month; `null`: not employed.
 */
export type UpdateDayState = "done" | "missed" | "pending" | "leave" | "absent" | "off" | "upcoming";

export interface UpdateDay {
  state: UpdateDayState;
  /** Projects reported that day. */
  projects: number;
}

export interface UpdateMusterRow {
  userId: string;
  name: string;
  designation?: string;
  lastWorkingDay?: string;
  special?: string;
  days: (UpdateDay | null)[];
  totals: { done: number; missed: number; expected: number };
}

/**
 * Daily-update compliance per person and day, from the same rows as the attendance muster roll (so joining dates, last
 * working days, leave and special-policy weekly offs agree). One query for the month's updates.
 */
export async function updateMusterRows(rows: SummaryRow[], month: string, settings: AppSettings, today: string): Promise<UpdateMusterRow[]> {
  const { from, to } = monthRange(month);
  const ids = rows.map((r) => r.userId);
  const posted = ids.length
    ? await db()
        .select({ user: DailyUpdate.user, date: DailyUpdate.date, n: count() })
        .from(DailyUpdate)
        .where(and(inList(DailyUpdate.user, ids), gte(DailyUpdate.date, from), lte(DailyUpdate.date, to)))
        .groupBy(DailyUpdate.user, DailyUpdate.date)
    : [];
  const byKey = new Map(posted.map((p) => [`${p.user}|${p.date}`, p.n]));
  const kindOf = new Map(settings.attendanceCodes.codes.map((c) => [c.key, c.kind]));

  return rows.map((r) => {
    let done = 0;
    let missed = 0;
    const days = r.days.map((d): UpdateDay | null => {
      if (!d.employed) return null;
      const projects = byKey.get(`${r.userId}|${d.date}`) ?? 0;
      if (projects > 0) {
        done += 1;
        return { state: "done", projects };
      }
      if (d.date > today) return { state: "upcoming", projects: 0 };
      const kind = d.code ? kindOf.get(d.code) : undefined;
      if (!d.working) return { state: "off", projects: 0 };
      if (kind === "leave" || kind === "off") return { state: kind === "off" ? "off" : "leave", projects: 0 };
      if (kind === "unpaid") return { state: "absent", projects: 0 };
      if (d.date === today) return { state: "pending", projects: 0 };
      missed += 1;
      return { state: "missed", projects: 0 };
    });
    return {
      userId: r.userId,
      name: r.name,
      designation: r.designation,
      lastWorkingDay: r.lastWorkingDay,
      special: r.special,
      days,
      totals: { done, missed, expected: done + missed },
    };
  });
}
