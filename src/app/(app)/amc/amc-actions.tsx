"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, ExternalLink, FileSignature, Link2, Pencil, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ActionButton, ReasonAction } from "@/components/ui/actions";
import { Button, ButtonLink } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { FileUpload } from "@/components/ui/file-upload";
import { ActionForm, Field, FormActions, FormGrid, SubmitButton } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import type { AmcStatus } from "@/lib/models/amc";
import { acceptSignedCopy, amcShareLink, approveMargin, createInvoiceNow, deleteAmc, rejectAmc, sendAmc, startNegotiation, terminateAmc } from "./actions";

function LinkDialog({ url, onClose }: { url: string | null; onClose: () => void }) {
  return (
    <Dialog open={url !== null} onOpenChange={(o) => !o && onClose()} title="Client link" description="The client reviews the AMC and its documents here and can accept it online. The link works for 30 days; copy a fresh one any time.">
      <div className="flex flex-col gap-3">
        <Input readOnly value={url ?? ""} aria-label="Client link" onFocus={(e) => e.target.select()} />
        <div className="flex flex-wrap justify-end gap-2">
          <a href={url ?? "#"} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 px-3 text-sm font-medium text-brand-600 hover:underline">
            <ExternalLink className="size-4" aria-hidden />
            Open
          </a>
          <Button
            icon={<Copy className="size-4" aria-hidden />}
            onClick={() =>
              void navigator.clipboard.writeText(url ?? "").then(
                () => toast.success("Link copied"),
                () => toast.error("Could not copy. Select the link and copy it instead."),
              )
            }
          >
            Copy link
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function SignedCopyDialog({ id, today }: { id: string; today: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      title="Record signed copy"
      description="For a client who signed the sent documents instead of accepting online. The AMC is accepted and its contract created."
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
  canManage,
  canApprove,
  needsMarginApproval,
  today,
}: {
  id: string;
  status: AmcStatus;
  neverSent: boolean;
  canManage: boolean;
  canApprove: boolean;
  needsMarginApproval: boolean;
  today: string;
}) {
  const router = useRouter();
  const [link, setLink] = useState<string | null>(null);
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
          description="The margin is below the minimum. Approving lets this version be sent; any later edit needs a new approval."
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
      {canManage && !neverSent && ["sent", "negotiation", "accepted", "active"].includes(status) && (
        <ActionButton variant="secondary" icon={<Link2 className="size-4" aria-hidden />} action={() => amcShareLink(id)} successMessage={false} onSuccess={(d) => setLink(d.url)}>
          Client link
        </ActionButton>
      )}
      {canManage && status === "sent" && <SignedCopyDialog id={id} today={today} />}
      {canManage && (status === "draft" || status === "negotiation") && (
        <ActionButton
          icon={<Send className="size-4" aria-hidden />}
          action={() => sendAmc(id)}
          successMessage="Sent"
          onSuccess={(d) => setLink(d.url)}
          confirm={needsMarginApproval ? "The margin still needs approval: sending will be refused until it is approved." : "Freeze the chosen documents as they read now and mark this version as sent? You'll get a link to share with the client."}
          confirmTitle="Send to client"
        >
          Send to client
        </ActionButton>
      )}
      <LinkDialog url={link} onClose={() => setLink(null)} />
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
