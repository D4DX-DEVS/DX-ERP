/**
 * Plain-English names for template tokens, so people who never see `{{…}}` codes get readable pills in the editor
 * and readable error messages. Pure and client-safe.
 */
import { FLAGS, LISTS, SCALAR_GROUPS, TABLES } from "./placeholders";

export type TokenKind = "field" | "list" | "table" | "clause" | "if" | "endif" | "unknown";

/** "Email" → "email", but acronyms such as "GSTIN" stay as they are. */
const lowerFirst = (s: string) => (/^[A-Z][A-Z]/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));

/** Group prefixes for details whose own label is ambiguous ("Email", "Address"…). */
const PREFIX: Record<string, string> = { Company: "Company", Client: "Client", Support: "Support" };

const FIELD_LABEL = new Map(
  SCALAR_GROUPS.flatMap((g) => g.items.map((p) => [p.key, PREFIX[g.title] && !p.label.startsWith(PREFIX[g.title]) ? `${PREFIX[g.title]} ${lowerFirst(p.label)}` : p.label] as const)),
);
const LIST_LABEL = new Map(LISTS.map((l) => [l.key, l.label]));
const TABLE_LABEL = new Map(TABLES.map((t) => [t.key, t.label]));
export const FLAG_LABEL = new Map(FLAGS.map((f) => [f.key, f.label]));

/** Name of the detail a field token stands for ("Client name", "Total incl. GST"). */
export function fieldLabel(key: string): string | undefined {
  return FIELD_LABEL.get(key);
}

/** What a token (the text between `{{` and `}}`) is, and how to name it. `clauses` maps clause key → title. */
export function tokenInfo(token: string, clauses?: Map<string, string>): { kind: TokenKind; label: string } {
  const t = token.trim();
  if (t === "/if") return { kind: "endif", label: "End of the “only if” part" };
  const cond = /^#if\s+(!?)([\w.]+)$/.exec(t);
  if (cond) {
    const name = FLAG_LABEL.get(cond[2]);
    if (!name) return { kind: "unknown", label: `Unknown condition: ${cond[2]}` };
    return { kind: "if", label: cond[1] ? `Only if NOT: ${name.toLowerCase()}` : `Only if: ${name.toLowerCase()}` };
  }
  if (t.startsWith("clause.")) {
    const key = t.slice(7);
    const title = clauses?.get(key);
    return clauses && !title ? { kind: "unknown", label: `Missing clause: ${key}` } : { kind: "clause", label: `Clause: ${title ?? key}` };
  }
  if (t.startsWith("table.")) {
    const name = TABLE_LABEL.get(t);
    return name ? { kind: "table", label: `Table: ${name}` } : { kind: "unknown", label: `Unknown table: ${t.slice(6)}` };
  }
  if (t.startsWith("list.")) {
    const name = LIST_LABEL.get(t);
    return name ? { kind: "list", label: `List: ${name}` } : { kind: "unknown", label: `Unknown list: ${t.slice(5)}` };
  }
  const name = FIELD_LABEL.get(t);
  return name ? { kind: "field", label: name } : { kind: "unknown", label: `Unknown detail: ${t}` };
}
