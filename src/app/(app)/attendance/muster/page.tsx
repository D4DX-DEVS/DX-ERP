import Link from "next/link";
import { forbidden } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ClearFilters, FilterBar, Pagination, SearchInput, SelectFilter } from "@/components/ui/filters";
import { Menu } from "@/components/ui/menu";
import { EmptyState, PageBody, PageHeader } from "@/components/ui/page";
import { Segmented } from "@/components/ui/tabs";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { codeViews, textOn } from "@/lib/domain/attendance-codes";
import { AttendanceCorrection } from "@/lib/models";
import { idParam, pageParam, PAGE_SIZE, param, type SearchParams } from "@/lib/query";
import { getSettings } from "@/lib/settings";
import { addMonths, fmtDate, monthKey, todayKey } from "@/lib/time";
import { MonthNav } from "../_components/month-nav";
import { MusterGrid, NoticeSwatch } from "../_components/muster-grid";
import { UPDATE_LEGEND, UpdatesGrid, UpdateSwatch } from "../_components/updates-grid";
import { updateMusterRows } from "../_lib/update-muster";
import { dailyUpdateScope } from "../../daily-updates/scope";
import { AttendanceTabs } from "../_components/tabs";
import { attendanceAccess } from "../_lib/access";
import { currentTime } from "../_lib/clock";
import { decidableFilter } from "../_lib/corrections";
import { musterRows } from "../_lib/muster";
import { validMonthParam } from "../_lib/params";
import { loadSummary } from "../_lib/register";

export const metadata = { title: "Muster roll" };

