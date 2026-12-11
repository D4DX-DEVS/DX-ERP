/**
 * Rich text (invoice notes, daily updates): the small HTML subset the editor writes (paragraphs, headings 1–3, lists,
 * line breaks, rules, bold / italic / underline / strike, links, and text colour, highlight, font and size). The
 * `advanced` subset (daily updates) adds tables, quotes, code, subscript / superscript and checklists.
 *
 * `sanitizeRichText` rebuilds the HTML from a parse tree, so only the tags, attributes and style values listed here
 * can come out of it — everything else is dropped or reduced to its text, and all text is escaped. It runs on the
 * server before a value is stored and again before it is shown. `richBlocks` gives the same content as styled runs
 * for the PDF. Values saved before notes were rich text are plain text: `richTextHtml` turns them into paragraphs.
 * Pure and client-safe.
 */

/* ------------------------------------------------------------------ */
/* Editor choices                                                      */
/* ------------------------------------------------------------------ */

/** Fonts the editor offers. The PDF prints them with its built-in Helvetica, Times or Courier (see `pdfFontOf`). */
export const RICH_FONTS = [
  { label: "Arial", value: "Arial, Helvetica, sans-serif" },
  { label: "Helvetica", value: "Helvetica, Arial, sans-serif" },
  { label: "Verdana", value: "Verdana, Geneva, sans-serif" },
  { label: "Tahoma", value: "Tahoma, Verdana, sans-serif" },
  { label: "Trebuchet MS", value: "'Trebuchet MS', Helvetica, sans-serif" },
  { label: "Times New Roman", value: "'Times New Roman', Times, serif" },
  { label: "Georgia", value: "Georgia, 'Times New Roman', serif" },
  { label: "Garamond", value: "Garamond, 'Times New Roman', serif" },
  { label: "Courier New", value: "'Courier New', Courier, monospace" },
] as const;

/** Font sizes (px) the editor offers; text without a size uses the base size (14px on screen). */
export const RICH_FONT_SIZES = [10, 11, 12, 13, 14, 16, 18, 20, 24, 28, 32, 36, 48] as const;

/** On-screen base size the PDF scales font sizes from. */
export const RICH_BASE_PX = 14;

/** Upper bound for a stored rich-text value (HTML, so well above the visible text). */
export const RICH_TEXT_MAX = 50_000;

/** The PDF's built-in font family for a CSS font-family list. */
export function pdfFontOf(css: string | undefined): "helvetica" | "times" | "courier" {
  const f = (css ?? "").toLowerCase();
  if (/mono|courier|consolas/.test(f)) return "courier";
  if (/sans-serif|arial|helvetica|verdana|tahoma|trebuchet/.test(f)) return "helvetica";
  if (/serif|times|georgia|garamond/.test(f)) return "times";
  return "helvetica";
}

/* ------------------------------------------------------------------ */
/* Parsing                                                             */
/* ------------------------------------------------------------------ */

interface El {
  tag: string;
  attrs: Record<string, string>;
  children: Node[];
}
type Node = El | string;

const VOID = new Set(["br", "hr", "img", "input", "meta", "link", "area", "base", "col", "embed", "source", "track", "wbr", "param"]);
/** Dropped together with everything inside them. */
const DROP = new Set(["script", "style", "textarea", "title", "noscript", "template", "iframe", "object", "svg", "math", "select", "button", "head"]);

const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  hellip: "…",
  bull: "•",
  middot: "·",
  copy: "©",
  reg: "®",
  trade: "™",
  rupee: "₹",
};

function decodeEntities(s: string): string {
  return s.replace(/&(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z]{2,8});?/gi, (m, code: string) => {
    if (code[0] === "#") {
      const cp = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : "�";
    }
    return NAMED[code.toLowerCase()] ?? m;
  });
}

const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/y;
const ATTR = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

