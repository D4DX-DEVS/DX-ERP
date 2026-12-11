"use client";

import { useState, type ReactNode } from "react";
import { Pencil, Plus } from "lucide-react";
import { ActionButton } from "@/components/ui/actions";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ActionForm, Field, FormActions, FormGrid, SubmitButton } from "@/components/ui/form";
import { Input, Select, Switch, Textarea } from "@/components/ui/input";
import { inr } from "@/lib/format";
import type { AmcCharging, AmcCurrency, AmcFrequency, AmcLevel } from "@/lib/models/amc";
import { CHARGING_LABEL, FREQUENCY_LABEL, defaultUnitPrice } from "../_lib/pricing";
import { saveCatalogItem, setCatalogItemActive } from "./actions";

export interface CatalogInitial {
  id?: string;
  name: string;
  description: string;
  category: string;
  frequency: AmcFrequency;
  unit: string;
  cost: string;
  costCurrency: AmcCurrency;
  markupPercent: string;
  sellPrice: string;
  charging: AmcCharging;
  sac: string;
  level: AmcLevel;
  quantityQuestion: string;
  noteQuestion: string;
  active: boolean;
}

function CatalogForm({ initial, categories, fxRate, onDone }: { initial: CatalogInitial; categories: string[]; fxRate: number | null; onDone: () => void }) {
  const [currency, setCurrency] = useState(initial.costCurrency);
  const [cost, setCost] = useState(initial.cost);
  const [markup, setMarkup] = useState(initial.markupPercent);
  const [sell, setSell] = useState(initial.sellPrice);
  const [frequency, setFrequency] = useState(initial.frequency);
  const options = categories.includes(initial.category) || !initial.category ? categories : [initial.category, ...categories];
  const price = sell.trim() !== "" || currency === "INR" || fxRate ? defaultUnitPrice(Number(cost) || 0, currency, fxRate ?? 0, Number(markup) || 0, sell.trim() === "" ? null : Number(sell) || 0) : null;

  return (
    <ActionForm action={(input) => saveCatalogItem(initial.id, input)} successMessage={false} onSuccess={onDone}>
      <FormGrid>
        <Field label="Name" name="name" required className="sm:col-span-2">
          <Input id="name" name="name" defaultValue={initial.name} maxLength={200} placeholder="e.g. AWS hosting (t3.medium), Google Workspace mailbox" autoComplete="off" />
        </Field>
        <Field label="Category" name="category" required>
          <Select id="category" name="category" defaultValue={initial.category || options[0]}>
            {options.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Level" name="level" required hint="Mandatory items are added to every new AMC.">
          <Select id="level" name="level" defaultValue={initial.level}>
            <option value="mandatory">Mandatory</option>
            <option value="recommended">Recommended</option>
            <option value="optional">Optional</option>
          </Select>
        </Field>
        <Field label="Billing frequency" name="frequency" required>
          <Select id="frequency" name="frequency" value={frequency} onChange={(e) => setFrequency(e.target.value as AmcFrequency)}>
            {(Object.keys(FREQUENCY_LABEL) as AmcFrequency[]).map((f) => (
              <option key={f} value={f}>
                {FREQUENCY_LABEL[f]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Unit" name="unit" required hint="Per server, user, GB, site, app …">
          <Input id="unit" name="unit" defaultValue={initial.unit} maxLength={40} placeholder="server" />
        </Field>
        <Field label="Cost to D4DX" name="cost" required>
          <div className="flex gap-2">
            <Select aria-label="Currency" name="costCurrency" value={currency} onChange={(e) => setCurrency(e.target.value as AmcCurrency)} className="w-24 shrink-0">
              <option value="INR">₹ INR</option>
              <option value="USD">$ USD</option>
            </Select>
            <Input id="cost" name="cost" type="number" inputMode="decimal" min={0} step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="0.00" />
          </div>
        </Field>
        <Field label="Markup %" name="markupPercent" required>
          <Input id="markupPercent" name="markupPercent" type="number" inputMode="decimal" step="0.01" value={markup} onChange={(e) => setMarkup(e.target.value)} />
        </Field>
        <Field
          label="Fixed selling price (₹, optional)"
          name="sellPrice"
          className="sm:col-span-2"
          hint={price === null ? "Price is worked out from today’s dollar rate when the AMC is priced." : `Client price ${inr(price, true)} per ${frequency === "one_time" ? "unit" : "unit per period"}${sell.trim() === "" ? " (cost + markup)" : ""}.`}
        >
          <Input id="sellPrice" name="sellPrice" type="number" inputMode="decimal" min={0} step="0.01" value={sell} onChange={(e) => setSell(e.target.value)} placeholder="Leave blank to use cost + markup" />
        </Field>
        <Field label="How it is charged" name="charging" required>
          <Select id="charging" name="charging" defaultValue={initial.charging}>
            {(Object.keys(CHARGING_LABEL) as AmcCharging[]).map((c) => (
              <option key={c} value={c}>
                {CHARGING_LABEL[c]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="SAC code" name="sac">
          <Input id="sac" name="sac" defaultValue={initial.sac} maxLength={20} placeholder="998315" />
        </Field>
        <Field label="Quantity question" name="quantityQuestion" hint="Asked when the item is added; the answer is the quantity." className="sm:col-span-2">
          <Input id="quantityQuestion" name="quantityQuestion" defaultValue={initial.quantityQuestion} maxLength={200} placeholder="e.g. How many mailboxes?" />
        </Field>
        <Field label="Note question" name="noteQuestion" hint="Asked when the item is added; the answer is kept on the line." className="sm:col-span-2">
          <Input id="noteQuestion" name="noteQuestion" defaultValue={initial.noteQuestion} maxLength={200} placeholder="e.g. Which domain?" />
        </Field>
        <Field label="Description" name="description" className="sm:col-span-2">
          <Textarea id="description" name="description" rows={2} defaultValue={initial.description} maxLength={1000} />
        </Field>
        <Switch name="active" defaultChecked={initial.active} label="Active" description="Inactive items cannot be added to new AMCs." className="sm:col-span-2" />
      </FormGrid>
      <FormActions>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <SubmitButton>{initial.id ? "Save changes" : "Add item"}</SubmitButton>
      </FormActions>
    </ActionForm>
  );
}

export const EMPTY_ITEM: CatalogInitial = {
  name: "",
  description: "",
  category: "",
  frequency: "monthly",
  unit: "unit",
  cost: "",
  costCurrency: "INR",
  markupPercent: "15",
  sellPrice: "",
  charging: "included",
  sac: "",
  level: "optional",
  quantityQuestion: "",
  noteQuestion: "",
  active: true,
};

export function CatalogItemDialog({ initial, categories, fxRate, trigger }: { initial?: CatalogInitial; categories: string[]; fxRate: number | null; trigger?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const editing = Boolean(initial?.id);
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      title={editing ? "Edit catalog item" : "Add catalog item"}
      description="A recurring cost or service used to price AMCs."
      trigger={trigger ?? (editing ? <Button variant="ghost" size="icon-sm" icon={<Pencil className="size-4" aria-hidden />} aria-label="Edit" /> : <Button icon={<Plus className="size-4" aria-hidden />}>Add item</Button>)}
    >
      <CatalogForm initial={initial ?? EMPTY_ITEM} categories={categories} fxRate={fxRate} onDone={() => setOpen(false)} />
    </Dialog>
  );
}

export function CatalogActiveToggle({ id, active }: { id: string; active: boolean }) {
  return (
    <ActionButton action={() => setCatalogItemActive(id, !active)} variant="ghost" size="sm" confirm={active ? "Deactivate this item? It stays on AMCs that already use it." : undefined} confirmTitle="Deactivate item">
      {active ? "Deactivate" : "Reactivate"}
    </ActionButton>
  );
}
