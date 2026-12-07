import Link from "next/link";
import { forbidden } from "next/navigation";
import { Bell, CheckSquare, Download, Folder, Plus, Wallet } from "lucide-react";
import { and, asc, desc, eq, gte, isNotNull, lte, ne, or, sql, type SQL } from "drizzle-orm";
import { can, isStaff, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { Bill, Department, Expense, Project } from "@/lib/models";
import { inList, jsonHasField } from "@/lib/sql";
import { getSettings } from "@/lib/settings";
import { namesFor, peopleOptions } from "@/lib/people";
import { pageParam, PAGE_SIZE, param, sortParam, type SearchParams, type SortChoices } from "@/lib/query";
import { inr, inrCompact, plural } from "@/lib/format";
import { fmtDate, monthKey, monthRange, todayKey } from "@/lib/time";
import { statusLabel } from "@/lib/status";
import { PageBody, PageHeader, ShortOnPhone, StatCard } from "@/components/ui/page";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ButtonLink, buttonClass } from "@/components/ui/button";
import { Chip, StatusChip } from "@/components/ui/chip";
import { EmptyRow, TableWrap, THead, Th, Td, Tr } from "@/components/ui/table";
import { ChipFilters, ClearFilters, DateFilter, FilterBar, Pagination, SearchInput, SelectFilter, SortSelect } from "@/components/ui/filters";
import { LinkTabs, Segmented } from "@/components/ui/tabs";
import { Menu } from "@/components/ui/menu";
import { HBarList } from "@/components/ui/charts";
import { expenseFilters, expenseMonth, expenseTabCounts, expenseTabs, EXPENSE_STATUSES, resolveView } from "./data";
import { MonthNav } from "@/app/(app)/attendance/_components/month-nav";
import { shareInr, splitBill } from "./bills/money";
import { ApproveExpenseButton, PayExpenseDialog, RejectExpenseButton } from "./expense-actions";
import { EXPENSE_TYPE_LABEL } from "./constants";

export const metadata = { title: "Expenses" };

interface Total {
  amount: number;
  count: number;
}

const sumAmount = sql<number>`coalesce(sum(${Expense.amount}), 0)`.mapWith(Number);

async function totalOf(match: SQL | undefined): Promise<Total> {
  const [row] = await db().select({ amount: sumAmount, count: sql<number>`count(*)`.mapWith(Number) }).from(Expense).where(match);
  return { amount: row?.amount ?? 0, count: row?.count ?? 0 };
}

const SORTS = {
  date: { label: "Date (newest)", order: [desc(Expense.date), desc(Expense.createdAt)] },
  dateAsc: { label: "Date (oldest)", order: [asc(Expense.date), asc(Expense.createdAt)] },
  amountDesc: { label: "Amount (high → low)", order: [desc(Expense.amount), desc(Expense.date)] },
  amountAsc: { label: "Amount (low → high)", order: [asc(Expense.amount), desc(Expense.date)] },
  number: { label: "Expense number", order: [asc(Expense.expenseNo)] },
  updated: { label: "Recently updated", order: [desc(Expense.updatedAt)] },
} satisfies SortChoices<SQL[]>;

