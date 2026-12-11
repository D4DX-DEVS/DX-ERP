import Link from "next/link";
import { Plus } from "lucide-react";
import { and, asc, count, desc, eq, sql, type SQL } from "drizzle-orm";
import { can, requirePagePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { Amc, AmcCatalogItem, AmcPackage, Client, DocClause, type AmcStatus } from "@/lib/models";
import { idParam, pageParam, PAGE_SIZE, param, sortParam, type SearchParams, type SortChoices } from "@/lib/query";
import { inList, nocase, searchAny } from "@/lib/sql";
import { inr, inrCompact } from "@/lib/format";
import { STATUS } from "@/lib/status";
import { fmtDate } from "@/lib/time";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { StatusChip } from "@/components/ui/chip";
import { ClearFilters, FilterBar, Pagination, SearchInput, SelectFilter, SortSelect } from "@/components/ui/filters";
import { PageBody, PageHeader, StatCard } from "@/components/ui/page";
import { EmptyRow, TableWrap, THead, Th, Td, Tr } from "@/components/ui/table";
import { clientScope, hiddenClientIds } from "@/app/(app)/crm/_lib/access";
import { AmcTabs } from "./_components/amc-tabs";
import { GettingStarted, type SetupStep } from "./_components/getting-started";
import { amcScope } from "./_lib/access";
import { termLabel } from "./_lib/content";
import { BILLING_LABEL } from "./_lib/pricing";

export const metadata = { title: "AMC" };

const SORTS = {
  newest: { label: "Newest first", order: [desc(Amc.createdAt)] },
  updated: { label: "Recently updated", order: [desc(Amc.updatedAt)] },
  start: { label: "Start date (latest)", order: [desc(Amc.startDate), desc(Amc.createdAt)] },
  end: { label: "End date (soonest)", order: [asc(Amc.endDate), desc(Amc.createdAt)] },
  title: { label: "Title A–Z", order: [asc(nocase(Amc.title)), desc(Amc.createdAt)] },
  total: { label: "Total (high to low)", order: [desc(Amc.total), desc(Amc.createdAt)] },
} satisfies SortChoices<SQL[]>;

/** Fee per year before GST: the net fee spread over the term. */
const annualSql = sql<number>`coalesce(sum(${Amc.net} * 12.0 / ${Amc.termMonths}), 0)`.mapWith(Number);

export default async function AmcListPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const user = await requirePagePermission("amc.view");
  const sp = await searchParams;
  const page = pageParam(sp);
  const sort = sortParam(sp, SORTS);
  const status = param(sp, "status");
  const clientId = idParam(sp, "client");
  const q = param(sp, "q");

  const hidden = await hiddenClientIds(user);
  const scope = amcScope(hidden, user);
  const conds: (SQL | undefined)[] = [scope];
  if (status && status in STATUS.amc) conds.push(eq(Amc.status, status as AmcStatus));
  if (clientId) conds.push(eq(Amc.client, clientId));
  conds.push(searchAny(q, Amc.title, Amc.amcNo));
  const filter = and(...conds);

  const [rows, total, clients, byStatus, setup] = await Promise.all([
    db()
      .select({
        _id: Amc._id,
        amcNo: Amc.amcNo,
        version: Amc.version,
        title: Amc.title,
        client: Amc.client,
        startDate: Amc.startDate,
        endDate: Amc.endDate,
        termMonths: Amc.termMonths,
        billingFrequency: Amc.billingFrequency,
        total: Amc.total,
        status: Amc.status,
      })
      .from(Amc)
      .where(filter)
      .orderBy(...sort.order)
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db().$count(Amc, filter),
    db().select({ _id: Client._id, name: Client.name }).from(Client).where(clientScope(user)).orderBy(asc(Client.name)).limit(500),
    db().select({ status: Amc.status, n: count(), annual: annualSql }).from(Amc).where(scope).groupBy(Amc.status),
    Promise.all([
      db().$count(AmcCatalogItem, eq(AmcCatalogItem.active, true)),
      db().$count(AmcPackage, eq(AmcPackage.active, true)),
      db().$count(DocClause, eq(DocClause.active, true)),
    ]),
  ]);
  const clientNames = new Map(clients.map((c) => [c._id, c.name]));
  const missing = rows.map((r) => r.client).filter((c) => !clientNames.has(c));
  if (missing.length) {
    const extra = await db().select({ _id: Client._id, name: Client.name }).from(Client).where(inList(Client._id, missing));
    for (const c of extra) clientNames.set(c._id, c.name);
  }

  const stat = (keys: AmcStatus[]) => {
    const r = byStatus.filter((b) => keys.includes(b.status));
    return { n: r.reduce((s, b) => s + b.n, 0), annual: r.reduce((s, b) => s + b.annual, 0) };
  };
  const active = stat(["active"]);
  const accepted = stat(["accepted"]);
  const awaiting = stat(["sent", "negotiation"]);
  const drafts = stat(["draft"]);
  const filtered = Boolean(q || status || clientId);

  const [catalogItems, packages, activeClauses] = setup;
  const anyAmc = byStatus.some((b) => b.n > 0);
  const steps: SetupStep[] = [
    {
      title: "Add your running costs",
      text: "Hosting, domains, email, licences, monitoring: what each costs the company and what the client is charged.",
      done: catalogItems > 0,
      href: can(user, "amc.catalog") ? "/amc/catalog" : undefined,
      action: "Open cost catalog",
    },
    {
      title: "Make a ready-made package",
      text: "Bundle the usual items and support (e.g. Basic, Standard, Premium) so a new AMC starts already filled in.",
      done: packages > 0,
      optional: true,
      href: can(user, "amc.catalog") ? "/amc/packages" : undefined,
      action: "Open packages",
    },
    {
      title: "Add your terms and conditions",
      text: "Printed at the end of every AMC PDF: payment, termination, liability and so on. Add the starter set, then read it through and adapt it.",
      done: activeClauses > 0,
      href: can(user, "documents.templates") ? "/documents?tab=clauses" : undefined,
      action: "Open the clause library",
    },
    {
      title: "Prepare your first AMC",
      text: "Pick the client, add services and support, check the price, then finalise it and print the PDF for the client to sign.",
      done: anyAmc,
      href: can(user, "amc.manage") ? "/amc/new" : undefined,
      action: "New AMC",
    },
  ];
  const showSetup = steps.some((st) => !st.done && !st.optional) && steps.some((st) => st.href);

  return (
    <PageBody>
      <PageHeader
        overline="Sales"
        title="AMC"
        description="Annual maintenance contracts: covered systems, recurring costs and support."
        actions={
          can(user, "amc.manage") && (
            <ButtonLink href="/amc/new" icon={<Plus className="size-4" aria-hidden />}>
              New AMC
            </ButtonLink>
          )
        }
      />
      <AmcTabs active="list" />
      {showSetup && <GettingStarted steps={steps} />}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Active" value={active.n} sub={`${inrCompact(active.annual)} a year before GST`} />
        <StatCard label="Accepted, starting soon" value={accepted.n} sub={accepted.n ? `${inrCompact(accepted.annual)} a year` : "none waiting to start"} />
        <StatCard label="Awaiting the client" value={awaiting.n} sub={`${inrCompact(awaiting.annual)} a year sent or in negotiation`} />
        <StatCard label="Drafts" value={drafts.n} sub={inrCompact(drafts.annual)} />
      </div>

      <FilterBar>
        <SearchInput placeholder="Search number or title" />
        <SelectFilter param="status" label="Status" allLabel="All statuses" options={Object.entries(STATUS.amc).map(([value, [label]]) => ({ value, label }))} />
        <SelectFilter param="client" label="Client" allLabel="All clients" options={clients.map((c) => ({ value: c._id, label: c.name }))} />
        <SortSelect options={sort.options} />
        <ClearFilters />
      </FilterBar>

      <Card>
        <TableWrap phone={[1, 4, 5]} tablet={[1, 2, 4, 5]}>
          <THead>
            <Th>AMC</Th>
            <Th>Client</Th>
            <Th>Term</Th>
            <Th align="right">Total</Th>
            <Th>Status</Th>
          </THead>
          <tbody>
            {rows.length === 0 && <EmptyRow colSpan={5}>{filtered ? "No AMCs match these filters." : "No AMCs yet."}</EmptyRow>}
            {rows.map((a) => (
              <Tr key={a._id} href={`/amc/${a._id}`}>
                <Td>
                  <Link href={`/amc/${a._id}`} className="font-semibold text-ink hover:text-brand-600">
                    {a.title}
                  </Link>
                  <div className="text-xs text-muted">
                    {a.amcNo} · v{a.version}
                  </div>
                </Td>
                <Td>{clientNames.get(a.client) ?? "—"}</Td>
                <Td className="whitespace-nowrap">
                  {fmtDate(a.startDate)} – {fmtDate(a.endDate)}
                  <span className="block text-xs text-muted">
                    {termLabel(a.termMonths)} · billed {BILLING_LABEL[a.billingFrequency].toLowerCase()}
                  </span>
                </Td>
                <Td align="right" className="font-semibold">
                  {inr(a.total)}
                </Td>
                <Td>
                  <StatusChip domain="amc" value={a.status} />
                </Td>
              </Tr>
            ))}
          </tbody>
        </TableWrap>
        <Pagination page={page} pageSize={PAGE_SIZE} total={total} />
      </Card>
    </PageBody>
  );
}
