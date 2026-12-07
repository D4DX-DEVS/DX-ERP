import type { Metadata } from "next";
import { Suspense } from "react";
import { CalendarDays, CalendarPlus, FileBarChart } from "lucide-react";
import { can, canAny, isInternLike, isStaff, requireUser, type CurrentUser } from "@/lib/auth/session";
import { param, withParams, type SearchParams } from "@/lib/query";
import { fmtLongDate, greeting } from "@/lib/time";
import { ButtonLink } from "@/components/ui/button";
import { PageBody, PageHeader } from "@/components/ui/page";
import { Segmented } from "@/components/ui/tabs";
import { CurrentMovementCard } from "@/app/(app)/movement/current-movement-card";
import { TodayCheckButton } from "@/app/(app)/attendance/check-in-button";
import { TodayAttendanceCard, WeekHoursCard, WeekTotalCard } from "@/app/(app)/attendance/today-card";
import { isReportingManager } from "./_lib/queries";
import { FinanceChartCard, MonthGlanceCard } from "./_components/org-finance";
import { ApprovalsCard, HeadcountCard, OutsideCard, PresentCard } from "./_components/org-kpis";
import { OutOfOfficeCard, WaitingCard } from "./_components/org-movement";
import { OperationalSummaryCard, summaryAccess } from "./_components/org-summary";
import { OverdueTasksCard, PipelineCard, ProjectsCard } from "./_components/org-work";
import { AnnouncementsCard, LatestNotificationsCard, LeaveCard, MyMovementsCard, MyTasksCard, TimesheetWeekCard } from "./_components/personal";
import { FeedbackCard, InternAttendanceCard, InternshipCard, InternTasksCard, LearningCard, MentorCard } from "./_components/intern";
import { ProfileCompletionNudge } from "./_components/profile-nudge";
import { Widget } from "./_components/widget";
import { WidgetBoundary } from "./_components/widget-boundary";

export const metadata: Metadata = { title: "Dashboard" };

type View = "personal" | "org";

const APPROVAL_PERMISSIONS = ["leave.approve", "movement.approve", "attendance.approve", "expenses.approve", "timesheets.approve", "payroll.approve"] as const;

/** Grids that fill the row with however many cards the viewer is allowed to see (literal classes so Tailwind finds them). */
const FLUID_KPI = "grid gap-4 sm:gap-5 [grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr))]";
const FLUID_CARDS = "grid gap-4 sm:gap-5 [grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr))]";
/** Two cards side by side that wrap to one column when the wider one would get narrower than its basis (design rows). */
const PAIR = "flex flex-wrap items-stretch gap-4 sm:gap-5";

/** Today + current movement, then this week's hours and total — the top of every staff dashboard. */
function MyDayRows({ user }: { user: CurrentUser }) {
  return (
    <>
      <div className={PAIR}>
        <Widget title="Today's attendance" className="flex-[1.65_1_520px]" tall>
          <TodayAttendanceCard userId={user.id} showWeek={false} />
        </Widget>
        <Widget title="Current movement" className="flex-[1_1_340px]">
          <CurrentMovementCard userId={user.id} />
        </Widget>
      </div>
      <div className={PAIR}>
        <Widget title="This week" className="flex-[1.1_1_400px]" tall>
          <WeekHoursCard userId={user.id} />
        </Widget>
        <Widget title="Week total" className="flex-[1_1_400px]" tall>
          <WeekTotalCard userId={user.id} />
        </Widget>
      </div>
    </>
  );
}

