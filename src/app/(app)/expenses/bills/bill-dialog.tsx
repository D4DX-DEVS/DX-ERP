"use client";

import { useState } from "react";
import { Copy, Pencil, Plus, Trash2 } from "lucide-react";
import { ActionButton } from "@/components/ui/actions";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ActionForm, Field, FormActions, FormGrid, SubmitButton } from "@/components/ui/form";
import { FileUpload, type UploadedFile } from "@/components/ui/file-upload";
import { Input, Select, Textarea } from "@/components/ui/input";
import { inr } from "@/lib/format";
import { BILL_CATEGORIES } from "../constants";
import { copyPreviousMonthBills, deleteBill, saveBill, suggestUsdRate } from "./actions";
import { SplitEditor, type SplitRow } from "./split-editor";

export interface BillInitial {
  id?: string;
  date: string;
  name: string;
  category: string;
  currency: "INR" | "USD";
  amount: string;
  /** Rupees per dollar (USD bills). */
  rate: string;
  notes: string;
  /** The vendor's invoice / receipt files already attached. */
  attachments: UploadedFile[];
  /** Project split: `fixed` is "" for an equal share. */
  allocations: SplitRow[];
}

function BillForm({ initial, monthLabel, defaultRate, onDone }: { initial: BillInitial; monthLabel: string; defaultRate: number | null; onDone: () => void }) {
  const [currency, setCurrency] = useState(initial.currency);
  const [amount, setAmount] = useState(initial.amount);
  const [date, setDate] = useState(initial.date);
  const [rate, setRate] = useState(initial.rate || (defaultRate ? String(defaultRate) : ""));
  // Once the person types a rate, changing the date no longer replaces it.
  const [rateTouched, setRateTouched] = useState(Boolean(initial.id && initial.rate));
  const [fetching, setFetching] = useState(false);
  const [split, setSplit] = useState<SplitRow[]>(initial.allocations);

  async function refreshRate(date: string) {
    if (rateTouched || !date) return;
    setFetching(true);
    const res = await suggestUsdRate(date);
    setFetching(false);
    if (res.ok && res.data.rate) setRate(String(res.data.rate));
  }

  const inrValue = currency === "USD" ? (Number(amount) || 0) * (Number(rate) || 0) : Number(amount) || 0;

  return (
    <ActionForm
      action={(input) => saveBill(initial.id, input)}
      values={{ allocations: split.map((r) => ({ project: r.project, fixed: r.fixed.trim() === "" ? undefined : r.fixed })) }}
      successMessage={initial.id ? "Bill updated" : "Bill added"}
      onSuccess={onDone}
    >
      <FormGrid>
        <Field label="Expense name" name="name" required className="sm:col-span-2">
          <Input id="name" name="name" defaultValue={initial.name} maxLength={200} placeholder="e.g. ChatGPT Team, Cloudflare Workers Paid" autoComplete="off" />
        </Field>
        <Field label="Currency" name="currency" required>
          <Select
            id="currency"
            name="currency"
            value={currency}
            onChange={(e) => {
              const next = e.target.value as "INR" | "USD";
              setCurrency(next);
              if (next === "USD") void refreshRate(date);
            }}
          >
            <option value="INR">INR · Indian rupee (₹)</option>
            <option value="USD">USD · US dollar ($)</option>
          </Select>
        </Field>
        <Field label={`Amount (${currency === "USD" ? "$" : "₹"})`} name="amount" required>
          <Input id="amount" name="amount" type="number" inputMode="decimal" min={0.01} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
        </Field>
        <Field label="Date" name="date" required hint={`Listed under the month of this date${initial.id ? "" : ` (now ${monthLabel})`}.`}>
          <Input
            id="date"
            name="date"
            type="date"
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              if (currency === "USD") void refreshRate(e.target.value);
            }}
          />
        </Field>
        <Field label="Category" name="category" required>
          <Select id="category" name="category" defaultValue={initial.category}>
            {BILL_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        </Field>
        {currency === "USD" && (
          <Field
            label="Exchange rate (₹ per $1)"
            name="rate"
            required
            className="sm:col-span-2"
            hint={fetching ? "Fetching the rate for this date…" : inrValue ? `${inr(inrValue, true)} in rupees · ECB rate for the bill date; edit it to match your bank statement` : "Filled in from the rate for the bill date"}
          >
            <Input
              id="rate"
              name="rate"
              type="number"
              inputMode="decimal"
              min={0.01}
              step="0.0001"
              value={rate}
              onChange={(e) => {
                setRateTouched(true);
                setRate(e.target.value);
              }}
            />
          </Field>
        )}
        <Field label="Notes" name="notes" className="sm:col-span-2">
          <Textarea id="notes" name="notes" rows={2} defaultValue={initial.notes} maxLength={1000} placeholder="Optional: plan, invoice number, paid via …" />
        </Field>
        <Field label="Split across projects" name="split" hint="Optional. Tick the projects that share this cost." className="sm:col-span-2">
          <SplitEditor amount={Number(amount) || 0} symbol={currency === "USD" ? "$" : "₹"} value={split} onChange={setSplit} />
        </Field>
        <Field label="Invoice" name="attachments" className="sm:col-span-2">
          <FileUpload name="attachments" context={{ entityType: "bill", entityId: initial.id }} initial={initial.attachments} label="Attach invoice" />
        </Field>
      </FormGrid>
      <FormActions>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <SubmitButton>{initial.id ? "Save changes" : "Add bill"}</SubmitButton>
      </FormActions>
    </ActionForm>
  );
}

