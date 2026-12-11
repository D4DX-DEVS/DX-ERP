"use client";

import { ActionForm, Field, FormActions, FormGrid, SubmitButton } from "@/components/ui/form";
import { Checkbox, Input } from "@/components/ui/input";
import { acceptAmcOnline } from "../actions";

export function AcceptForm({ token, clientName }: { token: string; clientName: string }) {
  return (
    <ActionForm action={(input) => acceptAmcOnline(token, input)} className="gap-4">
      <FormGrid>
        <Field label="Your name" name="name" required>
          <Input id="name" name="name" maxLength={120} autoComplete="name" />
        </Field>
        <Field label="Designation" name="designation" required>
          <Input id="designation" name="designation" maxLength={120} autoComplete="organization-title" />
        </Field>
        <Field label="Email" name="email" required className="sm:col-span-2">
          <Input id="email" name="email" type="email" maxLength={200} autoComplete="email" />
        </Field>
      </FormGrid>
      <Field name="agree">
        <Checkbox name="agree" label={`I have read the documents above and accept this AMC on behalf of ${clientName}.`} />
      </Field>
      <FormActions>
        <SubmitButton variant="success">Accept AMC</SubmitButton>
      </FormActions>
    </ActionForm>
  );
}
