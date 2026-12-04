import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, eq, sql } from "drizzle-orm";
import { requirePagePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { Department, Designation, User } from "@/lib/models";
import { EXITED_STATUSES } from "@/lib/people";
import { idParam, pageParam, PAGE_SIZE, param, type SearchParams } from "@/lib/query";
import { inList, jsonPath, notInList, searchAny } from "@/lib/sql";
import { addDays, diffDays, fmtDate, todayKey } from "@/lib/time";
import { PersonCell } from "@/components/ui/avatar";
import { BackLink } from "@/components/ui/back-link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { ClearFilters, FilterBar, Pagination, SearchInput, SelectFilter } from "@/components/ui/filters";
import { PageBody, PageHeader, StatCard } from "@/components/ui/page";
import { EmptyRow, TableWrap, Td, Th, THead, Tr } from "@/components/ui/table";
import type { Tone } from "@/lib/config-defaults";
import { contractLengthLabel, tenureLabel } from "../_lib/constants";
import { nextAnniversary, RelativeChip } from "../[id]/_tabs/key-dates";

export const metadata: Metadata = { title: "Key dates" };

const WINDOW = 60;

type EventKind = "appraisal" | "contract" | "lwd" | "internship" | "anniversary" | "birthday";
const KIND: Record<EventKind, { label: string; tone: Tone }> = {
  appraisal: { label: "Appraisal due", tone: "blue" },
  contract: { label: "Contract ends", tone: "orange" },
  lwd: { label: "Last working day", tone: "red" },
  internship: { label: "Internship ends", tone: "purple" },
  anniversary: { label: "Work anniversary", tone: "green" },
  birthday: { label: "Birthday", tone: "gray" },
};

/**
 * HR's calendar of staff dates (staff.edit): what is coming up in the next 60 days — appraisals, contract ends, last
 * working days, internship ends, work anniversaries and birthdays, overdue ones first — and every current person's
 * joining, contract and appraisal dates.
 */
export default async function KeyDatesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePagePermission("staff.edit");
  const sp = await searchParams;
  const q = param(sp, "q");
  const dept = idParam(sp, "dept");
  const page = pageParam(sp);
  const today = todayKey();
  const horizon = addDays(today, WINDOW);

  const [people, departments] = await Promise.all([
    db()
      .select({
        id: User._id,
        name: User.name,
        photo: User.photo,
        employeeId: User.employeeId,
        personType: User.personType,
        designation: Designation.name,
        department: User.department,
        joiningDate: User.joiningDate,
        contractStart: User.contractStart,
        contractEnd: User.contractEnd,
        hasTerms: sql<number>`(coalesce(${User.contractTerms}, '') != '')`.mapWith(Boolean),
        appraisalDate: User.appraisalDate,
        lastAppraisalDate: User.lastAppraisalDate,
        dob: User.dob,
        exitStage: jsonPath<string>(User.exit, "stage"),
        lastWorkingDay: jsonPath<string | null>(User.exit, "lastWorkingDay"),
        internEnd: jsonPath<string | null>(User.internship, "endDate"),
      })
      .from(User)
      .leftJoin(Designation, eq(Designation._id, User.designation))
      .where(
        and(
          inList(User.personType, ["employee", "trainee", "intern"]),
          notInList(User.status, EXITED_STATUSES),
          dept ? eq(User.department, dept) : undefined,
          q ? searchAny(q, User.name, User.employeeId, User.email) : undefined,
        ),
      )
      .orderBy(asc(User.name)),
    db().select({ id: Department._id, name: Department.name }).from(Department).where(eq(Department.active, true)).orderBy(asc(Department.name)),
  ]);

  // Upcoming (and overdue) dates across everyone listed.
  const events: { date: string; kind: EventKind; person: (typeof people)[number]; detail?: string; overdue: boolean }[] = [];
  const within = (d: string | null | undefined) => Boolean(d && d >= today && d <= horizon);
  for (const p of people) {
    const leaving = p.exitStage === "notice";
    if (p.appraisalDate && p.appraisalDate <= horizon && !leaving) events.push({ date: p.appraisalDate, kind: "appraisal", person: p, overdue: p.appraisalDate < today });
    if (p.contractEnd && p.contractEnd <= horizon && p.contractEnd >= addDays(today, -90) && !leaving) {
      events.push({ date: p.contractEnd, kind: "contract", person: p, detail: contractLengthLabel(p.contractStart ?? p.joiningDate, p.contractEnd) || undefined, overdue: p.contractEnd < today });
    }
    if (leaving && p.lastWorkingDay && p.lastWorkingDay <= horizon) events.push({ date: p.lastWorkingDay, kind: "lwd", person: p, overdue: p.lastWorkingDay < today });
    if (p.personType !== "employee" && within(p.internEnd)) events.push({ date: p.internEnd!, kind: "internship", person: p, overdue: false });
    if (p.joiningDate && p.joiningDate < today) {
      const a = nextAnniversary(p.joiningDate, today);
      if (within(a.date)) events.push({ date: a.date, kind: "anniversary", person: p, detail: `${a.years} ${a.years === 1 ? "year" : "years"}`, overdue: false });
    }
    if (p.dob) {
      const b = nextAnniversary(p.dob, today);
      if (within(b.date)) events.push({ date: b.date, kind: "birthday", person: p, overdue: false });
    }
  }
  events.sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.date.localeCompare(b.date) || a.person.name.localeCompare(b.person.name));

  const count = (k: EventKind) => events.filter((e) => e.kind === k).length;
  const overdueAppraisals = events.filter((e) => e.kind === "appraisal" && e.overdue).length;
  const pageRows = people.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const person = (p: (typeof people)[number]) => <PersonCell name={p.name} photo={p.photo} sub={[p.designation, p.employeeId].filter(Boolean).join(" · ")} href={`/staff/${p.id}`} />;

  return (
    <PageBody>
      <BackLink href="/staff" label="Staff" />
      <PageHeader overline="People" title="Key dates" description={`Joining, contract, appraisal and exit dates of current staff. Upcoming covers the next ${WINDOW} days.`} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Appraisals due" value={count("appraisal")} sub={overdueAppraisals ? `${overdueAppraisals} overdue` : undefined} tone={overdueAppraisals ? "alert" : "default"} />
        <StatCard label="Contracts ending" value={count("contract")} tone={events.some((e) => e.kind === "contract" && e.overdue) ? "alert" : "default"} />
        <StatCard label="Last working days" value={count("lwd")} />
        <StatCard label="Anniversaries" value={count("anniversary")} />
      </div>

      <Card>
        <CardHeader title="Coming up" subtitle="Overdue first, then by date." />
        <CardBody className="pt-0">
          {events.length === 0 ? (
            <p className="text-[13px] text-muted">Nothing in the next {WINDOW} days.</p>
          ) : (
            <ul className="flex flex-col">
              {events.map((e, i) => (
                <li key={`${e.kind}-${e.person.id}-${i}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line-soft py-2.5 first:border-t-0">
                  <span className="w-28 shrink-0 text-[13px] font-semibold text-ink tabular">{fmtDate(e.date)}</span>
                  <span className="min-w-0 flex-1 basis-48">
                    <Link href={`/staff/${e.person.id}`} className="text-[13px] font-semibold text-ink hover:text-brand-600">
                      {e.person.name}
                    </Link>
                    <span className="block text-xs text-muted">{[e.person.designation, e.detail].filter(Boolean).join(" · ")}</span>
                  </span>
                  <Chip tone={KIND[e.kind].tone} size="sm">
                    {KIND[e.kind].label}
                  </Chip>
                  <RelativeChip date={e.date} today={today} soon={14} overdue={e.overdue} />
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line-soft px-4 py-3">
          <FilterBar>
            <SearchInput placeholder="Search people" />
            <SelectFilter param="dept" label="Department" allLabel="All departments" options={departments.map((d) => ({ value: d.id, label: d.name }))} />
            <ClearFilters />
          </FilterBar>
          <span className="ml-auto text-xs text-muted">{people.length} people</span>
        </div>
        <TableWrap phone={[1, 2]} tablet={[1, 2, 3, 4]}>
          <THead>
            <Th>Person</Th>
            <Th>Joined</Th>
            <Th>Contract</Th>
            <Th>Next appraisal</Th>
            <Th>Last appraisal</Th>
            <Th>Exit</Th>
          </THead>
          <tbody>
            {pageRows.length === 0 && <EmptyRow colSpan={6}>No staff match these filters.</EmptyRow>}
            {pageRows.map((p) => {
              const ending = p.contractEnd ? diffDays(today, p.contractEnd) : null;
              return (
                <Tr key={p.id} href={`/staff/${p.id}`}>
                  <Td>{person(p)}</Td>
                  <Td className="whitespace-nowrap">
                    {p.joiningDate ? fmtDate(p.joiningDate) : <span className="text-danger">Missing</span>}
                    {p.joiningDate && <span className="block text-xs text-muted">{tenureLabel(p.joiningDate, today)}</span>}
                  </Td>
                  <Td>
                    {p.contractStart || p.contractEnd ? (
                      <>
                        <span className="whitespace-nowrap">
                          {fmtDate(p.contractStart ?? p.joiningDate)} – {p.contractEnd ? fmtDate(p.contractEnd) : "open"}
                        </span>
                        <span className="block text-xs text-muted">
                          {[contractLengthLabel(p.contractStart ?? p.joiningDate, p.contractEnd), ending !== null && ending < 0 ? "ended" : ending !== null && ending <= 30 ? `ends in ${ending}d` : "", p.hasTerms ? "terms on file" : ""]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </Td>
                  <Td className="whitespace-nowrap">
                    {p.appraisalDate ? (
                      <span className="flex flex-wrap items-center gap-1.5">
                        {fmtDate(p.appraisalDate)}
                        {p.appraisalDate <= addDays(today, 14) && <RelativeChip date={p.appraisalDate} today={today} soon={14} overdue />}
                      </span>
                    ) : (
                      <span className="text-muted">Not scheduled</span>
                    )}
                  </Td>
                  <Td className="whitespace-nowrap">{p.lastAppraisalDate ? fmtDate(p.lastAppraisalDate) : <span className="text-muted">—</span>}</Td>
                  <Td className="whitespace-nowrap">
                    {p.exitStage === "notice" && p.lastWorkingDay ? <strong className="text-danger">LWD {fmtDate(p.lastWorkingDay)}</strong> : <span className="text-muted">—</span>}
                  </Td>
                </Tr>
              );
            })}
          </tbody>
        </TableWrap>
        <Pagination page={page} pageSize={PAGE_SIZE} total={people.length} />
      </Card>
    </PageBody>
  );
}
