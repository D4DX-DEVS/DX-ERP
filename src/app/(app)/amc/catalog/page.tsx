import { and, asc, eq } from "drizzle-orm";
import { ListChecks } from "lucide-react";
import { can, requirePagePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { AmcCatalogItem } from "@/lib/models";
import { param, type SearchParams } from "@/lib/query";
import { getSettings } from "@/lib/settings";
import { usdInrRate } from "@/lib/fx";
import { inr, usd } from "@/lib/format";
import { EmptyState, PageBody, PageHeader } from "@/components/ui/page";
import { Card } from "@/components/ui/card";
import { Chip, Tag } from "@/components/ui/chip";
import { TableWrap, THead, Th, Td, Tr } from "@/components/ui/table";
import { FilterBar, SelectFilter } from "@/components/ui/filters";
import { AmcTabs } from "../_components/amc-tabs";
import { CHARGING_LABEL, FREQUENCY_LABEL, defaultUnitPrice } from "../_lib/pricing";
import { CatalogActiveToggle, CatalogItemDialog } from "./catalog-dialog";

export const metadata = { title: "AMC cost catalog" };

/** Cost catalog (FRS §15.5). Everyone with `amc.view` sees selling prices; costs and markups need `amc.costs` or `amc.catalog`. */
export default async function CatalogPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const user = await requirePagePermission("amc.view");
  const sp = await searchParams;
  const canEdit = can(user, "amc.catalog");
  const showCosts = canEdit || can(user, "amc.costs");
  const category = param(sp, "category");
  const showInactive = param(sp, "status") === "inactive";

  const [settings, fx, rows] = await Promise.all([
    getSettings(),
    usdInrRate(),
    db()
      .select()
      .from(AmcCatalogItem)
      .where(and(category ? eq(AmcCatalogItem.category, category) : undefined, eq(AmcCatalogItem.active, !showInactive)))
      .orderBy(asc(AmcCatalogItem.category), asc(AmcCatalogItem.name))
      .limit(500),
  ]);
  const fxRate = fx?.rate ?? null;
  const categories = settings.amc.categories;
  const price = (r: (typeof rows)[number]) => (r.sellPrice != null || r.costCurrency === "INR" || fxRate ? defaultUnitPrice(r.cost, r.costCurrency, fxRate ?? 0, r.markupPercent, r.sellPrice) : null);
  const cols = showCosts ? 9 : 7;

  return (
    <PageBody>
      <PageHeader
        overline="Sales"
        title="AMC"
        description="Recurring costs and services used to price annual maintenance contracts."
        actions={canEdit ? <CatalogItemDialog categories={categories} fxRate={fxRate} /> : undefined}
      />
      <AmcTabs active="catalog" />
      <FilterBar>
        <SelectFilter param="category" options={categories.map((c) => ({ value: c, label: c }))} allLabel="All categories" />
        <SelectFilter
          param="status"
          options={[{ value: "inactive", label: "Inactive items" }]}
          allLabel="Active items"
        />
      </FilterBar>
      {rows.length === 0 ? (
        <EmptyState
          icon={<ListChecks className="size-6" />}
          title={showInactive ? "No inactive items" : "No catalog items yet"}
          description={canEdit ? "Add hosting, domains, licences, monitoring and support items to price AMCs from." : "Ask finance to add the cost items AMCs are priced from."}
        />
      ) : (
        <Card>
          <TableWrap phone={[1, cols]} tablet={[1, 2, showCosts ? 6 : 4, cols]}>
            <THead>
              <Th>Item</Th>
              <Th>Category</Th>
              <Th>Frequency</Th>
              {showCosts && <Th align="right">Cost</Th>}
              {showCosts && <Th align="right">Markup</Th>}
              <Th align="right">Price / unit</Th>
              <Th>Charged</Th>
              <Th>Level</Th>
              <Th align="right">
                <span className="sr-only">Actions</span>
              </Th>
            </THead>
            <tbody>
              {rows.map((r) => {
                const p = price(r);
                return (
                  <Tr key={r._id}>
                    <Td>
                      <div className="font-medium text-ink">{r.name}</div>
                      {r.description && <div className="text-xs text-muted">{r.description}</div>}
                      {r.quantityQuestion && <div className="text-xs text-muted">Asks: {r.quantityQuestion}</div>}
                    </Td>
                    <Td>{r.category}</Td>
                    <Td>
                      {FREQUENCY_LABEL[r.frequency]}
                      <div className="text-xs text-muted">per {r.unit}</div>
                    </Td>
                    {showCosts && <Td align="right">{r.costCurrency === "USD" ? usd(r.cost) : inr(r.cost, true)}</Td>}
                    {showCosts && <Td align="right">{r.sellPrice != null ? <span className="text-muted">Fixed</span> : `${r.markupPercent}%`}</Td>}
                    <Td align="right">{p === null ? <span className="text-muted">Needs rate</span> : inr(p, true)}</Td>
                    <Td>{CHARGING_LABEL[r.charging]}</Td>
                    <Td>
                      {r.level === "mandatory" ? <Chip tone="blue">Mandatory</Chip> : r.level === "recommended" ? <Tag tone="green">Recommended</Tag> : <Tag>Optional</Tag>}
                    </Td>
                    <Td align="right">
                      {canEdit && (
                        <div className="flex items-center justify-end gap-1">
                          <CatalogItemDialog
                            categories={categories}
                            fxRate={fxRate}
                            initial={{
                              id: r._id,
                              name: r.name,
                              description: r.description ?? "",
                              category: r.category,
                              frequency: r.frequency,
                              unit: r.unit,
                              cost: String(r.cost),
                              costCurrency: r.costCurrency,
                              markupPercent: String(r.markupPercent),
                              sellPrice: r.sellPrice != null ? String(r.sellPrice) : "",
                              charging: r.charging,
                              sac: r.sac ?? "",
                              level: r.level,
                              quantityQuestion: r.quantityQuestion ?? "",
                              noteQuestion: r.noteQuestion ?? "",
                              active: r.active,
                            }}
                          />
                          <CatalogActiveToggle id={r._id} active={r.active} />
                        </div>
                      )}
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </TableWrap>
        </Card>
      )}
      {showCosts && fxRate && <p className="text-xs text-muted">Dollar prices use today’s rate of {inr(fxRate, true)} per $1; each AMC records its own rate.</p>}
    </PageBody>
  );
}
