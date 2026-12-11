"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FormGrid } from "@/components/ui/form";
import { Checkbox, Input, Select, Switch, Textarea } from "@/components/ui/input";
import type { AmcSeverity } from "@/lib/models/amc";
import type { SupportDraft, SupportOptions } from "../_lib/support-draft";

/** Ticks from a configurable list, plus entries typed in for this AMC. */
function CheckList({ label, options, value, onChange }: { label: string; options: string[]; value: string[]; onChange: (next: string[]) => void }) {
  const [extra, setExtra] = useState("");
  const all = [...options, ...value.filter((v) => !options.includes(v))];
  const add = () => {
    const v = extra.trim();
    if (v && !value.includes(v)) onChange([...value, v]);
    setExtra("");
  };
  return (
    <Field label={label} className="sm:col-span-2">
      <div className="flex flex-col gap-2">
        {all.map((o) => (
          <Checkbox key={o} label={o} checked={value.includes(o)} onChange={(e) => onChange(e.target.checked ? [...value, o] : value.filter((v) => v !== o))} />
        ))}
        <div className="flex gap-2">
          <Input
            aria-label={`Add to ${label.toLowerCase()}`}
            value={extra}
            onChange={(e) => setExtra(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              }
            }}
            placeholder="Add another…"
            maxLength={300}
          />
          <Button variant="secondary" onClick={add} disabled={!extra.trim()} icon={<Plus className="size-4" aria-hidden />}>
            <span className="max-sm:sr-only">Add</span>
          </Button>
        </div>
      </div>
    </Field>
  );
}

function SeverityTable({ value, onChange }: { value: AmcSeverity[]; onChange: (next: AmcSeverity[]) => void }) {
  const set = (i: number, patch: Partial<AmcSeverity>) => onChange(value.map((s, k) => (k === i ? { ...s, ...patch } : s)));
  return (
    <Field
      label="Severity levels and response times"
      className="sm:col-span-2"
      hint="P1 is the most urgent (e.g. the site is down). Response is how fast someone replies; resolution is how fast it is fixed."
    >
      <div className="flex flex-col gap-2">
        {value.map((s, i) => (
          <div key={i} className="grid grid-cols-[4.5rem_1fr_auto] gap-2 rounded-xl border border-line-soft p-2 sm:grid-cols-[4.5rem_2fr_1fr_1fr_auto]">
            <Input aria-label="Level" value={s.level} onChange={(e) => set(i, { level: e.target.value })} maxLength={10} />
            <Input aria-label="Description" value={s.label} onChange={(e) => set(i, { label: e.target.value })} maxLength={150} placeholder="Critical: system down" />
            <Button variant="ghost" size="icon-sm" aria-label="Remove level" className="sm:order-last" icon={<Trash2 className="size-4" aria-hidden />} onClick={() => onChange(value.filter((_, k) => k !== i))} />
            <Input aria-label="Response time" value={s.response} onChange={(e) => set(i, { response: e.target.value })} maxLength={100} placeholder="Response: 1 hour" className="max-sm:col-span-3" />
            <Input aria-label="Resolution target" value={s.resolution} onChange={(e) => set(i, { resolution: e.target.value })} maxLength={100} placeholder="Resolution: 8 hours" className="max-sm:col-span-3" />
          </div>
        ))}
        {value.length < 8 && (
          <Button variant="secondary" size="sm" className="self-start" icon={<Plus className="size-4" aria-hidden />} onClick={() => onChange([...value, { level: `P${value.length + 1}`, label: "", response: "", resolution: "" }])}>
            Add level
          </Button>
        )}
      </div>
    </Field>
  );
}

