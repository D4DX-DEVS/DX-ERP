/**
 * Template → document blocks. Templates are rich text (the editor's HTML) with the placeholders described in
 * `placeholders.ts`. Pure and client-safe; every HTML block is passed through `sanitizeRichText`.
 */
import type { DocBlock } from "@/lib/models/amc";
import { sanitizeRichText } from "@/lib/rich-text";
import { tokenInfo } from "./labels";
import { FLAGS, LISTS, SCALARS, TABLES, type DocContext } from "./placeholders";

const INLINE_TAG = String.raw`<\/?(?:strong|em|u|s|b|i|span|mark|a)\b[^>]*>`;

/** A paragraph that holds only `{{inner}}` (inline formatting around it is allowed). Group 1 = the token's capture. */
function alone(inner: string): RegExp {
  return new RegExp(String.raw`<p\b[^>]*>(?:\s|${INLINE_TAG})*\{\{\s*${inner}\s*\}\}(?:\s|${INLINE_TAG})*<\/p>`, "g");
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const TOKEN = /\{\{\s*([^{}]+?)\s*\}\}/g;
const IF_OPEN = /^#if\s+(!?)([\w.]+)$/;
const TABLE_MARK = "\u0001";

/** True when the sanitized HTML shows nothing (no text and no rule). */
function isBlank(html: string): boolean {
  return !/<hr/i.test(html) && html.replace(/<[^>]*>/g, "").replace(/&nbsp;|\s/g, "") === "";
}

/**
 * Fills a template. Clauses are expanded one level (a clause cannot pull in another), conditions are resolved, lists
 * become bullet lists (or "a, b, c" inside a sentence), and a table placeholder on its own line splits the document
 * into a table block. Unknown placeholders render as nothing (templates are validated when saved).
 */
export function renderTemplate(body: string, ctx: DocContext, clauses: Map<string, string>): DocBlock[] {
  let html = body;

  html = html.replace(alone(String.raw`clause\.([a-z0-9_]+)`), (_, key: string) => clauses.get(key) ?? "");
  html = html.replace(/\{\{\s*clause\.[^{}]*\}\}/g, "");

  // A condition marker on its own line takes its paragraph with it.
  html = html.replace(alone(String.raw`([#/]if(?:\s+!?[\w.]+)?)`), (_, marker: string) => `{{${marker}}}`);
  html = html.replace(/\{\{\s*#if\s+(!?)([\w.]+)\s*\}\}([\s\S]*?)\{\{\s*\/if\s*\}\}/g, (_, neg: string, key: string, inner: string) =>
    Boolean(ctx.flags[key]) !== (neg === "!") ? inner : "",
  );
  html = html.replace(/\{\{\s*[#/]if\b[^{}]*\}\}/g, "");

  html = html.replace(alone(String.raw`(list\.[\w.]+)`), (_, key: string) => {
    const items = ctx.lists[key] ?? [];
    return items.length ? `<ul>${items.map((i) => `<li><p>${escapeHtml(i)}</p></li>`).join("")}</ul>` : "";
  });
  html = html.replace(/\{\{\s*(list\.[\w.]+)\s*\}\}/g, (_, key: string) => escapeHtml((ctx.lists[key] ?? []).join(", ")));

  html = html.replace(alone(String.raw`(table\.[\w.]+)`), (_, key: string) => `${TABLE_MARK}${key}${TABLE_MARK}`);
  html = html.replace(/\{\{\s*table\.[^{}]*\}\}/g, "");

  html = html.replace(TOKEN, (_, key: string) => escapeHtml(ctx.scalars[key] ?? ""));

  const blocks: DocBlock[] = [];
  html.split(TABLE_MARK).forEach((part, i) => {
    if (i % 2 === 1) {
      const t = ctx.tables[part];
      if (t && t.rows.length) blocks.push({ type: "table", key: part, ...t });
      return;
    }
    const clean = sanitizeRichText(part);
    if (!isBlank(clean)) blocks.push({ type: "html", html: clean });
  });
  return blocks;
}

const SCALAR_KEYS = new Set(SCALARS.map((p) => p.key));
const LIST_KEYS = new Set(LISTS.map((p) => p.key));
const TABLE_KEYS = new Set(TABLES.map((p) => p.key));
const FLAG_KEYS = new Set(FLAGS.map((p) => p.key));

/**
 * Problems with a template or clause body, in plain English: unknown details, clauses or tables that are not on their
 * own line, unbalanced or overlapping "only if" parts. `clauses` = the clause library (keys, or key → title for
 * friendlier messages); `inClause` rejects clauses inside a clause.
 */
export function validateTemplate(body: string, clauses: Set<string> | Map<string, string>, inClause = false): string[] {
  const errors = new Set<string>();
  const titles = clauses instanceof Map ? clauses : undefined;
  const name = (token: string) => `“${tokenInfo(token, titles).label}”`;
  let open: string | null = null;
  const lonely = (re: RegExp) => new Set([...body.matchAll(re)].map((m) => m[1]));
  const aloneTables = lonely(alone(String.raw`(table\.[\w.]+)`));
  const aloneClauses = lonely(alone(String.raw`(clause\.[\w.]+)`));

  for (const m of body.matchAll(TOKEN)) {
    const token = m[1];
    const cond = IF_OPEN.exec(token);
    if (cond) {
      if (open) errors.add(`${name(open)} is still open when ${name(token)} starts. Add “End of the “only if” part” between them.`);
      if (!FLAG_KEYS.has(cond[2])) errors.add(`“${cond[2]}” is not a condition the system knows. Remove it and insert one from the list.`);
      open = token;
    } else if (token === "/if") {
      if (!open) errors.add("There is an “End of the “only if” part” with no “Only if” before it. Remove it.");
      open = null;
    } else if (token.startsWith("clause.")) {
      if (inClause) errors.add(`A clause cannot contain another clause (${name(token)}). Remove it.`);
      else if (!clauses.has(token.slice(7))) errors.add(`The clause “${token.slice(7)}” is not in the clause library. Remove it, or add the clause first.`);
      else if (!aloneClauses.has(token)) errors.add(`Put ${name(token)} on a line of its own.`);
    } else if (token.startsWith("table.")) {
      if (!TABLE_KEYS.has(token)) errors.add(`“${token.slice(6)}” is not a table the system knows. Remove it and insert one from the list.`);
      else if (!aloneTables.has(token)) errors.add(`Put ${name(token)} on a line of its own.`);
    } else if (token.startsWith("list.")) {
      if (!LIST_KEYS.has(token)) errors.add(`“${token.slice(5)}” is not a list the system knows. Remove it and insert one from the list.`);
    } else if (!SCALAR_KEYS.has(token)) {
      errors.add(`“${token}” is not a detail the system knows. Remove it and insert one from the list.`);
    }
  }
  if (open) errors.add(`${name(open)} is never closed. Insert “End of the “only if” part” where that part should stop.`);
  return [...errors].slice(0, 10);
}
