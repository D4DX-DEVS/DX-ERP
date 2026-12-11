import { eq } from "drizzle-orm";
import { requirePagePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { usdInrRate } from "@/lib/fx";
import { AmcCatalogItem, AmcPackage } from "@/lib/models";
import { idParam, type SearchParams } from "@/lib/query";
import { getSettings } from "@/lib/settings";
import { inList } from "@/lib/sql";
import { addDays, todayKey } from "@/lib/time";
import { PageBody, PageHeader } from "@/components/ui/page";
import { AmcForm } from "../amc-form";
import { lineFromCatalog } from "../_lib/defaults";
import { amcFormData, lineDraft, supportFor } from "../_lib/form-data";

export const metadata = { title: "New AMC" };

export default async function NewAmcPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const user = await requirePagePermission("amc.manage");
  const sp = await searchParams;
  const [settings, fx] = await Promise.all([getSettings(), usdInrRate()]);
  const fxRate = fx?.rate ?? 0;
  const data = await amcFormData(user, settings, fxRate);

  const packageId = idParam(sp, "package");
  const [pkg] = packageId ? await db().select().from(AmcPackage).where(eq(AmcPackage._id, packageId)).limit(1) : [];
  const ids = pkg?.items.map((i) => i.catalogItem) ?? [];
  const items = ids.length ? await db().select().from(AmcCatalogItem).where(inList(AmcCatalogItem._id, ids)) : [];
  const byId = new Map(items.map((c) => [c._id, c]));
  const lines = (pkg?.items ?? []).flatMap((i) => {
    const c = byId.get(i.catalogItem);
    return c?.active ? [lineDraft(lineFromCatalog(c, i.quantity, fxRate), data)] : [];
  });
  const clientId = idParam(sp, "client");
  const a = settings.amc;

  return (
    <PageBody className="max-w-7xl">
      <PageHeader back={{ href: "/amc", label: "AMC" }} title="New AMC" description={pkg ? `Starting from the ${pkg.name} package` : "Covered systems, recurring costs and support in one priced contract."} />
      <AmcForm
        data={data}
        initial={{
          sent: false,
          title: "",
          client: clientId && data.clients.some((c) => c.id === clientId) ? clientId : "",
          projects: [],
          owner: user._id,
          validUntil: addDays(todayKey(), a.validityDays),
          systems: [],
          lines,
          support: supportFor(pkg?.support ?? a.support, data.showCosts),
          startDate: todayKey(),
          termMonths: String(a.termMonths),
          billingFrequency: a.billingFrequency,
          discountPercent: "0",
          contingencyPercent: String(a.contingencyPercent),
          taxKey: data.taxOptions[0]?.key ?? "none",
          fxRate: data.showCosts && fxRate ? String(fxRate) : "",
          escalationPercent: String(a.escalationPercent),
          noticeDays: String(a.noticeDays),
          paymentTermDays: String(a.paymentTermDays),
          vendorPriceChange: "pass_on",
          documents: data.templates.filter((t) => t.defaultForAmc).map((t) => t.id),
        }}
      />
    </PageBody>
  );
}
