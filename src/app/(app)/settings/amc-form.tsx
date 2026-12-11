"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ActionForm, Field } from "@/components/ui/form";
import { Input, Select, Textarea } from "@/components/ui/input";
import type { AmcSettings } from "@/lib/config-defaults";
import type { AmcBillingFrequency } from "@/lib/models/amc";
import { SupportEditor } from "@/app/(app)/amc/_components/support-editor";
import { supportDraft } from "@/app/(app)/amc/_lib/support-draft";
import { BILLING_LABEL } from "@/app/(app)/amc/_lib/pricing";
import { saveAmcDefaults } from "./amc-actions";
import { CGrid, SaveRow, SettingsCard } from "./ui";

function Num({ name, label, value, hint, max, step = "1" }: { name: keyof AmcSettings; label: string; value: number; hint?: string; max: number; step?: string }) {
  return (
    <Field label={label} name={name} required hint={hint}>
      <Input id={name} name={name} type="number" inputMode="decimal" min={0} max={max} step={step} defaultValue={value} />
    </Field>
  );
}

function Lines({ name, label, value, hint }: { name: keyof AmcSettings; label: string; value: string[]; hint?: ReactNode }) {
  return (
    <Field label={label} name={name} hint={hint ?? "One per line."}>
      <Textarea id={name} name={name} rows={6} defaultValue={value.join("\n")} />
    </Field>
  );
}

/** Settings → AMC defaults: pricing defaults, commercial terms, option lists and the default support coverage. */
export function AmcDefaultsForm({ amc }: { amc: AmcSettings }) {
  const [support, setSupport] = useState(() => supportDraft(amc.support));
  const options = { channels: amc.channelOptions, services: amc.serviceOptions, maintenance: amc.maintenanceOptions, exclusions: amc.exclusionOptions };
  return (
    <ActionForm action={saveAmcDefaults} values={{ support }} className="gap-4">
      <SettingsCard title="Pricing" description="Starting values for the cost catalog and new AMCs. Each AMC can change them.">
        <CGrid cols={3}>
          <Num name="markupPercent" label="Default markup %" value={amc.markupPercent} max={1000} step="0.01" />
          <Num name="contingencyPercent" label="Contingency %" value={amc.contingencyPercent} max={100} step="0.01" hint="Internal buffer folded into prices." />
          <Num name="minMarginPercent" label="Minimum margin %" value={amc.minMarginPercent} max={100} step="0.01" hint="Lower margins need approval before sending." />
        </CGrid>
        <div className="mt-4">
          <Lines
            name="categories"
            label="Cost catalog categories"
            value={amc.categories}
            hint={
              <>
                One per line. These are only the group names. The items themselves (hosting, domains, email…), with their costs, are added in{" "}
                <Link href="/amc/catalog" className="font-medium text-brand-600 hover:underline">
                  AMC → Cost catalog
                </Link>
                .
              </>
            }
          />
        </div>
      </SettingsCard>

      <SettingsCard title="Commercial terms" description="Defaults for new AMCs, and timing for reminders and instalment invoices.">
        <CGrid cols={3}>
          <Num name="termMonths" label="Term (months)" value={amc.termMonths} max={120} />
          <Field label="Billing" name="billingFrequency" required>
            <Select id="billingFrequency" name="billingFrequency" defaultValue={amc.billingFrequency}>
              {(Object.keys(BILLING_LABEL) as AmcBillingFrequency[]).map((k) => (
                <option key={k} value={k}>
                  {BILLING_LABEL[k]} in advance
                </option>
              ))}
            </Select>
          </Field>
          <Num name="paymentTermDays" label="Invoice payment term (days)" value={amc.paymentTermDays} max={365} />
          <Num name="escalationPercent" label="Renewal price increase %" value={amc.escalationPercent} max={100} step="0.01" />
          <Num name="noticeDays" label="Notice period (days)" value={amc.noticeDays} max={365} />
          <Num name="validityDays" label="Quotation validity (days)" value={amc.validityDays} max={365} />
          <Num name="renewalReminderDays" label="Renewal reminder (days before end)" value={amc.renewalReminderDays} max={365} hint="Set on the AMC's contract." />
          <Num name="invoiceLeadDays" label="Draft invoices (days ahead)" value={amc.invoiceLeadDays} max={60} hint="Instalment invoices are drafted this early." />
        </CGrid>
      </SettingsCard>

      <SettingsCard title="Support option lists" description="What the AMC builder offers to tick. Lists on existing AMCs are not changed.">
        <CGrid>
          <Lines name="channelOptions" label="Support channels" value={amc.channelOptions} />
          <Lines name="serviceOptions" label="Support services" value={amc.serviceOptions} />
          <Lines name="maintenanceOptions" label="Preventive maintenance" value={amc.maintenanceOptions} />
          <Lines name="exclusionOptions" label="Exclusions" value={amc.exclusionOptions} />
        </CGrid>
      </SettingsCard>

      <SettingsCard title="Default support coverage" description="What a new AMC starts with when it is not built from a package, and so its starting price: included hours × hourly rate × the term. Uses the lists as last saved.">
        <SupportEditor value={support} onChange={setSupport} options={options} showCosts />
        <SaveRow />
      </SettingsCard>
    </ActionForm>
  );
}
