"use client";

import { useState } from "react";
import { Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ActionForm, Field, FormActions, SubmitButton } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import type { AppSettings } from "@/lib/config-defaults";
import { saveIdCardFooter } from "../actions";

/** Company details printed on every card: address and website in the front's blue band, email and phone on the back. */
export function CardFooterButton({ details, fallback }: { details: AppSettings["idCard"]; fallback: { address: string; website: string } }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" icon={<Settings2 className="size-4" />} onClick={() => setOpen(true)}>
        <span className="max-sm:sr-only">Company details</span>
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title="Company details on cards" description="Printed on every staff ID card.">
        {open && (
          <ActionForm action={saveIdCardFooter} onSuccess={() => setOpen(false)} successMessage={false}>
            <Field label="Address" name="address" hint="Front, blue band. One line; blank = the company address from Configuration.">
              <Input id="address" name="address" defaultValue={details.address} placeholder={fallback.address || "Company address"} maxLength={120} />
            </Field>
            <Field label="Website" name="website" hint="Front, blue band, as printed (e.g. www.d4dx.co). The QR code on the back opens it.">
              <Input id="website" name="website" defaultValue={details.website} placeholder={fallback.website || "www.example.com"} maxLength={60} />
            </Field>
            <Field label="Email" name="email" hint="Back, under the QR code. Blank = not printed.">
              <Input id="email" name="email" defaultValue={details.email} placeholder="mail@example.com" maxLength={60} />
            </Field>
            <Field label="Phone" name="phone" hint="Back, under the QR code. Blank = not printed.">
              <Input id="phone" name="phone" inputMode="tel" defaultValue={details.phone} placeholder="Phone number" maxLength={30} />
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
