import type { Metadata } from "next";
import Link from "next/link";
import { IdCard as IdCardIcon } from "lucide-react";
import { and, asc, count, eq, isNull } from "drizzle-orm";
import { requirePagePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { cardFooter } from "@/lib/id-card/card";
import { Designation, IdCard, User } from "@/lib/models";
import { EXITED_STATUSES } from "@/lib/people";
import { PAGE_SIZE, pageParam, param, type SearchParams } from "@/lib/query";
import { getSettings } from "@/lib/settings";
import { inList, notInList, searchAny } from "@/lib/sql";
import { fmtDate } from "@/lib/time";
import { PersonCell } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { ChipFilters, FilterBar, Pagination, SearchInput } from "@/components/ui/filters";
import { EmptyState, PageBody, PageHeader } from "@/components/ui/page";
import { EmptyRow, TableWrap, Td, Th, THead, Tr } from "@/components/ui/table";
import { STAFF_TYPES } from "../_lib/directory";
import { CardFooterButton } from "./_components/footer-form";

export const metadata: Metadata = { title: "ID cards" };

const CARD_FILTERS = { issued: "Issued", none: "Not issued", revoked: "Revoked" } as const;

/** HR issues staff ID cards (staff.edit): who has one, who doesn't, and the footer printed on every card. */
export default async function IdCardsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePagePermission("staff.edit");
  const sp = await searchParams;
  const page = pageParam(sp);
  const settings = await getSettings();
  const filter = param(sp, "card");
  const q = param(sp, "q");

  // Current staff only: a card stops working when the person leaves.
  const current = and(inList(User.personType, [...STAFF_TYPES]), notInList(User.status, EXITED_STATUSES), searchAny(q, User.name, User.employeeId, User.email));
  const cardCond = filter === "issued" ? eq(IdCard.status, "active") : filter === "revoked" ? eq(IdCard.status, "revoked") : filter === "none" ? isNull(IdCard._id) : undefined;
  const where = and(current, cardCond);

  const [rows, [{ total }], counts] = await Promise.all([
    db()
      .select({ id: User._id, name: User.name, employeeId: User.employeeId, photo: User.photo, designation: Designation.name, status: IdCard.status, issuedAt: IdCard.issuedAt })
      .from(User)
      .leftJoin(IdCard, eq(IdCard.user, User._id))
      .leftJoin(Designation, eq(Designation._id, User.designation))
      .where(where)
      .orderBy(asc(User.name))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db().select({ total: count() }).from(User).leftJoin(IdCard, eq(IdCard.user, User._id)).where(where),
    db().select({ status: IdCard.status, n: count() }).from(User).leftJoin(IdCard, eq(IdCard.user, User._id)).where(current).groupBy(IdCard.status),
  ]);
  const countOf = (status: string | null) => counts.find((c) => c.status === status)?.n ?? 0;
  const filterCounts = { issued: countOf("active"), none: countOf(null), revoked: countOf("revoked") };
  const fallback = cardFooter({ ...settings, idCard: { address: "", website: "" } });

  return (
    <PageBody>
      <PageHeader
        back={{ href: "/staff", label: "Staff" }}
        title="ID cards"
        description="Issue each person's ID card. The QR code on the back opens the card as a PDF; it stops working when the card is revoked or the person leaves."
        actions={<CardFooterButton address={settings.idCard.address} website={settings.idCard.website} fallback={fallback} />}
      />

      <Card>
        <div className="flex flex-col gap-3 border-b border-line-soft px-4 py-3.5">
          <ChipFilters
            param="card"
            allLabel="All"
            options={(Object.keys(CARD_FILTERS) as (keyof typeof CARD_FILTERS)[]).map((key) => ({ value: key, label: CARD_FILTERS[key], count: filterCounts[key] }))}
          />
          <FilterBar>
            <SearchInput placeholder="Name, email or employee ID" />
          </FilterBar>
        </div>
        <TableWrap phone={[1, 3]} tablet={[1, 2, 3, "last"]}>
          <THead>
            <Th>Person</Th>
            <Th>Designation</Th>
            <Th>ID card</Th>
            <Th>Issued</Th>
            <Th />
          </THead>
          <tbody>
            {rows.length === 0 && (
              <EmptyRow colSpan={5}>
                <EmptyState
                  icon={<IdCardIcon className="size-5" />}
                  title={q || filter ? "No one matches these filters" : "No staff yet"}
                  description={q || filter ? "Try a different search or filter." : undefined}
                />
              </EmptyRow>
            )}
            {rows.map((r) => {
              const href = `/staff/id-cards/${r.id}`;
              return (
                <Tr key={r.id} href={href}>
                  <Td>
                    <PersonCell name={r.name} sub={r.employeeId} photo={r.photo} href={href} />
                  </Td>
                  <Td>{r.designation ?? "—"}</Td>
                  <Td>
                    {r.status === "active" ? (
                      <Chip tone="green" size="sm">
                        Issued
                      </Chip>
                    ) : r.status === "revoked" ? (
                      <Chip tone="red" size="sm">
                        Revoked
                      </Chip>
                    ) : (
                      <Chip tone="gray" size="sm">
                        Not issued
                      </Chip>
                    )}
                  </Td>
                  <Td>{r.issuedAt && r.status === "active" ? fmtDate(r.issuedAt) : "—"}</Td>
                  <Td align="right">
                    <Link href={href} className="text-[13px] font-semibold whitespace-nowrap text-brand-600 hover:underline">
                      {r.status === "active" ? "Open" : "Issue card"}
                    </Link>
                  </Td>
                </Tr>
              );
            })}
          </tbody>
        </TableWrap>
        <Pagination page={page} pageSize={PAGE_SIZE} total={total} />
      </Card>
    </PageBody>
  );
}
