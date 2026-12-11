import { sqliteTable, uniqueIndex } from "drizzle-orm/sqlite-core";
import { bool, int, json, pk, ref, text, timestamps, type HistoryEntry } from "./_base";

/**
 * Client document templates (FRS §15.11): rich-text HTML with {{placeholders}}, {{clause.key}} inserts,
 * {{table.x}} data tables and {{#if x}} … {{/if}} sections. `body` is the published text; `draft` the working copy.
 */
export const DocTemplate = sqliteTable("doc_templates", {
  _id: pk(),
  name: text().notNull(),
  appliesTo: text().$type<"amc">().notNull().default("amc"),
  body: text().notNull().default(""),
  draft: text(),
  /** 0 = never published. */
  version: int().notNull().default(0),
  /** Ticked for new AMCs. */
  defaultForAmc: bool().notNull().default(false),
  status: text().$type<"active" | "archived">().notNull().default("active"),
  history: json<HistoryEntry[]>()
    .notNull()
    .$defaultFn(() => []),
  createdBy: ref(),
  ...timestamps(),
});
export type IDocTemplate = typeof DocTemplate.$inferSelect;

/** Reusable clauses inserted into templates as {{clause.<key>}} — edited in one place. */
export const DocClause = sqliteTable(
  "doc_clauses",
  {
    _id: pk(),
    /** Lower-case slug used in {{clause.key}}. */
    key: text().notNull(),
    title: text().notNull(),
    body: text().notNull().default(""),
    version: int().notNull().default(1),
    active: bool().notNull().default(true),
    createdBy: ref(),
    ...timestamps(),
  },
  (t) => [uniqueIndex("doc_clauses_key").on(t.key)],
);
export type IDocClause = typeof DocClause.$inferSelect;
