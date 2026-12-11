"use server";

import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { actionPermission, ActionError, parse, runAction, type ActionResult } from "@/lib/actions";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { CLAUSE_KEY } from "@/lib/documents/placeholders";
import { validateTemplate } from "@/lib/documents/render";
import { STARTER_CLAUSES, STARTER_TEMPLATES } from "@/lib/documents/starters";
import { DocClause, DocTemplate } from "@/lib/models";
import { RICH_TEXT_MAX, sanitizeRichText } from "@/lib/rich-text";
import { jsonPush } from "@/lib/sql";
import { isObjectId, zs } from "@/lib/validation";
import { historyEntry } from "@/lib/work-access";

const PERM = "documents.templates";

const richBody = z.preprocess((v) => sanitizeRichText(typeof v === "string" ? v : ""), z.string().max(RICH_TEXT_MAX, "This text is too long."));

const templateSchema = z.object({
  name: zs.text("Name", 120),
  draft: richBody,
  defaultForAmc: zs.bool(),
});

/** Clause key → title, for checking templates with readable messages. */
async function clauseTitles(): Promise<Map<string, string>> {
  const rows = await db().select({ key: DocClause.key, title: DocClause.title }).from(DocClause);
  return new Map(rows.map((r) => [r.key, r.title]));
}

/** A clause key from its title ("Payment terms" → "payment_terms"), made unique against `taken`. */
function keyFromTitle(title: string, taken: Set<string>): string {
  const base = (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^[^a-z]+|_+$/g, "")
      .slice(0, 32) || "clause"
  ).replace(/_+$/, "");
  const root = base.length >= 2 ? base : `clause_${base}`;
  let key = root;
  for (let n = 2; taken.has(key); n++) key = `${root}_${n}`;
  return key;
}

async function checked(input: Record<string, unknown>) {
  const data = parse(templateSchema, input);
  const errors = validateTemplate(data.draft, await clauseTitles());
  if (errors.length) throw new ActionError(errors[0], { draft: errors.join(" ") });
  return data;
}

async function loadTemplate(id: string) {
  if (!isObjectId(id)) throw new ActionError("This template no longer exists.");
  const [t] = await db().select().from(DocTemplate).where(eq(DocTemplate._id, id)).limit(1);
  if (!t) throw new ActionError("This template no longer exists.");
  return t;
}

export async function createTemplate(input: Record<string, unknown>): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await actionPermission(PERM);
    const { name } = parse(z.object({ name: zs.text("Name", 120) }), input);
    const [row] = await db()
      .insert(DocTemplate)
      .values({ name, appliesTo: "amc", body: "", draft: "", createdBy: user._id, history: [historyEntry(user, "created")] })
      .returning({ id: DocTemplate._id });
    await audit(user, { action: "create", entity: "doc_template", entityId: row.id, ref: name, summary: `Created document template ${name}` });
    return { id: row.id };
  }, "Template created");
}

/** Saves the working copy. AMCs keep using the published text until it is published. */
export async function saveTemplateDraft(id: string, input: Record<string, unknown>): Promise<ActionResult<null>> {
  return runAction(async () => {
    const user = await actionPermission(PERM);
    const t = await loadTemplate(id);
    const data = await checked(input);
    await db().update(DocTemplate).set({ name: data.name, draft: data.draft, defaultForAmc: data.defaultForAmc }).where(eq(DocTemplate._id, id));
    await audit(user, { action: "update", entity: "doc_template", entityId: id, ref: t.name, summary: `Saved a draft of ${data.name}` });
    return null;
  }, "Draft saved");
}

/** Publishes the working copy as the next version. Documents already sent keep the version they were sent with. */
export async function publishTemplate(id: string, input: Record<string, unknown>): Promise<ActionResult<null>> {
  return runAction(async () => {
    const user = await actionPermission(PERM);
    const t = await loadTemplate(id);
    if (t.status !== "active") throw new ActionError("Restore this template before publishing it.");
    const data = await checked(input);
    if (!data.draft) throw new ActionError("The template is empty.", { draft: "Write the document first" });
    const version = t.version + 1;
    const done = await db()
      .update(DocTemplate)
      .set({ name: data.name, draft: data.draft, body: data.draft, defaultForAmc: data.defaultForAmc, version, history: jsonPush(DocTemplate.history, historyEntry(user, "published", { note: `Version ${version}` })) })
      .where(and(eq(DocTemplate._id, id), eq(DocTemplate.version, t.version)))
      .returning({ id: DocTemplate._id });
    if (!done.length) throw new ActionError("Someone else published this template. Reload and try again.");
    await audit(user, { action: "update", entity: "doc_template", entityId: id, ref: data.name, summary: `Published ${data.name} version ${version}` });
    return null;
  }, "Published");
}