/** Lenient HTML → tree. Unknown or broken markup becomes text or is skipped; nothing here decides what is safe. */
function parseHtml(html: string): El {
  const root: El = { tag: "#root", attrs: {}, children: [] };
  const stack: El[] = [root];
  const top = () => stack[stack.length - 1];
  const text = (s: string) => {
    if (s) top().children.push(decodeEntities(s));
  };
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf("<", i);
    if (lt === -1) {
      text(html.slice(i));
      break;
    }
    text(html.slice(i, lt));
    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      i = end === -1 ? html.length : end + 3;
      continue;
    }
    if (html[lt + 1] === "!" || html[lt + 1] === "?") {
      const end = html.indexOf(">", lt);
      i = end === -1 ? html.length : end + 1;
      continue;
    }
    TAG.lastIndex = lt;
    const m = TAG.exec(html);
    if (!m) {
      text("<");
      i = lt + 1;
      continue;
    }
    i = TAG.lastIndex;
    const tag = m[2].toLowerCase();
    if (m[1]) {
      // Closing tag: close up to the nearest open element of that name; a stray one is ignored.
      const at = stack.map((e) => e.tag).lastIndexOf(tag);
      if (at > 0) stack.length = at;
      continue;
    }
    if (DROP.has(tag)) {
      if (m[4]) continue;
      const close = new RegExp(`</${tag}\\s*>`, "gi");
      close.lastIndex = i;
      const end = close.exec(html);
      i = end ? close.lastIndex : html.length;
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const a of m[3].matchAll(ATTR)) attrs[a[1].toLowerCase()] = decodeEntities(a[2] ?? a[3] ?? a[4] ?? "");
    const el: El = { tag, attrs, children: [] };
    top().children.push(el);
    if (!VOID.has(tag) && !m[4]) stack.push(el);
  }
  return root;
}

/* ------------------------------------------------------------------ */
/* Styles                                                              */
/* ------------------------------------------------------------------ */

export type RichAlign = "left" | "center" | "right" | "justify";

const COLOR = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%/]+\)|[a-z]{3,20})$/i;
const SIZE = /^(\d{1,3}(?:\.\d{1,2})?)(px|pt|em|rem|%)$/i;
const FAMILY = /^[a-z0-9 ,'"-]{1,120}$/i;
const ALIGN: Record<string, RichAlign> = { left: "left", start: "left", center: "center", right: "right", end: "right", justify: "justify" };
/** `<font size="1…7">` in px. */
const FONT_TAG_SIZE = [0, 10, 13, 16, 18, 24, 32, 48];

function parseStyle(style: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const decl of (style ?? "").split(";")) {
    const at = decl.indexOf(":");
    if (at === -1) continue;
    const prop = decl.slice(0, at).trim().toLowerCase();
    const value = decl
      .slice(at + 1)
      .replace(/!important/i, "")
      .trim();
    if (prop && value) out[prop] = value;
  }
  return out;
}

/** The text styles of an inline element, validated (anything not matching the patterns above is dropped). */
interface TextStyle {
  color?: string;
  background?: string;
  size?: string;
  font?: string;
  bold?: boolean;
  /** An explicit normal weight (Google Docs wraps pasted text in `<b style="font-weight:normal">`). */
  notBold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
}

function textStyleOf(el: El): TextStyle {
  const css = parseStyle(el.attrs.style);
  const st: TextStyle = {};
  const color = css.color ?? (el.tag === "font" ? el.attrs.color : undefined);
  if (color && COLOR.test(color)) st.color = color;
  const background = css["background-color"] ?? (css.background && COLOR.test(css.background) ? css.background : undefined);
  if (background && COLOR.test(background)) st.background = background;
  const size = css["font-size"];
  const sizeMatch = size ? SIZE.exec(size) : null;
  if (sizeMatch) st.size = `${sizeMatch[1]}${sizeMatch[2].toLowerCase()}`;
  else if (el.tag === "font" && /^[1-7]$/.test(el.attrs.size ?? "")) st.size = `${FONT_TAG_SIZE[Number(el.attrs.size)]}px`;
  const font = css["font-family"] ?? (el.tag === "font" ? el.attrs.face : undefined);
  if (font && FAMILY.test(font)) st.font = font;
  const weight = css["font-weight"];
  if (weight && (/^bold(er)?$/i.test(weight) || Number(weight) >= 600)) st.bold = true;
  else if (weight && (/^(normal|lighter)$/i.test(weight) || Number(weight) <= 500)) st.notBold = true;
  if (css["font-style"] && /italic|oblique/i.test(css["font-style"])) st.italic = true;
  const deco = css["text-decoration"] ?? css["text-decoration-line"];
  if (deco && /underline/i.test(deco)) st.underline = true;
  if (deco && /line-through/i.test(deco)) st.strike = true;
  return st;
}

function alignOf(el: El): RichAlign | undefined {
  const value = parseStyle(el.attrs.style)["text-align"] ?? el.attrs.align;
  return value ? ALIGN[value.toLowerCase()] : undefined;
}

