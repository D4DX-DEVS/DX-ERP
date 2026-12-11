"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Download, FileCheck2, FileSignature, Pencil, Trash2 } from "lucide-react";
import { ActionButton, ReasonAction } from "@/components/ui/actions";
import { Button, ButtonLink, buttonClass } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { FileUpload } from "@/components/ui/file-upload";
import { ActionForm, Field, FormActions, FormGrid, SubmitButton } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import type { AmcStatus } from "@/lib/models/amc";
import { acceptSignedCopy, approveMargin, createInvoiceNow, deleteAmc, rejectAmc, sendAmc, startNegotiation, terminateAmc } from "./actions";

function SignedCopyDialog({ id, today }: { id: string; today: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      title="Record signed copy"
      description="When the client returns the signed AMC: upload a scan of it. The AMC is accepted and its contract created."
      trigger={
        <Button variant="success" icon={<FileSignature className="size-4" aria-hidden />}>
          Record signed copy
        </Button>
      }
    >
      <ActionForm action={(input) => acceptSignedCopy(id, input)} successMessage={false} onSuccess={() => setOpen(false)}>
        <FormGrid>
          <Field label="Signed by" name="name" required>
            <Input id="name" name="name" maxLength={120} />
          </Field>
          <Field label="Designation" name="designation">
            <Input id="designation" name="designation" maxLength={120} />
          </Field>
          <Field label="Signed on" name="signedOn" required>
            <Input id="signedOn" name="signedOn" type="date" max={today} defaultValue={today} />
          </Field>
        </FormGrid>
        <Field label="Signed copy" name="attachments" required>
          <FileUpload context={{ entityType: "amc", entityId: id }} multiple={false} label="Upload the signed copy" />
        </Field>
        <FormActions>
          <Button variant="secondary" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <SubmitButton variant="success">Accept AMC</SubmitButton>
        </FormActions>
      </ActionForm>
    </Dialog>
  );
}

/** Header actions for an AMC, driven by its status and the viewer's permissions. */
export function AmcActions({
  id,
  status,
  neverSent,
  pdfFinal,
  canManage,
  canApprove,
  needsMarginApproval,
  today,
}: {
  id: string;
  status: AmcStatus;
  neverSent: boolean;
  /** The current version is finalised, so its PDF is final (otherwise it prints marked DRAFT). */
  pdfFinal: boolean;
  canManage: boolean;
  canApprove: boolean;
  needsMarginApproval: boolean;
  today: string;
}) {
  const router = useRouter();
  const editable = status === "draft" || status === "sent" || status === "negotiation";
  const decidable = status === "sent" || status === "negotiation";
  return (
    <>
      {canManage && status === "draft" && neverSent && (
        <ActionButton
          variant="ghost"
          size="icon"
          aria-label="Delete draft"
          icon={<Trash2 className="size-4" aria-hidden />}
          action={() => deleteAmc(id)}
          confirm="Delete this draft AMC? This cannot be undone."
          confirmTitle="Delete draft"
          confirmLabel="Delete"
          confirmTone="danger"
          successMessage="Draft deleted"
          onSuccess={() => router.push("/amc")}
        />
      )}
      {canManage && editable && (
        <ButtonLink href={`/amc/${id}/edit`} variant="secondary" icon={<Pencil className="size-4" aria-hidden />}>
          Edit
        </ButtonLink>
      )}
      {canManage && status === "sent" && (
        <ActionButton variant="secondary" action={() => startNegotiation(id)} confirm="Move this AMC to negotiation? Edits after this are kept as a new version.">
          Start negotiation
        </ActionButton>
      )}
      {canApprove && needsMarginApproval && (
        <ReasonAction
          action={(note) => approveMargin(id, note)}
          title="Approve the margin"
          description="The margin is below the minimum. Approving lets this version be finalised; any later edit needs a new approval."
          label="Note"
          required={false}
          placeholder="Optional: why the lower margin is acceptable"
          confirmLabel="Approve"
          confirmVariant="success"
          successMessage="Margin approved"
          trigger={
            <Button variant="success" icon={<Check className="size-4" aria-hidden />}>
              Approve margin
            </Button>
          }
        />
      )}
      {canManage && decidable && (
        <ReasonAction
          action={(reason) => rejectAmc(id, reason)}
          title="Mark as rejected"
          description="Record that the client declined this AMC."
          placeholder="Why was it rejected?"
          confirmLabel="Mark rejected"
          confirmVariant="danger"
          successMessage="Marked rejected"
          trigger={<Button variant="danger-outline">Reject</Button>}
        />
      )}
      <a href={`/api/pdf/amc/${id}/contract`} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary")}>
        <Download className="size-4" aria-hidden />
        {pdfFinal ? "Download PDF" : "Draft PDF"}
      </a>
      {canManage && status === "sent" && <SignedCopyDialog id={id} today={today} />}
      {canManage && (status === "draft" || status === "negotiation") && (
        <ActionButton
          icon={<FileCheck2 className="size-4" aria-hidden />}
          action={() => sendAmc(id)}
          confirm={
            needsMarginApproval
              ? "The margin still needs approval: finalising will be refused until it is approved."
              : "Make this version final? The PDF loses its DRAFT mark and gets the company seal and signature, ready to print and give to the client. Any later edit becomes a new version."
          }
          confirmTitle="Finalise for client"
        >
          Finalise for client
        </ActionButton>
      )}
      {canManage && (status === "accepted" || status === "active") && (
        <ReasonAction
          action={(reason) => terminateAmc(id, reason)}
          title="Terminate AMC"
          description="Ends the AMC early. No further instalment invoices are raised and its contract is marked terminated. Invoices already raised are not changed."
          placeholder="Why is it ending early?"
          confirmLabel="Terminate"
          confirmVariant="danger"
          successMessage="AMC terminated"
          trigger={<Button variant="danger-outline">Terminate</Button>}
        />
      )}
    </>
  );
}

/** Drafts one instalment's invoice now (the scheduled job does it ahead of each period otherwise). */
export function InstalmentInvoiceButton({ id, seq }: { id: string; seq: number }) {
  const router = useRouter();
  return (
    <ActionButton variant="link" size="sm" action={() => createInvoiceNow(id, seq)} onSuccess={(d) => router.push(`/invoices/${d.id}`)} confirm={`Draft the invoice for instalment ${seq} now?`} confirmTitle="Create invoice">
      Create invoice
    </ActionButton>
  );
}