function PersonalView({ user }: { user: CurrentUser }) {
  return (
    <>
      <MyDayRows user={user} />
      <div className={PAIR}>
        <Widget title="My tasks" className="flex-[1.1_1_400px]" tall>
          <MyTasksCard user={user} />
        </Widget>
        <Widget title="Leave balance" className="flex-[1_1_400px]" tall>
          <LeaveCard user={user} />
        </Widget>
      </div>
      <div className="grid gap-4 sm:gap-5 xl:grid-cols-3">
        <Widget title="This week's timesheet" tall>
          <TimesheetWeekCard userId={user.id} />
        </Widget>
        <Widget title="My movements" tall>
          <MyMovementsCard userId={user.id} />
        </Widget>
        <Widget title="Latest notifications" className="xl:row-span-2">
          <LatestNotificationsCard userId={user.id} />
        </Widget>
        <Widget title="Announcements" className="xl:col-span-2">
          <AnnouncementsCard user={user} />
        </Widget>
      </div>
    </>
  );
}

function InternView({ user }: { user: CurrentUser }) {
  return (
    <>
      <MyDayRows user={user} />
      <div className="grid gap-4 sm:gap-5 lg:grid-cols-3">
        <Widget title="Internship progress" className="lg:col-span-2" tall>
          <InternshipCard userId={user.id} />
        </Widget>
        <Widget title="Mentor">
          <MentorCard userId={user.id} />
        </Widget>
      </div>
      <div className="grid gap-4 sm:gap-5 lg:grid-cols-3">
        <Widget title="Attendance this month" tall>
          <InternAttendanceCard userId={user.id} />
        </Widget>
        <Widget title="Tasks & submissions" className="lg:col-span-2" tall>
          <InternTasksCard user={user} />
        </Widget>
      </div>
      <div className="grid gap-4 sm:gap-5 lg:grid-cols-2">
        <Widget title="Learning" tall>
          <LearningCard user={user} />
        </Widget>
        <Widget title="Latest feedback" tall>
          <FeedbackCard userId={user.id} />
        </Widget>
      </div>
      <div className="grid gap-4 sm:gap-5 lg:grid-cols-2">
        <Widget title="Announcements">
          <AnnouncementsCard user={user} />
        </Widget>
        <Widget title="Latest notifications">
          <LatestNotificationsCard userId={user.id} />
        </Widget>
      </div>
      <Widget title="My movements" tall>
        <MyMovementsCard userId={user.id} />
      </Widget>
    </>
  );
}

