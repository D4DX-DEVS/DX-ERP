"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Tag } from "@/components/ui/chip";
import { ActionForm, Field, FormActions, FormGrid, FormSection, SubmitButton } from "@/components/ui/form";
import { Checkbox, Input, Select } from "@/components/ui/input";
import { PeoplePicker, type PickerOption } from "@/components/ui/people-picker";
import { inr } from "@/lib/format";
import { updatePerson } from "../../actions";
import { ContractPeriodFields } from "../../_components/contact-fields";
import { PersonalFields, type PersonalDefaults } from "../../_components/personal-fields";
import { BLOOD_GROUPS, defaultPayKind, GENDER_OPTIONS, PAY_KIND_OPTIONS, personTypeFor, TIME_TYPE_OPTIONS, WORK_TYPE_OPTIONS } from "../../_lib/constants";

export interface EditablePerson extends PersonalDefaults {
  id: string;
  employeeId: string;
  name: string;
  email: string;
  dob?: string;
  gender?: string;
  bloodGroup?: string;
  workType: string;
  employmentType: string;
  department?: string;
  designation?: string;
  reportingManager?: string;
  reportsToSelf: boolean;
  status: string;
  team?: string;
  joiningDate?: string;
  contractStart?: string;
  contractEnd?: string;
  contractTerms?: string;
  appraisalDate?: string;
  internship?: { startDate?: string; endDate?: string; college?: string; course?: string; assignedRole?: string; mentor?: string };
}

export interface EditablePay {
  /** "" = not set yet. */
  kind: string;
  monthly: number;
  /** Allowances on the current salary breakdown (the monthly salary can't go below them). */
  allowances: number;
}

const SERIES: Record<string, string> = { employee: "EMP", trainee: "TRN", intern: "INT" };

