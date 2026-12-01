import { forbidden } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { Download } from "lucide-react";
import { PersonCell } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ClearFilters, FilterBar, Pagination, SearchInput, SelectFilter, SortSelect } from "@/components/ui/filters";
import { Menu } from "@/components/ui/menu";
import { EmptyRow, TableWrap, THead, Td, Th, Tr } from "@/components/ui/table";
import { PageBody, PageHeader } from "@/components/ui/page";
import { requireUser } from "@/lib/auth/session";
import { codeViews, textOn } from "@/lib/domain/attendance-codes";
import { getSettings } from "@/lib/settings";
import { db } from "@/lib/db";
import { AttendanceCorrection } from "@/lib/models";
import { idParam, pageParam, PAGE_SIZE, param, sortParam, type SearchParams, type SortChoices } from "@/lib/query";
import { cn } from "@/lib/cn";
import { fmtDate, formatDuration, monthKey } from "@/lib/time";
import { MonthNav } from "../_components/month-nav";
import { AttendanceTabs } from "../_components/tabs";
import { attendanceAccess } from "../_lib/access";
import { currentTime } from "../_lib/clock";
import { decidableFilter } from "../_lib/corrections";
import { validMonthParam } from "../_lib/params";
import { loadSummary, type SummaryRow } from "../_lib/register";

export const metadata = { title: "Attendance summary" };


const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

const byName = (a: SummaryRow, b: SummaryRow) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

const SORTS = {
  name: { label: "Name A–Z", order: byName },
  nameDesc: { label: "Name Z–A", order: (a, b) => byName(b, a) },
  present: { label: "Present days (most)", order: (a, b) => b.summary.present - a.summary.present || byName(a, b) },
  absent: { label: "Absent days (most)", order: (a, b) => b.summary.absent - a.summary.absent || byName(a, b) },
  late: { label: "Late arrivals (most)", order: (a, b) => b.summary.lateCount - a.summary.lateCount || byName(a, b) },
  lop: { label: "Loss of pay (most)", order: (a, b) => b.codes.lop - a.codes.lop || byName(a, b) },
  hours: { label: "Total hours (most)", order: (a, b) => b.summary.workMinutes - a.summary.workMinutes || byName(a, b) },
} satisfies SortChoices<(a: SummaryRow, b: SummaryRow) => number>;

