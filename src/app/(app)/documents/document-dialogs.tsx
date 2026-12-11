"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Editor } from "@tiptap/react";
import { Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ActionForm, Field, FormActions, SubmitButton } from "@/components/ui/form";
import { Input, Switch } from "@/components/ui/input";
import { createTemplate, saveClause } from "./actions";
import { DocEditor, InsertButton } from "./_components/doc-editor";

export function NewTemplateDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} size="sm" title="New template" description="An AMC document such as a quotation, agreement, SLA or policy." trigger={<Button icon={<Plus className="size-4" aria-hidden />}>New template</Button>}>
      <ActionForm<{ id: string }>
        action={createTemplate}
        successMessage={false}
        refresh={false}
        onSuccess={(d) => {
          setOpen(false);
          router.push(`/documents/templates/${d.id}`);
        }}
      >
        <Field label="Name" name="name" required>
          <Input id="name" name="name" maxLength={120} placeholder="e.g. Service Level Agreement" />
        </Field>
        <FormActions>
          <Button variant="secondary" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <SubmitButton>Create</SubmitButton>
        </FormActions>
      </ActionForm>
    </Dialog>
  );
}

export interface ClauseInitial {
  id?: string;
  key: string;
  title: string;
  body: string;
  active: boolean;
}

const NO_CLAUSES = new Map<string, string>();

export function ClauseDialog({ initial }: { initial?: ClauseInitial }) {
  const [open, setOpen] = useState(false);
  const editorRef = useRef<Editor | null>(null);
  const c = initial ?? { key: "", title: "", body: "", active: true };
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      size="lg"
      title={c.id ? "Edit clause" : "Add clause"}
      description="Wording used in several templates, such as payment terms. Change it here and every template that includes it uses the new wording from the next AMC sent."
      trigger={
        c.id ? (
          <Button variant="ghost" size="icon-sm" aria-label={`Edit ${c.title}`} icon={<Pencil className="size-4" aria-hidden />} />
        ) : (
          <Button icon={<Plus className="size-4" aria-hidden />}>Add clause</Button>
        )
      }
    >
      <ActionForm action={(input) => saveClause(c.id, input)} successMessage={false} onSuccess={() => setOpen(false)}>
        <Field label="Title" name="title" required hint="Shown as the clause's heading in the Insert list, e.g. Payment terms.">
          <Input id="title" name="title" defaultValue={c.title} maxLength={120} placeholder="e.g. Payment terms" />
        </Field>
        <Field label="Text" name="body" required>
          <div className="flex flex-col gap-2">
            <div>
              <InsertButton editorRef={editorRef} clauses={null} />
            </div>
            <DocEditor name="body" defaultValue={c.body} clauses={NO_CLAUSES} editorRef={editorRef} label="Clause text" />
          </div>
        </Field>
        <Switch name="active" defaultChecked={c.active} label="Active" description="An inactive clause prints as nothing in templates that include it." />
        <FormActions>
          <Button variant="secondary" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <SubmitButton>{c.id ? "Save" : "Add clause"}</SubmitButton>
        </FormActions>
      </ActionForm>
    </Dialog>
  );
}
