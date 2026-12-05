"use client";

import { useState } from "react";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ActionForm, Field, FormActions, FormGrid, SubmitButton } from "@/components/ui/form";
import { Input, Select } from "@/components/ui/input";
import { reviseSalary } from "../[id]/actions";
import { PAY_KIND_OPTIONS, type PayKindKey } from "../_lib/constants";
import { MoneyLines } from "./money-lines";

/** Revise pay: salary (basic + allowances − deductions), stipend (one monthly amount) or unpaid. */
export function ReviseSalaryButton({
  userId,
  salary,
  defaultKind,
  today,
}: {
  userId: string;
  salary?: { kind: PayKindKey; basic: number; allowances: { name: string; amount: number }[]; deductions: { name: string; amount: number }[] };
  defaultKind: PayKindKey;
  today: string;
}) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<PayKindKey>(salary?.kind ?? defaultKind);
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      size="lg"
      title="Revise pay"
      description="The new pay becomes current from the effective date and is added to the revision history."
      trigger={
        <Button size="sm" icon={<Pencil className="size-3.5" />}>
          Revise pay
        </Button>
      }
    >
      <ActionForm action={reviseSalary} values={{ userId }} successMessage="Pay revised" onSuccess={() => setOpen(false)}>
        <FormGrid>
          <Field label="Paid as" name="kind" required>
            <Select id="kind" name="kind" value={kind} onChange={(e) => setKind(e.target.value as PayKindKey)}>
              {PAY_KIND_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
          {kind !== "unpaid" && (
            <Field label={kind === "stipend" ? "Stipend (₹ / month)" : "Basic (₹ / month)"} name="basic" required>
              <Input id="basic" name="basic" inputMode="decimal" defaultValue={salary && salary.kind !== "unpaid" ? String(salary.basic) : ""} />
            </Field>
          )}
          <Field label="Effective from" name="effectiveFrom" required>
            <Input id="effectiveFrom" name="effectiveFrom" type="date" defaultValue={today} />
          </Field>
        </FormGrid>
        {kind === "salary" && (
          <MoneyLines label="Allowances" prefix="allowance" initial={salary?.kind === "salary" ? salary.allowances : undefined} suggestions={["House rent allowance", "Conveyance allowance", "Special allowance"]} />
        )}
        {kind !== "unpaid" && <MoneyLines label="Deductions" prefix="deduction" initial={salary?.kind === kind ? salary.deductions : undefined} suggestions={["Provident fund", "Professional tax"]} />}
        <Field label="Reason / note" name="note">
          <Input id="note" name="note" maxLength={500} placeholder="e.g. Annual appraisal" />
        </Field>
        <FormActions>
          <Button variant="secondary" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <SubmitButton>Save revision</SubmitButton>
        </FormActions>
      </ActionForm>
    </Dialog>
  );
}
