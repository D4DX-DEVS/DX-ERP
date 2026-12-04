import type { ReactNode } from "react";
import { CalendarClock } from "lucide-react";
import { diffDays, fmtDate } from "@/lib/time";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import type { Tone } from "@/lib/config-defaults";
import { addYears, contractLengthLabel, tenureLabel } from "../../_lib/constants";
import type { TabProps } from "./types";

/** "in 12 days" / "3 days ago" chip; amber when within `soon` days, red when overdue (if `overdue`). */
export function RelativeChip({ date, today, soon = 30, overdue = false }: { date: string; today: string; soon?: number; overdue?: boolean }) {
  const d = diffDays(today, date);
  let tone: Tone = "gray";
  let label: string;
  if (d === 0) {
    tone = "amber";
    label = "Today";
  } else if (d > 0) {
    tone = d <= soon ? "amber" : "gray";
    label = d < 60 ? `in ${d} ${d === 1 ? "day" : "days"}` : `in ${Math.round(d / 30.4)} months`;
  } else {
    tone = overdue ? "red" : "gray";
    const ago = -d;
    label = overdue ? `${ago} ${ago === 1 ? "day" : "days"} overdue` : ago < 60 ? `${ago} days ago` : `${Math.round(ago / 30.4)} months ago`;
  }
  return (
    <Chip tone={tone} size="sm" dot={false}>
      {label}
    </Chip>
  );
}

/** Next yearly anniversary of `day` on or after `today`. */
export function nextAnniversary(day: string, today: string): { date: string; years: number } {
  let years = Math.max(1, Number(today.slice(0, 4)) - Number(day.slice(0, 4)));
  let date = addYears(day, years);
  if (date < today) date = addYears(day, ++years);
  return { date, years };
}

function Row({ label, children, sub }: { label: string; children: ReactNode; sub?: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 border-t border-line-soft py-2.5 first:border-t-0 first:pt-0 sm:flex-row sm:items-start sm:gap-4">
      <dt className="w-40 shrink-0 text-xs font-medium text-muted sm:pt-0.5">{label}</dt>
      <dd className="min-w-0 flex-1 text-[13px] text-ink">
        <span className="flex flex-wrap items-center gap-2">{children}</span>
        {sub && <span className="mt-1 block text-xs text-muted">{sub}</span>}
      </dd>
    </div>
  );
}

/**
 * Every date that matters for one person on one card: joining and work anniversary, contract period and its terms
 * (HR only), appraisals, internship and notice / last working day — each with how far away it is.
 */
export function KeyDatesCard({ person, access, today }: TabProps) {
  const joined = person.joiningDate;
  const anniversary = joined && joined < today && person.exit?.stage !== "completed" ? nextAnniversary(joined, today) : null;
  const contractLen = contractLengthLabel(person.contractStart, person.contractEnd);
  const exit = person.exit && person.exit.stage !== "none" ? person.exit : null;
  const internship = person.internship;
  const left = exit?.stage === "completed";

  return (
    <Card>
      <CardHeader title="Key dates" subtitle={access.canEdit ? "Joining, contract, appraisal and exit dates. Edit them under Employment & contact or Lifecycle action." : undefined} />
      <CardBody>
        <dl>
          <Row label="Joining date" sub={tenureLabel(joined, left ? (exit?.lastWorkingDay ?? today) : today) || undefined}>
            <strong>{joined ? fmtDate(joined) : "—"}</strong>
          </Row>
          {anniversary && (
            <Row label="Work anniversary">
              {fmtDate(anniversary.date)} · {anniversary.years} {anniversary.years === 1 ? "year" : "years"}
              <RelativeChip date={anniversary.date} today={today} soon={14} />
            </Row>
          )}
          <Row label="Contract period" sub={contractLen || undefined}>
            {person.contractStart || person.contractEnd ? (
              <>
                {fmtDate(person.contractStart ?? joined)} – {person.contractEnd ? fmtDate(person.contractEnd) : "open-ended"}
                {person.contractEnd && !left && <RelativeChip date={person.contractEnd} today={today} soon={30} overdue />}
              </>
            ) : (
              <span className="text-muted">No contract period</span>
            )}
          </Row>
          {access.canEdit && (
            <Row label="Agreement terms">
              {person.contractTerms ? <span className="whitespace-pre-line">{person.contractTerms}</span> : <span className="text-muted">None recorded</span>}
            </Row>
          )}
          <Row label="Last appraisal">{person.lastAppraisalDate ? fmtDate(person.lastAppraisalDate) : <span className="text-muted">None recorded</span>}</Row>
          <Row label="Next appraisal">
            {person.appraisalDate ? (
              <>
                <strong>{fmtDate(person.appraisalDate)}</strong>
                {!left && <RelativeChip date={person.appraisalDate} today={today} soon={14} overdue />}
              </>
            ) : (
              <span className="text-muted">Not scheduled</span>
            )}
          </Row>
          {internship?.startDate && (
            <Row label={person.personType === "trainee" ? "Traineeship" : "Internship"}>
              {fmtDate(internship.startDate)} – {internship.endDate ? fmtDate(internship.endDate) : "open"}
              {internship.endDate && !left && <RelativeChip date={internship.endDate} today={today} soon={14} />}
            </Row>
          )}
          {exit && (
            <>
              <Row label="Resignation date">{fmtDate(exit.resignationDate)}</Row>
              <Row label={left ? "Last working day (left)" : "Last working day"} sub={exit.noticeDays !== undefined ? `${exit.noticeDays} days' notice` : undefined}>
                <strong className="text-danger">{fmtDate(exit.lastWorkingDay)}</strong>
                {exit.lastWorkingDay && !left && <RelativeChip date={exit.lastWorkingDay} today={today} soon={7} overdue />}
              </Row>
            </>
          )}
        </dl>
        {!joined && (
          <p className="mt-3 flex items-center gap-2 text-xs text-warning">
            <CalendarClock className="size-4" aria-hidden /> The joining date is missing.
          </p>
        )}
      </CardBody>
    </Card>
  );
}
