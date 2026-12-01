import { asc, and, desc, gte, lte } from "drizzle-orm";
import { FileDown, Paperclip } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { Bill, Project, type BillCurrency } from "@/lib/models";
import { monthParam, param, type SearchParams } from "@/lib/query";
import { inr, plural, usd } from "@/lib/format";
import { usdInrRate } from "@/lib/fx";
import { addMonths, fmtDate, monthKey, monthRange, todayKey } from "@/lib/time";
import { Alert, EmptyState, PageBody, PageHeader, StatCard } from "@/components/ui/page";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { buttonClass } from "@/components/ui/button";
import { TableWrap, THead, Th, Td, Tr } from "@/components/ui/table";
import { LinkTabs, Segmented } from "@/components/ui/tabs";
import { HBarList } from "@/components/ui/charts";
import { MonthNav } from "@/app/(app)/attendance/_components/month-nav";
import { expenseTabCounts, expenseTabs } from "../data";
import { AddBill, BillActions, CopyPreviousMonth } from "./bill-dialog";
import { billValue, splitBill, sumBills } from "./money";
import { BillProjects } from "./split-editor";

export const metadata = { title: "Bills" };

const columns = { _id: Bill._id, date: Bill.date, name: Bill.name, category: Bill.category, currency: Bill.currency, amount: Bill.amount, rate: Bill.rate, amountInr: Bill.amountInr, notes: Bill.notes, attachments: Bill.attachments, allocations: Bill.allocations };

