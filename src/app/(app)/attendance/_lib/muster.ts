import "server-only";
import type { AppSettings } from "@/lib/config-defaults";
import { bulkLeaveBalances, leaveYearOf } from "@/lib/domain/leave-balance";
import type { BalanceColumn, MusterRow } from "../_components/muster-grid";
import type { SummaryRow } from "./register";

/**
 * Muster roll rows for the grid and its exports: per-day codes, month totals, and the CL / ML columns — balance left
 * this leave year of the quota leave types the leave codes are filled from.
 */
export async function musterRows(rows: SummaryRow[], settings: AppSettings, today: string): Promise<{ balances: BalanceColumn[]; rows: MusterRow[] }> {
  const bulk = await bulkLeaveBalances(
    rows.map((r) => ({ id: r.userId, personType: r.personType })),
    leaveYearOf(today, settings),
    settings,
    today,
  );
  const balanceTypes = settings.attendanceCodes.codes
    .filter((c) => c.active && c.kind === "leave" && c.leaveType)
    .flatMap((c) => {
      const type = bulk.types.find((t) => t.code === c.leaveType && t.kind === "standard" && t.paid && t.annualQuota > 0);
      return type ? [{ column: { key: c.key, label: c.code, title: type.name, color: c.color } satisfies BalanceColumn, typeId: type._id }] : [];
    });

  return {
    balances: balanceTypes.map((b) => b.column),
    rows: rows.map((r) => ({
      userId: r.userId,
      name: r.name,
      designation: r.designation,
      lastWorkingDay: r.lastWorkingDay,
      special: r.special,
      balances: Object.fromEntries(
        balanceTypes.flatMap(({ column, typeId }) => {
          const b = bulk.rows.get(r.userId)?.get(typeId);
          return b ? [[column.key, b.available]] : [];
        }),
      ),
      days: r.days.map((d) => (d.employed ? { code: d.code, code2: d.code2, marked: d.marked, note: d.note, byName: d.byName, ...(d.notice && { notice: true }) } : null)),
      totals: { present: r.codes.present, leave: r.codes.leave, lop: r.codes.lop },
    })),
  };
}
