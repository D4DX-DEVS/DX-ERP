"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import type { ActionResult } from "@/lib/action-result";
import { statusLabel } from "@/lib/status";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ActionForm, Field, FormActions, FormGrid, SubmitButton } from "@/components/ui/form";
import { Input, Select, Textarea } from "@/components/ui/input";
import { issueAsset, returnAsset } from "../../assets/actions";
import { ASSET_CONDITIONS } from "../../assets/meta";

function Condition({ defaultValue, label }: { defaultValue: string; label: string }) {
  return (
    <Field label={label} name="condition" required>
      <Select id="condition" name="condition" defaultValue={defaultValue}>
        {ASSET_CONDITIONS.map((c) => (
          <option key={c} value={c}>
            {statusLabel("assetCondition", c)}
          </option>
        ))}
      </Select>
    </Field>
  );
}

/** Asset manager records that the holder returned an asset (from the holder's profile). */
export function MarkReturnedButton({ assetId, name, holder, condition, today }: { assetId: string; name: string; holder: string; condition: string; today: string }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        Mark returned
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title={`Mark ${name} returned`} description={`Returned by ${holder}. A return in “Damaged” condition is marked damaged instead of back in stock.`}>
        {open && (
          <ActionForm action={(input) => returnAsset(assetId, input)} successMessage="Return recorded" onSuccess={close}>
            <FormGrid>
              <Field label="Return date" name="date" required>
                <Input id="date" name="date" type="date" defaultValue={today} max={today} />
              </Field>
              <Condition defaultValue={condition} label="Condition on return" />
            </FormGrid>
            <Field label="Note" name="note">
              <Textarea id="note" name="note" rows={2} maxLength={500} placeholder="Optional, e.g. charger missing" />
            </Field>
            <FormActions>
              <Button variant="secondary" onClick={close}>
                Cancel
              </Button>
              <SubmitButton>Record return</SubmitButton>
            </FormActions>
          </ActionForm>
        )}
      </Dialog>
    </>
  );
}

/** Asset manager issues an asset in stock to this person (from their profile). */
export function IssueAssetButton({ userId, name, assets, today }: { userId: string; name: string; assets: { id: string; label: string; condition: string }[]; today: string }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const issue = async (input: Record<string, unknown>): Promise<ActionResult<null>> => {
    const asset = typeof input.asset === "string" ? input.asset : "";
    if (!asset) return { ok: false, error: "Choose an asset.", fieldErrors: { asset: "Choose an asset" } };
    return issueAsset(asset, { ...input, person: userId });
  };
  return (
    <>
      <Button variant="secondary" size="sm" icon={<Plus className="size-4" aria-hidden />} onClick={() => setOpen(true)}>
        Issue
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title={`Issue an asset to ${name}`} description="Only assets in stock are listed. The person is notified.">
        {open &&
          (assets.length === 0 ? (
            <p className="text-[13px] text-muted">No assets in stock. Add one under Assets first — you can issue it to {name} while adding it.</p>
          ) : (
            <ActionForm action={issue} successMessage="Asset issued" onSuccess={close}>
              <Field label="Asset" name="asset" required>
                <Select id="asset" name="asset" defaultValue="">
                  <option value="">Select an asset in stock</option>
                  {assets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <FormGrid>
                <Field label="Issue date" name="date" required>
                  <Input id="date" name="date" type="date" defaultValue={today} max={today} />
                </Field>
                <Condition defaultValue="good" label="Condition at issue" />
              </FormGrid>
              <Field label="Note" name="note">
                <Textarea id="note" name="note" rows={2} maxLength={500} placeholder="Optional, e.g. with charger and bag" />
              </Field>
              <FormActions>
                <Button variant="secondary" onClick={close}>
                  Cancel
                </Button>
                <SubmitButton>Issue asset</SubmitButton>
              </FormActions>
            </ActionForm>
          ))}
      </Dialog>
    </>
  );
}