function safeHref(href: string | undefined): string | undefined {
  const h = href?.trim();
  return h && /^(https?:\/\/|mailto:|tel:)/i.test(h) && !/[\s<>"]/.test(h) ? h : undefined;
}

/* ------------------------------------------------------------------ */
/* Sanitising                                                          */
/* ------------------------------------------------------------------ */

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const BLOCK_TAG: Record<string, string> = { p: "p", div: "p", blockquote: "p", pre: "p", h1: "h1", h2: "h2", h3: "h3", h4: "h3", h5: "h3", h6: "h3", li: "li" };
const MARK_TAG: Record<string, string> = { strong: "strong", b: "strong", em: "em", i: "em", u: "u", ins: "u", s: "s", strike: "s", del: "s", mark: "mark" };

const isEl = (n: Node): n is El => typeof n !== "string";

/** Text only, as written (code keeps its spacing and line breaks). */
const rawText = (nodes: Node[]): string => nodes.map((n) => (typeof n === "string" ? n : n.tag === "br" ? "\n" : rawText(n.children))).join("");

/** A span count from a table cell attribute, 2–50, or none. */
const span = (name: string, value: string | undefined) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 1 && n <= 50 ? ` ${name}="${n}"` : "";
};

/** Rows of a table, wherever they sit (directly or in thead / tbody / tfoot); other children are dropped. */
function tableRows(table: El): El[] {
  return table.children.filter(isEl).flatMap((c) => (c.tag === "tr" ? [c] : ["thead", "tbody", "tfoot"].includes(c.tag) ? c.children.filter(isEl).filter((r) => r.tag === "tr") : []));
}

/** The advanced-only elements; `undefined` when the element is not one of them. */
function serializeAdvanced(n: El): string | undefined {
  const inner = () => serialize(n.children, true);
  if (n.tag === "table") {
    const rows = tableRows(n).map((r) => {
      const cells = r.children.filter(isEl).filter((c) => c.tag === "td" || c.tag === "th");
      return `<tr>${cells.map((c) => `<${c.tag}${span("colspan", c.attrs.colspan)}${span("rowspan", c.attrs.rowspan)}>${serialize(c.children, true)}</${c.tag}>`).join("")}</tr>`;
    });
    return rows.length ? `<table><tbody>${rows.join("")}</tbody></table>` : "";
  }
  if (n.tag === "blockquote") return `<blockquote>${inner()}</blockquote>`;
  if (n.tag === "pre") return `<pre><code>${escapeHtml(rawText(n.children))}</code></pre>`;
  if (n.tag === "code") return `<code>${escapeHtml(rawText(n.children))}</code>`;
  if (n.tag === "sub" || n.tag === "sup") return `<${n.tag}>${inner()}</${n.tag}>`;
  if (n.tag === "ul" && n.attrs["data-type"] === "taskList") return `<ul data-type="taskList">${inner()}</ul>`;
  if (n.tag === "li" && n.attrs["data-type"] === "taskItem") {
    // The editor writes <label><input type=checkbox></label><div>content</div>; only the content and the tick are kept.
    const body = n.children.find((c): c is El => isEl(c) && c.tag === "div");
    const content = body ? body.children : n.children.filter((c) => !isEl(c) || c.tag !== "label");
    const checked = n.attrs["data-checked"] === "" || n.attrs["data-checked"] === "true";
    return `<li data-type="taskItem" data-checked="${checked}">${serialize(content, true)}</li>`;
  }
  return undefined;
}

