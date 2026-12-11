"use client";

import { useMemo, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import { Eye, FileText, PencilLine, Send } from "lucide-react";
import { ActionButton } from "@/components/ui/actions";
import { buttonClass } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { DocBlocks } from "@/components/doc-blocks";
import { ActionForm, Field, FormActions, SubmitButton } from "@/components/ui/form";
import { Input, Switch } from "@/components/ui/input";
import { Alert } from "@/components/ui/page";
import { cn } from "@/lib/cn";
import { sampleContext } from "@/lib/documents/placeholders";
import { renderTemplate, validateTemplate } from "@/lib/documents/render";
import { publishTemplate, saveTemplateDraft, setTemplateStatus } from "../../actions";
import { DocEditor, InsertPanel, toEditorHtml } from "../../_components/doc-editor";

export interface TemplateClause {
  key: string;
  title: string;
  body: string;
  active: boolean;
}

function ModeButton({ active, onClick, icon, children }: { active: boolean; onClick: () => void; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "flex h-8 items-center gap-1.5 rounded-[10px] px-3 text-[13px] font-semibold transition-colors",
        active ? "bg-brand-500 text-white" : "bg-segment text-ink-2 hover:bg-line-strong hover:text-ink",
      )}
    >
      {icon}
      {children}
    </button>
  );
}

export function TemplateEditor({
  id,
  name,
  draft,
  defaultForAmc,
  archived,
  clauses,
}: {
  id: string;
  name: string;
  draft: string;
  defaultForAmc: boolean;
  archived: boolean;
  clauses: TemplateClause[];
}) {
  const intent = useRef<"save" | "publish">("save");
  const editorRef = useRef<Editor | null>(null);
  const [html, setHtml] = useState(() => toEditorHtml(draft));
  const [mode, setMode] = useState<"write" | "preview">("write");

  const titles = useMemo(() => new Map(clauses.map((c) => [c.key, c.title])), [clauses]);
  const active = useMemo(() => clauses.filter((c) => c.active), [clauses]);
  const problems = useMemo(() => validateTemplate(html, titles), [html, titles]);
  const blocks = useMemo(
    () => (mode === "preview" ? renderTemplate(html, sampleContext(), new Map(active.map((c) => [c.key, c.body]))) : []),
    [mode, html, active],
  );

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
      <Card>
        <CardBody className="pt-5">
          <ActionForm
            action={(input) => (intent.current === "publish" ? publishTemplate(id, input) : saveTemplateDraft(id, input))}
            successMessage={false}
            className="gap-4"
          >
            <Field label="Name" name="name" required>
              <Input id="name" name="name" defaultValue={name} maxLength={120} />
            </Field>
            <Switch name="defaultForAmc" defaultChecked={defaultForAmc} label="Add to new AMCs" description="Ticked by default when someone prepares an AMC." />

            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[13px] font-semibold text-ink-2">Document</span>
                <div className="flex gap-1.5" role="group" aria-label="Editor view">
                  <ModeButton active={mode === "write"} onClick={() => setMode("write")} icon={<PencilLine className="size-4" aria-hidden />}>
                    Write
                  </ModeButton>
                  <ModeButton active={mode === "preview"} onClick={() => setMode("preview")} icon={<Eye className="size-4" aria-hidden />}>
                    Preview with sample details
                  </ModeButton>
                </div>
              </div>
              {/* The editor stays mounted while previewing, so its text is still posted with the form. */}
              <div className={mode === "write" ? undefined : "hidden"}>
                <DocEditor name="draft" defaultValue={draft} clauses={titles} editorRef={editorRef} onChange={setHtml} label="Template text" />
                <p className="mt-1.5 text-xs text-muted">
                  Type the document like a letter. To add a detail that changes for each AMC (client name, total, dates…), click where it should go, then pick it from <b>Insert</b>.
                  Coloured boxes are filled in automatically.
                </p>
              </div>
              {mode === "preview" && (
                <div className="rounded-[10px] border border-line bg-field p-4 sm:p-6">
                  <p className="mb-4 text-xs font-semibold text-muted">Sample details are used here. Each AMC fills in its own.</p>
                  {blocks.length ? <DocBlocks blocks={blocks} className="rounded-lg bg-white p-4 shadow-card sm:p-6" /> : <p className="text-sm text-muted">Nothing to show yet: write the document first.</p>}
                </div>
              )}
            </div>

            {problems.length > 0 && (
              <Alert tone="warning" title="Fix these before publishing">
                <ul className="mt-1 list-disc pl-5">
                  {problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </Alert>
            )}

            <FormActions>
              <a href={`/api/pdf/template/${id}`} target="_blank" rel="noopener noreferrer" className={buttonClass("ghost")} title="The last saved draft as a PDF, with sample details">
                <FileText className="size-4" aria-hidden />
                PDF of saved draft
              </a>
              <SubmitButton variant="secondary" onClick={() => (intent.current = "save")}>
                Save draft
              </SubmitButton>
              {!archived && (
                <SubmitButton icon={<Send className="size-4" aria-hidden />} onClick={() => (intent.current = "publish")}>
                  Publish
                </SubmitButton>
              )}
            </FormActions>
            <p className="-mt-2 text-right text-xs text-muted">Save draft keeps your changes private. Publish makes them the version new AMCs use; documents already sent never change.</p>
          </ActionForm>
        </CardBody>
      </Card>

      <aside className="flex flex-col gap-4 lg:sticky lg:top-20">
        <Card>
          <CardHeader title="Insert" subtitle="Click to add it where your cursor is." />
          <CardBody className="flex max-h-[65vh] min-h-0 flex-col">
            <InsertPanel editorRef={editorRef} clauses={active} className="min-h-0" />
          </CardBody>
        </Card>
        <ActionButton
          variant={archived ? "secondary" : "ghost"}
          action={() => setTemplateStatus(id, archived ? "active" : "archived")}
          confirm={archived ? undefined : "Archive this template? It is no longer offered for new AMCs. Documents already sent are not changed."}
          confirmTitle="Archive template"
        >
          {archived ? "Restore template" : "Archive template"}
        </ActionButton>
      </aside>
    </div>
  );
}
