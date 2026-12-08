"use client";

import { ArrowLeftRight, Building2, CalendarDays } from "lucide-react";
import { CardBody } from "@/components/ui/card";
import { formatDuration } from "@/lib/time";
import { useLiveMinutes } from "./live-duration";
import { type WeekBarDay, withLiveToday } from "./week-bars";

const RING = 2 * Math.PI * 72;

/**
 * This week's total hours as a ring (office share of the total), with office, official movement and target. Today's
 * time keeps counting up while `running`, in step with `LiveDuration`; `renderedAt` is the server render time (epoch ms).
 */
export function WeekTotalBody({ week, fullDayMinutes, renderedAt, running }: { week: WeekBarDay[]; fullDayMinutes: number; renderedAt: number; running: boolean }) {
  const days = withLiveToday(week, useLiveMinutes(renderedAt, running));
  const total = days.reduce((s, d) => s + (d.total ?? 0), 0);
  const official = days.reduce((s, d) => s + d.official, 0);
  const office = total - official;
  const target = fullDayMinutes * days.length;
  const share = total > 0 ? office / total : 0;
  const rows = [
    { icon: Building2, label: "In office", value: office },
    { icon: ArrowLeftRight, label: "Official movement", value: official },
    { icon: CalendarDays, label: `Target (${formatDuration(fullDayMinutes)} × ${days.length} days)`, value: target },
  ];
  return (
    <CardBody className="flex flex-wrap items-center gap-6 sm:gap-[26px]">
      <div className="relative mx-auto size-[150px] shrink-0 sm:mx-0 sm:size-[176px]">
        <svg viewBox="0 0 176 176" className="size-full -rotate-90" aria-hidden>
          <defs>
            <linearGradient id="week-total-ring" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#4a8dff" />
              <stop offset="1" stopColor="#1747c8" />
            </linearGradient>
          </defs>
          <circle cx="88" cy="88" r="72" fill="none" stroke="#dfe8fb" strokeWidth="18" />
          {share > 0 && (
            <circle cx="88" cy="88" r="72" fill="none" stroke="url(#week-total-ring)" strokeWidth="18" strokeLinecap="round" strokeDasharray={`${share * RING} ${RING}`} />
          )}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <b className="font-display text-xl font-bold tabular sm:text-2xl">{total > 0 ? formatDuration(total) : "0h"}</b>
          <span className="text-[13px] text-ink-2 sm:text-sm">Total</span>
        </div>
      </div>
      <dl className="min-w-0 flex-[1_1_220px] sm:border-l sm:border-line sm:pl-[22px]">
        {rows.map((r, i) => (
          <div key={r.label} className={`flex items-center gap-3 py-[11px] text-[13px] sm:text-sm ${i < rows.length - 1 ? "border-b border-line-soft" : ""}`}>
            <r.icon className="size-5 shrink-0 text-brand-600" strokeWidth={1.8} aria-hidden />
            <dt className="min-w-0 flex-1">{r.label}</dt>
            <dd className="font-semibold tabular">{formatDuration(r.value)}</dd>
          </div>
        ))}
      </dl>
    </CardBody>
  );
}
