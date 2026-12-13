"use client";

import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { EditorContent, useEditor, useEditorState, type AnyExtension, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { BackgroundColor, Color, FontFamily, FontSize, TextStyle } from "@tiptap/extension-text-style";
import TextAlign from "@tiptap/extension-text-align";
import { TableKit } from "@tiptap/extension-table";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import { Placeholder } from "@tiptap/extensions";
import { DropdownMenu, Popover } from "radix-ui";
import {
  BetweenHorizontalEnd,
  BetweenHorizontalStart,
  BetweenVerticalEnd,
  BetweenVerticalStart,
  Bold,
  ChevronDown,
  Code,
  Columns3,
  Highlighter,
  Italic,
  Link2,
  List,
  ListChecks,
  ListIndentDecrease,
  ListIndentIncrease,
  ListOrdered,
  Maximize2,
  Minimize2,
  Minus,
  PanelLeft,
  PanelTop,
  Quote,
  Redo2,
  RemoveFormatting,
  Rows3,
  SquareCode,
  Strikethrough,
  Subscript as SubscriptIcon,
  Superscript as SuperscriptIcon,
  Table as TableIcon,
  TableCellsMerge,
  TableCellsSplit,
  TextAlignCenter,
  TextAlignEnd,
  TextAlignJustify,
  TextAlignStart,
  Trash2,
  Underline,
  Undo2,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { RICH_BASE_PX, RICH_FONT_SIZES, RICH_FONTS } from "@/lib/rich-text";
import { Button } from "./button";
import { Input } from "./input";

const TEXT_COLORS = ["#10183a", "#5e6583", "#9aa0b8", "#ffffff", "#dc2626", "#ea580c", "#ca8a04", "#16a34a", "#0d9488", "#2563eb", "#1f3cb3", "#7c3aed", "#db2777", "#7f1d1d", "#14532d", "#1e3a8a"];
const HIGHLIGHTS = ["#fef08a", "#fde68a", "#fed7aa", "#fecaca", "#fbcfe8", "#e9d5ff", "#c7d2fe", "#bfdbfe", "#a5f3fc", "#bbf7d0", "#d9f99d", "#e5e7eb"];
const BLOCKS = [
  { key: "p", label: "Normal" },
  { key: "h1", label: "Heading 1" },
  { key: "h2", label: "Heading 2" },
  { key: "h3", label: "Heading 3" },
] as const;
type BlockKey = (typeof BLOCKS)[number]["key"];

/**
 * Rich-text field (TipTap): block style, font, size, bold / italic / underline / strike, text colour, highlight,
 * alignment, lists, links, a horizontal rule and clear formatting. `advanced` adds tables, checklists, list indent,
 * quotes, code, subscript / superscript and a full-screen mode. Posts its HTML as `name` ("" when empty); the server
 * cleans it with `sanitizeRichText` (with the same `advanced`) before storing it. `defaultValue` must already be clean.
 */
export function RichTextEditor({
  name,
  defaultValue = "",
  label,
  className,
  extensions = [],
  editorRef,
  onChange,
  advanced = false,
  placeholder,
  autoFocus = false,
}: {
  name: string;
  defaultValue?: string;
  label?: string;
  className?: string;
  /** Extra TipTap extensions (read once, on first render). */
  extensions?: AnyExtension[];
  /** Receives the editor, for callers that insert content (e.g. the document template editor). */
  editorRef?: RefObject<Editor | null>;
  onChange?: (html: string) => void;
  /** Tables, checklists, quotes, code, subscript / superscript and full screen (read once). */
  advanced?: boolean;
  /** Hint shown while the field is empty (read once). */
  placeholder?: string;
  autoFocus?: boolean;
}) {
  const [html, setHtml] = useState(defaultValue);
  const [fullScreen, setFullScreen] = useState(false);
  const editor = useEditor({
    immediatelyRender: false,
    autofocus: autoFocus ? "end" : false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        blockquote: advanced ? {} : false,
        code: advanced ? {} : false,
        codeBlock: advanced ? {} : false,
        link: { openOnClick: false, autolink: true, defaultProtocol: "https", protocols: ["http", "https", "mailto", "tel"] },
      }),
      TextStyle,
      Color,
      BackgroundColor,
      FontFamily,
      FontSize,
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      ...(advanced ? [TableKit.configure({ table: { resizable: false } }), TaskList, TaskItem.configure({ nested: true }), Subscript, Superscript] : []),
      ...(placeholder ? [Placeholder.configure({ placeholder })] : []),
      ...extensions,
    ],
    content: defaultValue,
    editorProps: {
      attributes: {
        // useEditor re-applies changed options on render, so the height follows full screen.
        class: cn("rich-text min-h-28 overflow-y-auto px-3.5 py-2.5 text-sm text-ink outline-none", fullScreen ? "h-full" : "max-h-[28rem]"),
        ...(label ? { "aria-label": label } : {}),
        id: name,
      },
    },
    onUpdate: ({ editor: e }) => {
      const next = e.isEmpty ? "" : e.getHTML();
      setHtml(next);
      onChange?.(next);
    },
  });
  useEffect(() => {
    if (editorRef) editorRef.current = editor;
  }, [editor, editorRef]);

  return (
    <div
      className={cn(
        "overflow-hidden rounded-[10px] border border-line-strong bg-white transition-shadow focus-within:border-brand-500 focus-within:ring-[3px] focus-within:ring-brand-100",
        className,
        // The spread shadow dims the page around the full-screen editor.
        fullScreen && "fixed inset-2 z-50 flex flex-col shadow-[0_0_0_100vmax_rgb(7_18_79/0.45)] sm:inset-6",
      )}
      onKeyDown={(e) => {
        // Escape inside a toolbar menu (portalled, so not in this element) only closes the menu.
        if (fullScreen && e.key === "Escape" && e.currentTarget.contains(e.target as Node)) {
          e.preventDefault();
          setFullScreen(false);
        }
      }}
    >
      <input type="hidden" name={name} value={html} />
      {editor ? (
        <Toolbar
          editor={editor}
          advanced={advanced}
          fullScreen={fullScreen}
          onFullScreen={() => {
            setFullScreen((f) => !f);
            // Keeps typing (and Esc to leave) in the text.
            editor.commands.focus();
          }}
        />
      ) : (
        <div className="h-9 border-b border-line-soft" />
      )}
      <EditorContent editor={editor} className={cn(fullScreen && "min-h-0 flex-1")} />
    </div>
  );
}

