"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import { fmtDate } from "@/lib/time";
import { textOn, type CodeView } from "@/lib/domain/attendance-codes";
import { MarkDialog, type DayCodeView, type MarkTarget } from "./code-mark";

export interface MusterDay {
  date: string;
  /** Two-digit day of the month, e.g. "01". */
  day: string;
  /** Weekday, e.g. "THU". */
  dow: string;
  /** Weekly off or holiday (red header, like the paper register). */
  off: boolean;
  holiday?: string;
  today: boolean;
}

/** A leave balance column (CL, ML …) next to the names. */
export interface BalanceColumn {
  key: string;
  label: string;
  title: string;
  color: string;
}

export interface MusterRow {
  userId: string;
  name: string;
  designation?: string;
  /** Last working day ("yyyy-MM-dd") of someone who resigned; days after it are blank. */
  lastWorkingDay?: string;
  /** Special policy summary (own weekly offs / hours): their own codes fill the same grid. */
  special?: string;
  /** Leave balance left this leave year per balance column (absent = the type doesn't apply to the person). */
  balances: Record<string, number>;
  /** Same order as the month's days; null = before the person joined. `notice` = in the person's notice period (display only). */
  days: ((DayCodeView & { notice?: boolean }) | null)[];
  totals: { present: number; leave: number; lop: number };
}

const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** Text sizes follow the grid's width (container units), so the whole month fits on screens from ~1000px wide up. */
const FLUID = "text-[clamp(7px,0.8cqw,11px)]";
const HEAD = cn("overflow-hidden border border-line bg-field px-0 text-center font-bold text-ink-2 uppercase", FLUID);
const OFF_HEAD = "border-[#B91C1C] bg-[#DC2626] text-white";

/** Notice period: an amber band along the top (first half) and bottom (second half) of the day's cells; codes keep their colours. */
const NOTICE = "#F59E0B";
const NOTICE_BAND = { first: `inset 0 2px 0 ${NOTICE}`, second: `inset 0 -2px 0 ${NOTICE}` };
const hasNotice = (r: MusterRow) => r.days.some((d) => d?.notice);

/** Legend chip for the notice-period band. */
export function NoticeSwatch() {
  return (
    <span
      className="inline-flex h-5 min-w-8 items-center justify-center rounded border border-line bg-white px-1 text-[10.5px] font-bold text-warning"
      style={{ boxShadow: `${NOTICE_BAND.first}, ${NOTICE_BAND.second}` }}
    >
      NP
    </span>
  );
}

/**
 * The muster roll as the office keeps it on paper: company and month banner, weekday and date rows (weekly offs and
 * holidays in red), then two rows per person — first half and second half of each day — filled with the code colours.
 * The whole month fits the card's width; people with attendance.manage click a half to mark it (or the whole day).
 */
