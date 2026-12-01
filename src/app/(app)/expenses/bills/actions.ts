"use server";

import { z } from "zod";
import { and, eq, gte, lte } from "drizzle-orm";
import { runAction, actionPermission, ActionError, parse, type ActionResult } from "@/lib/actions";
import { zs, isObjectId } from "@/lib/validation";
import { audit, diff } from "@/lib/audit";
import { db } from "@/lib/db";
import { Bill, Project, type BillAllocation, type FileRef } from "@/lib/models";
import { resolveFileRefs } from "@/lib/files";
import { round2, inr } from "@/lib/format";
import { usdInrRate } from "@/lib/fx";
import { inList, insertChunked } from "@/lib/sql";
import { splitBill } from "./money";
import { addMonths, fmtDate, monthRange } from "@/lib/time";
import { BILL_CATEGORIES } from "../constants";

const billSchema = z.object({
  date: zs.date("Date"),
  name: zs.text("Expense name", 200),
  category: z.enum(BILL_CATEGORIES, { error: "Choose a category" }),
  currency: z.enum(["INR", "USD"], { error: "Choose a currency" }),
  amount: zs.num("Amount", { min: 0.01, max: 1_00_00_00_000 }),
  rate: zs.optNum({ min: 0.01, max: 10_000 }),
  notes: zs.optText(1000),
  attachments: zs.ids(),
  allocations: z
    .array(z.object({ project: zs.id("Project"), fixed: zs.optNum({ min: 0, max: 1_00_00_00_000 }) }))
    .max(500, "Too many projects")
    .default([]),
});

const label = (b: { currency: string; amount: number }) => (b.currency === "USD" ? `$${b.amount.toFixed(2)}` : inr(b.amount, true));

/** Adds a company bill (no id) or edits one. A USD bill without a typed rate uses the rate for its date. */
export async function saveBill(id: string | undefined, input: Record<string, unknown>): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await actionPermission("bills.manage");
    const data = parse(billSchema, input);
    let rate: number | null = null;
    if (data.currency === "USD") {
      rate = data.rate ?? (await usdInrRate(data.date))?.rate ?? null;
      if (!rate) throw new ActionError("The exchange rate could not be fetched. Enter it by hand.", { rate: "Enter the rupees per dollar" });
    }
    const amount = round2(data.amount);
    if (id && !isObjectId(id)) throw new ActionError("Bill not found.");
    const [before] = id ? await db().select().from(Bill).where(eq(Bill._id, id)).limit(1) : [];
    if (id && !before) throw new ActionError("Bill not found.");
    // Keep the invoices already attached; resolve the newly uploaded ones.
    const kept = new Map((before?.attachments ?? []).map((f) => [f.file, f]));
    const fresh = await resolveFileRefs(user, data.attachments.filter((f) => !kept.has(f)));
    const attachments: FileRef[] = [...data.attachments.flatMap((f) => (kept.has(f) ? [kept.get(f)!] : [])), ...fresh];
    // Project split: each project once, existing projects only, fixed parts within the bill.
    const projectIds = data.allocations.map((a) => a.project);
    if (new Set(projectIds).size !== projectIds.length) throw new ActionError("A project is listed twice in the split.", { allocations: "Each project can be listed once" });
    if (projectIds.length) {
      const found = await db().select({ _id: Project._id }).from(Project).where(inList(Project._id, projectIds));
      if (found.length !== projectIds.length) throw new ActionError("A project in the split no longer exists.", { allocations: "Remove the missing project" });
    }
    const allocations: BillAllocation[] = data.allocations.map((a) => ({ project: a.project, fixed: a.fixed === undefined ? null : round2(a.fixed) }));
    const { over } = splitBill(amount, allocations);
    if (over > 0) throw new ActionError(`The fixed amounts are ${over.toFixed(2)} more than the bill.`, { allocations: "Fixed amounts add up to more than the bill" });

    const fields = {
      date: data.date,
      name: data.name,
      category: data.category,
      currency: data.currency,
      amount,
      rate,
      amountInr: rate ? round2(amount * rate) : amount,
      notes: data.notes ?? null,
      attachments,
      allocations,
      updatedBy: user._id,
    };

    if (id && before) {
      const [updated] = await db().update(Bill).set(fields).where(eq(Bill._id, id)).returning();
      await audit(user, {
        action: "update",
        entity: "bill",
        entityId: id,
        ref: updated.name,
        summary: `Updated bill "${updated.name}" (${fmtDate(updated.date)})`,
        changes: [
          ...diff(before as Record<string, unknown>, updated as Record<string, unknown>, ["date", "name", "category", "currency", "amount", "rate", "amountInr", "notes"]),
          ...(before.attachments.length !== updated.attachments.length ? [{ field: "invoices attached", from: before.attachments.length, to: updated.attachments.length }] : []),
          ...(JSON.stringify(before.allocations) !== JSON.stringify(updated.allocations) ? [{ field: "project split", from: `${before.allocations.length} projects`, to: `${updated.allocations.length} projects` }] : []),
        ],
      });
      return { id };
    }

    const [doc] = await db()
      .insert(Bill)
      .values({ ...fields, createdBy: user._id })
      .returning();
    await audit(user, { action: "create", entity: "bill", entityId: doc._id, ref: doc.name, summary: `Recorded bill "${doc.name}" of ${label(doc)} on ${fmtDate(doc.date)}` });
    return { id: doc._id };
  });
}

