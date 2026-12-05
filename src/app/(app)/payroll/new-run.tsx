"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ActionForm, Field, FormActions, FormGrid, SubmitButton } from "@/components/ui/form";
import { Input, Select } from "@/components/ui/input";
import { createPayrollRun } from "./actions";

export function NewRunDialog({
  defaultPeriod,
  maxPeriod,
  missingPay,
}: {
  defaultPeriod: string;
  maxPeriod: string;
  /** Current staff whose salary / stipend is not set: no run can be created until it is. */
  missingPay: { userId: string; name: string; employeeId: string }[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      size="sm"
      title="Create payroll run"
      description="Payslips are calculated from each person's salary or stipend, the attendance sheet, approved leave, advances and approved reimbursements. Only one active run is allowed per month and kind."
      trigger={
        <Button icon={<Plus className="size-4" aria-hidden />}>New run</Button>
      }
    >
      <ActionForm
        action={createPayrollRun}
        successMessage="Run created"
        refresh={false}
        onSuccess={(d) => {
          setOpen(false);
          if (d.skipped.length > 0) toast.info(`${d.skipped.length} ${d.skipped.length === 1 ? "person was" : "people were"} skipped: ${d.skipped.slice(0, 3).join(", ")}${d.skipped.length > 3 ? "…" : ""}`, { duration: 10000 });
          router.push(`/payroll/${d.id}`);
        }}
      >
        {missingPay.length > 0 && (
          <div className="rounded-[10px] bg-warning-bg px-3 py-2.5 text-[13px] text-ink-2">
            <p className="font-semibold text-ink">Set the salary or stipend of {missingPay.length === 1 ? "this person" : `these ${missingPay.length} people`} first</p>
            <ul className="mt-1.5 flex max-h-40 flex-col gap-1 overflow-y-auto">
              {missingPay.map((m) => (
                <li key={m.userId} className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate">
                    {m.name} <span className="text-xs text-muted">{m.employeeId}</span>
                  </span>
                  <Link href={`/staff/${m.userId}/edit#pay`} className="shrink-0 text-xs font-semibold text-brand-600 hover:underline">
                    Set pay
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
        <FormGrid>
          <Field label="Month" name="period" required>
            <Input id="period" name="period" type="month" max={maxPeriod} defaultValue={defaultPeriod} />
          </Field>
          <Field label="Kind" name="kind" required>
            <Select id="kind" name="kind" defaultValue="all">
              <option value="all">All (salaries &amp; stipends)</option>
              <option value="salary">Salaries only</option>
              <option value="stipend">Stipends only</option>
            </Select>
          </Field>
        </FormGrid>
        <FormActions>
          <Button variant="secondary" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <SubmitButton disabled={missingPay.length > 0}>Create run</SubmitButton>
        </FormActions>
      </ActionForm>
    </Dialog>
  );
}
