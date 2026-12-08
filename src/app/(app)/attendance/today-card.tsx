import { cache } from "react";
import Link from "next/link";
import { and, eq, gte, lte, ne } from "drizzle-orm";
import { BarChart3, CalendarDays } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import type { Tone } from "@/lib/config-defaults";
import { db } from "@/lib/db";
import { Attendance, Movement } from "@/lib/models";
import { settingsFor } from "@/lib/domain/staff-policy";
import { getSettings } from "@/lib/settings";
import { inList } from "@/lib/sql";
import { addDays, fmtTime, formatDuration, hmToMinutes, isWorkingWeekday, minutesBetween, todayKey, weekStart } from "@/lib/time";
import { LiveDuration, LiveProgress } from "./_components/live-duration";
import { WeekBars } from "./_components/week-bars";
import { WeekTotalBody } from "./_components/week-total";
import { CheckInOutButton, TodayActions } from "./_components/today-actions";
import { currentTime } from "./_lib/clock";
import { classifyDay, dayChipInfo, provisionalWork } from "./_lib/day";
import { loadToday, todayState } from "./_lib/today";

function minutesToHm(total: number): string {
  const t = ((total % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

/**
 * Today's attendance and this week's hours for one person. Cached per request, so the Today card and the dashboard's
 * week cards share one set of queries.
 */
const loadAttendanceDay = cache(async (userId: string) => {
  const company = await getSettings();
  const now = currentTime();
  const today = todayKey();
  const from = weekStart(today);
  const to = addDays(from, 6);

  const [t, weekAtt, weekMoves] = await Promise.all([
    loadToday(userId),
    db()
      .select({ date: Attendance.date, checkIn: Attendance.checkIn, checkOut: Attendance.checkOut, workMinutes: Attendance.workMinutes })
      .from(Attendance)
      .where(and(eq(Attendance.user, userId), gte(Attendance.date, from), lte(Attendance.date, to))),
    db()
      .select({
        date: Movement.date,
        status: Movement.status,
        official: Movement.official,
        durationMinutes: Movement.durationMinutes,
        outTime: Movement.outTime,
      })
      .from(Movement)
      .where(
        and(
          eq(Movement.user, userId),
          gte(Movement.date, from),
          lte(Movement.date, to),
          inList(Movement.status, ["out", "returned"]),
          ne(Movement.approvalStatus, "rejected"),
        ),
      ),
  ]);
  const { att, openMovement, holiday } = t;
  // A special policy (own week and hours) replaces the company's for this person.
  const settings = settingsFor(company, t.policy);
  const a = settings.attendance;

  const { state, note, leaveToday } = todayState(t, settings);
  const cls = classifyDay({ date: today, today, now, att, leave: leaveToday, holiday: Boolean(holiday), settings });

  const open = Boolean(att?.checkIn && !att.checkOut);
  const onBreak = open && Boolean(att?.breaks.some((b) => !b.end));
  const todayMoves = weekMoves.filter((m) => m.date === today);
  const worked = att?.checkIn ? (att.checkOut ? att.workMinutes : provisionalWork({ date: today, checkIn: att.checkIn, checkOut: null, breaks: att.breaks }, todayMoves, settings, now)) : 0;
  const clockStopped =
    onBreak ||
    Boolean(openMovement && (openMovement.official ? !a.officialMovementCountsAsWork : a.personalMovementDeducted));
  const running = open && !clockStopped;

  const breakSoFar = (att?.breaks ?? []).reduce((s, b) => s + minutesBetween(b.start, b.end ?? now), 0);
  const expectedOut = att?.checkIn ? new Date(att.checkIn.getTime() + (a.fullDayMinutes + breakSoFar) * 60_000) : null;
  const graceEnd = minutesToHm(hmToMinutes(a.officeStart) + a.graceMinutes);

  // Primary status chip (design: "Present · on time") + presence chip (In office / Out / On break / Checked out).
  let primary: { label: string; tone: Tone };
  if (att?.checkIn && att.late && (cls.key === "in_progress" || cls.key === "late")) primary = { label: `Late · ${att.lateMinutes}m`, tone: "amber" };
  else if (att?.checkIn && (cls.key === "in_progress" || cls.key === "present")) primary = { label: "Present · on time", tone: "green" };
  else primary = dayChipInfo(cls.key);

  let presence: { label: string; tone: Tone } | null = null;
  if (openMovement?.outTime) presence = { label: `Out · ${openMovement.official ? openMovement.categoryLabel : "movement"} since ${fmtTime(openMovement.outTime)}`, tone: "orange" };
  else if (onBreak) presence = { label: "On break", tone: "amber" };
  else if (open) presence = { label: "In office", tone: "blue" };
  else if (att?.checkOut) presence = { label: `Checked out ${fmtTime(att.checkOut)}`, tone: "gray" };

  // This week: one row per working day, office hours vs official movement time.
  const weekAttByDate = new Map(weekAtt.map((r) => [r.date, r]));
  const week = Array.from({ length: 7 }, (_, i) => addDays(from, i))
    .filter((d) => isWorkingWeekday(d, a))
    .map((d) => {
      const rec = weekAttByDate.get(d);
      const dayMoves = weekMoves.filter((m) => m.date === d);
      let total: number | null = null;
      if (rec?.checkIn) {
        if (rec.checkOut) total = rec.workMinutes;
        else if (d === today) total = worked;
      }
      const official = a.officialMovementCountsAsWork ? dayMoves.filter((m) => m.official && m.status === "returned").reduce((s, m) => s + (m.durationMinutes ?? 0), 0) : 0;
      return { date: d, total, official: Math.min(official, total ?? 0), future: d > today, isToday: d === today };
    });

  return { a, att, state, note, holiday, cls, openMovement, worked, running, now, primary, presence, graceEnd, expectedOut, week };
});

/**
 * "Today" card (FRS §4.2, §7.1): status, check-in / check-out, worked so far, progress against the daily target and
 * the check-in / break / check-out buttons. With `showWeek` (Attendance page) it also lists this week's hours; the
 * dashboard shows those in `WeekHoursCard` instead.
 */
export async function TodayAttendanceCard({ userId, showWeek = true }: { userId: string; showWeek?: boolean }) {
  const { a, att, state, note, holiday, cls, openMovement, worked, running, now, primary, presence, graceEnd, expectedOut, week } = await loadAttendanceDay(userId);

  return (
    <Card className="flex h-full flex-wrap gap-6 p-4 sm:p-5 lg:gap-7">
      <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="flex items-center gap-2.5 font-display text-[17px] font-semibold text-ink sm:text-lg">
            <CalendarDays className="size-5 text-brand-600 sm:size-[22px]" strokeWidth={1.8} aria-hidden />
            Today
          </h2>
          <Chip tone={primary.tone}>{primary.label}</Chip>
          {presence && (
            <Chip tone={presence.tone} dot={false}>
              {presence.label}
            </Chip>
          )}
          {state === "can_check_in" && (
            <div className="ml-auto">
              <CheckInOutButton state={state} qr={a.qrCheckIn} />
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-x-8 gap-y-3 sm:gap-x-11">
          <div>
            <div className="text-xs text-ink-2 sm:text-[13px]">Check-in</div>
            <div className="font-display text-2xl font-bold tabular sm:text-[28px]">{att?.checkIn ? fmtTime(att.checkIn) : <span className="text-subtle">—</span>}</div>
          </div>
          <div>
            <div className="text-xs text-ink-2 sm:text-[13px]">Check-out</div>
            <div className="font-display text-2xl font-bold tabular sm:text-[28px]">{att?.checkOut ? fmtTime(att.checkOut) : <span className="text-subtle">—</span>}</div>
          </div>
          <div>
            <div className="text-xs text-ink-2 sm:text-[13px]">{att?.checkOut ? "Worked" : "Worked so far"}</div>
            <div className="font-display text-2xl font-bold tabular sm:text-[28px]">
              {att?.checkIn ? <LiveDuration baseMinutes={worked} renderedAt={now.getTime()} running={running} /> : <span className="text-subtle">—</span>}
            </div>
          </div>
        </div>

        {att?.checkIn && (
          <div className="flex flex-col gap-2">
            <LiveProgress baseMinutes={worked} target={a.fullDayMinutes} renderedAt={now.getTime()} running={running} className="h-3" />
            <div className="flex flex-wrap justify-between gap-x-3 text-xs text-ink-2">
              <span>{fmtTime(att.checkIn)} in</span>
              <span>
                Target {formatDuration(a.fullDayMinutes)} · grace until {graceEnd}
              </span>
              <span>{att.checkOut ? `${fmtTime(att.checkOut)} out` : expectedOut ? `~${fmtTime(expectedOut)} out` : ""}</span>
            </div>
          </div>
        )}

        {state !== "can_check_in" && <TodayActions state={state} openMovementId={openMovement?._id} unavailableNote={note} qr={a.qrCheckIn} wide={!showWeek} />}
        {state === "can_check_in" && (holiday || cls.key === "weekend") && <p className="text-xs text-muted">Today is a {holiday ? "holiday" : "weekend"}. Check in only if you are working.</p>}
      </div>

      {showWeek && (
        <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-2.5 md:border-l md:border-line-soft md:pl-6">
          <div className="flex items-center justify-between">
            <div className="text-[13px] font-semibold text-ink-2">This week</div>
            <Link href="/attendance#month" className="text-xs font-semibold text-brand-600 hover:underline">
              Month view →
            </Link>
          </div>
          <WeekBars week={week} target={a.fullDayMinutes} renderedAt={now.getTime()} running={running} />
        </div>
      )}
    </Card>
  );
}

/** Dashboard: this week's hours per working day. */
export async function WeekHoursCard({ userId }: { userId: string }) {
  const { a, week, now, running } = await loadAttendanceDay(userId);
  return (
    <Card className="h-full">
      <CardHeader title="This week" icon={<CalendarDays />} href="/attendance#month" hrefLabel="Month view" />
      <CardBody className="flex flex-col gap-2.5">
        <WeekBars week={week} target={a.fullDayMinutes} renderedAt={now.getTime()} running={running} />
      </CardBody>
    </Card>
  );
}

/** Dashboard: this week's total hours as a ring (office share of the total), with office, official movement and target. */
export async function WeekTotalCard({ userId }: { userId: string }) {
  const { a, week, now, running } = await loadAttendanceDay(userId);
  return (
    <Card className="h-full">
      <CardHeader title="Week total" icon={<BarChart3 />} />
      <WeekTotalBody week={week} fullDayMinutes={a.fullDayMinutes} renderedAt={now.getTime()} running={running} />
    </Card>
  );
}