function OrgView({ user, canApprove }: { user: CurrentUser; canApprove: boolean }) {
  const sees = {
    headcount: can(user, "staff.view"),
    present: can(user, "attendance.view_all"),
    movements: can(user, "movement.view_all"),
    finance: can(user, "invoices.view"),
    projects: can(user, "projects.view_all"),
    crm: can(user, "crm.view"),
    tasks: can(user, "tasks.view_all"),
  };
  const summary = Object.values(summaryAccess(user)).some(Boolean);
  const hasKpis = sees.headcount || sees.present || sees.movements || canApprove;
  const hasWork = sees.projects || sees.crm || sees.tasks;
  const hasMovementRow = sees.movements || canApprove;

  return (
    <>
      {hasKpis && (
        <div className={FLUID_KPI}>
          {sees.headcount && (
            <Widget title="Headcount">
              <HeadcountCard />
            </Widget>
          )}
          {sees.present && (
            <Widget title="Present today">
              <PresentCard />
            </Widget>
          )}
          {sees.movements && (
            <Widget title="Outside the office">
              <OutsideCard />
            </Widget>
          )}
          {canApprove && (
            <Widget title="Pending approvals">
              <ApprovalsCard user={user} />
            </Widget>
          )}
        </div>
      )}

      {sees.finance && (
        <div className="grid gap-4 sm:gap-5 lg:grid-cols-3">
          <Widget title="Finance chart" className="lg:col-span-2" tall>
            <FinanceChartCard showBills={can(user, "bills.manage")} />
          </Widget>
          <Widget title="Month at a glance" tall>
            <MonthGlanceCard showBills={can(user, "bills.manage")} />
          </Widget>
        </div>
      )}

      {hasMovementRow && (
        <div className="grid gap-4 sm:gap-5 lg:grid-cols-5">
          {sees.movements && (
            <Widget title="Out of office now" className={canApprove ? "lg:col-span-3" : "lg:col-span-5"} tall>
              <OutOfOfficeCard showPersonal={can(user, "movement.view_personal")} />
            </Widget>
          )}
          {canApprove && (
            <Widget title="Waiting for you" className={sees.movements ? "lg:col-span-2" : "lg:col-span-5"} tall>
              <WaitingCard user={user} />
            </Widget>
          )}
        </div>
      )}

      {hasWork && (
        <div className={FLUID_CARDS}>
          {sees.projects && (
            <Widget title="Projects" tall>
              <ProjectsCard />
            </Widget>
          )}
          {sees.crm && (
            <Widget title="Clients & pipeline" tall>
              <PipelineCard user={user} />
            </Widget>
          )}
          {sees.tasks && (
            <Widget title="Overdue tasks" tall>
              <OverdueTasksCard />
            </Widget>
          )}
        </div>
      )}

      {summary && (
        <Widget title="Operational summary" tall>
          <OperationalSummaryCard user={user} />
        </Widget>
      )}
    </>
  );
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const user = await requireUser();
  const sp = await searchParams;

  const staff = isStaff(user);
  const intern = isInternLike(user);
  const manager = await isReportingManager(user.id);
  const canApprove = manager || canAny(user, [...APPROVAL_PERMISSIONS]);
  const orgWidgets = canAny(user, ["staff.view", "attendance.view_all", "movement.view_all", "invoices.view", "projects.view_all", "crm.view", "tasks.view_all"]) || Object.values(summaryAccess(user)).some(Boolean);
  const hasOrg = orgWidgets || canApprove;

  // Staff see their own day; people with organisation-wide access can also switch to the overview.
  const tabs = staff && hasOrg;
  const preferOrg = can(user, "attendance.view_all") || can(user, "movement.view_all") || can(user, "invoices.view");
  const requested = param(sp, "view");
  const view: View = !staff ? "org" : !hasOrg ? "personal" : requested === "personal" || requested === "org" ? requested : preferOrg ? "org" : "personal";

  const firstName = user.name.trim().split(/\s+/)[0] ?? user.name;
  const subtitle = staff ? [user.designationName ?? user.roleName, user.employeeId].filter(Boolean).join(" · ") : "Super admin";

  return (
    <PageBody>
      <PageHeader
        overline={
          <span className="flex items-center gap-2 font-semibold text-ink">
            <CalendarDays className="size-4 text-brand-600" aria-hidden />
            {fmtLongDate()}
          </span>
        }
        title={
          <>
            {greeting()}, {firstName}{" "}
            <span aria-hidden>👋</span>
          </>
        }
        description={<span className="text-ink-2">{subtitle}</span>}
        actions={
          <>
            {staff && (
              <>
                <Suspense fallback={null}>
                  <TodayCheckButton userId={user.id} />
                </Suspense>
                {view === "personal" && (
                  <ButtonLink href="/leave" variant="secondary" icon={<CalendarPlus className="size-4" aria-hidden />}>
                    Apply for leave
                  </ButtonLink>
                )}
              </>
            )}
            {can(user, "reports.view") && view === "org" && (
              <ButtonLink href="/reports" variant={staff ? "secondary" : "primary"} icon={<FileBarChart className="size-4" aria-hidden />}>
                Reports
              </ButtonLink>
            )}
          </>
        }
      />

      {staff && (
        <WidgetBoundary title="Profile completion">
          <Suspense fallback={null}>
            <ProfileCompletionNudge userId={user.id} />
          </Suspense>
        </WidgetBoundary>
      )}

      {tabs && (
        <Segmented
          className="self-start"
          items={[
            { href: withParams("/dashboard", sp, { view: "personal" }), label: "My day", active: view === "personal" },
            { href: withParams("/dashboard", sp, { view: "org" }), label: "Organisation", active: view === "org" },
          ]}
        />
      )}

      {view === "org" ? <OrgView user={user} canApprove={canApprove} /> : intern ? <InternView user={user} /> : <PersonalView user={user} />}
    </PageBody>
  );
}
