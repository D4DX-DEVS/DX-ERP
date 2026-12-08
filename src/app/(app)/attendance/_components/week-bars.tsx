"use client";

import { fmtDate, formatDuration } from "@/lib/time";
import { useLiveMinutes } from "./live-duration";

export type WeekBarDay = { date: string; total: number | null; official: number; future: boolean; isToday: boolean };

/** This week with `extra` live minutes added to today's total (when today has a check-in). */
export function withLiveToday(week: WeekBarDay[], extra: number): WeekBarDay[] {
  return extra > 0 ? week.map((d) => (d.isToday && d.total !== null ? { ...d, total: d.total + extra } : d)) : week;
}

/**
 * Office hours (blue) and official movement time (light blue) per working day of this week. Today's row keeps counting
 * up while `running`, in step with `LiveDuration`; `renderedAt` is the server render time (epoch ms).
 */
export function WeekBars({ week, target, renderedAt, running }: { week: WeekBarDay[]; target: number; renderedAt: number; running: boolean }) {
  const days = withLiveToday(week, useLiveMinutes(renderedAt, running));
  const scale = Math.max(target, ...days.map((w) => w.total ?? 0), 1);
  return (
    <>
      {days.map((d) => (
        <div key={d.date} className="flex items-center gap-3 text-xs sm:gap-3.5 sm:text-[13px]">
          <span className={d.isToday ? "w-8 font-bold text-brand-600" : "w-8 font-medium text-ink-2"} title={fmtDate(d.date)}>
            {fmtDate(d.date, "EEE")}
          </span>
          <span className="flex h-[9px] min-w-0 flex-1 overflow-hidden rounded-full bg-track" role="img" aria-label={d.total ? `${formatDuration(d.total)} worked` : "No hours"}>
            {d.total ? (
              <>
                <span className="h-full rounded-full bg-linear-to-r from-[#2f6bff] to-[#1747c8]" style={{ width: `${((d.total - d.official) / scale) * 100}%` }} />
                {d.official > 0 && <span className="h-full bg-[#c9d8fb]" style={{ width: `${(d.official / scale) * 100}%` }} />}
              </>
            ) : null}
          </span>
          <span className="w-[62px] text-right text-ink-2 tabular">{d.total ? formatDuration(d.total) : d.future ? "" : "—"}</span>
        </div>
      ))}
      <div className="mt-0.5 flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-2">
        <span className="flex items-center gap-1.5">
          <span className="size-[9px] rounded-full bg-brand-500" />
          In office
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-[9px] rounded-full bg-[#c9d8fb]" />
          Official movement
        </span>
      </div>
    </>
  );
}
