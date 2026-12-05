import { and, asc, eq } from "drizzle-orm";
import { can, requirePagePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { Department, User } from "@/lib/models";
import { inr, plural, round2 } from "@/lib/format";
import { EXITED_STATUSES } from "@/lib/people";
import { payKindOf } from "@/lib/payroll/load";
import { param, type SearchParams } from "@/lib/query";
import { inList, notInList } from "@/lib/sql";
import { fmtDate } from "@/lib/time";
import { PersonCell } from "@/components/ui/avatar";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { ClearFilters, FilterBar, SearchInput, SelectFilter, SortSelect } from "@/components/ui/filters";
import { PageBody, PageHeader, StatCard } from "@/components/ui/page";
import { EmptyRow, TableWrap, THead, Th, Td, Tr } from "@/components/ui/table";
import { LinkTabs } from "@/components/ui/tabs";
import { payKindLabel, payOf, timeTypeLabel, workTypeLabel } from "../../staff/_lib/constants";

export const metadata = { title: "Staff pay" };

const PAY_FILTERS = [
  { value: "missing", label: "Pay not set" },
  { value: "salary", label: "Salary" },
  { value: "stipend", label: "Stipend" },
  { value: "unpaid", label: "Unpaid" },
];
const SORTS = [
  { value: "name", label: "Name A–Z" },
  { value: "joined", label: "Joined (newest)" },
  { value: "joinedAsc", label: "Joined (oldest)" },
  { value: "pay", label: "Monthly pay (high → low)" },
];

/** Every current staff member with their joining date and pay, for payroll at a glance. */
export default async function StaffPayPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const user = await requirePagePermission("payroll.view");
  const sp = await searchParams;
  const canSetPay = can(user, "staff.confidential") && can(user, "staff.edit");

  const [people, departments] = await Promise.all([
    db()
      .select({
        _id: User._id,
        name: User.name,
        employeeId: User.employeeId,
        photo: User.photo,
        workType: User.workType,
        employmentType: User.employmentType,
        department: User.department,
        joiningDate: User.joiningDate,
        salary: User.salary,
        internship: User.internship,
      })
      .from(User)
      .where(and(inList(User.personType, ["employee", "trainee", "intern"]), notInList(User.status, EXITED_STATUSES)))
      .orderBy(asc(User.name))
      .limit(1000),
    db().select({ _id: Department._id, name: Department.name }).from(Department).where(eq(Department.active, true)),
  ]);
  const departmentName = new Map(departments.map((d) => [d._id, d.name]));

  const rows = people.map((p) => {
    const kind = payKindOf(p);
    // A stipend kept only on the internship (one-time, or recorded before pay was unified).
    const legacy = kind === "stipend" && p.salary?.kind !== "stipend" ? p.internship?.stipend : undefined;
    const monthly = kind === null || kind === "unpaid" ? 0 : legacy ? (legacy.period === "monthly" ? legacy.amount : 0) : payOf(p.salary).monthly;
    return { p, kind, monthly, oneTime: legacy?.period === "one_time" ? legacy.amount : 0 };
  });
  const totals = {
    salary: round2(rows.filter((r) => r.kind === "salary").reduce((s, r) => s + r.monthly, 0)),
    stipend: round2(rows.filter((r) => r.kind === "stipend").reduce((s, r) => s + r.monthly, 0)),
    missing: rows.filter((r) => r.kind === null).length,
  };

  const pay = param(sp, "pay");
  const q = param(sp, "q").toLowerCase();
  const sort = param(sp, "sort") || "name";
  const shown = rows
    .filter((r) => (pay === "missing" ? r.kind === null : pay ? r.kind === pay : true) && (!q || `${r.p.name} ${r.p.employeeId}`.toLowerCase().includes(q)))
    .sort((a, b) => {
      if (sort === "pay") return b.monthly - a.monthly;
      if (sort === "joined" || sort === "joinedAsc") {
        const cmp = (a.p.joiningDate ?? "").localeCompare(b.p.joiningDate ?? "");
        return sort === "joined" ? -cmp : cmp;
      }
      return 0;
    });

  return (
    <PageBody>
      <PageHeader overline="Finance · restricted to HR, Finance & Management" title="Payroll & stipends" />
      <LinkTabs
        items={[
          { href: "/payroll", label: "Runs" },
          { href: "/payroll/staff", label: "Staff pay", active: true },
          { href: "/payroll/advances", label: "Salary advances" },
        ]}
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Current staff" value={rows.length} sub={`${plural(rows.filter((r) => r.kind === "salary").length, "salary", "salaries")} · ${plural(rows.filter((r) => r.kind === "stipend").length, "stipend")}`} />
        <StatCard label="Salaries / month" value={inr(totals.salary)} sub={`${inr(totals.salary * 12)} a year`} />
        <StatCard label="Stipends / month" value={inr(totals.stipend)} sub={`${inr(totals.stipend * 12)} a year`} />
        <StatCard
          label="Pay not set"
          value={totals.missing}
          sub={totals.missing ? "Set it before the next run" : "Everyone is set up"}
          tone={totals.missing ? "alert" : "default"}
          href={totals.missing ? "/payroll/staff?pay=missing" : undefined}
        />
      </div>

      <Card>
        <div className="flex flex-col gap-3 border-b border-line-soft p-4">
          <FilterBar>
            <SearchInput placeholder="Search name or employee ID…" />
            <SelectFilter param="pay" label="Pay" allLabel="Any pay" options={PAY_FILTERS} />
            <SortSelect options={SORTS} />
            <ClearFilters />
          </FilterBar>
        </div>
        <TableWrap phone={[1, 5, "last"]} tablet={[1, 2, 3, 4, 5, "last"]}>
          <THead>
            <Th>Person</Th>
            <Th>Work type</Th>
            <Th>Joined</Th>
            <Th>Paid as</Th>
            <Th align="right">Monthly</Th>
            <Th align="right">Annual</Th>
            <Th align="right">Actions</Th>
          </THead>
          <tbody>
            {shown.length === 0 && <EmptyRow colSpan={7}>{rows.length === 0 ? "No current staff." : "Nobody matches these filters."}</EmptyRow>}
            {shown.map(({ p, kind, monthly, oneTime }) => (
              <Tr key={p._id}>
                <Td>
                  <PersonCell name={p.name} photo={p.photo} href={`/staff/${p._id}`} sub={[p.employeeId, p.department ? departmentName.get(p.department) : undefined].filter(Boolean).join(" · ")} />
                </Td>
                <Td className="whitespace-nowrap">
                  {workTypeLabel(p.workType)}
                  {p.employmentType === "part_time" && <div className="text-xs text-muted">{timeTypeLabel(p.employmentType)}</div>}
                </Td>
                <Td className="whitespace-nowrap">{p.joiningDate ? fmtDate(p.joiningDate) : "—"}</Td>
                <Td>
                  {kind === null ? (
                    <Chip tone="red" dot={false} size="sm">
                      Not set
                    </Chip>
                  ) : (
                    <Chip tone={kind === "salary" ? "blue" : kind === "stipend" ? "purple" : "gray"} dot={false} size="sm">
                      {payKindLabel(kind)}
                    </Chip>
                  )}
                </Td>
                <Td align="right" className="font-semibold">
                  {oneTime ? <span title="One-time stipend">{inr(oneTime)} once</span> : monthly ? inr(monthly) : "—"}
                </Td>
                <Td align="right">{monthly ? inr(monthly * 12) : "—"}</Td>
                <Td align="right">
                  {canSetPay && (
                    <ButtonLink href={`/staff/${p._id}/edit#pay`} size="sm" variant={kind === null ? "primary" : "ghost"}>
                      {kind === null ? "Set pay" : "Edit"}
                    </ButtonLink>
                  )}
                </Td>
              </Tr>
            ))}
          </tbody>
        </TableWrap>
      </Card>
    </PageBody>
  );
}
