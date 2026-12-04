"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ActionForm, Field, FormActions, SubmitButton } from "@/components/ui/form";
import { Input, Textarea } from "@/components/ui/input";
import { Alert } from "@/components/ui/page";
import { requestCertificate, submitResignation } from "../staff/exits/actions";

/** Resign through the ERP: a reason (required) and, optionally, the last working day the person would like. */
export function SubmitResignationButton({ today, again = false }: { today: string; again?: boolean }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <Button variant="danger-outline" size="sm" onClick={() => setOpen(true)}>
        {again ? "Resign again" : "Submit resignation"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title="Submit resignation" description="HR reviews it, confirms your notice period (usually 30 days) and sets your last working day.">
        {open && (
          <ActionForm action={submitResignation} successMessage={false} onSuccess={close}>
            <Field label="Reason" name="reason" required hint="Tell HR why you are leaving. Only HR and your reporting manager see it.">
              <Textarea id="reason" name="reason" rows={4} maxLength={2000} />
            </Field>
            <Field label="Preferred last working day" name="preferredLastDay" hint="Optional. HR decides the final date.">
              <Input id="preferredLastDay" name="preferredLastDay" type="date" min={today} />
            </Field>
            <Alert tone="warning">Your manager and HR are notified as soon as you submit. You can withdraw it until HR decides.</Alert>
            <FormActions>
              <Button variant="secondary" onClick={close}>
                Cancel
              </Button>
              <SubmitButton variant="danger">Submit resignation</SubmitButton>
            </FormActions>
          </ActionForm>
        )}
      </Dialog>
    </>
  );
}

/** Ask HR for an experience certificate (only rendered once the profile is complete). */
export function RequestCertificateButton() {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        Request experience certificate
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title="Request experience certificate" description="HR prepares a physical certificate and marks your request approved when it is ready.">
        {open && (
          <ActionForm action={requestCertificate} successMessage={false} onSuccess={close}>
            <Field label="Note to HR" name="note" hint="Optional, e.g. the purpose or when you can collect it.">
              <Textarea id="note" name="note" rows={3} maxLength={1000} />
            </Field>
            <FormActions>
              <Button variant="secondary" onClick={close}>
                Cancel
              </Button>
              <SubmitButton>Send request</SubmitButton>
            </FormActions>
          </ActionForm>
        )}
      </Dialog>
    </>
  );
}