export async function setTemplateStatus(id: string, status: "active" | "archived"): Promise<ActionResult<null>> {
  return runAction(
    async () => {
      const user = await actionPermission(PERM);
      const t = await loadTemplate(id);
      await db()
        .update(DocTemplate)
        .set({ status, ...(status === "archived" ? { defaultForAmc: false } : {}), history: jsonPush(DocTemplate.history, historyEntry(user, status === "archived" ? "archived" : "restored")) })
        .where(eq(DocTemplate._id, id));
      await audit(user, { action: "status", entity: "doc_template", entityId: id, ref: t.name, summary: `${status === "archived" ? "Archived" : "Restored"} ${t.name}` });
      return null;
    },
    status === "archived" ? "Template archived" : "Template restored",
  );
}

const clauseSchema = z.object({
  title: zs.text("Title", 120),
  body: richBody,
  active: zs.bool(),
});

/** Adds or edits a clause. Its key comes from the first title and never changes, since templates refer to it. */
export async function saveClause(id: string | undefined, input: Record<string, unknown>): Promise<ActionResult<null>> {
  return runAction(
    async () => {
      const user = await actionPermission(PERM);
      const data = parse(clauseSchema, input);
      const errors = validateTemplate(data.body, new Set(), true);
      if (errors.length) throw new ActionError(errors[0], { body: errors.join(" ") });
      if (!data.body) throw new ActionError("Write the clause first.", { body: "Write the clause first" });
      if (id) {
        if (!isObjectId(id)) throw new ActionError("This clause no longer exists.");
        const [c] = await db().select().from(DocClause).where(eq(DocClause._id, id)).limit(1);
        if (!c) throw new ActionError("This clause no longer exists.");
        await db()
          .update(DocClause)
          .set({ title: data.title, body: data.body, active: data.active, version: c.body === data.body ? c.version : c.version + 1 })
          .where(eq(DocClause._id, id));
        await audit(user, { action: "update", entity: "doc_clause", entityId: id, ref: c.key, summary: `Updated clause ${c.key}` });
        return null;
      }
      const key = keyFromTitle(data.title, new Set((await db().select({ key: DocClause.key }).from(DocClause)).map((r) => r.key)));
      if (!CLAUSE_KEY.test(key)) throw new ActionError("Give the clause a title that starts with a letter.", { title: "Start with a letter" });
      const [row] = await db().insert(DocClause).values({ key, title: data.title, body: data.body, active: data.active, createdBy: user._id }).returning({ id: DocClause._id });
      await audit(user, { action: "create", entity: "doc_clause", entityId: row.id, ref: key, summary: `Added clause ${key}` });
      return null;
    },
    id ? "Clause saved" : "Clause added",
  );
}

/** Adds the generic starter clauses and AMC templates that are not in the library yet (matched by key / name). */
export async function addStarterSet(): Promise<ActionResult<null>> {
  return runAction(async () => {
    const user = await actionPermission(PERM);
    const [clauses, templates] = await Promise.all([
      db().select({ key: DocClause.key }).from(DocClause),
      db().select({ name: DocTemplate.name }).from(DocTemplate).where(ne(DocTemplate.status, "archived")),
    ]);
    const haveKeys = new Set(clauses.map((c) => c.key));
    const haveNames = new Set(templates.map((t) => t.name));
    const newClauses = STARTER_CLAUSES.filter((c) => !haveKeys.has(c.key));
    const newTemplates = STARTER_TEMPLATES.filter((t) => !haveNames.has(t.name));
    if (!newClauses.length && !newTemplates.length) throw new ActionError("The starter set is already in the library.");
    if (newClauses.length) await db().insert(DocClause).values(newClauses.map((c) => ({ ...c, createdBy: user._id })));
    if (newTemplates.length) {
      await db()
        .insert(DocTemplate)
        .values(newTemplates.map((t) => ({ name: t.name, appliesTo: "amc" as const, body: "", draft: t.body, version: 0, defaultForAmc: t.defaultForAmc, createdBy: user._id, history: [historyEntry(user, "created", { note: "Starter template" })] })));
    }
    await audit(user, { action: "create", entity: "doc_template", summary: `Added the starter set: ${newTemplates.length} templates, ${newClauses.length} clauses` });
    return null;
  }, "Starter set added. Review the wording, then publish.");
}