function serialize(nodes: Node[], advanced: boolean): string {
  let out = "";
  for (const n of nodes) {
    if (typeof n === "string") {
      out += escapeHtml(n);
      continue;
    }
    const inner = () => serialize(n.children, advanced);
    const adv = advanced ? serializeAdvanced(n) : undefined;
    if (adv !== undefined) out += adv;
    else if (n.tag === "br") out += "<br>";
    else if (n.tag === "hr") out += "<hr>";
    else if (n.tag === "ul") out += `<ul>${inner()}</ul>`;
    else if (n.tag === "ol") {
      const start = Number(n.attrs.start);
      out += `<ol${Number.isInteger(start) && start > 1 && start < 10_000 ? ` start="${start}"` : ""}>${inner()}</ol>`;
    } else if (BLOCK_TAG[n.tag]) {
      const tag = BLOCK_TAG[n.tag];
      const align = alignOf(n);
      out += `<${tag}${align && align !== "left" ? ` style="text-align: ${align}"` : ""}>${inner()}</${tag}>`;
    } else if (n.tag === "a") {
      const href = safeHref(n.attrs.href);
      out += href ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer nofollow">${inner()}</a>` : inner();
    } else {
      // Inline: a semantic mark and/or the validated text styles; any other element keeps only its content.
      const st = textStyleOf(n);
      const css = [
        st.color && `color: ${st.color}`,
        st.background && `background-color: ${st.background}`,
        st.size && `font-size: ${st.size}`,
        st.font && `font-family: ${st.font}`,
      ].filter(Boolean);
      let html = inner();
      if (css.length && (n.tag === "span" || n.tag === "font" || n.tag === "mark")) html = `<span style="${escapeHtml(css.join("; "))}">${html}</span>`;
      const mark = MARK_TAG[n.tag] === "strong" && st.notBold ? undefined : MARK_TAG[n.tag];
      if (mark) html = `<${mark}>${html}</${mark}>`;
      if (st.bold && mark !== "strong") html = `<strong>${html}</strong>`;
      if (st.italic && mark !== "em") html = `<em>${html}</em>`;
      if (st.underline && mark !== "u") html = `<u>${html}</u>`;
      if (st.strike && mark !== "s") html = `<s>${html}</s>`;
      out += html;
    }
  }
  return out;
}

/** True when the value holds no text (an empty editor gives "<p></p>"). */
function isBlank(html: string): boolean {
  if (/<hr>/.test(html)) return false;
  return (
    decodeEntities(html.replace(/<[^>]*>/g, ""))
      .replace(/ /g, " ")
      .trim() === ""
  );
}

/** Which subset to keep: `advanced` adds tables, quotes, code, subscript / superscript and checklists. */
export interface RichTextOptions {
  advanced?: boolean;
}

