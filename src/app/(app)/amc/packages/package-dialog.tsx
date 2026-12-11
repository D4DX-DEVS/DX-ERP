"use client";

import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { ActionButton } from "@/components/ui/actions";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ActionForm, Field, FormActions, FormGrid, FormSection, SubmitButton } from "@/components/ui/form";
import { Checkbox, Input, Switch, Textarea } from "@/components/ui/input";
import { SupportEditor } from "../_components/support-editor";
import type { SupportDraft, SupportOptions } from "../_lib/support-draft";
import { savePackage, setPackageActive } from "./actions";

export interface PackageCatalogOption {
  id: string;
  name: string;
  category: string;
  unit: string;
}

export interface PackageInitial {
  id?: string;
  name: string;
  description: string;
  items: { catalogItem: string; quantity: string }[];
  support: SupportDraft;
  active: boolean;
}

function PackageForm({ initial, catalog, options, showCosts, onDone }: { initial: PackageInitial; catalog: PackageCatalogOption[]; options: SupportOptions; showCosts: boolean; onDone: () => void }) {
  const [items, setItems] = useState(initial.items);
  const [support, setSupport] = useState(initial.support);
  const qty = new Map(items.map((i) => [i.catalogItem, i.quantity]));
  const categories = [...new Set(catalog.map((c) => c.category))];

  return (
    <ActionForm action={(input) => savePackage(initial.id, input)} values={{ items, support }} successMessage={false} onSuccess={onDone}>
      <FormSection title="Package">
        <FormGrid>
          <Field label="Name" name="name" required>
            <Input id="name" name="name" defaultValue={initial.name} maxLength={120} placeholder="Standard" />
          </Field>
          <Switch name="active" defaultChecked={initial.active} label="Active" description="Inactive packages are not offered for new AMCs." className="self-end" />
          <Field label="Description" name="description" className="sm:col-span-2">
            <Textarea id="description" name="description" rows={2} defaultValue={initial.description} maxLength={1000} />
          </Field>
        </FormGrid>
      </FormSection>
      <FormSection title="Catalog items" description="Ticked items are added to an AMC built from this package.">
        {catalog.length === 0 && <p className="text-sm text-muted">The cost catalog is empty. Add items there first.</p>}
        {categories.map((cat) => (
          <div key={cat} className="flex flex-col gap-2">
            <div className="text-xs font-semibold tracking-wide text-muted uppercase">{cat}</div>
            {catalog
              .filter((c) => c.category === cat)
              .map((c) => {
                const checked = qty.has(c.id);
                return (
                  <div key={c.id} className="flex items-center justify-between gap-3">
                    <Checkbox
                      label={c.name}
                      checked={checked}
                      onChange={(e) => setItems(e.target.checked ? [...items, { catalogItem: c.id, quantity: "1" }] : items.filter((i) => i.catalogItem !== c.id))}
                    />
                    {checked && (
                      <div className="flex shrink-0 items-center gap-1.5 text-xs text-muted">
                        <Input
                          aria-label={`Quantity of ${c.name}`}
                          type="number"
                          inputMode="decimal"
                          min={0.01}
                          step="any"
                          className="w-20"
                          value={qty.get(c.id)}
                          onChange={(e) => setItems(items.map((i) => (i.catalogItem === c.id ? { ...i, quantity: e.target.value } : i)))}
                        />
                        {c.unit}
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        ))}
      </FormSection>
      <FormSection title="Support coverage" description="The coverage an AMC built from this package starts with.">
        <SupportEditor value={support} onChange={setSupport} options={options} showCosts={showCosts} />
      </FormSection>
      <FormActions>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <SubmitButton>{initial.id ? "Save changes" : "Add package"}</SubmitButton>
      </FormActions>
    </ActionForm>
  );
}

export function PackageDialog({ initial, catalog, options, showCosts }: { initial: PackageInitial; catalog: PackageCatalogOption[]; options: SupportOptions; showCosts: boolean }) {
  const [open, setOpen] = useState(false);
  const editing = Boolean(initial.id);
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      size="xl"
      title={editing ? `Edit ${initial.name}` : "Add package"}
      description="A ready-made starting point for AMCs. Every AMC built from it can still be changed."
      trigger={editing ? <Button variant="secondary" size="sm" icon={<Pencil className="size-4" aria-hidden />}>Edit</Button> : <Button icon={<Plus className="size-4" aria-hidden />}>Add package</Button>}
    >
      <PackageForm initial={initial} catalog={catalog} options={options} showCosts={showCosts} onDone={() => setOpen(false)} />
    </Dialog>
  );
}

export function PackageActiveToggle({ id, active }: { id: string; active: boolean }) {
  return (
    <ActionButton action={() => setPackageActive(id, !active)} variant="ghost" size="sm" confirm={active ? "Deactivate this package? AMCs already built from it are not changed." : undefined} confirmTitle="Deactivate package">
      {active ? "Deactivate" : "Reactivate"}
    </ActionButton>
  );
}