export default async function AttendanceSummaryPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const user = await requireUser();
  const access = await attendanceAccess(user);
  if (!access.canViewTeam) forbidden();
  const sp = await searchParams;
  const thisMonth = monthKey(currentTime());
  const requested = validMonthParam(sp, "month") ?? thisMonth;
  const month = requested > thisMonth ? thisMonth : requested;
  const q = param(sp, "q");
  const dept = idParam(sp, "dept");
  const page = pageParam(sp);
  const sort = sortParam(sp, SORTS);

  const [{ rows, departments }, pendingCorrections, settings] = await Promise.all([
    loadSummary(access, { month, q, dept }),
    access.canDecide ? db().$count(AttendanceCorrection, and(eq(AttendanceCorrection.status, "pending"), decidableFilter(user, access))) : Promise.resolve(0),
    getSettings(),
  ]);
  // One column per code: active ones, plus retired ones still counted this month.
  const codes = codeViews(settings.attendanceCodes).filter((c) => c.active || rows.some((r) => r.codes.counts[c.key]));
  const n = codes.length;
  const codeTotals = Object.fromEntries(codes.map((c) => [c.key, rows.reduce((t, r) => t + (r.codes.counts[c.key] ?? 0), 0)]));
  const pageRows = [...rows].sort(sort.order).slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const total = rows.reduce(
    (t, r) => ({
      present: t.present + r.codes.present,
      leave: t.leave + r.codes.leave,
      lop: t.lop + r.codes.lop,
      late: t.late + r.summary.lateCount,
      minutes: t.minutes + r.summary.workMinutes,
    }),
    { present: 0, leave: 0, lop: 0, late: 0, minutes: 0 },
  );

  const exportHref = (format: string) => {
    const p = new URLSearchParams({ format, month });
    if (q) p.set("q", q);
    if (dept) p.set("dept", dept);
    return `/attendance/summary/export?${p.toString()}`;
  };

  return (
    <PageBody>
      <PageHeader
        overline={access.viewAll ? "Time · HR view" : "Time · Your team"}
        title="Monthly attendance summary"
        description={`${fmtDate(`${month}-01`, "MMMM yyyy")} · days per attendance code, counted up to today for the current month`}
        actions={
          <>
            <MonthNav basePath="/attendance/summary" month={month} maxMonth={thisMonth} params={{ q, dept, sort: param(sp, "sort") }} />
            <Menu
              trigger={
                <Button variant="secondary" icon={<Download className="size-4" />}>
                  Export
                </Button>
              }
              items={[
                { label: "CSV", href: exportHref("csv"), external: true },
                { label: "Excel (XLSX)", href: exportHref("xlsx"), external: true },
                { label: "PDF", href: exportHref("pdf"), external: true },
              ]}
            />
          </>
        }
      />
      <AttendanceTabs active="summary" access={access} pendingCorrections={pendingCorrections} />

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line-soft px-4 py-3">
          <FilterBar>
            <SearchInput placeholder="Search people" />
            <SelectFilter param="dept" label="Department" allLabel="All departments" options={departments.map((d) => ({ value: d.id, label: d.name }))} />
            <SortSelect options={sort.options} />
            <ClearFilters keep={["month"]} />
          </FilterBar>
          <span className="ml-auto text-xs text-muted">{rows.length} people</span>
        </div>
        <TableWrap phone={[1, n + 3, n + 5]} tablet={[1, 2, n + 3, n + 4, n + 5, n + 7]} laptop={[1, 2, ...codes.map((_, i) => i + 3), n + 5]}>
          <THead>
            <Th>Person</Th>
            <Th align="right" className="xl:whitespace-normal">
              Working days
            </Th>
            {codes.map((c) => (
              <Th key={c.key} align="center" className="px-0.5 sm:px-0.5" title={c.label}>
                <span className="inline-flex h-5 min-w-7 items-center justify-center rounded px-1 text-[10px] font-bold" style={{ background: c.color, color: textOn(c.color) }}>
                  {c.code}
                </span>
              </Th>
            ))}
            <Th align="right" title="Present days (half-day codes count 0.5)">
              Present
            </Th>
            <Th align="right" title="Paid leave days">
              Leave
            </Th>
            <Th align="right" title="Loss-of-pay days, as payroll counts them">
              LOP
            </Th>
            <Th align="right">Late</Th>
            <Th align="right" title="Total hours worked">
              Hours
            </Th>
          </THead>
          <tbody>
            {rows.length === 0 && <EmptyRow colSpan={n + 7}>No staff match these filters.</EmptyRow>}
            {pageRows.map((r) => (
              <Tr key={r.userId}>
                <Td>
                  <PersonCell name={r.name} sub={[r.employeeId, r.department].filter(Boolean).join(" · ")} />
                </Td>
                <Td align="right">{r.summary.workingDays}</Td>
                {codes.map((c) => (
                  <Td key={c.key} align="center" className={cn("px-0.5 tabular sm:px-0.5", r.codes.counts[c.key] ? "font-semibold" : "text-subtle")}>
                    {num(r.codes.counts[c.key] ?? 0)}
                  </Td>
                ))}
                <Td align="right" className="font-semibold">
                  {num(r.codes.present)}
                </Td>
                <Td align="right">{num(r.codes.leave)}</Td>
                <Td align="right" className={r.codes.lop ? "font-semibold text-danger" : "text-muted"}>
                  {num(r.codes.lop)}
                </Td>
                <Td align="right" className={r.summary.lateCount ? "text-tone-amber" : "text-muted"}>
                  {r.summary.lateCount}
                </Td>
                <Td align="right" className="font-semibold">
                  {formatDuration(r.summary.workMinutes)}
                </Td>
              </Tr>
            ))}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr className="border-t-2 border-line bg-field text-[13px] font-semibold">
                <Td>Total · {rows.length} people</Td>
                <Td align="right">—</Td>
                {codes.map((c) => (
                  <Td key={c.key} align="center" className="px-0.5 tabular sm:px-0.5">
                    {num(codeTotals[c.key])}
                  </Td>
                ))}
                <Td align="right">{num(total.present)}</Td>
                <Td align="right">{num(total.leave)}</Td>
                <Td align="right">{num(total.lop)}</Td>
                <Td align="right">{total.late}</Td>
                <Td align="right">{formatDuration(total.minutes)}</Td>
              </tr>
            </tfoot>
          )}
        </TableWrap>
        <Pagination page={page} pageSize={PAGE_SIZE} total={rows.length} />
      </Card>
    </PageBody>
  );
}
