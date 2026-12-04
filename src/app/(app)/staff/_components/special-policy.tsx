"use client";

import { useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import type { StaffPolicy } from "@/lib/models/user";
import { defaultPolicy, weekLabel, type AttendancePolicy } from "@/lib/domain/staff-policy";
import { formatDuration } from "@/lib/time";
import { Alert } from "@/components/ui/page";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ActionForm, Field, FormActions, FormGrid, FormSection, SubmitButton } from "@/components/ui/form";
import { Input, Switch, Textarea } from "@/components/ui/input";
import { PillCheck } from "../../settings/ui";
import { SATURDAY_WEEKS, WEEKDAYS } from "../../settings/constants";
import { saveStaffPolicy } from "../[id]/policy-actions";

export interface PolicyLeaveType {
  id: string;
  name: string;
  /** Company annual quota. */
  quota: number;
}

/**
 * "Treat specially" switch and form (staff.edit): the person's own working week, office hours, full / half-day
 * thresholds and leave quotas. Switched off, the person follows the company policy again (the values are kept).
 */
export function SpecialPolicyButton({
  userId,
  name,
  today,
  company,
  policy,
  leaveTypes,
}: {
  userId: string;
  name: string;
  today: string;
  company: AttendancePolicy;
  policy: StaffPolicy | null;
  leaveTypes: PolicyLeaveType[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" size="sm" icon={<SlidersHorizontal className="size-4" aria-hidden />} onClick={() => setOpen(true)}>
        {policy?.enabled ? "Edit" : "Set up"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title="Special treatment" description={`Working days, hours and leave for ${name} only. Everyone else keeps the company policy.`} size="lg">
        {/* Remount on every open so the form starts from the saved values. */}
        {open && <PolicyForm userId={userId} today={today} company={company} policy={policy} leaveTypes={leaveTypes} onClose={() => setOpen(false)} />}
      </Dialog>
    </>
  );
}

function PolicyForm({
  userId,
  today,
  company,
  policy,
  leaveTypes,
  onClose,
}: {
  userId: string;
  today: string;
  company: AttendancePolicy;
  policy: StaffPolicy | null;
  leaveTypes: PolicyLeaveType[];
  onClose: () => void;
}) {
  const start = policy ?? defaultPolicy(company);
  const [on, setOn] = useState(Boolean(policy?.enabled));
  const [workingDays, setWorkingDays] = useState<number[]>(start.workingDays);
  const [full, setFull] = useState(String(start.fullDayMinutes));
  const [half, setHalf] = useState(String(start.halfDayMinutes));
  const satWorking = workingDays.includes(6);

  return (
    <ActionForm action={saveStaffPolicy} values={{ userId }} successMessage={false} onSuccess={onClose}>
      <Switch
        name="enabled"
        checked={on}
        onChange={(e) => setOn(e.target.checked)}
        label="Treat specially"
        description={on ? "The settings below replace the company policy for this person." : `Follows the company policy: ${weekLabel(company)}, ${company.officeStart}–${company.officeEnd}.`}
      />

      {!on && policy && !policy.enabled && <p className="text-[13px] text-muted">A special policy was set before; switch on to use it again.</p>}

      {on && (
        <>
          <FormSection title="Working week" description="Weekly offs on the muster roll, leave day counts and payroll follow this week.">
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-[13px] font-semibold text-ink-2">Working days</legend>
              <div className="flex flex-wrap gap-2">
                {WEEKDAYS.map((d) => (
                  <PillCheck
                    key={d.value}
                    name="workingDays[]"
                    value={String(d.value)}
                    label={d.label}
                    checked={workingDays.includes(d.value)}
                    onChange={(c) => setWorkingDays((w) => (c ? [...w, d.value] : w.filter((x) => x !== d.value)))}
                  />
                ))}
              </div>
            </fieldset>
            {satWorking && (
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-[13px] font-semibold text-ink-2">Saturdays off</legend>
                <div className="flex flex-wrap gap-2">
                  {SATURDAY_WEEKS.map((w) => (
                    <PillCheck key={w.value} name="saturdaysOff[]" value={String(w.value)} label={w.label} defaultChecked={start.saturdaysOff.includes(w.value)} />
                  ))}
                </div>
                <p className="text-xs text-muted">
                  Company: {company.saturdaysOff.length ? `${company.saturdaysOff.map((n) => SATURDAY_WEEKS.find((w) => w.value === n)?.label).join(" & ")} Saturdays off` : "no Saturdays off"}. Leave all
                  unticked to make every Saturday a working day.
                </p>
              </fieldset>
            )}
          </FormSection>

          <FormSection title="Hours">
            <FormGrid cols={3}>
              <Field label="Office starts" name="officeStart" required>
                <Input id="officeStart" name="officeStart" type="time" defaultValue={start.officeStart} />
              </Field>
              <Field label="Office ends" name="officeEnd" required>
                <Input id="officeEnd" name="officeEnd" type="time" defaultValue={start.officeEnd} />
              </Field>
              <Field label="Late grace (minutes)" name="graceMinutes" required>
                <Input id="graceMinutes" name="graceMinutes" type="number" min={0} max={240} defaultValue={start.graceMinutes} />
              </Field>
              <Field label="Full day (minutes)" name="fullDayMinutes" required hint={`${formatDuration(Number(full) || 0)} or more is a full day.`}>
                <Input id="fullDayMinutes" name="fullDayMinutes" type="number" min={30} max={1440} value={full} onChange={(e) => setFull(e.target.value)} />
              </Field>
              <Field label="Half day (minutes)" name="halfDayMinutes" required hint={`${formatDuration(Number(half) || 0)} or more is a half day.`}>
                <Input id="halfDayMinutes" name="halfDayMinutes" type="number" min={15} max={1440} value={half} onChange={(e) => setHalf(e.target.value)} />
              </Field>
              <Field label="Applies from" name="from" required hint="Earlier days keep the company week.">
                <Input id="from" name="from" type="date" defaultValue={start.from ?? today} />
              </Field>
            </FormGrid>
          </FormSection>

          {leaveTypes.length > 0 && (
            <FormSection title="Leave per year" description="Leave empty to keep the company quota. Balances are pro-rated the same way.">
              <FormGrid cols={3}>
                {leaveTypes.map((t) => (
                  <Field key={t.id} label={t.name} name={`quota_${t.id}`} hint={`Company: ${t.quota} days`}>
                    <Input id={`quota_${t.id}`} name={`quota_${t.id}`} type="number" min={0} max={365} step={0.5} placeholder={String(t.quota)} defaultValue={start.leaveQuotas?.[t.id] ?? ""} />
                  </Field>
                ))}
              </FormGrid>
            </FormSection>
          )}

          <Field label="Reason / agreement" name="note" hint="Why this person is treated differently; shown to HR on the profile.">
            <Textarea id="note" name="note" rows={2} maxLength={500} defaultValue={start.note ?? ""} />
          </Field>
          <Alert tone="info">Attendance already recorded from the start date is re-checked for late marks and half days.</Alert>
        </>
      )}

      <FormActions>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <SubmitButton disabled={!on && !policy?.enabled}>{on ? "Save policy" : "Use company policy"}</SubmitButton>
      </FormActions>
    </ActionForm>
  );
}