/** ₹12.3 L on phones (stat cards share one row there), ₹12,34,500 from `sm` up. */
function money(amount: number) {
  return <ShortOnPhone short={inrCompact(amount)}>{inr(amount)}</ShortOnPhone>;
}

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const view = resolveView(user, param(sp, "view"));
  if (!view) forbidden();

  const viewAll = can(user, "expenses.view_all");
  const approve = can(user, "expenses.approve");
  const staff = isStaff(user);
  const today = todayKey();
  // The month the cards and the All / My lists cover (Approvals and To pay show this month's cards); null = all time.
  const listMonth = expenseMonth(view, sp);
  const allTime = (view === "mine" || view === "all") && listMonth === null;
  const month = allTime ? null : monthRange(listMonth ?? monthKey());
  const period = month ? fmtDate(month.from, "MMMM") : "All time";
  const inPeriod = (col: typeof Expense.date | typeof Bill.date) => (month ? and(gte(col, month.from), lte(col, month.to)) : undefined);
  const page = pageParam(sp);
  const sort = sortParam(sp, SORTS);
  const { filter, withoutStatus } = expenseFilters(user, view, sp);
  const scope = viewAll ? undefined : eq(Expense.user, user._id);
  const showAside = view === "mine" || view === "all";
  const settings = await getSettings();

  const bills = can(user, "bills.manage");
  const [rows, total, byStatus, byCategory, recorded, waiting, toReimburse, charged, tabCounts, billsMonth, pendingForMe, projects, departments, people] = await Promise.all([
    db()
      .select({
        _id: Expense._id,
        description: Expense.description,
        expenseNo: Expense.expenseNo,
        date: Expense.date,
        category: Expense.category,
        project: Expense.project,
        type: Expense.type,
        user: Expense.user,
        amount: Expense.amount,
        receipts: Expense.receipts,
        status: Expense.status,
      })
      .from(Expense)
      .where(filter)
      .orderBy(...sort.order)
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db().$count(Expense, filter),
    db().select({ status: Expense.status, amount: sumAmount, count: sql<number>`count(*)`.mapWith(Number) }).from(Expense).where(withoutStatus).groupBy(Expense.status),
    db().select({ category: Expense.category, amount: sumAmount, count: sql<number>`count(*)`.mapWith(Number) }).from(Expense).where(filter).groupBy(Expense.category).orderBy(desc(sumAmount)),
    totalOf(and(scope, inList(Expense.status, ["submitted", "approved", "paid"]), inPeriod(Expense.date))),
    totalOf(and(scope, eq(Expense.status, "submitted"))),
    totalOf(and(scope, eq(Expense.status, "approved"), eq(Expense.type, "reimbursable"))),
    db()
      .select({ project: Expense.project, amount: sumAmount })
      .from(Expense)
      .where(and(scope, isNotNull(Expense.project), inList(Expense.status, ["approved", "paid"]), inPeriod(Expense.date)))
      .groupBy(Expense.project),
    expenseTabCounts(user),
    bills
      ? db()
          .select({ amount: sql<number>`coalesce(sum(${Bill.amountInr}), 0)`.mapWith(Number), count: sql<number>`count(*)`.mapWith(Number) })
          .from(Bill)
          .where(inPeriod(Bill.date))
          .then(([r]) => r)
      : Promise.resolve(null),
    approve && view !== "approve"
      ? db()
          .select({ _id: Expense._id, user: Expense.user, amount: Expense.amount, category: Expense.category, receipts: Expense.receipts })
          .from(Expense)
          .where(and(eq(Expense.status, "submitted"), ne(Expense.user, user._id)))
          .orderBy(asc(Expense.submittedAt))
          .limit(5)
      : Promise.resolve([]),
    // Only projects the viewer can see (the filter must not list every project to every claimant).
    db()
      .select({ _id: Project._id, projectNo: Project.projectNo, title: Project.title })
      .from(Project)
      .where(can(user, "projects.view_all") ? undefined : or(eq(Project.manager, user._id), jsonHasField(Project.team, "user", user._id)))
      .orderBy(desc(Project.createdAt))
      .limit(500),
    db().select({ _id: Department._id, name: Department.name }).from(Department).orderBy(asc(Department.name)),
    view === "all" ? peopleOptions({ includeExited: true }) : Promise.resolve([]),
  ]);

  const [names, splitBills] = await Promise.all([
    namesFor([...rows.map((r) => r.user), ...pendingForMe.map((r) => r.user)]),
    // Bills split across projects count towards what each project was charged.
    bills
      ? db()
          .select({ amount: Bill.amount, amountInr: Bill.amountInr, allocations: Bill.allocations })
          .from(Bill)
          .where(and(inPeriod(Bill.date), sql`${Bill.allocations} != '[]'`))
      : Promise.resolve([]),
  ]);
  const projectLabel = new Map(projects.map((p) => [p._id, p.projectNo]));
  const statusTotals = new Map(byStatus.map((s) => [s.status, s]));
  const chargedByProject = new Map(charged.flatMap((c) => (c.project ? [[c.project, c.amount] as const] : [])));
  for (const b of splitBills) {
    for (const x of splitBill(b.amount, b.allocations).shares) chargedByProject.set(x.project, (chargedByProject.get(x.project) ?? 0) + shareInr(x.amount, b));
  }
  const chargedTotal = [...chargedByProject.values()].reduce((s, v) => s + v, 0);
  const hasFilters = ["status", "category", "project", "department", "person", "from", "to", "q"].some((k) => param(sp, k));
  const scopeLabel = viewAll ? "Everyone" : "You";

  const tabs = expenseTabs(user, view, tabCounts);

  const exportHref = (format: string) => {
    const q = new URLSearchParams({ view, format });
    for (const k of ["month", "status", "category", "project", "department", "person", "from", "to", "q"]) {
      const v = param(sp, k);
      if (v) q.set(k, v);
    }
    return `/expenses/export?${q.toString()}`;
  };

  // Month links keep the view and the filters.
  const keep = Object.fromEntries(["view", "status", "category", "project", "department", "person", "from", "to", "q", "sort"].map((k) => [k, param(sp, k) || undefined]));
  keep.view = view;
  const periodHref = (m: string) => {
    const q = new URLSearchParams(Object.entries(keep).filter((e): e is [string, string] => Boolean(e[1])));
    q.set("month", m);
    return `/expenses?${q.toString()}`;
  };

  const showActions = view === "approve" || view === "pay";
  const showPerson = view !== "mine";

  return (
    <PageBody>
      <PageHeader
        overline="Finance"
        title={viewAll || approve ? "Expenses" : "My expenses"}
        actions={
          <>
            {(view === "mine" || view === "all") && (
              <>
                <Segmented
                  items={[
                    { href: periodHref(listMonth ?? monthKey()), label: "By month", active: !allTime },
                    { href: periodHref("all"), label: "All time", active: allTime },
                  ]}
                />
                {listMonth && <MonthNav basePath="/expenses" month={listMonth} params={keep} />}
              </>
            )}
            <Menu
              label="Export expenses"
              trigger={
                <button type="button" className={buttonClass("secondary")}>
                  <Download className="size-4" aria-hidden /> Export
                </button>
              }
              items={[
                { label: "CSV", href: exportHref("csv"), external: true },
                { label: "Excel", href: exportHref("xlsx"), external: true },
                { label: "PDF", href: exportHref("pdf"), external: true },
              ]}
            />
            {staff && (
              <ButtonLink href="/expenses/new" icon={<Plus className="size-4" aria-hidden />}>
                New expense
              </ButtonLink>
            )}
          </>
        }
      />

      {tabs.length > 1 && <LinkTabs items={tabs} />}

      {/* Phones: all four on one row, with short labels and compact amounts. */}
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
        {billsMonth ? (
          // Company bills count towards what was spent, beside the recorded claims.
          <StatCard
            compact
            icon={<Wallet className="size-5" aria-hidden />}
            label={<ShortOnPhone short="Spent">Total spent · {period}</ShortOnPhone>}
            value={money(recorded.amount + billsMonth.amount)}
            sub={`${inrCompact(recorded.amount)} claims · ${inrCompact(billsMonth.amount)} bills`}
          />
        ) : (
          <StatCard
            compact
            icon={<Wallet className="size-5" aria-hidden />}
            label={<ShortOnPhone short="Recorded">Recorded · {period}</ShortOnPhone>}
            value={money(recorded.amount)}
            sub={`${plural(recorded.count, "entry", "entries")} · ${scopeLabel.toLowerCase()}`}
          />
        )}
        <StatCard
          compact
          icon={<Bell className="size-5" aria-hidden />}
          label={<ShortOnPhone short="Pending">Waiting for approval</ShortOnPhone>}
          value={<span className="text-warning">{money(waiting.amount)}</span>}
          sub={plural(waiting.count, "claim")}
        />
        <StatCard
          compact
          icon={<CheckSquare className="size-5" aria-hidden />}
          label={<ShortOnPhone short="Reimburse">To reimburse</ShortOnPhone>}
          value={money(toReimburse.amount)}
          sub={`${plural(toReimburse.count, "approved claim")} · direct or with payroll`}
        />
        <StatCard compact icon={<Folder className="size-5" aria-hidden />} label={<ShortOnPhone short="Projects">Charged to projects</ShortOnPhone>} value={money(chargedTotal)} sub={`${plural(chargedByProject.size, "project")} · ${month ? fmtDate(month.from, "MMMM") : "all time"}${splitBills.length ? " · incl. bills" : ""}`} />
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Card>
          <div className="flex flex-col gap-3 border-b border-line-soft p-4">
            {(view === "mine" || view === "all") && (
              <ChipFilters
                param="status"
                allLabel="All"
                options={EXPENSE_STATUSES.map((s) => ({ value: s, label: statusLabel("expense", s), count: statusTotals.get(s)?.count ?? 0 }))}
              />
            )}
            {view === "approve" && <p className="text-[13px] text-muted">Submitted by others and waiting for a decision, oldest first. You cannot approve your own.</p>}
            {view === "pay" && <p className="text-[13px] text-muted">Approved expenses that have not been paid. Claims included in an open payroll run are paid with that run.</p>}
            <FilterBar>
              <SearchInput placeholder="Search number, description, vendor…" />
              <SelectFilter param="category" allLabel="All categories" label="Category" options={settings.expenseCategories.map((c) => ({ value: c, label: c }))} className="w-44" />
              <SelectFilter param="project" allLabel="All projects" label="Project" options={projects.map((p) => ({ value: p._id, label: `${p.projectNo} · ${p.title}` }))} className="w-44" />
              <SelectFilter param="department" allLabel="All departments" label="Department" options={departments.map((d) => ({ value: d._id, label: d.name }))} className="w-44" />
              {view === "all" && <SelectFilter param="person" allLabel="Everyone" label="Person" options={people.map((p) => ({ value: p.id, label: p.name }))} className="w-44" />}
              <DateFilter param="from" label="From" />
              <DateFilter param="to" label="to" />
              <SortSelect options={sort.options} />
              <ClearFilters keep={["view", "month"]} />
            </FilterBar>
          </div>
          <TableWrap phone={showPerson ? [1, 4, 6, "last"] : [1, 3, 5, "last"]} tablet={showPerson ? [1, 3, 4, 6, "last"] : [1, 2, 3, 5, "last"]}>
            <THead>
              <Th>Expense</Th>
              <Th>Category · project</Th>
              {showPerson && <Th>By</Th>}
              <Th align="right">Amount</Th>
              <Th>Receipt</Th>
              <Th>Status</Th>
              {showActions && <Th align="right">Action</Th>}
            </THead>
            <tbody>
              {rows.length === 0 && (
                <EmptyRow colSpan={5 + (showPerson ? 1 : 0) + (showActions ? 1 : 0)}>
                  {hasFilters
                    ? "No expenses match these filters."
                    : view === "approve"
                      ? "Nothing is waiting for approval."
                      : view === "pay"
                        ? "No approved expenses are waiting for payment."
                        : view === "mine"
                          ? "You haven't recorded any expenses yet. Use “New expense” to add one."
                          : "No expenses recorded yet."}
                </EmptyRow>
              )}
              {rows.map((r) => {
                const id = r._id;
                return (
                  <Tr key={id} href={`/expenses/${id}`}>
                    <Td>
                      <Link href={`/expenses/${id}`} className="font-semibold text-ink hover:text-brand-600">
                        {r.description.length > 60 ? `${r.description.slice(0, 59)}…` : r.description}
                      </Link>
                      <div className="text-xs text-muted">
                        <span className="font-mono">{r.expenseNo}</span> · {fmtDate(r.date)}
                      </div>
                    </Td>
                    <Td>
                      <div>{r.category}</div>
                      <div className="text-xs text-muted">{r.project ? (projectLabel.get(r.project) ?? "Project") : EXPENSE_TYPE_LABEL[r.type]}</div>
                    </Td>
                    {showPerson && <Td className="text-ink-2">{names.get(r.user) ?? "—"}</Td>}
                    <Td align="right" className="font-semibold">
                      {inr(r.amount, true)}
                    </Td>
                    <Td className={r.receipts.length ? "text-xs font-semibold text-success" : "text-xs font-semibold text-danger"}>{r.receipts.length ? "Attached" : "Missing"}</Td>
                    <Td>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusChip domain="expense" value={r.status} />
                        {r.status === "approved" && r.type === "reimbursable" && <Chip tone="blue" dot={false} size="sm">To reimburse</Chip>}
                      </div>
                    </Td>
                    {showActions && (
                      <Td align="right">
                        <div className="flex justify-end gap-2">
                          {view === "approve" && (
                            <>
                              <RejectExpenseButton id={id} size="sm" />
                              <ApproveExpenseButton id={id} size="sm" />
                            </>
                          )}
                          {view === "pay" && <PayExpenseDialog id={id} amount={r.amount} today={today} reimbursable={r.type === "reimbursable"} size="sm" />}
                        </div>
                      </Td>
                    )}
                  </Tr>
                );
              })}
            </tbody>
          </TableWrap>
          <Pagination page={page} pageSize={PAGE_SIZE} total={total} />
        </Card>

        <aside className="flex min-w-0 flex-col gap-4">
          {billsMonth && view === "all" && (
            <Card>
              <CardHeader title={`Company bills · ${period}`} subtitle="Tools, hosting and other running costs" href="/expenses/bills" hrefLabel="Open bills" />
              <CardBody>
                <dl className="flex flex-col gap-2 text-[13px]">
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted">Bills · {plural(billsMonth.count, "entry", "entries")}</dt>
                    <dd className="font-semibold tabular">{inr(billsMonth.amount)}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted">Claims recorded</dt>
                    <dd className="font-semibold tabular">{inr(recorded.amount)}</dd>
                  </div>
                  <div className="flex justify-between gap-2 border-t border-line-soft pt-2 text-sm">
                    <dt className="font-semibold text-ink">Total spent</dt>
                    <dd className="font-bold text-ink tabular">{inr(billsMonth.amount + recorded.amount)}</dd>
                  </div>
                </dl>
              </CardBody>
            </Card>
          )}
          {showAside && (
            <Card>
              <CardHeader title="By category" subtitle={`${month ? fmtDate(month.from, "MMMM yyyy") : "All time"}${hasFilters ? " · current filters" : ""}`} />
              <CardBody>
                {byCategory.length === 0 ? <p className="text-[13px] text-muted">No expenses to total yet.</p> : <HBarList format="inr" rows={byCategory.map((c) => ({ label: c.category, value: c.amount, hint: `${c.category} · ${plural(c.count, "entry", "entries")}` }))} />}
              </CardBody>
            </Card>
          )}
          {showAside && (
            <Card>
              <CardHeader title="By status" />
              <CardBody>
                <ul className="flex flex-col gap-2 text-[13px]">
                  {EXPENSE_STATUSES.map((s) => {
                    const t = statusTotals.get(s);
                    return (
                      <li key={s} className="flex items-center justify-between gap-2">
                        <StatusChip domain="expense" value={s} size="sm" />
                        <span className="text-muted">{plural(t?.count ?? 0, "entry", "entries")}</span>
                        <span className="min-w-20 text-right font-semibold tabular">{inr(t?.amount ?? 0)}</span>
                      </li>
                    );
                  })}
                </ul>
              </CardBody>
            </Card>
          )}
          {pendingForMe.length > 0 && (
            <Card>
              <CardHeader title="Waiting for your approval" href="/expenses?view=approve" hrefLabel="Open queue" />
              <CardBody className="flex flex-col">
                {pendingForMe.map((r) => (
                  <div key={r._id} data-href={`/expenses/${r._id}`} className="flex cursor-pointer flex-col gap-2 border-t border-line-soft py-3 first:border-t-0 first:pt-0">
                    <div className="text-[13px]">
                      <Link href={`/expenses/${r._id}`} className="font-semibold text-ink hover:text-brand-600">
                        {names.get(r.user) ?? "Someone"} · {inr(r.amount, true)}
                      </Link>
                      <div className="text-muted">
                        {r.category} · {r.receipts.length ? "receipt attached" : "no receipt"}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <RejectExpenseButton id={r._id} size="sm" />
                      <ApproveExpenseButton id={r._id} size="sm" />
                    </div>
                  </div>
                ))}
              </CardBody>
            </Card>
          )}
          {!showAside && pendingForMe.length === 0 && (
            <Card>
              <CardBody className="pt-5 text-[13px] text-muted">
                {view === "approve" ? "Approve or reject each claim. The person is notified straight away." : "Record the payment once the money has been sent. The person is notified."}
              </CardBody>
            </Card>
          )}
        </aside>
      </div>
    </PageBody>
  );
}