/** Company bills (AI tools, hosting, subscriptions …) for one month, in rupees or dollars: list, totals, by category and a PDF report. */
export default async function BillsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const user = await requirePagePermission("bills.manage");
  const sp = await searchParams;
  const month = monthParam(sp, "month") ?? monthKey();
  const range = monthRange(month);
  const prevRange = monthRange(addMonths(month, -1));
  const today = todayKey();
  const monthLabel = fmtDate(range.from, "MMMM yyyy");
  const prevLabel = fmtDate(prevRange.from, "MMMM yyyy");

  const inMonth = (r: { from: string; to: string }) => and(gte(Bill.date, r.from), lte(Bill.date, r.to));
  const [rows, previous, counts, fx, projects] = await Promise.all([
    db().select(columns).from(Bill).where(inMonth(range)).orderBy(asc(Bill.date), asc(Bill.createdAt)).limit(1000),
    db().select({ currency: Bill.currency, amount: Bill.amount, amountInr: Bill.amountInr }).from(Bill).where(inMonth(prevRange)).limit(1000),
    expenseTabCounts(user),
    usdInrRate(),
    // Projects a bill can be split across (all of them: hosting often outlives delivery).
    db().select({ _id: Project._id, projectNo: Project.projectNo, title: Project.title }).from(Project).orderBy(desc(Project.createdAt)).limit(1000),
  ]);
  const projectOptions = projects.map((p) => ({ id: p._id, label: `${p.projectNo} · ${p.title}` }));
  const projectLabel = new Map(projectOptions.map((p) => [p.id, p.label]));

  // Totals in dollars need today's rate for rupee bills; without one the page stays in rupees.
  const wantsUsd = param(sp, "currency") === "USD";
  const view: BillCurrency = wantsUsd && fx ? "USD" : "INR";
  const rate = fx?.rate ?? null;
  const money = (n: number) => (view === "USD" ? usd(n) : inr(n, true));
  const total = sumBills(rows, view, rate);
  const prevTotal = sumBills(previous, view, rate);
  const change = Math.round((total - prevTotal) * 100) / 100;
  const byCategory = [...rows.reduce((m, r) => m.set(r.category, (m.get(r.category) ?? 0) + billValue(r, view, rate)), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
  // Each bill's project shares, in the currency the page shows.
  const splits = new Map(
    rows.map((r) => {
      const { shares, unallocated } = splitBill(r.amount, r.allocations);
      const inView = (part: number) => (r.amount ? (part / r.amount) * billValue(r, view, rate) : 0);
      return [r._id, { shares: shares.map((x) => ({ ...x, value: inView(x.amount) })), unallocated: inView(unallocated) }];
    }),
  );
  const byProject = [...rows.reduce((m, r) => {
    for (const x of splits.get(r._id)!.shares) m.set(x.project, (m.get(x.project) ?? 0) + x.value);
    return m;
  }, new Map<string, number>())].sort((a, b) => b[1] - a[1]);
  const notSplit = Math.round((total - byProject.reduce((t, [, v]) => t + v, 0)) * 100) / 100;
  const usdBills = rows.filter((r) => r.currency === "USD").length;
  const withInvoice = rows.filter((r) => r.attachments.length > 0).length;
  // New bills start on today when viewing this month, else on the 1st of the month being viewed.
  const defaultDate = today.startsWith(month) ? today : range.from;
  const href = (currency: BillCurrency) => `/expenses/bills?${new URLSearchParams({ month, ...(currency === "USD" ? { currency } : {}) }).toString()}`;

  return (
    <BillProjects projects={projectOptions}>
      <PageBody>
        <PageHeader
          overline="Finance"
          title="Expenses"
          actions={
            <>
              <MonthNav basePath="/expenses/bills" month={month} params={{ currency: view === "USD" ? "USD" : undefined }} />
              <a href={`/expenses/bills/report?month=${month}&currency=${view}`} className={buttonClass("secondary")}>
                <FileDown className="size-4" aria-hidden /> <span className="max-sm:sr-only">Download PDF</span>
              </a>
              <AddBill defaultDate={defaultDate} monthLabel={monthLabel} defaultRate={rate} />
            </>
          }
        />

        <LinkTabs items={expenseTabs(user, "bills", counts)} />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Segmented
            items={[
              { href: href("INR"), label: "Totals in ₹ INR", active: view === "INR" },
              { href: href("USD"), label: "Totals in $ USD", active: view === "USD" },
            ]}
          />
          <p className="text-xs text-muted">
            {rate
              ? `$1 = ${inr(rate, true)} ${fx?.source === "live" ? "(today's ECB rate)" : "(last rate used; live rate unavailable)"}. Dollar bills keep the rate of their own date.`
              : "Live exchange rate unavailable: dollar bills need a rate typed in."}
          </p>
        </div>
        {wantsUsd && !fx && <Alert tone="warning">Totals are shown in rupees because no USD rate is available right now.</Alert>}

        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <StatCard compact label={`Total · ${fmtDate(range.from, "MMMM")}`} value={money(total)} sub={`${plural(rows.length, "bill")}${usdBills ? ` · ${usdBills} in USD` : ""}${rows.length ? ` · ${withInvoice} with invoice` : ""}`} />
          <StatCard compact label={fmtDate(prevRange.from, "MMMM")} value={money(prevTotal)} sub="Previous month" />
          <StatCard
            compact
            label="Change"
            value={<span className={change > 0 ? "text-danger" : change < 0 ? "text-success" : undefined}>{`${change > 0 ? "+" : change < 0 ? "−" : ""}${money(Math.abs(change))}`}</span>}
            sub={prevTotal > 0 ? `${change >= 0 ? "+" : "−"}${Math.abs(Math.round((change / prevTotal) * 100))}% vs last month` : "No bills last month"}
          />
        </div>

        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
          <Card>
            <CardHeader
              title={`Bills · ${monthLabel}`}
              subtitle="Company running costs paid this month. Totals add up automatically."
              action={previous.length > 0 ? <CopyPreviousMonth month={month} previousLabel={prevLabel} count={previous.length} /> : undefined}
            />
            {rows.length === 0 ? (
              <EmptyState
                title="No bills this month"
                description={previous.length > 0 ? `Add bills one by one, or copy the ${plural(previous.length, "bill")} from ${prevLabel} and edit what changed.` : "Add AI tools, hosting, subscriptions and other company costs as they are paid."}
              />
            ) : (
              <TableWrap phone={[2, 4, "last"]} tablet={[1, 2, 3, 4, "last"]}>
                <THead>
                  <Th>Date</Th>
                  <Th>Expense</Th>
                  <Th>Category</Th>
                  <Th align="right">Amount ({view === "USD" ? "$" : "₹"})</Th>
                  <Th>
                    <span className="sr-only">Actions</span>
                  </Th>
                </THead>
                <tbody>
                  {rows.map((r) => (
                    <Tr key={r._id}>
                      <Td className="whitespace-nowrap text-ink-2">{fmtDate(r.date, "dd MMM")}</Td>
                      <Td>
                        <div className="font-semibold text-ink">{r.name}</div>
                        {r.notes && <div className="text-xs text-muted">{r.notes}</div>}
                        {r.attachments.length > 0 ? (
                          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                            {r.attachments.map((f) => (
                              <a key={f.file} href={`/api/files/${f.file}`} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1 text-xs font-medium text-brand-600 hover:underline">
                                <Paperclip className="size-3.5 shrink-0" aria-hidden />
                                <span className="break-all">{f.name}</span>
                              </a>
                            ))}
                          </div>
                        ) : (
                          <div className="mt-1 text-xs text-subtle">No invoice attached</div>
                        )}
                        {r.allocations.length > 0 && (
                          <details className="mt-1 text-xs">
                            <summary className="cursor-pointer font-medium text-ink-2 hover:text-brand-600">Split across {plural(r.allocations.length, "project")}</summary>
                            <ul className="mt-1 flex flex-col gap-0.5 border-l-2 border-line pl-2">
                              {splits.get(r._id)!.shares.map((x) => (
                                <li key={x.project} className="flex justify-between gap-3">
                                  <span className="min-w-0 break-words text-ink-2">
                                    {projectLabel.get(x.project) ?? "Removed project"}
                                    {x.fixed && <span className="ml-1 text-muted">(fixed)</span>}
                                  </span>
                                  <span className="shrink-0 font-medium text-ink tabular">{money(x.value)}</span>
                                </li>
                              ))}
                              {splits.get(r._id)!.unallocated > 0 && (
                                <li className="flex justify-between gap-3 text-muted">
                                  <span>Not given to a project</span>
                                  <span className="tabular">{money(splits.get(r._id)!.unallocated)}</span>
                                </li>
                              )}
                            </ul>
                          </details>
                        )}
                        <div className="text-xs text-muted sm:hidden">
                          {fmtDate(r.date, "dd MMM")} · {r.category}
                        </div>
                      </Td>
                      <Td className="text-ink-2">{r.category}</Td>
                      <Td align="right">
                        <div className="font-semibold">{money(billValue(r, view, rate))}</div>
                        {/* The other currency, so both figures are on hand. */}
                        <div className="text-xs font-normal text-muted">
                          {r.currency === "USD" ? (view === "INR" ? `${usd(r.amount)} × ${r.rate}` : `${inr(r.amountInr, true)} at ${r.rate}`) : view === "USD" ? inr(r.amountInr, true) : null}
                        </div>
                      </Td>
                      <Td align="right">
                        <BillActions
                          initial={{
                            id: r._id,
                            date: r.date,
                            name: r.name,
                            category: r.category,
                            currency: r.currency,
                            amount: String(r.amount),
                            rate: r.rate ? String(r.rate) : "",
                            notes: r.notes ?? "",
                            attachments: r.attachments.map((f) => ({ id: f.file, name: f.name, size: f.size ?? 0, mime: f.mime ?? "application/octet-stream" })),
                            allocations: r.allocations.map((a) => ({ project: a.project, fixed: a.fixed == null ? "" : String(a.fixed) })),
                          }}
                          monthLabel={monthLabel}
                          defaultRate={rate}
                        />
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </TableWrap>
            )}
            {rows.length > 0 && (
              // Outside the table: TableWrap hides cells by position, which a spanning footer row would break on phones.
              <div className="flex items-center justify-between gap-3 rounded-b-[14px] border-t-2 border-line bg-field px-4 py-3 sm:px-5">
                <span className="text-sm font-semibold text-ink">Total · {plural(rows.length, "bill")}</span>
                <span className="text-right">
                  <span className="block text-base font-bold text-ink tabular">{money(total)}</span>
                  {rate && <span className="block text-xs text-muted tabular">{view === "USD" ? inr(sumBills(rows, "INR", rate), true) : `≈ ${usd(sumBills(rows, "USD", rate))}`}</span>}
                </span>
              </div>
            )}
          </Card>

          <aside className="flex min-w-0 flex-col gap-4">
            {byProject.length > 0 && (
              <Card>
                <CardHeader title="By project" subtitle={`${monthLabel} · bills split to projects`} />
                <CardBody className="flex flex-col gap-3">
                  <HBarList
                    format={view === "USD" ? "usd" : "inr"}
                    color="#0E9F75"
                    rows={byProject.slice(0, 12).map(([id, value]) => ({ label: projectLabel.get(id) ?? "Removed project", value, hint: `${projectLabel.get(id) ?? "Removed project"} · ${money(value)}` }))}
                  />
                  {byProject.length > 12 && <p className="text-xs text-muted">and {plural(byProject.length - 12, "more project")}</p>}
                  {notSplit > 0.004 && <p className="text-xs text-muted">Not split to projects: {money(notSplit)}</p>}
                </CardBody>
              </Card>
            )}
            <Card>
              <CardHeader title="By category" subtitle={monthLabel} />
              <CardBody>
                {byCategory.length === 0 ? (
                  <p className="text-[13px] text-muted">Nothing to total yet.</p>
                ) : (
                  <HBarList format={view === "USD" ? "usd" : "inr"} rows={byCategory.map(([label, value]) => ({ label, value, hint: `${label} · ${money(value)}` }))} />
                )}
              </CardBody>
            </Card>
            <Card>
              <CardBody className="pt-5 text-[13px] text-muted">
                Bills are company costs you pay directly, such as AI tools, hosting and subscriptions, in rupees or dollars. Dollar bills are converted at the rate of their
                date. Staff claims stay under All expenses. Only people with the &ldquo;Record company bills&rdquo; permission can see this tab.
              </CardBody>
            </Card>
          </aside>
        </div>
      </PageBody>
    </BillProjects>
  );
}
