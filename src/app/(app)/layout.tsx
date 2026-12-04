import { and, eq, ne, sql, type SQL } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import { can, isStaff, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { CertificateRequest, CompOffClaim, Expense, LeaveRequest, Movement, Notification, Resignation, Task, User } from "@/lib/models";
import { buildNav } from "@/lib/nav";
import { presenceFor } from "@/lib/presence";
import { getSettings } from "@/lib/settings";
import { inList, jsonPath, notInList } from "@/lib/sql";
import { keysInCategories, taskFilter, TASK_CLOSED_CATEGORIES } from "@/lib/work-access";
import { assignedToTaskOrSubtask, topLevelTask } from "./tasks/_components/task-query";
import { Sidebar, Rail } from "@/components/shell/sidebar";
import { Topbar } from "@/components/shell/topbar";
import { TabBar } from "@/components/shell/tab-bar";
import { NavigationTracker } from "@/components/ui/back-link";
import { RowLinks } from "@/components/ui/row-links";
import type { Presence, ShellUser } from "@/components/shell/types";
import { ProfileReminder } from "@/components/shell/profile-reminder";
import { missingForCertificate } from "./staff/_lib/completion";
import { loadProfileCompletion } from "./staff/_lib/completion-data";

/** Scalar `select count(*)` subquery, so every shell count comes back in a single D1 round trip. */
const countOf = (table: SQLiteTable, where: SQL | undefined) => sql<number>`(select count(*) from ${table} where ${where ?? sql`1`})`.mapWith(Number);
const zero = sql<number>`0`;

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [settings, visibleTasks] = await Promise.all([getSettings(), taskFilter(user)]);
  const me = user._id;
  const awaitingApproval = inList(Movement.approvalStatus, ["pending", "correction_requested"]);

  // The shell's badges and nav flags are all counts: fetch them together (one query, run against the user's own row).
  const [counts] = await db()
    .select({
      reports: countOf(User, eq(User.reportingManager, me)),
      mentees: countOf(User, eq(jsonPath(User.internship, "mentor"), me)),
      unread: countOf(Notification, and(eq(Notification.user, me), eq(Notification.read, false))),
      movementPending: countOf(Movement, can(user, "movement.approve") ? and(awaitingApproval, ne(Movement.user, me)) : and(awaitingApproval, eq(Movement.approver, me))),
      leavePendingMgr: countOf(LeaveRequest, and(eq(LeaveRequest.status, "pending_manager"), eq(LeaveRequest.manager, me))),
      leavePendingHr: can(user, "leave.approve") ? countOf(LeaveRequest, and(eq(LeaveRequest.status, "pending_hr"), ne(LeaveRequest.user, me))) : zero,
      compOffPending: countOf(CompOffClaim, and(eq(CompOffClaim.status, "pending"), can(user, "leave.approve") ? ne(CompOffClaim.user, me) : eq(CompOffClaim.manager, me))),
      // Same tasks as Tasks → "Assigned to me" (top-level, visible, open), so the badge drops as soon as one is closed.
      myOpenTasks: countOf(Task, and(visibleTasks, topLevelTask(), assignedToTaskOrSubtask(me), notInList(Task.status, keysInCategories(settings.taskStatuses, TASK_CLOSED_CATEGORIES)))),
      expensesPending: can(user, "expenses.approve") ? countOf(Expense, and(eq(Expense.status, "submitted"), ne(Expense.user, me))) : zero,
      // HR's exit desk: resignations and experience-certificate requests awaiting a decision.
      resignationsPending: can(user, "staff.edit") ? countOf(Resignation, and(eq(Resignation.status, "pending"), ne(Resignation.user, me))) : zero,
      certificatesPending: can(user, "staff.edit") ? countOf(CertificateRequest, and(eq(CertificateRequest.status, "pending"), ne(CertificateRequest.user, me))) : zero,
      // The person's own row, for the profile-completion reminder.
      personType: User.personType,
      photo: User.photo,
      phone: User.phone,
      whatsapp: User.whatsapp,
      personalEmail: User.personalEmail,
      dob: User.dob,
      gender: User.gender,
      bloodGroup: User.bloodGroup,
      address: User.address,
      emergencyContact: User.emergencyContact,
      department: User.department,
      designation: User.designation,
      joiningDate: User.joiningDate,
      reportingManager: User.reportingManager,
      reportsToSelf: User.reportsToSelf,
      internship: User.internship,
    })
    .from(User)
    .where(eq(User._id, me))
    .limit(1);
  const {
    reports = 0,
    mentees = 0,
    unread = 0,
    movementPending = 0,
    leavePendingMgr = 0,
    leavePendingHr = 0,
    compOffPending = 0,
    myOpenTasks = 0,
    expensesPending = 0,
    resignationsPending = 0,
    certificatesPending = 0,
  } = counts ?? {};

  const sections = buildNav({
    user,
    isManager: reports > 0,
    isMentor: mentees > 0,
    badges: {
      movement: { count: movementPending, tone: "alert" },
      leave: { count: leavePendingMgr + leavePendingHr + compOffPending },
      tasks: { count: myOpenTasks },
      expenses: { count: expensesPending },
      staff: { count: resignationsPending + certificatesPending, tone: "alert" },
    },
  });

  const staff = isStaff(user);
  // Staff with an incomplete profile (their own part: personal details, emergency contact, documents, education, bank)
  // see a reminder on every page.
  const [presence, completion] = await Promise.all([
    staff ? presenceFor(user.id) : Promise.resolve<Presence>({ state: "none", label: "" }),
    staff && !user.isSuperAdmin && counts && counts.personType !== "admin" ? loadProfileCompletion({ _id: me, ...counts }, settings) : Promise.resolve(null),
  ]);
  const missing = completion ? missingForCertificate(completion) : [];
  const shellUser: ShellUser = {
    id: user.id,
    name: user.name,
    email: user.email,
    photo: user.photo,
    roleName: user.roleName,
    employeeId: user.employeeId,
    title: user.designationName ?? user.roleName,
    isStaff: staff,
  };


  return (
    <div className="flex min-h-dvh">
      <Sidebar sections={sections} user={shellUser} />
      <Rail sections={sections} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar user={shellUser} presence={presence} unread={unread} />
        <main id="main" className="flex-1">
          {completion && missing.length > 0 && (
            <ProfileReminder pct={completion.pct} missing={missing.map((m) => m.label)} emergency={missing.some((m) => m.label === "Emergency contact")} />
          )}
          {children}
        </main>
      </div>
      <TabBar sections={sections} user={shellUser} />
      <NavigationTracker />
      <RowLinks />
    </div>
  );
}
