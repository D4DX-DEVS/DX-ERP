import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { KIND_VALUES, type CodeTally, type CodeView } from "@/lib/domain/attendance-codes";
import type { Tone } from "@/lib/config-defaults";
import { TONE_CLASSES } from "@/lib/status";
import { fmtDate, formatDuration, weekday } from "@/lib/time";
import { dayChipInfo, type DayKey } from "../_lib/day";
import type { LogDay } from "../_lib/month";
import { CodeBadge, DayCodes } from "./code-mark";
import { LiveDuration } from "./live-duration";

/** Calendar cell appearance per day status (design: Present / Late / Leave / Missing check-out / Holiday-weekend). */
function cellTone(key: DayKey): string {
  if (key === "weekend" || key === "holiday") return "bg-ground text-subtle";
  if (key === "upcoming" || key === "not_checked_in") return "border border-dashed border-line-strong bg-white text-subtle";
  const t = TONE_CLASSES[dayChipInfo(key).tone];
  return cn(t.bg, t.fg);
}

/** Calendar colour of a day an admin marked: it follows the code(s) — both halves — not the check-ins. */
function markedTone(views: CodeView[]): string {
  const v = views.map((c) => KIND_VALUES[c.kind]);
  const avg = (k: "present" | "leave" | "lop") => v.reduce((t, x) => t + x[k], 0) / v.length;
  const tone: Tone | null = avg("lop") >= 1 ? "red" : avg("lop") > 0 ? "amber" : avg("leave") > 0 ? "blue" : avg("present") > 0 ? "green" : null;
  if (!tone) return "bg-ground text-subtle";
  const t = TONE_CLASSES[tone];
  return cn(t.bg, t.fg);
}

function cellNote(d: LogDay): ReactNode {
  switch (d.cls.key) {
    case "present":
    case "late":
    case "early":
    case "half_day":
      return d.worked ? formatDuration(d.worked) : "";
    case "in_progress":
      if (d.runningAt !== null) return <LiveDuration baseMinutes={d.worked ?? 0} renderedAt={d.runningAt} running />;
      return d.worked ? formatDuration(d.worked) : "In";
    case "on_leave":
    case "half_leave":
      return "Leave";
    case "absent":
      return "Absent";
    case "missing_checkout":
      return "No out";
    case "holiday":
      return "Holiday";
    default:
      return "";
  }
}

const LEGEND = [
  ["Present", "green"],
  ["Late", "amber"],
  ["Leave", "blue"],
  ["Missing check-out", "orange"],
  ["Absent", "red"],
  ["Holiday / weekend", "gray"],
] as const;

export function CalendarLegend() {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-2" aria-hidden>
      {LEGEND.map(([label, tone]) => (
        <span key={label} className="flex items-center gap-1.5">
          <span className={cn("size-2.5 rounded-[3px]", TONE_CLASSES[tone].dot)} />
          {label}
        </span>
      ))}
      <span className="flex items-center gap-1.5">
        <span className="size-2.5 rounded-[3px] border-2 border-[#F59E0B] bg-white" />
        Notice period
      </span>
    </div>
  );
}

/** Days per attendance code this month (elapsed days), with the loss-of-pay total payroll will use. */
export function CodeTotals({ codes, tally }: { codes: CodeView[]; tally: CodeTally }) {
  const used = codes.filter((c) => tally.counts[c.key]);
  if (used.length === 0) return null;
  const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line-soft pt-3 text-xs text-ink">
      {used.map((c) => (
        <span key={c.key} className="inline-flex items-center gap-1.5" title={c.label}>
          <CodeBadge view={c} className="h-5" />
          <span className="font-semibold tabular">{tally.counts[c.key]}</span>
          <span className="text-muted max-sm:sr-only">{c.label}</span>
        </span>
      ))}
      <span className={cn("ml-auto font-semibold", tally.lop ? "text-danger" : "text-muted")}>Loss of pay: {num(tally.lop)} {tally.lop === 1 ? "day" : "days"}</span>
    </div>
  );
}

/**
 * Month grid (Sunday first, like a wall calendar) of classified days; each cell shows hours worked, leave, holiday or
 * absence, plus the day's muster-roll code when `codes` is given (a corner notch = marked by an admin).
 */
export function MonthCalendar({ days, today, codes }: { days: LogDay[]; today: string; codes?: CodeView[] }) {
  if (days.length === 0) return null;
  const lead = weekday(days[0].date);
  const byKey = new Map((codes ?? []).map((c) => [c.key, c]));
  return (
    <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
      {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
        <span key={d} className="py-1 text-center text-xs font-semibold text-muted">
          {d}
        </span>
      ))}
      {Array.from({ length: lead }, (_, i) => (
        <span key={`b${i}`} />
      ))}
      {days.map((d) => {
        const view = d.code.code ? byKey.get(d.code.code) : undefined;
        const view2 = d.code.code2 ? byKey.get(d.code.code2) : undefined;
        const views = [view, view2].filter((x): x is CodeView => Boolean(x));
        const codeTip = view
          ? ` · ${views.map((x) => `${x.code} (${x.label})`).join(" + ")}${view2 ? " first + second half" : ""}${d.code.marked ? `, marked${d.code.byName ? ` by ${d.code.byName}` : ""}` : ""}${d.code.note ? ` · ${d.code.note}` : ""}`
          : "";
        return (
        <div
          key={d.date}
          title={`${fmtDate(d.date, "EEE d MMM")} · ${dayChipInfo(d.cls.key).label}${d.holidayName ? ` · ${d.holidayName}` : d.leaveLabel ? ` · ${d.leaveLabel}` : ""}${codeTip}${d.notice ? " · notice period" : ""}`}
          className={cn(
            "flex min-h-12 flex-col justify-between rounded-[10px] p-1 text-[10px] sm:min-h-[58px] sm:px-2 sm:py-1.5 sm:text-[11px]",
            d.code.marked && view ? markedTone(views) : cellTone(d.cls.key),
            d.date === today && "ring-2 ring-brand-500",
            // Notice period: amber frame inside the cell, the day's colour stays.
            d.notice && "outline-2 -outline-offset-2 outline-[#F59E0B]",
          )}
        >
          <span className="flex flex-wrap items-start justify-between gap-0.5">
            <span className="text-xs font-semibold">{Number(d.date.slice(8))}</span>
            {view && <DayCodes day={d.code} codes={codes ?? []} className="h-4 min-w-0 rounded px-1 text-[9px]" />}
          </span>
          <span className="flex items-center justify-between gap-1">
            <span className="truncate">{d.code.marked && view ? (view2 ? `${view.code} / ${view2.code}` : view.label) : cellNote(d)}</span>
            {d.notice && <span className="shrink-0 rounded bg-white/70 px-1 text-[9px] leading-4 font-bold text-warning">NP</span>}
          </span>
        </div>
        );
      })}
    </div>
  );
}
