import type { EmploymentStatusCategory, StatusOption } from "@/lib/config-defaults";

/** Status of an intern who left at (or after) the end of their internship, instead of "resigned". */
export const INTERNSHIP_COMPLETED = "internship_completed";

/**
 * System status keys of people who no longer work here (custom statuses in Configuration can add more through the
 * "exited" category). Client-safe.
 */
export const EXITED_STATUS_KEYS: string[] = ["resigned", "terminated", "inactive", INTERNSHIP_COMPLETED];

const INTERNSHIP_COMPLETED_OPTION: StatusOption<EmploymentStatusCategory> = { key: INTERNSHIP_COMPLETED, label: "Internship completed", tone: "green", category: "exited" };

/** The configured statuses plus the system ones a saved list may predate (stored lists replace the defaults wholesale). */
export function withSystemStatuses(list: StatusOption<EmploymentStatusCategory>[]): StatusOption<EmploymentStatusCategory>[] {
  return list.some((s) => s.key === INTERNSHIP_COMPLETED) ? list : [...list, INTERNSHIP_COMPLETED_OPTION];
}