/** Cleans editor HTML for storage: only the allowed subset, "" when there is no text. */
export function sanitizeRichText(html: string | null | undefined, options: RichTextOptions = {}): string {
  if (!html) return "";
  // Trailing empty lines (the editor keeps one after a heading or rule) print as blank space.
  const clean = serialize(parseHtml(html).children, Boolean(options.advanced)).replace(/(?:<p(?: style="[^"]*")?>(?:<br>)?<\/p>)+$/, "");
  return isBlank(clean) ? "" : clean;
}

/** Plain lines as a bulleted list (daily updates saved before they were rich text). */
export function richListHtml(lines: string[]): string {
  const items = lines.filter((l) => l.trim());
  return items.length ? `<ul>${items.map((l) => `<li><p>${escapeHtml(l.trim())}</p></li>`).join("")}</ul>` : "";
}

const LINE_BLOCKS = new Set(["p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "li", "ul", "ol", "blockquote", "table", "hr"]);

/**
 * The text of clean rich HTML as lines, for plain-text uses (reports, exports): one per paragraph, heading, list item
 * and line break, one per line of code, and one per table row with its cells joined by " | ". Checklist items start
 * with ☑ or ☐.
 */
export function richTextLines(html: string): string[] {
  const lines: string[] = [];
  let buf = "";
  let prefix = "";
  const push = (text: string) => {
    const t = text.replace(/\s+/g, " ").trim();
    if (!t) return;
    lines.push(prefix + t);
    prefix = "";
  };
  const flush = () => {
    push(buf);
    buf = "";
  };
  const spaced = (nodes: Node[]): string => nodes.map((n) => (typeof n === "string" ? n : ` ${spaced(n.children)} `)).join("");
  const walk = (nodes: Node[]) => {
    for (const n of nodes) {
      if (typeof n === "string") buf += n;
      else if (n.tag === "br") flush();
      else if (n.tag === "tr") {
        flush();
        const cells = n.children.filter(isEl).filter((c) => c.tag === "td" || c.tag === "th");
        const texts = cells.map((c) => spaced(c.children).replace(/\s+/g, " ").trim());
        while (texts.length && !texts[texts.length - 1]) texts.pop();
        if (texts.length) push(texts.join(" | "));
      } else if (n.tag === "pre") {
        flush();
        for (const line of rawText(n.children).split("\n")) push(line);
      } else if (LINE_BLOCKS.has(n.tag)) {
        flush();
        if (n.tag === "li" && n.attrs["data-type"] === "taskItem") prefix = n.attrs["data-checked"] === "true" ? "☑ " : "☐ ";
        walk(n.children);
        flush();
      } else walk(n.children);
    }
  };
  walk(parseHtml(html).children);
  flush();
  return lines;
}

/** Stored values from before rich text are plain text: one paragraph per line. */
function looksLikeHtml(value: string): boolean {
  return /^\s*<(p|h[1-6]|ul|ol|div|hr|br|blockquote|span|strong|em|b|i|u|s)[\s>/]/i.test(value);
}

/** A stored value (rich or plain text) as clean HTML, for the editor and for display. */
export function richTextHtml(value: string | null | undefined): string {
  if (!value) return "";
  if (looksLikeHtml(value)) return sanitizeRichText(value);
  return value
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => (line.trim() ? `<p>${escapeHtml(line)}</p>` : "<p></p>"))
    .join("");
}

/* ------------------------------------------------------------------ */
/* Layout model (PDF)                                                  */
/* ------------------------------------------------------------------ */

export interface RichRunStyle {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  color?: string;
  background?: string;
  /** CSS size as written ("18px", "1.2em"). */
  size?: string;
  font?: string;
  href?: string;
}

/** A piece of text in one style; "\n" is a line break. */
export interface RichRun {
  text: string;
  style: RichRunStyle;
}

export interface RichBlock {
  kind: "p" | "h1" | "h2" | "h3" | "hr";
  align: RichAlign;
  /** List item: nesting depth (1 = top level) and the marker to print, or none for a later paragraph of the same item. */
  list?: { depth: number; marker?: { ordered: boolean; number: number } };
  runs: RichRun[];
}

const PLAIN: RichRunStyle = { bold: false, italic: false, underline: false, strike: false };

/** The content of a stored value as blocks of styled runs, for the PDF. */
export function richBlocks(value: string | null | undefined): RichBlock[] {
  const blocks: RichBlock[] = [];
  const lists: { ordered: boolean; count: number }[] = [];
  /** The list item being read: its marker is given to its first block only. */
  let item: { depth: number; marker?: { ordered: boolean; number: number } } | null = null;
  let current: RichBlock | null = null;

  const open = (kind: RichBlock["kind"], align: RichAlign) => {
    current = { kind, align, runs: [] };
    if (item) {
      current.list = { depth: item.depth, marker: item.marker };
      item = { depth: item.depth };
    }
    blocks.push(current);
    return current;
  };
  const close = () => {
    current = null;
  };

  const walk = (nodes: Node[], style: RichRunStyle) => {
    for (const n of nodes) {
      if (typeof n === "string") {
        const text = n.replace(/[ \t\n\r\f]+/g, " ");
        if (!current && !text.trim()) continue;
        (current ?? open("p", "left")).runs.push({ text, style });
        continue;
      }
      if (n.tag === "br") {
        (current ?? open("p", "left")).runs.push({ text: "\n", style });
      } else if (n.tag === "hr") {
        close();
        blocks.push({ kind: "hr", align: "left", runs: [] });
      } else if (n.tag === "ul" || n.tag === "ol") {
        close();
        const start = Number(n.attrs.start);
        lists.push({ ordered: n.tag === "ol", count: Number.isInteger(start) && start > 1 ? start - 1 : 0 });
        walk(n.children, style);
        lists.pop();
        close();
      } else if (n.tag === "li") {
        close();
        const list = lists[lists.length - 1] ?? { ordered: false, count: 0 };
        list.count += 1;
        const outer = item;
        item = { depth: Math.max(1, lists.length), marker: { ordered: list.ordered, number: list.count } };
        walk(n.children, style);
        // An item with no text still prints its marker.
        if (item.marker) open("p", "left");
        item = outer;
        close();
      } else if (n.tag === "p" || n.tag === "h1" || n.tag === "h2" || n.tag === "h3") {
        close();
        open(n.tag, alignOf(n) ?? "left");
        walk(n.children, style);
        close();
      } else {
        const st = textStyleOf(n);
        const next: RichRunStyle = {
          bold: style.bold || n.tag === "strong" || Boolean(st.bold),
          italic: style.italic || n.tag === "em" || Boolean(st.italic),
          underline: style.underline || n.tag === "u" || Boolean(st.underline),
          strike: style.strike || n.tag === "s" || Boolean(st.strike),
          color: st.color ?? style.color,
          background: st.background ?? style.background,
          size: st.size ?? style.size,
          font: st.font ?? style.font,
          href: (n.tag === "a" ? safeHref(n.attrs.href) : undefined) ?? style.href,
        };
        walk(n.children, next);
      }
    }
  };

  walk(parseHtml(richTextHtml(value)).children, PLAIN);
  return blocks;
}