export async function deleteBill(id: string): Promise<ActionResult<null>> {
  return runAction(async () => {
    const user = await actionPermission("bills.manage");
    if (!isObjectId(id)) throw new ActionError("Bill not found.");
    const [doc] = await db().delete(Bill).where(eq(Bill._id, id)).returning();
    if (!doc) throw new ActionError("Bill not found.");
    await audit(user, { action: "delete", entity: "bill", entityId: id, ref: doc.name, summary: `Deleted bill "${doc.name}" of ${label(doc)} (${fmtDate(doc.date)})` });
    return null;
  });
}

/** Rupees per dollar for a bill date, to prefill the form (live rate, else the last one used). */
export async function suggestUsdRate(date: string): Promise<ActionResult<{ rate: number | null; source: "live" | "last" | null }>> {
  return runAction(async () => {
    await actionPermission("bills.manage");
    const found = /^\d{4}-\d{2}-\d{2}$/.test(date) ? await usdInrRate(date) : await usdInrRate();
    return { rate: found?.rate ?? null, source: found?.source ?? null };
  });
}

/**
 * Copies last month's bills into `month` on the same day of the month (clamped to the month's length), as ordinary bills
 * that can be edited or deleted. Bills whose name is already in `month` are skipped, so copying twice adds nothing.
 * USD bills take today's rate.
 */
export async function copyPreviousMonthBills(month: string): Promise<ActionResult<{ copied: number; skipped: number }>> {
  return runAction(
    async () => {
      const user = await actionPermission("bills.manage");
      if (!/^\d{4}-\d{2}$/.test(month)) throw new ActionError("Choose a month.");
      const range = monthRange(month);
      const prevMonth = addMonths(month, -1);
      const prev = monthRange(prevMonth);
      const [source, existing] = await Promise.all([
        db()
          // Invoices are not copied: each month has its own.
          .select({ date: Bill.date, name: Bill.name, category: Bill.category, currency: Bill.currency, amount: Bill.amount, rate: Bill.rate, amountInr: Bill.amountInr, notes: Bill.notes, allocations: Bill.allocations })
          .from(Bill)
          .where(and(gte(Bill.date, prev.from), lte(Bill.date, prev.to)))
          .limit(1000),
        db()
          .select({ name: Bill.name })
          .from(Bill)
          .where(and(gte(Bill.date, range.from), lte(Bill.date, range.to)))
          .limit(1000),
      ]);
      if (source.length === 0) throw new ActionError(`There are no bills in ${fmtDate(prev.from, "MMMM yyyy")} to copy.`);

      const key = (name: string) => name.trim().toLowerCase();
      const have = new Set(existing.map((e) => key(e.name)));
      const todo = source.filter((b) => !have.has(key(b.name)));
      const rate = todo.some((b) => b.currency === "USD") ? ((await usdInrRate())?.rate ?? null) : null;
      const lastDay = Number(range.to.slice(8));
      const rows = todo.map((b) => {
        const day = String(Math.min(Number(b.date.slice(8)), lastDay)).padStart(2, "0");
        const usdRate = b.currency === "USD" ? (rate ?? b.rate) : null;
        return {
          date: `${month}-${day}`,
          name: b.name,
          category: b.category,
          currency: b.currency,
          amount: b.amount,
          rate: usdRate,
          amountInr: usdRate ? round2(b.amount * usdRate) : b.amountInr,
          notes: b.notes,
          // The same project split carries over; equal shares follow the copied amount.
          allocations: b.allocations,
          createdBy: user._id,
          updatedBy: user._id,
        };
      });
      await insertChunked(db(), Bill, rows);
      if (rows.length) {
        await audit(user, {
          action: "create",
          entity: "bill",
          ref: month,
          summary: `Copied ${rows.length} bill${rows.length === 1 ? "" : "s"} from ${fmtDate(prev.from, "MMMM yyyy")} into ${fmtDate(range.from, "MMMM yyyy")}`,
        });
      }
      return { copied: rows.length, skipped: source.length - rows.length };
    },
    (d) =>
      d.copied === 0
        ? "Every bill from last month is already in this month"
        : `Copied ${d.copied} bill${d.copied === 1 ? "" : "s"}${d.skipped ? ` (${d.skipped} already here)` : ""}. Edit any amount that changed.`,
  );
}