export function EditPersonForm({
  person,
  self,
  canEmail,
  people,
  departments,
  designations,
  statuses,
  statusLabel,
  pay,
  today,
}: {
  person: EditablePerson;
  /** Editing one's own record: employment and pay fields are read-only. */
  self: boolean;
  canEmail: boolean;
  people: PickerOption[];
  departments: { id: string; name: string }[];
  designations: { id: string; name: string; department?: string }[];
  /** Statuses that may be picked here; null when the status changes only through Lifecycle action (notice, exit, own record). */
  statuses: { key: string; label: string }[] | null;
  statusLabel: string;
  /** Null when the viewer may not see or change pay. */
  pay: EditablePay | null;
  today: string;
}) {
  const router = useRouter();
  const back = `/staff/${person.id}`;
  const [workType, setWorkType] = useState(person.workType);
  const [department, setDepartment] = useState(person.department ?? "");
  const [designation, setDesignation] = useState(person.designation ?? "");
  const [reportsToSelf, setReportsToSelf] = useState(person.reportsToSelf);
  const [joiningDate, setJoiningDate] = useState(person.joiningDate ?? "");
  const [payKind, setPayKind] = useState(pay?.kind || (pay ? defaultPayKind(person.workType) : ""));
  const [monthly, setMonthly] = useState(pay && pay.monthly > 0 ? String(pay.monthly) : "");

  const personType = personTypeFor(workType);
  const originalType = personTypeFor(person.workType);
  const internLike = personType !== "employee";
  const shownDesignations = designations.filter((d) => !department || !d.department || d.department === department || d.id === designation);
  const monthlyValue = Number(monthly.replace(/,/g, ""));
  const annual = Number.isFinite(monthlyValue) && monthlyValue > 0 ? monthlyValue * 12 : 0;
  const payChanged = pay !== null && (payKind !== pay.kind || (payKind !== "unpaid" && monthlyValue !== pay.monthly));
  const lockedHint = self ? "You can't change your own employment record. Ask another HR administrator." : undefined;

  return (
    <Card>
      <CardBody className="pt-5">
        <ActionForm action={updatePerson} values={{ userId: person.id }} successMessage="Details saved" onSuccess={() => router.push(back)} className="gap-6">
          <FormSection id="personal" title="Identity">
            <FormGrid>
              <Field label="Full name" name="name" required>
                <Input id="name" name="name" maxLength={120} defaultValue={person.name} />
              </Field>
              <Field label="Work email" name="email" hint={canEmail ? "Changing it signs the person out and re-links Google sign-in" : "Only users who manage access can change this"}>
                <Input id="email" name="email" type="email" inputMode="email" defaultValue={person.email} readOnly={!canEmail} />
              </Field>
              <Field label="Date of birth" name="dob">
                <Input id="dob" name="dob" type="date" max={today} defaultValue={person.dob ?? ""} />
              </Field>
              <FormGrid cols={1} className="sm:grid-cols-2">
                <Field label="Gender" name="gender">
                  <Select id="gender" name="gender" defaultValue={person.gender ?? ""}>
                    <option value="">—</option>
                    {GENDER_OPTIONS.map((g) => (
                      <option key={g.value} value={g.value}>
                        {g.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Blood group" name="bloodGroup">
                  <Select id="bloodGroup" name="bloodGroup" defaultValue={person.bloodGroup ?? ""}>
                    <option value="">—</option>
                    {BLOOD_GROUPS.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </Select>
                </Field>
              </FormGrid>
            </FormGrid>
          </FormSection>

          <PersonalFields defaults={person} />

          {/* Disabled inputs are not posted: one's own record keeps its employment values as they are. */}
          {self && (
            <>
              <input type="hidden" name="workType" value={person.workType} />
              <input type="hidden" name="employmentType" value={person.employmentType} />
              <input type="hidden" name="department" value={person.department ?? ""} />
              <input type="hidden" name="designation" value={person.designation ?? ""} />
              <input type="hidden" name="reportsToSelf" value={person.reportsToSelf ? "true" : ""} />
            </>
          )}

          <FormSection
            id="employment"
            title="Employment"
            description="Changes here are recorded in the person's history. Use Lifecycle action for back-dated promotions, resignations and exits."
          >
            <FormGrid>
              <Field label="Work type" name="workType" hint={lockedHint}>
                <Select id="workType" name="workType" value={workType} onChange={(e) => setWorkType(e.target.value)} disabled={self}>
                  {WORK_TYPE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Full-time / part-time" name="employmentType">
                <Select id="employmentType" name="employmentType" defaultValue={person.employmentType} disabled={self}>
                  {TIME_TYPE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              </Field>
              {personType !== originalType && (
                <p className="rounded-[10px] bg-warning-bg px-3 py-2 text-[13px] text-ink-2 sm:col-span-2">
                  Saving moves {person.name} to the <strong>{SERIES[personType]}</strong> series: a new employee code (D4DX-{SERIES[personType]}-{(joiningDate || today).slice(0, 4)}-…) replaces{" "}
                  <strong>{person.employeeId}</strong>, and their ID card shows the new code.
                </p>
              )}
              <Field label="Department" name="department">
                <Select id="department" name="department" value={department} onChange={(e) => setDepartment(e.target.value)} disabled={self}>
                  <option value="">Not assigned</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Designation" name="designation">
                <Select id="designation" name="designation" value={designation} onChange={(e) => setDesignation(e.target.value)} disabled={self}>
                  <option value="">Not assigned</option>
                  {shownDesignations.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="Reporting manager"
                name="reportingManager"
                className="sm:col-span-2"
                hint={reportsToSelf ? "Heads their own reporting line, so no reporting manager is needed. Leave requests go to HR." : undefined}
              >
                <div className="flex flex-col gap-2.5">
                  {/* Re-mounted when toggled so a manager picked before ticking "Reports to self" is cleared. */}
                  <PeoplePicker
                    key={reportsToSelf ? "self" : "manager"}
                    name="reportingManager"
                    options={people}
                    defaultValue={reportsToSelf ? undefined : person.reportingManager}
                    placeholder={reportsToSelf ? "Reports to self" : "Select reporting manager"}
                    disabled={reportsToSelf || self}
                  />
                  <Checkbox name="reportsToSelf" label="Reports to self (team lead, manager or head of a team)" checked={reportsToSelf} onChange={(e) => setReportsToSelf(e.target.checked)} disabled={self} />
                </div>
              </Field>
              <Field label="Status" name="status" hint={statuses ? undefined : "Notice periods and exits change through Lifecycle action."}>
                {statuses ? (
                  <Select id="status" name="status" defaultValue={person.status}>
                    {statuses.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <Input id="status" value={statusLabel} readOnly />
                )}
              </Field>
              <Field label="Joining date" name="joiningDate" required hint="The year is part of the employee code.">
                <Input id="joiningDate" name="joiningDate" type="date" value={joiningDate} onChange={(e) => setJoiningDate(e.target.value)} readOnly={self} />
              </Field>
              <Field label="Next appraisal" name="appraisalDate" hint="HR is reminded a week before it is due.">
                <Input id="appraisalDate" name="appraisalDate" type="date" min={joiningDate || undefined} defaultValue={person.appraisalDate ?? ""} />
              </Field>
              <Field label="Team" name="team">
                <Input id="team" name="team" maxLength={80} defaultValue={person.team ?? ""} />
              </Field>
            </FormGrid>
          </FormSection>

          <FormSection id="contract" title="Contract period" description="Leave the end date empty for an open-ended contract. HR is reminded 30 days before it ends.">
            <ContractPeriodFields defaultStart={person.contractStart} defaultEnd={person.contractEnd} fallbackStart={joiningDate || person.joiningDate} defaultTerms={person.contractTerms} />
          </FormSection>

          {internLike && (
            <FormSection id="internship" title={personType === "intern" ? "Internship" : "Traineeship"} description="To extend an internship use Completion → Extend on the internship page.">
              <FormGrid>
                <Field label="Start date" name="internStartDate">
                  <Input id="internStartDate" name="internStartDate" type="date" defaultValue={person.internship?.startDate ?? joiningDate} />
                </Field>
                <Field label="Expected end date" name="internEndDate">
                  <Input id="internEndDate" name="internEndDate" type="date" defaultValue={person.internship?.endDate ?? ""} />
                </Field>
                <Field label="College / institution" name="college">
                  <Input id="college" name="college" maxLength={150} defaultValue={person.internship?.college ?? ""} />
                </Field>
                <Field label="Course" name="course">
                  <Input id="course" name="course" maxLength={150} defaultValue={person.internship?.course ?? ""} />
                </Field>
                <Field label="Assigned role" name="assignedRole">
                  <Input id="assignedRole" name="assignedRole" maxLength={100} defaultValue={person.internship?.assignedRole ?? ""} />
                </Field>
                <Field label="Mentor" name="mentor">
                  <PeoplePicker name="mentor" options={people} defaultValue={person.internship?.mentor} placeholder="Select mentor" />
                </Field>
              </FormGrid>
            </FormSection>
          )}

          {pay && (
            <FormSection
              id="pay"
              title={
                <span className="inline-flex items-center gap-2">
                  Salary / stipend
                  <Tag tone="gray" className="gap-1 bg-navy text-white">
                    <Lock className="size-3" aria-hidden /> Restricted
                  </Tag>
                </span>
              }
              description="Payroll pays salaries and stipends from this amount and the attendance sheet. Allowances and deductions are on the Salary tab."
            >
              <FormGrid cols={3}>
                <Field label="Paid as" name="payKind" required>
                  <Select id="payKind" name="payKind" value={payKind} onChange={(e) => setPayKind(e.target.value)}>
                    {!pay.kind && <option value="">Not set</option>}
                    {PAY_KIND_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                {payKind !== "unpaid" && payKind !== "" && (
                  <>
                    <Field
                      label={`${payKind === "stipend" ? "Stipend" : "Salary"} per month (₹)`}
                      name="payMonthly"
                      required
                      hint={payKind === "salary" && pay.allowances > 0 ? `Gross, including ${inr(pay.allowances)} of allowances` : undefined}
                    >
                      <Input id="payMonthly" name="payMonthly" inputMode="decimal" value={monthly} onChange={(e) => setMonthly(e.target.value)} placeholder="25000" />
                    </Field>
                    <Field label="Annual (auto)">
                      <Input id="payAnnual" value={annual > 0 ? inr(annual) : ""} placeholder="—" readOnly tabIndex={-1} />
                    </Field>
                  </>
                )}
              </FormGrid>
              {payChanged && (
                <FormGrid>
                  <Field label="Effective from" name="payEffectiveFrom" required>
                    <Input id="payEffectiveFrom" name="payEffectiveFrom" type="date" defaultValue={today} />
                  </Field>
                  <Field label="Reason / note" name="payNote">
                    <Input id="payNote" name="payNote" maxLength={500} placeholder="e.g. Annual appraisal" />
                  </Field>
                </FormGrid>
              )}
            </FormSection>
          )}

          <FormActions className="border-t border-line-soft pt-4">
            <Button variant="secondary" onClick={() => router.push(back)}>
              Cancel
            </Button>
            <SubmitButton>Save changes</SubmitButton>
          </FormActions>
        </ActionForm>
      </CardBody>
    </Card>
  );
}