export function MusterGrid({
  company,
  monthLabel,
  days,
  rows,
  balances,
  codes,
  canMark,
  selfId,
  firstNo = 1,
}: {
  company: string;
  monthLabel: string;
  days: MusterDay[];
  rows: MusterRow[];
  balances: BalanceColumn[];
  codes: CodeView[];
  canMark: boolean;
  selfId: string;
  /** Serial number of the first row (pagination). */
  firstNo?: number;
}) {
  const [target, setTarget] = useState<MarkTarget | null>(null);
  const byKey = new Map(codes.map((c) => [c.key, c]));
  const left = 2 + balances.length;

  const half = (r: MusterRow, i: number, which: "first" | "second") => {
    const d = days[i];
    const cell = r.days[i];
    const key = cell ? (which === "first" ? cell.code : (cell.code2 ?? cell.code)) : null;
    const view = key ? byKey.get(key) : undefined;
    const tip = [
      `${d.dow} ${d.day} · ${which === "first" ? "first" : "second"} half`,
      view ? `${view.code} · ${view.label}` : cell ? "nothing recorded" : r.lastWorkingDay && d.date > r.lastWorkingDay ? "after last working day" : "before joining",
      cell?.marked ? `marked${cell.byName ? ` by ${cell.byName}` : ""}` : view ? "automatic" : "",
      cell?.notice ? "notice period" : "",
      cell?.note,
    ]
      .filter(Boolean)
      .join(" · ");
    const style = { ...(view && { background: view.color, color: textOn(view.color) }), ...(cell?.notice && { boxShadow: NOTICE_BAND[which] }) };
    const body = (
      <span
        className={cn(
          "relative flex h-[18px] w-full items-center justify-center overflow-hidden rounded-[2px] leading-none font-bold tracking-tighter",
          FLUID,
          !view && (cell ? "border border-line bg-white" : "bg-[repeating-linear-gradient(135deg,transparent_0_4px,var(--color-line)_4px_5px)]"),
          d.today && "outline-2 outline-offset-0 outline-brand-500",
        )}
        style={style}
      >
        {/* 4-letter codes (HLOP, Comp) step down a size so they fit the narrowest cells. */}
        {view && <span className={cn(view.code.length > 3 && "text-[0.82em]")}>{view.code}</span>}
        {cell?.marked && view && <span aria-hidden className="absolute top-0 right-0 size-0 border-t-[5px] border-l-[5px] border-t-white border-l-transparent" />}
      </span>
    );
    return (
      <td key={d.date} className="p-0">
        {canMark && r.userId !== selfId && cell ? (
          <button
            type="button"
            title={tip}
            aria-label={`${r.name}: ${tip}. Change`}
            onClick={() => setTarget({ userId: r.userId, name: r.name, date: d.date, day: cell, half: which })}
            className="block w-full rounded-[2px] hover:brightness-110 focus-visible:outline-2 focus-visible:outline-brand-600"
          >
            {body}
          </button>
        ) : (
          <span title={tip} className="block">
            {body}
          </span>
        )}
      </td>
    );
  };

  return (
    <>
      {/* Fits the card from ~1000px up; narrower screens scroll inside the card (the name column stays pinned). */}
      <div className="scrollbar-thin @container relative overflow-x-auto">
        <table className="w-full min-w-[880px] table-fixed border-separate border-spacing-px text-[12px]">
          <colgroup>
            <col className="w-[clamp(22px,2cqw,32px)]" />
            {balances.map((b) => (
              <col key={b.key} className="w-[clamp(24px,2.2cqw,36px)]" />
            ))}
            <col className="w-[clamp(118px,11cqw,200px)]" />
            {days.map((d) => (
              <col key={d.date} />
            ))}
            <col className="w-[clamp(28px,3cqw,48px)]" />
            <col className="w-[clamp(28px,3cqw,48px)]" />
            <col className="w-[clamp(26px,2.6cqw,44px)]" />
          </colgroup>
          <thead>
            <tr>
              <th colSpan={left} className="truncate border border-line bg-white px-2 py-1 text-left font-display text-[clamp(10px,0.95cqw,15px)] font-bold tracking-wide text-brand-700 uppercase">
                {company}
              </th>
              <th colSpan={days.length} className="bg-brand-600 py-1 text-center font-display text-[clamp(10px,0.95cqw,15px)] font-bold text-white">
                {monthLabel}
              </th>
              <th colSpan={3} className={cn("bg-brand-600 py-1 text-center font-bold text-white uppercase", FLUID)}>
                Month
              </th>
            </tr>
            <tr>
              <th rowSpan={2} className={HEAD}>
                No
              </th>
              {balances.map((b) => (
                <th key={b.key} rowSpan={2} title={`${b.title} balance left this leave year`} className={HEAD} style={{ color: b.color }}>
                  {b.label}
                </th>
              ))}
              <th rowSpan={2} className={cn(HEAD, "sticky left-0 z-20 px-1.5 text-left")}>
                Name
              </th>
              {days.map((d) => (
                <th key={d.date} title={d.holiday} className={cn(HEAD, "h-[18px] tracking-tighter", d.off && OFF_HEAD, d.today && "ring-2 ring-brand-500 ring-inset")}>
                  {d.dow}
                </th>
              ))}
              <th rowSpan={2} className={HEAD} title="Present days (half days count 0.5)">
                Pres
              </th>
              <th rowSpan={2} className={HEAD} title="Paid leave days">
                Leave
              </th>
              <th rowSpan={2} className={HEAD} title="Loss-of-pay days, as payroll counts them">
                LOP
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
          {rows.map((r, n) => (
            <tbody key={r.userId} className="group">
              <tr>
                <td rowSpan={2} className={cn("border border-line bg-white text-center font-semibold text-ink-2 tabular", FLUID)}>
                  {firstNo + n}
                </td>
                {balances.map((b) => (
                  <td key={b.key} rowSpan={2} className={cn("border border-line bg-white text-center font-semibold tabular", FLUID)}>
                    {r.balances[b.key] === undefined ? <span className="text-subtle">—</span> : num(r.balances[b.key])}
                  </td>
                ))}
                <th
                  scope="rowgroup"
                  rowSpan={2}
                  title={[r.name, r.designation, r.lastWorkingDay ? `Last working day ${fmtDate(r.lastWorkingDay)}` : "", hasNotice(r) ? "Notice period this month" : "", r.special ? `Special policy: ${r.special}` : ""].filter(Boolean).join(" · ")}
                  className="sticky left-0 z-10 border border-line bg-white px-1.5 text-left font-normal group-hover:bg-brand-50"
                >
                  <span className="flex min-w-0 items-center gap-1">
                    <span className="truncate text-[clamp(9px,0.8cqw,12.5px)] leading-tight font-bold text-brand-700 uppercase">{r.name}</span>
                    {hasNotice(r) && (
                      <span aria-label="Notice period" className="shrink-0 rounded-[3px] border border-[#F59E0B] bg-warning-bg px-0.5 text-[clamp(6px,0.55cqw,9px)] leading-tight font-bold text-warning">
                        NP
                      </span>
                    )}
                    {r.special && (
                      <span aria-label="Special policy" className="shrink-0 rounded-[3px] bg-[#7C3AED] px-0.5 text-[clamp(6px,0.55cqw,9px)] leading-tight font-bold text-white">
                        SP
                      </span>
                    )}
                  </span>
                  {r.designation && <span className="block truncate text-[clamp(7px,0.6cqw,10px)] leading-tight text-ink-2 uppercase">{r.designation}</span>}
                  {r.lastWorkingDay && (
                    <span className="block truncate text-[clamp(7px,0.6cqw,10px)] leading-tight font-bold text-danger uppercase">LWD {fmtDate(r.lastWorkingDay, "d MMM yyyy")}</span>
                  )}
                </th>
                {days.map((_, i) => half(r, i, "first"))}
                <td rowSpan={2} className={cn("border border-line bg-white px-0.5 text-center font-bold tabular", FLUID)}>
                  {num(r.totals.present)}
                </td>
                <td rowSpan={2} className={cn("border border-line bg-white px-0.5 text-center tabular", FLUID)}>
                  {num(r.totals.leave)}
                </td>
                <td rowSpan={2} className={cn("border border-line bg-white px-0.5 text-center tabular", FLUID, r.totals.lop ? "font-bold text-danger" : "text-muted")}>
                  {num(r.totals.lop)}
                </td>
              </tr>
              <tr>{days.map((_, i) => half(r, i, "second"))}</tr>
            </tbody>
          ))}
        </table>
      </div>
      <MarkDialog target={target} codes={codes} onClose={() => setTarget(null)} />
    </>
  );
}
