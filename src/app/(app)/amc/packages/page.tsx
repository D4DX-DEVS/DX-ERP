import { asc, desc, eq } from "drizzle-orm";
import { Package } from "lucide-react";
import { can, requirePagePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { AmcCatalogItem, AmcPackage } from "@/lib/models";
import { getSettings } from "@/lib/settings";
import { usdInrRate } from "@/lib/fx";
import { inr } from "@/lib/format";
import { todayKey } from "@/lib/time";
import { EmptyState, PageBody, PageHeader } from "@/components/ui/page";
import { Card, CardBody, CardFooter, CardHeader } from "@/components/ui/card";
import { ButtonLink } from "@/components/ui/button";
import { Tag } from "@/components/ui/chip";
import { AmcTabs } from "../_components/amc-tabs";
import { supportDraft } from "../_lib/support-draft";
import { lineFromCatalog, supportOptions } from "../_lib/defaults";
import { priceAmc } from "../_lib/pricing";
import { PackageActiveToggle, PackageDialog } from "./package-dialog";

export const metadata = { title: "AMC packages" };

/** Ready-made AMC starting points with an indicative yearly price (before GST). */
export default async function PackagesPage() {
  const user = await requirePagePermission("amc.view");
  const canEdit = can(user, "amc.catalog");
  const canCreate = can(user, "amc.manage");
  const [settings, fx, packages, catalog] = await Promise.all([
    getSettings(),
    usdInrRate(),
    db().select().from(AmcPackage).orderBy(desc(AmcPackage.active), asc(AmcPackage.name)).limit(100),
    db().select().from(AmcCatalogItem).where(eq(AmcCatalogItem.active, true)).orderBy(asc(AmcCatalogItem.category), asc(AmcCatalogItem.name)).limit(500),
  ]);
  const fxRate = fx?.rate ?? 0;
  const byId = new Map(catalog.map((c) => [c._id, c]));
  const options = supportOptions(settings);
  const catalogOptions = catalog.map((c) => ({ id: c._id, name: c.name, category: c.category, unit: c.unit }));

  return (
    <PageBody>
      <PageHeader
        overline="Sales"
        title="AMC"
        description="Ready-made starting points. An AMC built from a package can still be changed in every detail."
        actions={
          canEdit ? (
            <PackageDialog initial={{ name: "", description: "", items: [], support: supportDraft(settings.amc.support), active: true }} catalog={catalogOptions} options={options} showCosts={canEdit} />
          ) : undefined
        }
      />
      <AmcTabs active="packages" />
      {packages.length === 0 ? (
        <EmptyState icon={<Package className="size-6" />} title="No packages yet" description={canEdit ? "Add Basic, Standard or Premium packages to start AMCs faster." : "Packages are added by finance or management."} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {packages.map((p) => {
            const lines = p.items.flatMap((i) => {
              const item = byId.get(i.catalogItem);
              return item ? [lineFromCatalog(item, i.quantity, fxRate)] : [];
            });
            const priced = priceAmc({
              lines,
              support: p.support,
              termMonths: 12,
              billingFrequency: "annual",
              startDate: todayKey(),
              contingencyPercent: settings.amc.contingencyPercent,
              discountPercent: 0,
              taxRates: [],
              fxRate,
            });
            return (
              <Card key={p._id} className={p.active ? undefined : "opacity-70"}>
                <CardHeader title={p.name} subtitle={p.description ?? undefined} action={p.active ? undefined : <Tag>Inactive</Tag>} />
                <CardBody className="flex flex-col gap-3 text-sm">
                  <div>
                    <div className="font-display text-xl font-semibold text-ink">{inr(priced.net)}</div>
                    <div className="text-xs text-muted">per year before GST · {fxRate ? "indicative" : "dollar items need a rate"}</div>
                  </div>
                  <div className="text-ink-2">
                    {p.support.includedHours} support hours / month · {p.support.window === "24x7" ? "24×7" : "business hours"}
                    {p.support.uptime ? ` · ${p.support.uptime} uptime` : ""}
                  </div>
                  {lines.length > 0 && (
                    <ul className="list-disc pl-5 text-ink-2">
                      {lines.map((l) => (
                        <li key={l.catalogItem}>
                          {l.name}
                          {l.quantity !== 1 ? ` × ${l.quantity}` : ""}
                        </li>
                      ))}
                    </ul>
                  )}
                </CardBody>
                {(canEdit || (canCreate && p.active)) && (
                  <CardFooter>
                    {canCreate && p.active ? (
                      <ButtonLink href={`/amc/new?package=${p._id}`} size="sm">
                        Use package
                      </ButtonLink>
                    ) : (
                      <span />
                    )}
                    {canEdit && (
                      <div className="flex items-center gap-1">
                        <PackageDialog
                          initial={{
                            id: p._id,
                            name: p.name,
                            description: p.description ?? "",
                            items: p.items.filter((i) => byId.has(i.catalogItem)).map((i) => ({ catalogItem: i.catalogItem, quantity: String(i.quantity) })),
                            support: supportDraft(p.support),
                            active: p.active,
                          }}
                          catalog={catalogOptions}
                          options={options}
                          showCosts={canEdit}
                        />
                        <PackageActiveToggle id={p._id} active={p.active} />
                      </div>
                    )}
                  </CardFooter>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </PageBody>
  );
}