const ALIGNS = [
  { key: "left", label: "Align left", icon: <TextAlignStart /> },
  { key: "center", label: "Align centre", icon: <TextAlignCenter /> },
  { key: "right", label: "Align right", icon: <TextAlignEnd /> },
  { key: "justify", label: "Justify", icon: <TextAlignJustify /> },
] as const;

function Toolbar({ editor, advanced, fullScreen, onFullScreen }: { editor: Editor; advanced: boolean; fullScreen: boolean; onFullScreen: () => void }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const textStyle = e.getAttributes("textStyle");
      return {
        bold: e.isActive("bold"),
        italic: e.isActive("italic"),
        underline: e.isActive("underline"),
        strike: e.isActive("strike"),
        block: ([1, 2, 3] as const).map((level) => (e.isActive("heading", { level }) ? (`h${level}` as BlockKey) : null)).find(Boolean) ?? "p",
        align: (["center", "right", "justify"] as const).find((a) => e.isActive({ textAlign: a })) ?? "left",
        bullet: e.isActive("bulletList"),
        ordered: e.isActive("orderedList"),
        link: e.isActive("link"),
        href: String(e.getAttributes("link").href ?? ""),
        color: String(textStyle.color ?? ""),
        background: String(textStyle.backgroundColor ?? ""),
        font: String(textStyle.fontFamily ?? ""),
        size: String(textStyle.fontSize ?? ""),
        canUndo: e.can().undo(),
        canRedo: e.can().redo(),
        task: e.isActive("taskList"),
        quote: e.isActive("blockquote"),
        codeBlock: e.isActive("codeBlock"),
        code: e.isActive("code"),
        sub: e.isActive("subscript"),
        sup: e.isActive("superscript"),
        table: e.isActive("table"),
        // Indent buttons exist only in advanced mode; the basic editor has no taskItem node, so asking about it throws.
        canIndent: advanced && (e.can().sinkListItem("listItem") || e.can().sinkListItem("taskItem")),
        canOutdent: advanced && (e.can().liftListItem("listItem") || e.can().liftListItem("taskItem")),
      };
    },
  });
  const chain = () => editor.chain().focus();
  const fontLabel = RICH_FONTS.find((f) => f.value === s.font)?.label ?? (s.font ? s.font.split(",")[0].replace(/['"]/g, "") : "Default font");
  const align = ALIGNS.find((a) => a.key === s.align) ?? ALIGNS[0];

  return (
    <div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-px border-b border-line-soft bg-white px-1.5 py-1">
      <ToolButton label="Undo (Ctrl+Z)" disabled={!s.canUndo} onClick={() => chain().undo().run()}>
        <Undo2 />
      </ToolButton>
      <ToolButton label="Redo (Ctrl+Shift+Z)" disabled={!s.canRedo} onClick={() => chain().redo().run()}>
        <Redo2 />
      </ToolButton>
      <Divider />

      <ToolMenu editor={editor} label="Text style" trigger={<span className="w-[3.75rem] truncate text-left">{BLOCKS.find((b) => b.key === s.block)?.label ?? "Normal"}</span>}>
        {BLOCKS.map((b) => (
          <MenuItem
            key={b.key}
            active={s.block === b.key}
            onSelect={() => (b.key === "p" ? chain().setParagraph().run() : chain().setHeading({ level: Number(b.key[1]) as 1 | 2 | 3 }).run())}
          >
            <span className={cn(b.key === "h1" && "text-lg font-bold", b.key === "h2" && "text-base font-bold", b.key === "h3" && "text-sm font-bold")}>{b.label}</span>
          </MenuItem>
        ))}
      </ToolMenu>
      <ToolMenu editor={editor} label="Font" trigger={<span className="w-[4.75rem] truncate text-left">{fontLabel}</span>}>
        <MenuItem active={!s.font} onSelect={() => chain().unsetFontFamily().run()}>
          Default font
        </MenuItem>
        {RICH_FONTS.map((f) => (
          <MenuItem key={f.value} active={s.font === f.value} onSelect={() => chain().setFontFamily(f.value).run()}>
            <span style={{ fontFamily: f.value }}>{f.label}</span>
          </MenuItem>
        ))}
      </ToolMenu>
      <ToolMenu editor={editor} label="Font size" trigger={<span className="w-5 text-left tabular">{s.size ? s.size.replace("px", "") : RICH_BASE_PX}</span>}>
        <MenuItem active={!s.size} onSelect={() => chain().unsetFontSize().run()}>
          Default
        </MenuItem>
        {RICH_FONT_SIZES.map((size) => (
          <MenuItem key={size} active={s.size === `${size}px`} onSelect={() => chain().setFontSize(`${size}px`).run()}>
            {size}
          </MenuItem>
        ))}
      </ToolMenu>
      <Divider />

      <ToolButton label="Bold (Ctrl+B)" active={s.bold} onClick={() => chain().toggleBold().run()}>
        <Bold />
      </ToolButton>
      <ToolButton label="Italic (Ctrl+I)" active={s.italic} onClick={() => chain().toggleItalic().run()}>
        <Italic />
      </ToolButton>
      <ToolButton label="Underline (Ctrl+U)" active={s.underline} onClick={() => chain().toggleUnderline().run()}>
        <Underline />
      </ToolButton>
      <ToolButton label="Strikethrough" active={s.strike} onClick={() => chain().toggleStrike().run()}>
        <Strikethrough />
      </ToolButton>
      <ColorPicker
        editor={editor}
        label="Text colour"
        icon={<span className="text-[13px] leading-[14px] font-bold">A</span>}
        value={s.color}
        colors={TEXT_COLORS}
        clearLabel="Default colour"
        onPick={(c) => (c ? chain().setColor(c).run() : chain().unsetColor().run())}
        onCustom={(c) => editor.chain().setColor(c).run()}
      />
      <ColorPicker
        editor={editor}
        label="Highlight"
        icon={<Highlighter />}
        value={s.background}
        colors={HIGHLIGHTS}
        clearLabel="No highlight"
        onPick={(c) => (c ? chain().setBackgroundColor(c).run() : chain().unsetBackgroundColor().run())}
        onCustom={(c) => editor.chain().setBackgroundColor(c).run()}
      />
      <Divider />

      <ToolMenu editor={editor} label="Alignment" trigger={align.icon} active={s.align !== "left"}>
        {ALIGNS.map((a) => (
          <MenuItem key={a.key} active={s.align === a.key} onSelect={() => chain().setTextAlign(a.key).run()}>
            <span className="flex items-center gap-2 [&_svg]:size-4">
              {a.icon}
              {a.label}
            </span>
          </MenuItem>
        ))}
      </ToolMenu>
      <ToolButton label="Bulleted list" active={s.bullet} onClick={() => chain().toggleBulletList().run()}>
        <List />
      </ToolButton>
      <ToolButton label="Numbered list" active={s.ordered} onClick={() => chain().toggleOrderedList().run()}>
        <ListOrdered />
      </ToolButton>
      {advanced && (
        <>
          <ToolButton label="Checklist" active={s.task} onClick={() => chain().toggleTaskList().run()}>
            <ListChecks />
          </ToolButton>
          <ToolButton
            label="Decrease indent (Shift+Tab)"
            disabled={!s.canOutdent}
            onClick={() => (editor.can().liftListItem("taskItem") ? chain().liftListItem("taskItem") : chain().liftListItem("listItem")).run()}
          >
            <ListIndentDecrease />
          </ToolButton>
          <ToolButton
            label="Increase indent (Tab)"
            disabled={!s.canIndent}
            onClick={() => (editor.can().sinkListItem("taskItem") ? chain().sinkListItem("taskItem") : chain().sinkListItem("listItem")).run()}
          >
            <ListIndentIncrease />
          </ToolButton>
          <Divider />

          <TableMenu editor={editor} inTable={s.table} />
          <ToolButton label="Quote" active={s.quote} onClick={() => chain().toggleBlockquote().run()}>
            <Quote />
          </ToolButton>
          <ToolButton label="Code block" active={s.codeBlock} onClick={() => chain().toggleCodeBlock().run()}>
            <SquareCode />
          </ToolButton>
          <ToolButton label="Inline code" active={s.code} onClick={() => chain().toggleCode().run()}>
            <Code />
          </ToolButton>
          <ToolButton label="Subscript" active={s.sub} onClick={() => chain().toggleSubscript().run()}>
            <SubscriptIcon />
          </ToolButton>
          <ToolButton label="Superscript" active={s.sup} onClick={() => chain().toggleSuperscript().run()}>
            <SuperscriptIcon />
          </ToolButton>
        </>
      )}
      <Divider />

      <LinkPicker editor={editor} active={s.link} href={s.href} />
      <ToolButton label="Horizontal line" onClick={() => chain().setHorizontalRule().run()}>
        <Minus />
      </ToolButton>
      <ToolButton label="Clear formatting" onClick={() => chain().unsetAllMarks().clearNodes().unsetTextAlign().run()}>
        <RemoveFormatting />
      </ToolButton>
      {advanced && (
        <span className="ml-auto">
          <ToolButton label={fullScreen ? "Exit full screen (Esc)" : "Full screen"} active={fullScreen} onClick={onFullScreen}>
            {fullScreen ? <Minimize2 /> : <Maximize2 />}
          </ToolButton>
        </span>
      )}
    </div>
  );
}

const GRID = 8;

/** Insert a table by picking its size on a grid; inside a table, the row / column / cell commands instead. */
function TableMenu({ editor, inTable }: { editor: Editor; inTable: boolean }) {
  const [open, setOpen] = useState(false);
  const [size, setSize] = useState({ rows: 0, cols: 0 });
  const run = (fn: (c: ReturnType<Editor["chain"]>) => ReturnType<Editor["chain"]>) => {
    fn(editor.chain().focus()).run();
    setOpen(false);
  };
  const ops: { label: string; icon: ReactNode; run: (c: ReturnType<Editor["chain"]>) => ReturnType<Editor["chain"]>; danger?: boolean }[] = [
    { label: "Insert row above", icon: <BetweenHorizontalStart />, run: (c) => c.addRowBefore() },
    { label: "Insert row below", icon: <BetweenHorizontalEnd />, run: (c) => c.addRowAfter() },
    { label: "Insert column left", icon: <BetweenVerticalStart />, run: (c) => c.addColumnBefore() },
    { label: "Insert column right", icon: <BetweenVerticalEnd />, run: (c) => c.addColumnAfter() },
    { label: "Merge cells", icon: <TableCellsMerge />, run: (c) => c.mergeCells() },
    { label: "Split cell", icon: <TableCellsSplit />, run: (c) => c.splitCell() },
    { label: "Header row", icon: <PanelTop />, run: (c) => c.toggleHeaderRow() },
    { label: "Header column", icon: <PanelLeft />, run: (c) => c.toggleHeaderColumn() },
    { label: "Delete row", icon: <Rows3 />, run: (c) => c.deleteRow(), danger: true },
    { label: "Delete column", icon: <Columns3 />, run: (c) => c.deleteColumn(), danger: true },
    { label: "Delete table", icon: <Trash2 />, run: (c) => c.deleteTable(), danger: true },
  ];
  return (
    <Popover.Root
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        setSize({ rows: 0, cols: 0 });
      }}
    >
      <Popover.Trigger asChild>
        <button type="button" aria-label="Table" title="Table" aria-pressed={inTable} onMouseDown={(e) => e.preventDefault()} className={cn(toolClass(inTable), "pr-0.5 pl-1.5")}>
          <TableIcon />
          <ChevronDown className="!size-3 shrink-0 opacity-60" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={4}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            editor.commands.focus();
          }}
          className="z-50 animate-fade-in rounded-lg border border-line bg-white p-1 shadow-popover"
        >
          {inTable ? (
            <div className="flex min-w-44 flex-col">
              {ops.map((op, i) => (
                <button
                  key={op.label}
                  type="button"
                  disabled={!op.run(editor.can().chain().focus()).run()}
                  onClick={() => run(op.run)}
                  className={cn(
                    "flex min-h-7 items-center gap-2 rounded-md px-2 py-1 text-left text-[13px] text-ink hover:bg-field disabled:pointer-events-none disabled:opacity-35 [&_svg]:size-4 [&_svg]:text-ink-2",
                    op.danger && "text-danger [&_svg]:text-danger",
                    i > 0 && op.danger && !ops[i - 1].danger && "mt-1 border-t border-line-soft pt-1.5",
                  )}
                >
                  {op.icon}
                  {op.label}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex flex-col gap-1.5 p-1.5">
              <div className="text-xs font-semibold text-muted">{size.rows ? `${size.rows} × ${size.cols} table` : "Insert table"}</div>
              <div className="grid gap-[3px]" style={{ gridTemplateColumns: `repeat(${GRID}, 1rem)` }} onMouseLeave={() => setSize({ rows: 0, cols: 0 })}>
                {Array.from({ length: GRID * GRID }, (_, i) => {
                  const rows = Math.floor(i / GRID) + 1;
                  const cols = (i % GRID) + 1;
                  const on = rows <= size.rows && cols <= size.cols;
                  return (
                    <button
                      key={i}
                      type="button"
                      aria-label={`${rows} × ${cols} table`}
                      onMouseEnter={() => setSize({ rows, cols })}
                      onFocus={() => setSize({ rows, cols })}
                      onClick={() => run((c) => c.insertTable({ rows, cols, withHeaderRow: true }))}
                      className={cn("size-4 rounded-[3px] border", on ? "border-brand-500 bg-brand-100" : "border-line-strong bg-white")}
                    />
                  );
                })}
              </div>
              <div className="text-[11px] text-subtle">The first row is a header row.</div>
            </div>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

const toolClass = (active?: boolean) =>
  cn(
    "relative flex h-7 min-w-7 items-center justify-center gap-0.5 rounded-md px-1 text-xs font-medium text-ink-2 transition-colors hover:bg-field hover:text-ink [&_svg]:size-[15px]",
    "disabled:pointer-events-none disabled:opacity-35 data-[state=open]:bg-field data-[state=open]:text-ink",
    active && "bg-brand-50 text-brand-600 hover:bg-brand-50 hover:text-brand-700",
  );

function ToolButton({ label, active, disabled, onClick, children }: { label: string; active?: boolean; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      disabled={disabled}
      // Keeps the editor's selection while the button is pressed.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={toolClass(active)}
    >
      {children}
    </button>
  );
}

function Divider() {
  return <span aria-hidden className="mx-1 h-4 w-px bg-line" />;
}

function ToolMenu({ editor, label, trigger, active, children }: { editor: Editor; label: string; trigger: ReactNode; active?: boolean; children: ReactNode }) {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <button type="button" aria-label={label} title={label} onMouseDown={(e) => e.preventDefault()} className={cn(toolClass(active), "pr-0.5 pl-1.5")}>
          {trigger}
          <ChevronDown className="!size-3 shrink-0 opacity-60" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={4}
          // Back to the text, not the trigger, so typing continues where it was.
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            editor.commands.focus();
          }}
          className="z-50 max-h-72 min-w-36 animate-fade-in overflow-y-auto rounded-lg border border-line bg-white p-1 shadow-popover"
        >
          {children}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function MenuItem({ active, onSelect, children }: { active?: boolean; onSelect: () => void; children: ReactNode }) {
  return (
    <DropdownMenu.Item
      onSelect={onSelect}
      className={cn(
        "flex min-h-7 cursor-pointer items-center rounded-md px-2 py-1 text-[13px] text-ink outline-none select-none data-[highlighted]:bg-field",
        active && "bg-brand-50 font-semibold text-brand-600 data-[highlighted]:bg-brand-50",
      )}
    >
      {children}
    </DropdownMenu.Item>
  );
}

function ColorPicker({
  editor,
  label,
  icon,
  value,
  colors,
  clearLabel,
  onPick,
  onCustom,
}: {
  editor: Editor;
  label: string;
  icon: ReactNode;
  value: string;
  colors: string[];
  clearLabel: string;
  onPick: (color: string | null) => void;
  onCustom: (color: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const pick = (c: string | null) => {
    onPick(c);
    setOpen(false);
  };
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button type="button" aria-label={label} title={label} onMouseDown={(e) => e.preventDefault()} className={cn(toolClass(), "flex-col gap-[1px] pt-0.5")}>
          {icon}
          <span className="h-[3px] w-3.5 rounded-full" style={{ background: value || "var(--color-line-strong)" }} />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={4}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            editor.commands.focus();
          }}
          className="z-50 flex w-52 animate-fade-in flex-col gap-2 rounded-lg border border-line bg-white p-2.5 shadow-popover"
        >
          <div className="text-xs font-semibold text-muted">{label}</div>
          <div className="grid grid-cols-8 gap-1.5">
            {colors.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={c}
                title={c}
                onClick={() => pick(c)}
                className={cn("size-5 rounded-md border border-line-strong transition-transform hover:scale-110", value.toLowerCase() === c && "ring-2 ring-brand-500 ring-offset-1")}
                style={{ background: c }}
              />
            ))}
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-line-soft pt-2">
            <button type="button" onClick={() => pick(null)} className="text-[13px] font-medium text-ink-2 hover:text-brand-600">
              {clearLabel}
            </button>
            <label className="flex cursor-pointer items-center gap-1.5 text-[13px] font-medium text-ink-2 hover:text-brand-600">
              Custom
              <input type="color" value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#1f3cb3"} onChange={(e) => onCustom(e.target.value)} className="size-6 cursor-pointer rounded border border-line-strong bg-white p-0" />
            </label>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function LinkPicker({ editor, active, href }: { editor: Editor; active: boolean; href: string }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const apply = () => {
    const raw = url.trim();
    if (!raw) return setError("Enter a link");
    const full = /^(https?:\/\/|mailto:|tel:)/i.test(raw) ? raw : raw.includes("@") && !raw.includes("/") ? `mailto:${raw}` : `https://${raw}`;
    if (/[\s<>"]/.test(full)) return setError("Enter a valid link");
    const chain = editor.chain().focus().extendMarkRange("link");
    // With no text selected the link text is the address itself.
    if (editor.state.selection.empty && !active) chain.insertContent({ type: "text", text: raw, marks: [{ type: "link", attrs: { href: full } }] }).run();
    else chain.setLink({ href: full }).run();
    setOpen(false);
  };
  return (
    <Popover.Root
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setUrl(href);
          setError("");
        }
      }}
    >
      <Popover.Trigger asChild>
        <button type="button" aria-label="Link" title="Link" aria-pressed={active} onMouseDown={(e) => e.preventDefault()} className={toolClass(active)}>
          <Link2 />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={4}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            editor.commands.focus();
          }}
          className="z-50 flex w-72 animate-fade-in flex-col gap-2 rounded-lg border border-line bg-white p-2.5 shadow-popover"
        >
          <label htmlFor="rich-text-link" className="text-xs font-semibold text-muted">
            Link address
          </label>
          <Input
            id="rich-text-link"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                // Never submits the surrounding form.
                e.preventDefault();
                apply();
              }
            }}
            placeholder="https://example.com"
            className="h-9"
            aria-invalid={Boolean(error)}
            autoFocus
          />
          {error && <p className="text-xs font-medium text-danger">{error}</p>}
          <div className="flex justify-end gap-2">
            {active && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  editor.chain().focus().extendMarkRange("link").unsetLink().run();
                  setOpen(false);
                }}
              >
                Remove
              </Button>
            )}
            <Button size="sm" onClick={apply}>
              Apply
            </Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