export default async function MusterRollPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const user = await requireUser();
  const access = await attendanceAccess(user);
  // HR and managers see their people; everyone else sees their own row.
  if (!access.canViewTeam && !access.staff) forbidden();
  const team = access.canViewTeam;
  const sp = await searchParams;
  const thisMonth = monthKey(currentTime());
  const maxMonth = addMonths(thisMonth, 1);
  const requested = validMonthParam(sp, "month") ?? thisMonth;
  const month = requested > maxMonth ? maxMonth : requested;
  const q = team ? param(sp, "q") : "";
  const dept = team ? idParam(sp, "dept") : undefined;
  const page = pageParam(sp);
  const today = todayKey();
  // Two registers on one roll: attendance codes (check-ins, leave, holidays) or daily updates posted / not posted.
  const view = param(sp, "view") === "updates" ? "updates" : "codes";

  const [{ rows, departments, monthDays }, pendingCorrections, settings] = await Promise.all([
    loadSummary(access, { month, q, dept, selfId: access.staff ? user._id : undefined }),
    access.canDecide ? db().$count(AttendanceCorrection, and(eq(AttendanceCorrection.status, "pending"), decidableFilter(user, access))) : Promise.resolve(0),
    getSettings(),
  ]);
  const codes = codeViews(settings.attendanceCodes);
  const canMark = access.manage;
  const pageRows = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const [{ balances, rows: gridRows }, updateRows, updateScope] = await Promise.all([
    view === "codes" ? musterRows(pageRows, settings, today) : Promise.resolve({ balances: [], rows: [] }),
    view === "updates" ? updateMusterRows(pageRows, month, settings, today) : Promise.resolve([]),
    view === "updates" ? dailyUpdateScope(user) : Promise.resolve(null),
  ]);
  const exportHref = (format: string) => {
    const p = new URLSearchParams({ format, month });
    if (view === "updates") p.set("view", "updates");
    if (q) p.set("q", q);
    if (dept) p.set("dept", dept);
    return `/attendance/muster/export?${p.toString()}`;
  };
  const viewHref = (v: "codes" | "updates") => {
    const p = new URLSearchParams({ month });
    if (v === "updates") p.set("view", "updates");
    if (q) p.set("q", q);
    if (dept) p.set("dept", dept);
    return `/attendance/muster?${p.toString()}`;
  };
  const days = monthDays.map((d) => ({ date: d.date, day: d.date.slice(8), dow: fmtDate(d.date, "EEE").toUpperCase(), off: !d.working, holiday: d.holiday, today: d.date === today }));
  const monthLabel = `01 – ${monthDays.length} ${fmtDate(`${month}-01`, "MMMM yyyy")}`;

  return (
    // Full width (not the usual 1280px column), so the whole month fits on wide screens.
    <PageBody className="max-w-none">
      <PageHeader
        overline={access.viewAll ? "Time · HR view" : team ? "Time · Your team" : "Time"}
        title="Muster roll"
        description={
          view === "updates"
            ? `${fmtDate(`${month}-01`, "MMMM yyyy")} · daily updates posted and missed per working day; leave, absences and weekly offs are not expected`
            : `${fmtDate(`${month}-01`, "MMMM yyyy")} · ${canMark ? "click a half day to mark it with a code" : "your codes per day, first and second half"}; unmarked days fill in from check-ins, leave and holidays`
        }
        actions={
          <>
            <MonthNav basePath="/attendance/muster" month={month} maxMonth={maxMonth} params={{ q, dept, view: view === "updates" ? "updates" : "" }} />
            {/* Admins (HR view) download the whole filtered register, not just this page. */}
            {access.viewAll && (
              <Menu
                trigger={
                  <Button variant="secondary" icon={<Download className="size-4" />}>
                    Download
                  </Button>
                }
                items={
                  view === "updates"
                    ? [
                        { label: "Excel (XLSX)", href: exportHref("xlsx"), external: true },
                        { label: "CSV", href: exportHref("csv"), external: true },
                      ]
                    : [
                        { label: "Excel (XLSX)", href: exportHref("xlsx"), external: true },
                        { label: "PDF", href: exportHref("pdf"), external: true },
                      ]
                }
              />
            )}
          </>
        }
      />
      <AttendanceTabs active="muster" access={access} pendingCorrections={pendingCorrections} />

      <Segmented
        items={[
          { href: viewHref("codes"), label: "Check-in register", active: view === "codes" },
          { href: viewHref("updates"), label: "Daily updates", active: view === "updates" },
        ]}
        className="self-start"
      />

      {view === "updates" ? (
        <Card className="px-4 py-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {UPDATE_LEGEND.map((l) => (
              <span key={l.state} className="inline-flex items-center gap-1.5 text-xs text-ink">
                <UpdateSwatch state={l.state} />
                {l.label}
              </span>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-muted">
            One row per person. A working day without an update counts as missed; leave, absences, weekly offs and holidays don&apos;t. Staff with a special policy (SP) follow their own weekly offs. LWD = last working day of someone who resigned.
          </p>
        </Card>
      ) : (
        <Card className="px-4 py-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {codes
              .filter((c) => c.active)
              .map((c) => (
                <span key={c.key} className="inline-flex items-center gap-1.5 text-xs text-ink">
                  <span className="inline-flex h-5 min-w-8 items-center justify-center rounded px-1 text-[10.5px] font-bold" style={{ background: c.color, color: textOn(c.color) }}>
                    {c.code}
                  </span>
                  {c.label}
                </span>
              ))}
            <span className="inline-flex items-center gap-1.5 text-xs text-ink">
              <NoticeSwatch />
              Notice period
            </span>
            {can(user, "settings.manage") && (
              <Link href="/settings?section=attendance-codes" className="ml-auto text-xs font-semibold text-brand-600 hover:underline">
                Manage codes
              </Link>
            )}
          </div>
          <p className="mt-2 text-[11px] text-muted">
            Two rows per person: first half and second half of the day. A notch in the corner means an admin marked the day; others are automatic. Red columns are weekly offs and holidays.
            SP = special policy: the person&apos;s own weekly offs and hours fill their row. LWD = last working day of someone who resigned; the days after it are blank and they leave the roll from the next month.
            NP = notice period: amber bands mark the days from the resignation date up to the day before the last working day; the codes are unchanged.
          </p>
        </Card>
      )}

      <Card>
        {team && (
          <div className="flex flex-wrap items-center gap-2 border-b border-line-soft px-4 py-3">
            <FilterBar>
              <SearchInput placeholder="Search people" />
              <SelectFilter param="dept" label="Department" allLabel="All departments" options={departments.map((d) => ({ value: d.id, label: d.name }))} />
              <ClearFilters keep={["month", "view"]} />
            </FilterBar>
            <span className="ml-auto text-xs text-muted">{rows.length} people</span>
          </div>
        )}
        {rows.length === 0 ? (
          <EmptyState title="No staff to show" description={access.viewAll ? "No active staff match these filters." : "Nobody reports to you, or no one matches these filters."} />
        ) : (
          <div className="p-1.5 sm:p-2">
            {view === "updates" ? (
              <UpdatesGrid
                company={settings.company.name}
                monthLabel={monthLabel}
                days={days}
                rows={updateRows}
                selfId={user._id}
                canOpenOthers={Boolean(updateScope?.hasTeam)}
                firstNo={(page - 1) * PAGE_SIZE + 1}
              />
            ) : (
              <MusterGrid
                company={settings.company.name}
                monthLabel={monthLabel}
                days={days}
                rows={gridRows}
                balances={balances}
                codes={codes}
                canMark={canMark}
                selfId={user._id}
                firstNo={(page - 1) * PAGE_SIZE + 1}
              />
            )}
          </div>
        )}
        {team && <Pagination page={page} pageSize={PAGE_SIZE} total={rows.length} />}
      </Card>
    </PageBody>
  );
}