/** Support coverage (FRS §15.8). Cost per hour is shown only when `showCosts`. */
export function SupportEditor({ value, onChange, options, showCosts }: { value: SupportDraft; onChange: (next: SupportDraft) => void; options: SupportOptions; showCosts: boolean }) {
  const set = (patch: Partial<SupportDraft>) => onChange({ ...value, ...patch });
  return (
    <FormGrid>
      <Field label="Support window" name="support.window">
        <Select aria-label="Support window" value={value.window} onChange={(e) => set({ window: e.target.value as SupportDraft["window"] })}>
          <option value="business">Business hours</option>
          <option value="24x7">24×7</option>
        </Select>
      </Field>
      <Field label="Uptime commitment" name="support.uptime" hint="How much of the time the system is promised to be online, e.g. 99.5%. Leave blank if none is offered.">
        <Input aria-label="Uptime commitment" value={value.uptime} onChange={(e) => set({ uptime: e.target.value })} maxLength={50} placeholder="99.5%" />
      </Field>
      {value.window === "business" && (
        <>
          <Field label="Support days" name="support.days">
            <Input aria-label="Support days" value={value.days} onChange={(e) => set({ days: e.target.value })} maxLength={100} />
          </Field>
          <Field label="Support hours" name="support.hours">
            <Input aria-label="Support hours" value={value.hours} onChange={(e) => set({ hours: e.target.value })} maxLength={100} />
          </Field>
        </>
      )}
      <Field label="Holidays" name="support.holidays" className="sm:col-span-2">
        <Input aria-label="Holidays" value={value.holidays} onChange={(e) => set({ holidays: e.target.value })} maxLength={300} />
      </Field>
      <Field label="Support pricing" name="support.pricing" hint={value.pricing === "fixed" ? "One set fee each month, whatever the hours." : "The fee is the included hours × the hourly rate, every month."}>
        <Select aria-label="Support pricing" value={value.pricing} onChange={(e) => set({ pricing: e.target.value as SupportDraft["pricing"] })}>
          <option value="hours">Included hours × hourly rate</option>
          <option value="fixed">Fixed monthly fee</option>
        </Select>
      </Field>
      <Field label="Included support hours / month" name="support.includedHours" hint="Hours of D4DX team time the client gets each month for changes and fixes.">
        <Input aria-label="Included support hours per month" type="number" inputMode="decimal" min={0} step="0.5" value={value.includedHours} onChange={(e) => set({ includedHours: e.target.value })} />
      </Field>
      {value.pricing === "fixed" && (
        <Field label="Monthly support fee (₹)" name="support.fixedMonthly">
          <Input aria-label="Monthly support fee" type="number" inputMode="decimal" min={0} step="0.01" value={value.fixedMonthly} onChange={(e) => set({ fixedMonthly: e.target.value })} />
        </Field>
      )}
      <Field
        label={value.pricing === "fixed" ? "Extra hours rate (₹ / hour)" : "Hourly rate (₹)"}
        name="support.hourlyRate"
        hint={value.pricing === "fixed" ? "Charged for hours beyond the included hours." : "For the included hours and any extra hours."}
      >
        <Input aria-label="Hourly rate" type="number" inputMode="decimal" min={0} step="0.01" value={value.hourlyRate} onChange={(e) => set({ hourlyRate: e.target.value })} />
      </Field>
      {showCosts && (
        <Field label="Internal cost per support hour (₹)" name="support.costPerHour" hint="What an hour of the team's time costs D4DX. Internal: used only to work out the profit.">
          <Input aria-label="Internal cost per support hour" type="number" inputMode="decimal" min={0} step="0.01" value={value.costPerHour} onChange={(e) => set({ costPerHour: e.target.value })} />
        </Field>
      )}
      <Field label="On-site visits in the term" name="support.onsiteVisits">
        <Input aria-label="On-site visits" type="number" inputMode="numeric" min={0} step="1" value={value.onsiteVisits} onChange={(e) => set({ onsiteVisits: e.target.value })} />
      </Field>
      <Switch className="sm:col-span-2" checked={value.carryForward} onChange={(e) => set({ carryForward: e.target.checked })} label="Unused hours carry forward" description="Unused support hours roll into the next month within the term." />
      <CheckList label="Support channels" options={options.channels} value={value.channels} onChange={(channels) => set({ channels })} />
      <SeverityTable value={value.severities} onChange={(severities) => set({ severities })} />
      <CheckList label="Included services" options={options.services} value={value.services} onChange={(services) => set({ services })} />
      <CheckList label="Preventive maintenance" options={options.maintenance} value={value.maintenance} onChange={(maintenance) => set({ maintenance })} />
      <CheckList label="Exclusions" options={options.exclusions} value={value.exclusions} onChange={(exclusions) => set({ exclusions })} />
      <Field label="Service credits if service levels are missed" name="support.serviceCredits" className="sm:col-span-2" hint="A discount the client gets if response times or uptime are missed. Leave blank if none are offered.">
        <Textarea aria-label="Service credits" rows={2} value={value.serviceCredits} onChange={(e) => set({ serviceCredits: e.target.value })} maxLength={1000} />
      </Field>
    </FormGrid>
  );
}
