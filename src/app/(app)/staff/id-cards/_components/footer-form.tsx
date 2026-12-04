"use client";

import { useState } from "react";
import { Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ActionForm, Field, FormActions, SubmitButton } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { saveIdCardFooter } from "../actions";

/** The blue band at the bottom of every card's front: one-line company address and website. */
export function CardFooterButton({ address, website, fallback }: { address: string; website: string; fallback: { address: string; website: string } }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" icon={<Settings2 className="size-4" />} onClick={() => setOpen(true)}>
        <span className="max-sm:sr-only">Card footer</span>
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title="Card footer" description="Printed in the blue band at the bottom of every card's front. Leave blank to use the company details from Configuration.">
        {open && (
          <ActionForm action={saveIdCardFooter} onSuccess={() => setOpen(false)} successMessage={false}>
            <Field label="Address" name="address" hint="One line, e.g. AMH Tower, First Floor, Mavoor Road, Kozhikode">
              <Input id="address" name="address" defaultValue={address} placeholder={fallback.address || "Company address"} maxLength={120} />
            </Field>
            <Field label="Website" name="website" hint="As printed, e.g. www.d4dx.co">
              <Input id="website" name="website" defaultValue={website} placeholder={fallback.website || "www.example.com"} maxLength={60} />
            </Field>
            <FormActions>
              <SubmitButton>Save</SubmitButton>
            </FormActions>
          </ActionForm>
        )}
      </Dialog>
    </>
  );
}
