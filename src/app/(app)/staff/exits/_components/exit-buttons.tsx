"use client";

import { useState } from "react";
import { addDays, diffDays, fmtDate } from "@/lib/time";
import { ReasonAction } from "@/components/ui/actions";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ActionForm, Field, FormActions, FormGrid, SubmitButton } from "@/components/ui/form";
import { Input, Textarea } from "@/components/ui/input";
import { acceptResignation, decideCertificate, recordCertificate, rejectResignation } from "../actions";
import { CompleteExitForm, type LifecycleProps } from "../../_components/lifecycle-actions";

const DEFAULT_NOTICE = 30;
const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Accept a resignation: notice period (default 30 days) and the last working day, either one editable. */
export function AcceptResignationButton({ id, name, submittedOn, preferredLastDay, size = "sm" }: { id: string; name: string; submittedOn: string; preferredLastDay?: string | null; size?: "sm" | "md" }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size={size} onClick={() => setOpen(true)}>
        Accept
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title={`Accept ${name}'s resignation`} description="Set the notice period. The last working day shows on the muster roll; the person is listed there until that month ends.">
        {open && <AcceptForm id={id} submittedOn={submittedOn} preferredLastDay={preferredLastDay} onClose={() => setOpen(false)} />}
      </Dialog>
    </>
  );
}

function AcceptForm({ id, submittedOn, preferredLastDay, onClose }: { id: string; submittedOn: string; preferredLastDay?: string | null; onClose: () => void }) {
  const [date, setDate] = useState(submittedOn);
  const [days, setDays] = useState(String(DEFAULT_NOTICE));
  const [last, setLast] = useState(addDays(submittedOn, DEFAULT_NOTICE));
  const fromDays = (start: string, v: string) => {
    const n = Number(v);
    if (isDay(start) && v.trim() !== "" && Number.isFinite(n) && n >= 0) setLast(addDays(start, Math.round(n)));
  };
  const fromLast = (v: string) => {
    setLast(v);
    if (isDay(v) && isDay(date) && diffDays(date, v) >= 0) setDays(String(diffDays(date, v)));
  };
  return (
    <ActionForm action={acceptResignation} values={{ id }} successMessage={false} onSuccess={onClose}>
      <FormGrid cols={3}>
        <Field label="Resignation date" name="resignationDate" required hint="The notice counts from this day">
          <Input
            id="resignationDate"
            name="resignationDate"
            type="date"
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              fromDays(e.target.value, days);
            }}
          />
        </Field>
        <Field label="Notice period (days)" name="noticeDays" required hint={`Default ${DEFAULT_NOTICE} days`}>
          <Input
            id="noticeDays"
            name="noticeDays"
            inputMode="numeric"
            value={days}
            onChange={(e) => {
              setDays(e.target.value);
              fromDays(date, e.target.value);
            }}
          />
        </Field>
        <Field label="Last working day" name="lastWorkingDay" required>
          <Input id="lastWorkingDay" name="lastWorkingDay" type="date" value={last} min={isDay(date) ? date : undefined} onChange={(e) => fromLast(e.target.value)} />
        </Field>
      </FormGrid>
      {preferredLastDay && preferredLastDay !== last && (
        <p className="text-[13px] text-ink-2">
          Asked for <strong>{fmtDate(preferredLastDay)}</strong> —{" "}
          <button type="button" className="font-semibold text-brand-600 hover:underline" onClick={() => fromLast(preferredLastDay)}>
            use this day
          </button>
        </p>
      )}
      <Field label="Note to the employee" name="note">
        <Textarea id="note" name="note" rows={2} maxLength={1000} placeholder="Optional, e.g. handover expectations" />
      </Field>
      <FormActions>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <SubmitButton>Accept resignation</SubmitButton>
      </FormActions>
    </ActionForm>
  );
}

export function RejectResignationButton({ id, name, size = "sm" }: { id: string; name: string; size?: "sm" | "md" }) {
  return (
    <ReasonAction
      action={(note) => rejectResignation({ id, note })}
      title={`Don't accept ${name}'s resignation`}
      description="The employee sees this reason. They can resign again later."
      confirmLabel="Reject"
      confirmVariant="danger"
      successMessage="Resignation rejected"
      trigger={
        <Button size={size} variant="secondary">
          Reject
        </Button>
      }
    />
  );
}

/** Approve (certificate handed over or ready) or reject an experience certificate request. */
export function CertificateDecision({ id, name }: { id: string; name: string }) {
  return (
    <span className="flex flex-wrap justify-end gap-2">
      <ReasonAction
        action={(note) => decideCertificate({ id, decision: "approved", note })}
        title={`Approve ${name}'s experience certificate`}
        description="Mark it approved once the physical certificate is ready or handed over."
        label="Note"
        required={false}
        placeholder="Optional, e.g. collected from the office on…"
        confirmLabel="Approve"
        successMessage="Certificate approved"
        trigger={<Button size="sm">Approve</Button>}
      />
      <ReasonAction
        action={(note) => decideCertificate({ id, decision: "rejected", note })}
        title={`Reject ${name}'s certificate request`}
        description="The employee sees this reason."
        confirmLabel="Reject"
        confirmVariant="danger"
        successMessage="Request rejected"
        trigger={
          <Button size="sm" variant="secondary">
            Reject
          </Button>
        }
      />
    </span>
  );
}

/** HR records a certificate handed over without a request (e.g. someone who left before the ERP). */
export function RecordCertificateButton({ userId, name }: { userId: string; name: string }) {
  return (
    <ReasonAction
      action={(note) => recordCertificate({ userId, note })}
      title={`Record ${name}'s experience certificate`}
      description="Use this when the certificate was handed over without a request in the ERP."
      label="Note"
      required={false}
      placeholder="Optional"
      confirmLabel="Record"
      successMessage="Certificate recorded"
      trigger={
        <Button size="sm" variant="secondary">
          Record certificate
        </Button>
      }
    />
  );
}

/** "Complete exit" for someone serving notice, straight from the Exits page (same form as the profile's Lifecycle action). */
export function CompleteExitButton({
  name,
  ...p
}: Pick<LifecycleProps, "userId" | "today" | "lastWorkingDay" | "statuses" | "counts"> & { name: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="danger-outline" onClick={() => setOpen(true)}>
        Complete exit
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title={`Complete ${name}'s exit`} description={`Closes ${name}'s employment and revokes login access.`}>
        {open && <CompleteExitForm {...p} onClose={() => setOpen(false)} />}
      </Dialog>
    </>
  );
}