/** "Add bill" button + dialog; the date starts in the month being viewed. */
export function AddBill({ defaultDate, monthLabel, defaultRate }: { defaultDate: string; monthLabel: string; defaultRate: number | null }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title="Add bill" description="A company cost such as an AI tool, hosting or a subscription, in rupees or dollars." trigger={<Button icon={<Plus className="size-4" aria-hidden />}>Add bill</Button>}>
      <BillForm initial={{ date: defaultDate, name: "", category: "Other", currency: "INR", amount: "", rate: "", notes: "", attachments: [], allocations: [] }} monthLabel={monthLabel} defaultRate={defaultRate} onDone={() => setOpen(false)} />
    </Dialog>
  );
}

/** Edit and delete controls for one bill row. */
export function BillActions({ initial, monthLabel, defaultRate }: { initial: BillInitial & { id: string }; monthLabel: string; defaultRate: number | null }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="inline-flex items-center gap-1">
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Edit bill"
        trigger={
          <Button variant="ghost" size="icon-sm" aria-label={`Edit ${initial.name}`}>
            <Pencil className="size-4" aria-hidden />
          </Button>
        }
      >
        <BillForm initial={initial} monthLabel={monthLabel} defaultRate={defaultRate} onDone={() => setOpen(false)} />
      </Dialog>
      <ActionButton
        action={() => deleteBill(initial.id)}
        variant="ghost"
        size="icon-sm"
        aria-label={`Delete ${initial.name}`}
        confirmTone="danger"
        confirmTitle="Delete bill"
        confirmLabel="Delete"
        confirm={`Delete "${initial.name}"? It is removed from this month's total and report.`}
        successMessage="Bill deleted"
      >
        <Trash2 className="size-4 text-danger" aria-hidden />
      </ActionButton>
    </span>
  );
}

/** Copies last month's bills into this month (same day of month), to edit afterwards. */
export function CopyPreviousMonth({ month, previousLabel, count }: { month: string; previousLabel: string; count: number }) {
  return (
    <ActionButton
      action={() => copyPreviousMonthBills(month)}
      variant="secondary"
      size="sm"
      icon={<Copy className="size-4" aria-hidden />}
      confirmTitle={`Copy bills from ${previousLabel}`}
      confirmLabel="Copy bills"
      confirm={`Copy ${count} bill${count === 1 ? "" : "s"} from ${previousLabel} into this month on the same dates? Bills already here with the same name are skipped. You can edit or delete the copies afterwards.`}
    >
      Copy from {previousLabel.split(" ")[0]}
    </ActionButton>
  );
}
