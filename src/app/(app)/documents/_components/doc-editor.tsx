"use client";

import { useMemo, useState, type RefObject } from "react";
import { Node, nodeInputRule, nodePasteRule, type Editor } from "@tiptap/react";
import { Popover } from "radix-ui";
import { ChevronDown, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import { cn } from "@/lib/cn";
import { fieldLabel, tokenInfo, type TokenKind } from "@/lib/documents/labels";
import { FLAGS, LISTS, SCALAR_GROUPS, TABLES } from "@/lib/documents/placeholders";

/*
 * Template text is stored with `{{…}}` codes (see lib/documents/placeholders.ts). In the editor each code is an
 * uneditable pill with a plain name ("Client name", "Table: Price breakdown"), so nobody has to type or read codes.
 */

const TOKEN = /\{\{\s*([^{}]+?)\s*\}\}/g;

const PILL = "mx-px inline-block rounded-md border px-1.5 py-px align-baseline text-[0.92em] leading-snug font-semibold whitespace-nowrap select-none";
const KIND_CLASS: Record<TokenKind, string> = {
  field: "border-tone-blue/15 bg-tone-blue-bg text-tone-blue",
  list: "border-tone-green/15 bg-tone-green-bg text-tone-green",
  table: "border-tone-purple/15 bg-tone-purple-bg text-tone-purple",
  clause: "border-tone-gray/15 bg-tone-gray-bg text-tone-gray",
  if: "border-tone-amber/20 bg-tone-amber-bg text-tone-amber",
  endif: "border-tone-amber/20 bg-tone-amber-bg text-tone-amber",
  unknown: "border-tone-red/20 bg-tone-red-bg text-tone-red",
};

/** Stored HTML → editor HTML: every `{{…}}` code outside tags becomes a pill element. */
export function toEditorHtml(html: string): string {
  return html
    .split(/(<[^>]*>)/)
    .map((part) =>
      part.startsWith("<") ? part : part.replace(TOKEN, (_, t: string) => `<span data-field="${t.trim().replace(/[&"<>]/g, "")}">{{${t.trim()}}}</span>`),
    )
    .join("");
}

function docField(clauses: Map<string, string>) {
  return Node.create({
    name: "docField",
    group: "inline",
    inline: true,
    atom: true,
    selectable: true,
    addAttributes() {
      return { token: { default: "", parseHTML: (el) => el.getAttribute("data-field") ?? "", renderHTML: () => ({}) } };
    },
    parseHTML() {
      return [{ tag: "span[data-field]" }];
    },
    renderHTML({ node }) {
      return ["span", { "data-field": node.attrs.token }, `{{${node.attrs.token}}}`];
    },
    renderText({ node }) {
      return `{{${node.attrs.token}}}`;
    },
    addNodeView() {
      return ({ node }) => {
        const info = tokenInfo(String(node.attrs.token), clauses);
        const dom = document.createElement("span");
        dom.className = cn(PILL, KIND_CLASS[info.kind]);
        dom.textContent = info.label;
        dom.title = info.kind === "unknown" ? "Not recognised: remove it and insert one from the list" : `${info.label} (filled in for each AMC)`;
        dom.contentEditable = "false";
        return { dom };
      };
    },
    // No capture group: TipTap would replace only the group and leave the braces behind.
    addInputRules() {
      return [nodeInputRule({ find: /\{\{[^{}]+\}\}$/, type: this.type, getAttributes: (m) => ({ token: m[0].slice(2, -2).trim() }) })];
    },
    addPasteRules() {
      return [nodePasteRule({ find: /\{\{[^{}]+\}\}/g, type: this.type, getAttributes: (m) => ({ token: m[0].slice(2, -2).trim() }) })];
    },
  });
}

/** Rich-text editor for templates and clauses, showing `{{…}}` codes as named pills. */
export function DocEditor({
  name,
  defaultValue,
  clauses,
  editorRef,
  onChange,
  label,
}: {
  name: string;
  defaultValue: string;
  /** Clause key → title, to name clause pills. */
  clauses: Map<string, string>;
  editorRef: RefObject<Editor | null>;
  onChange?: (html: string) => void;
  label: string;
}) {
  const [extensions] = useState(() => [docField(clauses)]);
  const [initial] = useState(() => toEditorHtml(defaultValue));
  return <RichTextEditor name={name} defaultValue={initial} label={label} extensions={extensions} editorRef={editorRef} onChange={onChange} />;
}

const field = (token: string) => ({ type: "docField", attrs: { token } });

/** Puts a detail at the cursor, or a table / list / clause on a line of its own. */
function insertToken(editor: Editor, token: string, block: boolean) {
  if (!block) {
    editor.chain().focus().insertContent(field(token)).run();
    return;
  }
  const { $from } = editor.state.selection;
  const emptyLine = $from.parent.type.name === "paragraph" && $from.parent.content.size === 0;
  const line = { type: "paragraph", content: [field(token)] };
  // At the end of a line, also open a fresh line so typing does not continue on the table's line.
  const atEnd = $from.parentOffset === $from.parent.content.size;
  editor
    .chain()
    .focus()
    .insertContent(emptyLine ? [field(token)] : atEnd ? [line, { type: "paragraph" }] : [line])
    .run();
}

/** Wraps the selected lines in an "only if" part, or adds an empty one at the cursor. */
function insertCondition(editor: Editor, flag: string, negate: boolean) {
  const open = { type: "paragraph", content: [field(`#if ${negate ? "!" : ""}${flag}`)] };
  const close = { type: "paragraph", content: [field("/if")] };
  const { from, to, empty } = editor.state.selection;
  if (!empty) {
    const doc = editor.state.doc;
    const start = doc.resolve(from).before(1);
    const end = doc.resolve(to).after(1);
    editor.chain().focus().insertContentAt(end, close).insertContentAt(start, open).run();
    return;
  }
  editor
    .chain()
    .focus()
    .insertContent([open, { type: "paragraph", content: [{ type: "text", text: "Write what should appear only in this case." }] }, close])
    .run();
}

interface Item {
  token: string;
  label: string;
  example?: string;
  block: boolean;
}

function groupsFor(clauses: { key: string; title: string }[] | null): { title: string; items: Item[] }[] {
  const scalars = (title: string) =>
    (SCALAR_GROUPS.find((g) => g.title === title)?.items ?? []).map((p) => ({ token: p.key, label: fieldLabel(p.key) ?? p.label, example: p.sample, block: false }));
  return [
    { title: "Client details", items: scalars("Client") },
    { title: "AMC details", items: scalars("AMC") },
    { title: "Support details", items: scalars("Support") },
    { title: "Company details", items: [...scalars("Company"), ...scalars("General")] },
    { title: "Bulleted lists", items: LISTS.map((l) => ({ token: l.key, label: l.label, example: l.sample.slice(0, 2).join(", "), block: true })) },
    { title: "Tables", items: TABLES.map((t) => ({ token: t.key, label: t.label, example: t.sample.head.join(" · "), block: true })) },
    ...(clauses ? [{ title: "Clauses", items: clauses.map((c) => ({ token: `clause.${c.key}`, label: c.title, block: true })) }] : []),
  ];
}

/**
 * Everything that can go into a template, by plain name. Clicking puts it where the cursor is in the editor.
 * Pass `clauses: null` inside a clause (a clause cannot include another clause).
 */
export function InsertPanel({ editorRef, clauses, className }: { editorRef: RefObject<Editor | null>; clauses: { key: string; title: string }[] | null; className?: string }) {
  const [q, setQ] = useState("");
  const groups = useMemo(() => groupsFor(clauses), [clauses]);
  const needle = q.trim().toLowerCase();
  const match = (label: string) => !needle || label.toLowerCase().includes(needle);
  const run = (fn: (e: Editor) => void) => {
    if (editorRef.current) fn(editorRef.current);
  };

  return (
    <div className={cn("flex min-h-0 flex-col gap-2", className)}>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a detail, table, clause…" aria-label="Find something to insert" className="pl-9 sm:pl-9" />
      </div>
      <div className="flex min-h-0 flex-col gap-1 overflow-y-auto">
        {groups.map((g, gi) => {
          const items = g.items.filter((it) => match(it.label));
          if (!items.length) return null;
          return (
            <details key={g.title} className="group" open={Boolean(needle) || gi < 2}>
              <summary className="flex cursor-pointer list-none items-center justify-between rounded-lg px-2 py-1.5 text-xs font-semibold text-ink-2 hover:bg-field">
                {g.title}
                <ChevronDown className="size-3.5 text-muted transition-transform group-open:rotate-180" aria-hidden />
              </summary>
              <div className="flex flex-col">
                {items.map((it) => (
                  <button
                    key={it.token}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => run((e) => insertToken(e, it.token, it.block))}
                    className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-field"
                  >
                    <Plus className="mt-0.5 size-3.5 shrink-0 text-brand-500" aria-hidden />
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-medium text-ink">{it.label}</span>
                      {it.example && <span className="block truncate text-[11px] text-muted">e.g. {it.example}</span>}
                    </span>
                  </button>
                ))}
                {g.title === "Clauses" && items.length === 0 && <p className="px-2 text-xs text-muted">No clauses yet.</p>}
              </div>
            </details>
          );
        })}
        {FLAGS.some((f) => match(f.label)) && (
          <details className="group" open={Boolean(needle)}>
            <summary className="flex cursor-pointer list-none items-center justify-between rounded-lg px-2 py-1.5 text-xs font-semibold text-ink-2 hover:bg-field">
              Show a part only when…
              <ChevronDown className="size-3.5 text-muted transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <p className="px-2 pb-1 text-[11px] text-muted">Select the lines first to wrap them, or click to add an empty part at the cursor.</p>
            <div className="flex flex-col">
              {FLAGS.filter((f) => match(f.label)).map((f) => (
                <div key={f.key} className="flex items-center gap-1 rounded-lg px-2 py-1 hover:bg-field">
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => run((e) => insertCondition(e, f.key, false))}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left text-[13px] font-medium text-ink"
                  >
                    <Plus className="size-3.5 shrink-0 text-tone-amber" aria-hidden />
                    <span className="truncate">{f.label}</span>
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => run((e) => insertCondition(e, f.key, true))}
                    title={`Show only when it is NOT the case: ${f.label.toLowerCase()}`}
                    className="shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-muted hover:bg-white hover:text-ink"
                  >
                    if not
                  </button>
                </div>
              ))}
            </div>
          </details>
        )}
      </div>
    </div>
  );
}

/** A compact "Insert" button for small editors (the clause dialog). */
export function InsertButton({ editorRef, clauses }: { editorRef: RefObject<Editor | null>; clauses: { key: string; title: string }[] | null }) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button variant="secondary" size="sm" icon={<Plus className="size-4" aria-hidden />}>
          Insert a detail
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={6} className="z-[60] flex max-h-[60vh] w-80 animate-fade-in flex-col rounded-xl border border-line bg-white p-3 shadow-popover">
          <InsertPanel editorRef={editorRef} clauses={clauses} className="min-h-0" />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
