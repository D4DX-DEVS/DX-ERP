"use client";

import { useState } from "react";
import Link from "next/link";
import { Pencil } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ActionForm, FormActions, SubmitButton, type FormAction } from "@/components/ui/form";
import { updateMyProfile } from "../../profile/actions";
import { PersonalFields, type PersonalDefaults } from "./personal-fields";

/** Pencil icon button used in card headers (`size="md"`) and next to individual values (`size="sm"`). */
export function EditIconButton({ label, onClick, size = "sm" }: { label: string; onClick: () => void; size?: "sm" | "md" }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-lg text-subtle transition-colors hover:bg-field hover:text-brand-600 focus-visible:outline-2 focus-visible:outline-brand-500",
        size === "sm" ? "size-7" : "size-8",
      )}
    >
      <Pencil className={size === "sm" ? "size-3.5" : "size-4"} aria-hidden />
    </button>
  );
}

function SectionDialog({ open, onOpenChange, title, description, action, children }: { open: boolean; onOpenChange: (open: boolean) => void; title: string; description?: string; action: FormAction; children: React.ReactNode }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} size="lg" title={title} description={description}>
      <ActionForm action={action} successMessage="Details saved" onSuccess={() => onOpenChange(false)} className="gap-5">
        {children}
        <FormActions className="border-t border-line-soft pt-4">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <SubmitButton>Save</SubmitButton>
        </FormActions>
      </ActionForm>
    </Dialog>
  );
}

/** Card-header pencil that opens the person's edit page at one of its sections (staff.edit). */
export function EditLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      aria-label={label}
      title={label}
      className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-subtle transition-colors hover:bg-field hover:text-brand-600 focus-visible:outline-2 focus-visible:outline-brand-500"
    >
      <Pencil className="size-4" aria-hidden />
    </Link>
  );
}

/** For people viewing their own profile without staff.edit: the self-service contact fields from /profile. */
export function SelfContactEditButton({ person }: { person: PersonalDefaults }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <EditIconButton size="md" label="Edit my contact details" onClick={() => setOpen(true)} />
      {open && (
        <SectionDialog open onOpenChange={setOpen} title="Edit my contact details" description="Phone, WhatsApp, personal email, address and emergency contact. Ask HR to change anything else." action={updateMyProfile}>
          <PersonalFields defaults={person} emergencyRequired />
        </SectionDialog>
      )}
    </>
  );
}
