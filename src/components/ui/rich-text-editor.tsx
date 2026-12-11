"use client";

import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { EditorContent, useEditor, useEditorState, type AnyExtension, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { BackgroundColor, Color, FontFamily, FontSize, TextStyle } from "@tiptap/extension-text-style";
import TextAlign from "@tiptap/extension-text-align";
import { DropdownMenu, Popover } from "radix-ui";
import {
  Bold,
  ChevronDown,
  Highlighter,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Redo2,
  RemoveFormatting,
  Strikethrough,
  TextAlignCenter,
  TextAlignEnd,
  TextAlignJustify,
  TextAlignStart,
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
 * alignment, lists, links, a horizontal rule and clear formatting. Posts its HTML as `name` ("" when empty); the server
 * cleans it with `sanitizeRichText` before storing it. `defaultValue` must already be clean HTML (`richTextHtml`).
 */
export function RichTextEditor({
  name,
  defaultValue = "",
  label,
  className,
  extensions = [],
  editorRef,
  onChange,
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
}) {
  const [html, setHtml] = useState(defaultValue);
  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        blockquote: false,
        code: false,
        codeBlock: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: "https", protocols: ["http", "https", "mailto", "tel"] },
      }),
      TextStyle,
      Color,
      BackgroundColor,
      FontFamily,
      FontSize,
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      ...extensions,
    ],
    content: defaultValue,
    editorProps: {
      attributes: {
        class: "rich-text min-h-28 max-h-[28rem] overflow-y-auto px-3.5 py-2.5 text-sm text-ink outline-none",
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
      )}
    >
      <input type="hidden" name={name} value={html} />
      {editor ? <Toolbar editor={editor} /> : <div className="h-9 border-b border-line-soft" />}
      <EditorContent editor={editor} />
    </div>
  );
}

const ALIGNS = [
  { key: "left", label: "Align left", icon: <TextAlignStart /> },
  { key: "center", label: "Align centre", icon: <TextAlignCenter /> },
  { key: "right", label: "Align right", icon: <TextAlignEnd /> },
  { key: "justify", label: "Justify", icon: <TextAlignJustify /> },
] as const;

function Toolbar({ editor }: { editor: Editor }) {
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
      <Divider />

      <LinkPicker editor={editor} active={s.link} href={s.href} />
      <ToolButton label="Horizontal line" onClick={() => chain().setHorizontalRule().run()}>
        <Minus />
      </ToolButton>
      <ToolButton label="Clear formatting" onClick={() => chain().unsetAllMarks().clearNodes().unsetTextAlign().run()}>
        <RemoveFormatting />
      </ToolButton>
    </div>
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
