"use server";

import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { actionUser, ActionError, parse, runAction, type ActionResult } from "@/lib/actions";
import { isStaff } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { DailyUpdate, newId, Project } from "@/lib/models";
import { RICH_TEXT_MAX, richTextLines, sanitizeRichText } from "@/lib/rich-text";
import { inList, notInList } from "@/lib/sql";
import { fmtDate, todayKey } from "@/lib/time";
import { zs } from "@/lib/validation";
import { dailyUpdateProjectIds } from "./scope";
import { MAX_PROJECTS } from "./limits";

/** Rows per insert statement: 8 columns each, D1 allows 100 bound parameters. */
const ROWS_PER_INSERT = 12;

const schema = z.object({
  date: zs.date("Date"),
  entries: z
    .array(z.object({ project: zs.id("Project"), // The editor's HTML, cleaned below.
        notes: z.string().max(RICH_TEXT_MAX * 2, "This update is too long") }))
    .max(MAX_PROJECTS, `Up to ${MAX_PROJECTS} projects a day`)
    .default([]),
});

/** One plain line of the update: trimmed, without a typed bullet or number ("- ", "• ", "1. "). */
const cleanPoint = (line: string) => line.replace(/^\s*(?:[-*•◦▪–—]|\d{1,3}[.)])\s+/, "").trim();

/** Saves the signed-in user's update for a day: one set of points per project, replacing what was saved for that day. */
export async function saveDailyUpdate(input: Record<string, unknown>): Promise<ActionResult<null>> {
  return runAction(async () => {
    const user = await actionUser();
    if (!isStaff(user)) throw new ActionError("Daily updates are posted by staff members.");
    const data = parse(schema, input);
    if (data.date > todayKey()) throw new ActionError("You can't post an update for a future date.", { date: "Choose today or an earlier date" });

    const entries = new Map<string, string>();
    for (const e of data.entries) entries.set(e.project, (entries.get(e.project) ?? "") + e.notes);
    if (entries.size === 0) throw new ActionError("Add at least one project with what you worked on.", { projects: "Pick a project" });

    const [loggable, existing, projects] = await Promise.all([
      dailyUpdateProjectIds(user),
      db().select({ project: DailyUpdate.project }).from(DailyUpdate).where(and(eq(DailyUpdate.user, user._id), eq(DailyUpdate.date, data.date))),
      db().select({ id: Project._id, projectNo: Project.projectNo }).from(Project).where(inList(Project._id, [...entries.keys()])),
    ]);
    // A day's own projects stay editable even if the person has since left that project.
    const allowed = new Set([...loggable, ...existing.map((r) => r.project)]);
    const projectNo = new Map(projects.map((p) => [p.id, p.projectNo]));
    const cleaned = new Map<string, { notes: string; points: string[] }>();
    for (const [project, html] of entries) {
      if (!projectNo.has(project) || !allowed.has(project)) throw new ActionError("You can only post updates for your assigned projects.", { projects: "Choose one of your projects" });
      const notes = sanitizeRichText(html, { advanced: true });
      const points = richTextLines(notes).map(cleanPoint).filter(Boolean);
      if (points.length === 0) throw new ActionError(`Write what you worked on for ${projectNo.get(project)}.`, { [`notes.${project}`]: "Write what you worked on" });
      if (notes.length > RICH_TEXT_MAX) throw new ActionError(`The update for ${projectNo.get(project)} is too long.`, { [`notes.${project}`]: "Shorten this update" });
      cleaned.set(project, { notes, points });
    }

    const now = new Date();
    const rows = [...cleaned].map(([project, e]) => ({ _id: newId(), user: user._id, date: data.date, project, points: e.points, notes: e.notes, createdAt: now, updatedAt: now }));
    const dayRows = and(eq(DailyUpdate.user, user._id), eq(DailyUpdate.date, data.date));
    const inserts = [];
    for (let i = 0; i < rows.length; i += ROWS_PER_INSERT) {
      inserts.push(
        db()
          .insert(DailyUpdate)
          .values(rows.slice(i, i + ROWS_PER_INSERT))
          .onConflictDoUpdate({ target: [DailyUpdate.user, DailyUpdate.date, DailyUpdate.project], set: { points: sql`excluded.points`, notes: sql`excluded.notes`, updatedAt: now } }),
      );
    }
    // One atomic round trip: drop projects removed from the day, then upsert the rest (keeps each row's createdAt).
    await db().batch([db().delete(DailyUpdate).where(and(dayRows, notInList(DailyUpdate.project, [...entries.keys()]))), ...inserts]);

    const label = fmtDate(data.date, "d MMM yyyy");
    await audit(user, {
      action: existing.length ? "update" : "create",
      entity: "daily_update",
      ref: data.date,
      summary: `${existing.length ? "Updated" : "Posted"} daily update for ${label} (${[...entries.keys()].map((p) => projectNo.get(p)).join(", ")})`,
    });
    return null;
  }, "Daily update saved");
}

/** Deletes the signed-in user's update for a day. */
export async function deleteDailyUpdate(date: string): Promise<ActionResult<null>> {
  return runAction(async () => {
    const user = await actionUser();
    const day = parse(zs.date("Date"), date);
    const removed = await db()
      .delete(DailyUpdate)
      .where(and(eq(DailyUpdate.user, user._id), eq(DailyUpdate.date, day)))
      .returning({ id: DailyUpdate._id });
    if (!removed.length) throw new ActionError("There is no update for that day.");
    await audit(user, { action: "delete", entity: "daily_update", ref: day, summary: `Deleted daily update for ${fmtDate(day, "d MMM yyyy")}` });
    return null;
  }, "Daily update deleted");
}
