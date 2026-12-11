import { forbidden } from "next/navigation";
import { can, requirePagePermission } from "@/lib/auth/session";
import { usdInrRate } from "@/lib/fx";
import { getSettings } from "@/lib/settings";
import { statusLabel } from "@/lib/status";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, PageBody, PageHeader } from "@/components/ui/page";
import { AmcForm } from "../../amc-form";
import { pageAmc } from "../../_lib/access";
import { currentVersionSent } from "../../_lib/documents";
import { amcFormData, amcInitial } from "../../_lib/form-data";

export const metadata = { title: "Edit AMC" };

export default async function EditAmcPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requirePagePermission("amc.view");
  if (!can(user, "amc.manage")) forbidden();
  const amc = await pageAmc(user, id);
  const header = <PageHeader back={{ href: `/amc/${id}`, label: amc.amcNo }} title="Edit AMC" description={`${amc.title} · version ${amc.version}`} />;

  if (!["draft", "sent", "negotiation"].includes(amc.status)) {
    return (
      <PageBody className="max-w-4xl">
        {header}
        <Card>
          <EmptyState
            title={`This AMC is ${statusLabel("amc", amc.status).toLowerCase()}`}
            description="Only draft, sent or negotiation AMCs can be edited."
            action={<ButtonLink href={`/amc/${id}`}>Back to AMC</ButtonLink>}
          />
        </Card>
      </PageBody>
    );
  }

  const [settings, fx] = await Promise.all([getSettings(), amc.fxRate ? null : usdInrRate()]);
  // An AMC without dollar costs has no stored rate: catalog dollar items are offered at today's rate.
  const fxRate = amc.fxRate || fx?.rate || 0;
  const data = await amcFormData(user, settings, fxRate);
  const initial = { ...amcInitial(amc, data), sent: await currentVersionSent(amc) };
  if (data.showCosts && !amc.fxRate && fxRate) initial.fxRate = String(fxRate);
  return (
    <PageBody className="max-w-7xl">
      {header}
      <AmcForm data={data} initial={initial} />
    </PageBody>
  );
}
