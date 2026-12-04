import Link from "next/link";
import { Check, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { fmtDate } from "@/lib/time";
import type { UpdateDayState, UpdateMusterRow } from "../_lib/update-muster";
import type { MusterDay } from "./muster-grid";

const FLUID = "text-[clamp(7px,0.8cqw,11px)]";
const HEAD = cn("overflow-hidden border border-line bg-field px-0 text-center font-bold text-ink-2 uppercase", FLUID);
const OFF_HEAD = "border-[#B91C1C] bg-[#DC2626] text-white";

const STATE: Record<UpdateDayState, { label: string; cell: string; text?: string }> = {
  done: { label: "Update posted", cell: "bg-[#16A34A] text-white" },
  missed: { label: "No update posted", cell: "bg-[#DC2626] text-white" },
  pending: { label: "Today — not posted yet", cell: "border border-dashed border-[#F59E0B] bg-[#FEF3C7] text-[#92400E]", text: "…" },
  leave: { label: "On leave", cell: "bg-[#F97316] text-white", text: "L" },
  absent: { label: "Absent (loss of pay)", cell: "bg-[#6B7280] text-white", text: "A" },
  off: { label: "Weekly off / holiday", cell: "bg-[#111827] text-white", text: "–" },
  upcoming: { label: "Upcoming", cell: "border border-line bg-white" },
};

export const UPDATE_LEGEND: { state: UpdateDayState; label: string }[] = [
  { state: "done", label: "Update posted" },
  { state: "missed", label: "Not posted (working day)" },
  { state: "pending", label: "Today, not posted yet" },
  { state: "leave", label: "On leave" },
  { state: "absent", label: "Absent (LOP)" },
  { state: "off", label: "Weekly off / holiday" },
];

/** A legend swatch, the same as a grid cell. */
export function UpdateSwatch({ state }: { state: UpdateDayState }) {
  const s = STATE[state];
  return (
    <span className={cn("inline-flex h-5 min-w-8 items-center justify-center rounded px-1 text-[10.5px] font-bold", s.cell)}>
      {state === "done" ? <Check className="size-3" aria-hidden /> : state === "missed" ? <X className="size-3" aria-hidden /> : s.text}
    </span>
  );
}

const pct = (done: number, expected: number) => (expected > 0 ? `${Math.round((done * 100) / expected)}%` : "—");

/**
 * Daily-updates muster roll: one row per person, one cell per day — posted (✓), missed (✗), today pending, leave,
 * absent or off — with the month's posted / missed counts and the posting rate. Posted cells open that day's updates.
 */
export function UpdatesGrid({
  company,
  monthLabel,
  days,
  rows,
  selfId,
  canOpenOthers,
  firstNo = 1,
}: {
  company: string;
  monthLabel: string;
  days: MusterDay[];
  rows: UpdateMusterRow[];
  selfId: string;
  /** The viewer may read other people's updates (Daily updates → Team). */
  canOpenOthers: boolean;
  firstNo?: number;
}) {
  const hrefFor = (userId: string, date: string) =>
    userId === selfId ? `/daily-updates?date=${date}` : canOpenOthers ? `/daily-updates?tab=team&person=${userId}&from=${date}&to=${date}` : undefined;

  return (
    <div className="scrollbar-thin @container relative overflow-x-auto">
      <table className="w-full min-w-[880px] table-fixed border-separate border-spacing-px text-[12px]">
        <colgroup>
          <col className="w-[clamp(22px,2cqw,32px)]" />
          <col className="w-[clamp(118px,11cqw,200px)]" />
          {days.map((d) => (
            <col key={d.date} />
          ))}
          <col className="w-[clamp(28px,3cqw,48px)]" />
          <col className="w-[clamp(28px,3cqw,48px)]" />
          <col className="w-[clamp(30px,3.2cqw,52px)]" />
        </colgroup>
        <thead>
          <tr>
            <th colSpan={2} className="truncate border border-line bg-white px-2 py-1 text-left font-display text-[clamp(10px,0.95cqw,15px)] font-bold tracking-wide text-brand-700 uppercase">
              {company}
            </th>
            <th colSpan={days.length} className="bg-brand-600 py-1 text-center font-display text-[clamp(10px,0.95cqw,15px)] font-bold text-white">
              Daily updates · {monthLabel}
            </th>
            <th colSpan={3} className={cn("bg-brand-600 py-1 text-center font-bold text-white uppercase", FLUID)}>
              Month
            </th>
          </tr>
          <tr>
            <th rowSpan={2} className={HEAD}>
              No
            </th>
            <th rowSpan={2} className={cn(HEAD, "sticky left-0 z-20 px-1.5 text-left")}>
              Name
            </th>
            {days.map((d) => (
              <th key={d.date} title={d.holiday} className={cn(HEAD, "h-[18px] tracking-tighter", d.off && OFF_HEAD, d.today && "ring-2 ring-brand-500 ring-inset")}>
                {d.dow}
              </th>
            ))}
            <th rowSpan={2} className={HEAD} title="Days with an update posted">
              Done
            </th>
            <th rowSpan={2} className={HEAD} title="Working days without an update (leave, absence and days off don't count)">
              Miss
            </th>
            <th rowSpan={2} className={HEAD} title="Posted ÷ (posted + missed)">
              Rate
            </th>
          </tr>
          <tr>
            {days.map((d) => (
              <th key={d.date} className={cn(HEAD, "h-[18px] tabular", d.off && OFF_HEAD, d.today && "ring-2 ring-brand-500 ring-inset")}>
                {d.day}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, n) => (
            <tr key={r.userId} className="group">
              <td className={cn("border border-line bg-white text-center font-semibold text-ink-2 tabular", FLUID)}>{firstNo + n}</td>
              <th
                scope="row"
                title={[r.name, r.designation, r.lastWorkingDay ? `Last working day ${fmtDate(r.lastWorkingDay)}` : "", r.special ? `Special policy: ${r.special}` : ""].filter(Boolean).join(" · ")}
                className="sticky left-0 z-10 border border-line bg-white px-1.5 py-0.5 text-left font-normal group-hover:bg-brand-50"
              >
                <span className="flex min-w-0 items-center gap-1">
                  <span className="truncate text-[clamp(9px,0.8cqw,12.5px)] leading-tight font-bold text-brand-700 uppercase">{r.name}</span>
                  {r.special && <span className="shrink-0 rounded-[3px] bg-[#7C3AED] px-0.5 text-[clamp(6px,0.55cqw,9px)] leading-tight font-bold text-white">SP</span>}
                </span>
                {r.designation && <span className="block truncate text-[clamp(7px,0.6cqw,10px)] leading-tight text-ink-2 uppercase">{r.designation}</span>}
                {r.lastWorkingDay && <span className="block truncate text-[clamp(7px,0.6cqw,10px)] leading-tight font-bold text-danger uppercase">LWD {fmtDate(r.lastWorkingDay, "d MMM yyyy")}</span>}
              </th>
              {days.map((d, i) => {
                const cell = r.days[i];
                const s = cell ? STATE[cell.state] : null;
                const tip = [`${d.dow} ${d.day}`, s ? s.label : r.lastWorkingDay && d.date > r.lastWorkingDay ? "after last working day" : "before joining", cell?.projects ? `${cell.projects} project${cell.projects === 1 ? "" : "s"}` : ""]
                  .filter(Boolean)
                  .join(" · ");
                const body = (
                  <span
                    className={cn(
                      "flex h-[22px] w-full items-center justify-center overflow-hidden rounded-[2px] leading-none font-bold",
                      FLUID,
                      s ? s.cell : "bg-[repeating-linear-gradient(135deg,transparent_0_4px,var(--color-line)_4px_5px)]",
                      d.today && "outline-2 outline-offset-0 outline-brand-500",
                    )}
                  >
                    {cell?.state === "done" ? <Check className="size-[1.1em]" aria-hidden /> : cell?.state === "missed" ? <X className="size-[1.1em]" aria-hidden /> : s?.text}
                  </span>
                );
                const href = cell?.state === "done" ? hrefFor(r.userId, d.date) : undefined;
                return (
                  <td key={d.date} className="p-0">
                    {href ? (
                      <Link href={href} title={tip} aria-label={`${r.name}: ${tip}. Open`} className="block rounded-[2px] hover:brightness-110 focus-visible:outline-2 focus-visible:outline-brand-600">
                        {body}
                      </Link>
                    ) : (
                      <span title={tip} className="block">
                        {body}
                      </span>
                    )}
                  </td>
                );
              })}
              <td className={cn("border border-line bg-white px-0.5 text-center font-bold text-success tabular", FLUID)}>{r.totals.done}</td>
              <td className={cn("border border-line bg-white px-0.5 text-center tabular", FLUID, r.totals.missed ? "font-bold text-danger" : "text-muted")}>{r.totals.missed}</td>
              <td className={cn("border border-line bg-white px-0.5 text-center font-semibold tabular", FLUID)}>{pct(r.totals.done, r.totals.expected)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
