import "server-only";
import { sql } from "drizzle-orm";
import { can, isStaff, type CurrentUser } from "@/lib/auth/session";
import { User, type PersonType } from "@/lib/models";
import { directReportIds, EXITED_STATUSES } from "@/lib/people";

/** Person types that record attendance (the super admin account does not). */
export const STAFF_TYPES: PersonType[] = ["employee", "trainee", "intern"];
export { EXITED_STATUSES };

/**
 * Last working day of someone who resigned (notice period running or exit completed), else NULL. Attendance sheets list
 * a leaver up to the month of this day and leave the days after it blank; from the next month on they are not listed.
 */
export const LAST_WORKING_DAY = sql<string | null>`(case when json_extract(${User.exit}, '$.stage') in ('notice', 'completed') then json_extract(${User.exit}, '$.lastWorkingDay') end)`;

/** Resignation date of someone serving or past a notice period (stage notice / completed), else NULL. */
export const NOTICE_START = sql<string | null>`(case when json_extract(${User.exit}, '$.stage') in ('notice', 'completed') then json_extract(${User.exit}, '$.resignationDate') end)`;

/**
 * Notice period days: from the resignation date up to the day before the last working day, which stays a normal day.
 * Needs both dates (`NOTICE_START` and `LAST_WORKING_DAY`); the muster roll and calendars only mark these days.
 */
export function inNotice(start: string | null | undefined, lastWorkingDay: string | null | undefined, date: string): boolean {
  return Boolean(start && lastWorkingDay && date >= start && date < lastWorkingDay);
}

export interface AttendanceAccess {
  /** Records their own attendance (everyone except the super admin account). */
  staff: boolean;
  viewAll: boolean;
  manage: boolean;
  approve: boolean;
  /** Direct reports (reporting-manager relationship). */
  reportIds: string[];
  isManager: boolean;
  /** May open the team register / summary (everyone, or just their reports). */
  canViewTeam: boolean;
  /** May open the corrections queue. */
  canDecide: boolean;
}

export async function attendanceAccess(user: CurrentUser): Promise<AttendanceAccess> {
  const reportIds = await directReportIds(user._id);
  const viewAll = can(user, "attendance.view_all");
  const approve = can(user, "attendance.approve");
  const isManager = reportIds.length > 0;
  return {
    staff: isStaff(user),
    viewAll,
    manage: can(user, "attendance.manage"),
    approve,
    reportIds,
    isManager,
    canViewTeam: viewAll || isManager,
    canDecide: approve || isManager,
  };
}
