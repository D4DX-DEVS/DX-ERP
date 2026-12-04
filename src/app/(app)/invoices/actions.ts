"use server";

import { z } from "zod";
import { runAction, actionPermission, ActionError, parse, type ActionResult } from "@/lib/actions";
import { zs, isObjectId } from "@/lib/validation";
import type { CurrentUser } from "@/lib/auth/session";
import { audit, diff } from "@/lib/audit";
import { notify, notifyPermission, usersWithPermission } from "@/lib/notify";
import { ID_PREFIX, nextNumber } from "@/lib/counters";
import { round2, inr } from "@/lib/format";
import { addDays, diffDays, todayKey } from "@/lib/time";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { Client, Contract, Invoice, Payment, Project, newId, type Id, type IInvoice } from "@/lib/models";
import type { Address } from "@/lib/models/_base";
import { jsonPush } from "@/lib/sql";
import { deliverMail } from "@/lib/mailer";
import { balanceOf, computeTotals, CUSTOM_TERM, gstComboError, INVOICE_PAYMENT_METHODS, settledStatus, taxPartsOf } from "./totals";
import { canSeeClient } from "@/app/(app)/crm/_lib/access";
import { invoicePdf } from "./invoice-pdf";
import { withNextNumber } from "./numbering";
import { RICH_TEXT_MAX, sanitizeRichText } from "@/lib/rich-text";

const itemSchema = z.object({
  description: zs.text("Item", 500),
  details: zs.optText(1000),
  quantity: zs.num("Quantity", { min: 0.01 }),
  rate: zs.num("Rate", { min: 0 }),
  taxes: z
    .array(z.object({ name: zs.text("Tax", 40), rate: zs.num("Tax rate", { min: 0.01, max: 100 }) }))
    .max(5, "Too many taxes on one line")
    .refine((t) => new Set(t.map((x) => `${x.name} ${x.rate}`)).size === t.length, "A tax is ticked twice")
    .superRefine((t, ctx) => {
      const error = gstComboError(t);
      if (error) ctx.addIssue({ code: "custom", message: error });
    }),
});

const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
/** GST rule 46: up to 16 characters, letters, digits, hyphen and slash. Stored upper-case. */
const INVOICE_NO = /^[A-Z0-9/-]{1,16}$/;

const draftSchema = z.object({
  id: zs.optId(),
  // Blank on a draft: it takes the next automatic number (INV0001 …) when issued.
  invoiceNo: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim().toUpperCase() : undefined), z.string().regex(INVOICE_NO, "Up to 16 letters, digits, - or /").optional()),
  client: zs.id("Client"),
  project: zs.optId(),
  contract: zs.optId(),
  milestone: zs.optId(),
  issueDate: zs.date("Issue date"),
  paymentTerm: zs.text("Payment term", 20),
  dueDate: zs.optDate(),
  discount: zs.optNum({ min: 0 }),
  placeOfSupply: zs.optText(100),
  clientGstin: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim().toUpperCase() : undefined), z.string().regex(GSTIN, "Enter a valid 15-character GSTIN").optional()),
  // Rich text from the editor, cleaned to the allowed HTML before it is stored.
  notes: z.preprocess((v) => (typeof v === "string" ? sanitizeRichText(v) : v), z.string().max(RICH_TEXT_MAX, "Notes are too long").optional()),
  terms: zs.optText(4000),
  items: z.array(itemSchema).min(1, "Add at least one line item").max(100, "Too many line items"),
});

const method = z.enum(INVOICE_PAYMENT_METHODS, { error: "Choose a payment method" });

const paymentSchema = z.object({
  date: zs.date("Date"),
  amount: zs.num("Amount", { min: 0.01 }),
  method,
  reference: zs.optText(120),
  note: zs.optText(500),
});

const refundSchema = z.object({
  date: zs.date("Date"),
  amount: zs.num("Amount", { min: 0.01 }),
  method,
  reference: zs.optText(120),
  note: zs.text("Reason", 500),
});

const emailSchema = z.object({
  to: zs.email("Recipient email"),
  cc: zs.optEmail(),
  subject: zs.text("Subject", 200),
  message: zs.text("Message", 5000),
});

const adjustmentSchema = z.object({
  date: zs.date("Date"),
  amount: zs.num("Amount", { min: 0.01 }),
  note: zs.text("Note", 500),
});

function formatAddress(a?: Address): string | undefined {
  if (!a) return undefined;
  const cityLine = [a.city, [a.state, a.postalCode].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const text = [a.line1, a.line2, cityLine, a.country].filter(Boolean).join(", ");
  return text || undefined;
}

async function loadInvoice(id: string): Promise<IInvoice> {
  if (!isObjectId(id)) throw new ActionError("Invoice not found.");
  const [inv] = await db().select().from(Invoice).where(eq(Invoice._id, id)).limit(1);
  if (!inv) throw new ActionError("Invoice not found.");
  return inv;
}

/** Marks a project milestone as invoiced by `invoice`, or (`invoiced` false) releases it — only while it still points at `invoice`. */
async function setMilestoneInvoiced(project: Id, milestone: Id, invoice: Id, invoiced: boolean): Promise<void> {
  const [row] = await db().select({ milestones: Project.milestones }).from(Project).where(eq(Project._id, project)).limit(1);
  if (!row) return;
  let changed = false;
  const milestones = row.milestones.map((m) => {
    if (m._id !== milestone) return m;
    if (invoiced) {
      changed = true;
      return { ...m, invoiced: true, invoice };
    }
    if (m.invoice !== invoice) return m;
    changed = true;
    const released = { ...m, invoiced: false };
    delete released.invoice;
    return released;
  });
  if (changed) await db().update(Project).set({ milestones }).where(eq(Project._id, project));
}

const label = (inv: Pick<IInvoice, "invoiceNo" | "draftNo">) => inv.invoiceNo ?? inv.draftNo;

/**
 * Create a draft invoice, or update an existing one — drafts and issued, paid or cancelled invoices alike. Totals are
 * always recomputed here; an issued invoice keeps its payments, so its total cannot drop below what is already settled.
 */
export async function saveInvoice(input: Record<string, unknown>): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await actionPermission("invoices.manage");
    const data = parse(draftSchema, input);

    const [client] = await db()
      .select({ name: Client.name, confidential: Client.confidential, owner: Client.owner, contactPerson: Client.contactPerson, address: Client.address, gstin: Client.gstin, email: Client.email, phone: Client.phone })
      .from(Client)
      .where(eq(Client._id, data.client))
      .limit(1);
    if (!client || !canSeeClient(user, client)) throw new ActionError("Client not found.", { client: "Choose a client" });

    let projectDoc: { milestones: { _id: Id; invoiced?: boolean; invoice?: Id }[] } | null = null;
    if (data.project) {
      const [p] = await db().select({ client: Project.client, milestones: Project.milestones }).from(Project).where(eq(Project._id, data.project)).limit(1);
      if (!p || p.client !== data.client) throw new ActionError("That project does not belong to the selected client.", { project: "Choose one of this client's projects" });
      projectDoc = p;
    }
    if (data.contract) {
      const [c] = await db().select({ client: Contract.client }).from(Contract).where(eq(Contract._id, data.contract)).limit(1);
      if (!c || c.client !== data.client) throw new ActionError("That contract does not belong to the selected client.", { contract: "Choose one of this client's contracts" });
    }
    if (data.milestone) {
      const m = projectDoc?.milestones.find((x) => x._id === data.milestone);
      if (!m) throw new ActionError("Milestone not found on the selected project.", { milestone: "Choose a milestone of the project" });
      if (m.invoiced && m.invoice !== data.id) throw new ActionError("This milestone has already been invoiced.", { milestone: "Already invoiced" });
    }

    let paymentTermDays: number;
    let dueDate: string;
    if (data.paymentTerm === CUSTOM_TERM) {
      if (!data.dueDate) throw new ActionError("Enter a due date.", { dueDate: "Due date is required" });
      dueDate = data.dueDate;
      paymentTermDays = diffDays(data.issueDate, dueDate);
    } else {
      paymentTermDays = Number(data.paymentTerm);
      if (!Number.isInteger(paymentTermDays) || paymentTermDays < 0 || paymentTermDays > 365) throw new ActionError("Invalid payment term.", { paymentTerm: "Choose a payment term" });
      dueDate = addDays(data.issueDate, paymentTermDays);
    }
    if (dueDate < data.issueDate) throw new ActionError("The due date cannot be before the issue date.", { dueDate: "Must be on or after the issue date" });

    const totals = computeTotals(data.items, data.discount ?? 0);
    if ((data.discount ?? 0) > totals.subtotal) throw new ActionError("The discount cannot exceed the subtotal.", { discount: "Cannot exceed the subtotal" });

    if (data.invoiceNo) {
      const [taken] = await db().select({ id: Invoice._id }).from(Invoice).where(eq(Invoice.invoiceNo, data.invoiceNo)).limit(1);
      if (taken && taken.id !== data.id) throw new ActionError(`Invoice number ${data.invoiceNo} is already used.`, { invoiceNo: "Already used by another invoice" });
    }

    const fields = {
      invoiceNo: data.invoiceNo ?? null,
      client: data.client,
      project: data.project ?? null,
      contract: data.contract ?? null,
      milestone: data.milestone ?? null,
      issueDate: data.issueDate,
      dueDate,
      paymentTermDays,
      items: totals.items.map((i) => ({ description: i.description, ...(i.details ? { details: i.details } : {}), quantity: i.quantity, rate: i.rate, taxRate: i.taxRate, taxes: i.taxes, amount: i.amount })),
      subtotal: totals.subtotal,
      discount: totals.discount,
      taxTotal: totals.taxTotal,
      total: totals.total,
      balance: totals.total,
      placeOfSupply: data.placeOfSupply ?? "",
      clientGstin: data.clientGstin ?? "",
      notes: data.notes ?? "",
      terms: data.terms ?? "",
    };

    if (data.id) {
      const before = await loadInvoice(data.id);
      if (before.status !== "draft") {
        if (!data.invoiceNo) throw new ActionError("An issued invoice needs an invoice number.", { invoiceNo: "Invoice number is required" });
        return { id: await updateIssuedInvoice(user, before, fields, client) };
      }
      const [updated] = await db()
        .update(Invoice)
        .set({ ...fields, history: jsonPush(Invoice.history, { _id: newId(), action: "edited", by: user._id, byName: user.name, at: new Date() }) })
        .where(and(eq(Invoice._id, data.id), eq(Invoice.status, "draft")))
        .returning();
      if (!updated) throw new ActionError("This invoice is no longer a draft.");
      await audit(user, {
        action: "update",
        entity: "invoice",
        entityId: updated._id,
        ref: label(updated),
        summary: `Updated draft ${label(updated)}`,
        // Amounts are intentionally left out of the audit trail (`audit.view` does not imply `invoices.view`).
        changes: diff(before as Record<string, unknown>, updated as Record<string, unknown>, ["invoiceNo", "client", "clientGstin", "issueDate", "dueDate", "subtotal", "discount", "taxTotal", "total"], ["subtotal", "discount", "taxTotal", "total"]),
      });
      return { id: updated._id };
    }

    const draftNo = await nextNumber("invoice-draft", ID_PREFIX.invoiceDraft, 5);
    const [doc] = await db()
      .insert(Invoice)
      .values({
        ...fields,
        draftNo,
        status: "draft",
        createdBy: user._id,
        history: [{ _id: newId(), action: "created", by: user._id, byName: user.name, at: new Date() }],
      })
      .returning();
    await audit(user, { action: "create", entity: "invoice", entityId: doc._id, ref: draftNo, summary: `Created draft invoice ${draftNo} for ${client.name}` });
    return { id: doc._id };
  }, "Invoice saved");
}

type InvoiceFields = Pick<IInvoice, "client" | "project" | "milestone" | "dueDate" | "total">;
type BillingClient = { name: string; contactPerson: string | null; address: Address | null; gstin: string | null; email: string | null; phone: string | null };

/**
 * Saves edits to an issued (or paid, or cancelled) invoice. Payments stay as recorded: the balance and status are
 * recomputed from them, the billing snapshot is refreshed from the client, and recorded payments follow a change of
 * client or project. A cancelled invoice stays cancelled with nothing due.
 */
async function updateIssuedInvoice(
  user: CurrentUser,
  before: IInvoice,
  fields: Partial<typeof Invoice.$inferInsert> & InvoiceFields,
  client: BillingClient,
): Promise<Id> {
  const cancelled = before.status === "cancelled";
  const money = { total: fields.total, amountPaid: before.amountPaid, amountRefunded: before.amountRefunded, adjustments: before.adjustments };
  const settled = round2(before.amountPaid - before.amountRefunded + before.adjustments);
  if (!cancelled && fields.total <= 0) throw new ActionError("An issued invoice needs a total above zero.");
  if (!cancelled && fields.total < settled - 0.004) {
    throw new ActionError(`The new total (${inr(fields.total, true)}) is less than the ${inr(settled, true)} already received or adjusted. Record a refund first.`);
  }
  let status = cancelled ? before.status : settledStatus(money);
  // Keep an overdue invoice overdue (the daily job only announces the change once).
  if (status !== "paid" && before.status === "overdue" && fields.dueDate < todayKey()) status = "overdue";

  const [updated] = await db()
    .update(Invoice)
    .set({
      ...fields,
      balance: cancelled ? 0 : balanceOf(money),
      status,
      billingSnapshot: {
        name: client.name,
        contactPerson: client.contactPerson ?? undefined,
        address: formatAddress(client.address ?? undefined),
        // The GSTIN typed on the invoice wins, even when cleared ("").
        gstin: (fields.clientGstin ?? client.gstin) || undefined,
        email: client.email ?? undefined,
        phone: client.phone ?? undefined,
      },
      history: jsonPush(Invoice.history, { _id: newId(), action: "edited", by: user._id, byName: user.name, at: new Date() }),
    })
    // Only while no payment, refund or status change slipped in since the invoice was loaded.
    .where(
      and(
        eq(Invoice._id, before._id),
        eq(Invoice.status, before.status),
        eq(Invoice.amountPaid, before.amountPaid),
        eq(Invoice.amountRefunded, before.amountRefunded),
        eq(Invoice.adjustments, before.adjustments),
      ),
    )
    .returning();
  if (!updated) throw new ActionError("This invoice was just updated by someone else. Refresh and try again.");

  if (updated.client !== before.client || updated.project !== before.project) {
    await db().update(Payment).set({ client: updated.client, project: updated.project }).where(eq(Payment.invoice, before._id));
  }
  // A live invoice holds its milestone; a cancelled one released it when it was cancelled.
  if (!cancelled && (updated.project !== before.project || updated.milestone !== before.milestone)) {
    if (before.project && before.milestone) await setMilestoneInvoiced(before.project, before.milestone, before._id, false);
    if (updated.project && updated.milestone) await setMilestoneInvoiced(updated.project, updated.milestone, updated._id, true);
  }
  await audit(user, {
    action: "update",
    entity: "invoice",
    entityId: updated._id,
    ref: label(updated),
    summary: `Edited ${before.status === "cancelled" ? "cancelled" : "issued"} invoice ${label(updated)}`,
    // Amounts are intentionally left out of the audit trail (`audit.view` does not imply `invoices.view`).
    changes: diff(before as Record<string, unknown>, updated as Record<string, unknown>, ["invoiceNo", "client", "issueDate", "dueDate", "status", "subtotal", "discount", "taxTotal", "total"], ["subtotal", "discount", "taxTotal", "total"]),
  });
  return updated._id;
}

/**
 * Deletes an invoice for good. Drafts can be discarded by anyone who manages invoices; an issued, paid or cancelled
 * invoice only by the super admin, together with every payment, refund and adjustment recorded against it.
 */
export async function deleteInvoice(id: string): Promise<ActionResult<null>> {
  return runAction(async () => {
    const user = await actionPermission("invoices.manage");
    const inv = await loadInvoice(id);
    if (inv.status !== "draft" && !user.isSuperAdmin) throw new ActionError("Only the super admin can delete an issued invoice. Cancel it instead.");
    // One batch (one D1 transaction): the invoice goes only while nothing changed since it was loaded, and its
    // payments only once the invoice is gone.
    const [deleted] = await db().batch([
      db()
        .delete(Invoice)
        .where(and(eq(Invoice._id, id), eq(Invoice.status, inv.status), eq(Invoice.amountPaid, inv.amountPaid), eq(Invoice.amountRefunded, inv.amountRefunded), eq(Invoice.adjustments, inv.adjustments)))
        .returning({ id: Invoice._id }),
      db()
        .delete(Payment)
        .where(and(eq(Payment.invoice, id), sql`not exists (select 1 from ${Invoice} where ${Invoice._id} = ${id})`))
        .returning({ id: Payment._id }),
    ]);
    if (deleted.length === 0) throw new ActionError("This invoice was just updated by someone else. Refresh and try again.");

    // A cancelled invoice already released its milestone; the check inside only releases one still pointing here.
    if (inv.project && inv.milestone) await setMilestoneInvoiced(inv.project, inv.milestone, inv._id, false);
    const what = inv.status === "draft" ? "draft invoice" : `${inv.status.replace("_", " ")} invoice`;
    await audit(user, { action: "delete", entity: "invoice", entityId: inv._id, ref: label(inv), summary: `Deleted ${what} ${label(inv)} and the payments recorded against it` });
    return null;
  }, "Invoice deleted");
}

/**
 * Issues a draft: keeps the invoice number typed on it or gives it the next one (INV0001 …), snapshots the billing
 * details and marks the milestone invoiced.
 */
export async function issueInvoice(id: string): Promise<ActionResult<{ invoiceNo: string }>> {
  return runAction(async () => {
    const user = await actionPermission("invoices.manage");
    const inv = await loadInvoice(id);
    if (inv.status !== "draft") throw new ActionError("This invoice has already been issued.");
    if (inv.items.length === 0 || inv.total <= 0) throw new ActionError("Add line items with a total above zero before issuing.");
    // Drafts saved before the GST rule was enforced: edit them before they become tax invoices.
    const badLine = inv.items.findIndex((i) => gstComboError(taxPartsOf(i)));
    if (badLine >= 0) throw new ActionError(`Line ${badLine + 1}: ${gstComboError(taxPartsOf(inv.items[badLine]))}. Edit the invoice to fix its tax before issuing.`);

    const billingColumns = { name: Client.name, contactPerson: Client.contactPerson, address: Client.address, gstin: Client.gstin, email: Client.email, phone: Client.phone };
    const [client] = await db().select(billingColumns).from(Client).where(eq(Client._id, inv.client)).limit(1);
    if (!client) throw new ActionError("The client of this invoice no longer exists.");

    if (inv.project && inv.milestone) {
      const [project] = await db().select({ milestones: Project.milestones }).from(Project).where(eq(Project._id, inv.project)).limit(1);
      const m = project?.milestones.find((x) => x._id === inv.milestone);
      if (m?.invoiced && m.invoice !== inv._id) throw new ActionError("The milestone on this invoice has already been invoiced.");
    }

    // Claim the draft first so a double click cannot consume two invoice numbers. Everything below is built from the
    // claimed document, so an edit that slipped in between loading and claiming cannot leave mismatched figures.
    const [claimed] = await db()
      .update(Invoice)
      .set({ status: "issued", issuedAt: new Date() })
      .where(and(eq(Invoice._id, id), eq(Invoice.status, "draft")))
      .returning();
    if (!claimed) throw new ActionError("This invoice has already been issued.");

    let invoiceNo: string;
    let billedTo = client;
    try {
      if (claimed.client !== inv.client) {
        const [latest] = await db().select(billingColumns).from(Client).where(eq(Client._id, claimed.client)).limit(1);
        if (!latest) throw new ActionError("The client of this invoice no longer exists.");
        billedTo = latest;
      }
      if (claimed.items.length === 0 || claimed.total <= 0) throw new ActionError("Add line items with a total above zero before issuing.");
      const stamp = async (no: string) => {
        await db()
          .update(Invoice)
          .set({
            invoiceNo: no,
            balance: balanceOf({ total: claimed.total, amountPaid: 0, amountRefunded: 0, adjustments: 0 }),
            billingSnapshot: {
              name: billedTo.name,
              contactPerson: billedTo.contactPerson ?? undefined,
              address: formatAddress(billedTo.address ?? undefined),
              gstin: (claimed.clientGstin ?? billedTo.gstin) || undefined,
              email: billedTo.email ?? undefined,
              phone: billedTo.phone ?? undefined,
            },
            history: jsonPush(Invoice.history, { _id: newId(), action: "issued", by: user._id, byName: user.name, at: new Date(), note: no }),
          })
          .where(eq(Invoice._id, id));
        return no;
      };
      // A number typed on the draft is kept (unique, checked when it was saved); otherwise the next automatic one.
      invoiceNo = claimed.invoiceNo ? await stamp(claimed.invoiceNo) : await withNextNumber("invoice", stamp);
    } catch (error) {
      // Only drafts lack a billing snapshot, so this undoes the claim only when issuing did not complete.
      await db()
        .update(Invoice)
        .set({ status: "draft", issuedAt: null })
        .where(and(eq(Invoice._id, id), eq(Invoice.status, "issued"), isNull(Invoice.billingSnapshot)));
      throw error;
    }

    if (claimed.project && claimed.milestone) {
      await setMilestoneInvoiced(claimed.project, claimed.milestone, claimed._id, true);
    }
    await audit(user, { action: "status", entity: "invoice", entityId: inv._id, ref: invoiceNo, summary: `Issued invoice ${invoiceNo} to ${billedTo.name}`, changes: [{ field: "status", from: "draft", to: "issued" }] });
    return { invoiceNo };
  }, "Invoice issued");
}

/** Cancels an issued invoice. Refund any payment first — an invoice with money still received cannot be cancelled. */
export async function cancelInvoice(id: string, reason: string): Promise<ActionResult<null>> {
  return runAction(async () => {
    const user = await actionPermission("invoices.manage");
    const text = parse(zs.text("Reason", 500), reason);
    const inv = await loadInvoice(id);
    if (inv.status === "draft") throw new ActionError("Delete the draft instead of cancelling it.");
    if (inv.status === "cancelled") throw new ActionError("This invoice is already cancelled.");
    if (round2(inv.amountPaid - inv.amountRefunded) > 0) throw new ActionError("Payments are still recorded against this invoice. Refund them before cancelling.");

    const [res] = await db()
      .update(Invoice)
      .set({
        status: "cancelled",
        cancelledAt: new Date(),
        cancelReason: text,
        balance: 0,
        history: jsonPush(Invoice.history, { _id: newId(), action: "cancelled", by: user._id, byName: user.name, at: new Date(), note: text }),
      })
      .where(and(eq(Invoice._id, id), eq(Invoice.status, inv.status), eq(Invoice.amountPaid, inv.amountPaid), eq(Invoice.amountRefunded, inv.amountRefunded)))
      .returning({ id: Invoice._id });
    if (!res) throw new ActionError("This invoice was just updated by someone else. Refresh and try again.");

    if (inv.project && inv.milestone) {
      await setMilestoneInvoiced(inv.project, inv.milestone, inv._id, false);
    }
    await audit(user, { action: "cancel", entity: "invoice", entityId: inv._id, ref: label(inv), summary: `Cancelled invoice ${label(inv)}: ${text}`, changes: [{ field: "status", from: inv.status, to: "cancelled" }] });
    return null;
  }, "Invoice cancelled");
}

type MoneyEvent = { type: "payment" | "refund" | "adjustment"; receiptNo?: string; date: string; amount: number; method: string; reference?: string; note?: string };

/**
 * Applies one money movement atomically: the invoice totals only change when nobody else changed them in the
 * meantime, and the Payment row is written in the same batch (both apply, or neither does).
 */
async function applyMoneyEvent(
  inv: IInvoice,
  event: MoneyEvent,
  user: { _id: IInvoice["_id"]; name: string },
): Promise<{ paymentNo: string; balance: number; status: string }> {
  const next = {
    total: inv.total,
    amountPaid: round2(inv.amountPaid + (event.type === "payment" ? event.amount : 0)),
    amountRefunded: round2(inv.amountRefunded + (event.type === "refund" ? event.amount : 0)),
    adjustments: round2(inv.adjustments + (event.type === "adjustment" ? event.amount : 0)),
  };
  const balance = balanceOf(next);
  const status = settledStatus(next);
  // Take the number before touching the invoice so a counter failure cannot leave totals without a Payment row.
  const paymentNo = await nextNumber("payment", ID_PREFIX.payment, 5);
  // The Payment row and the invoice update share one batch (one D1 transaction) and one guard: both apply only while
  // the invoice still has the figures read above, so neither can happen without the other.
  const unchanged = and(
    eq(Invoice._id, inv._id),
    eq(Invoice.status, inv.status),
    eq(Invoice.amountPaid, inv.amountPaid),
    eq(Invoice.amountRefunded, inv.amountRefunded),
    eq(Invoice.adjustments, inv.adjustments),
  );
  const now = Date.now();
  const [, updated] = await db().batch([
    // INSERT … SELECT so the row is only written while the guard holds (the selection must list every column in table order).
    db()
      .insert(Payment)
      .select(
        db()
          .select({
            _id: sql<string>`${newId()}`.as("_id"),
            paymentNo: sql<string>`${paymentNo}`.as("paymentNo"),
            receiptNo: sql<string | null>`${event.receiptNo ?? null}`.as("receiptNo"),
            invoice: Invoice._id,
            client: Invoice.client,
            project: Invoice.project,
            type: sql<MoneyEvent["type"]>`${event.type}`.as("type"),
            date: sql<string>`${event.date}`.as("date"),
            amount: sql<number>`${event.amount}`.as("amount"),
            method: sql<string>`${event.method}`.as("method"),
            reference: sql<string | null>`${event.reference ?? null}`.as("reference"),
            note: sql<string | null>`${event.note ?? null}`.as("note"),
            recordedBy: sql<string>`${user._id}`.as("recordedBy"),
            recordedByName: sql<string | null>`${user.name}`.as("recordedByName"),
            createdAt: sql<Date>`${now}`.as("createdAt"),
            updatedAt: sql<Date>`${now}`.as("updatedAt"),
          })
          .from(Invoice)
          .where(unchanged),
      ),
    db()
      .update(Invoice)
      .set({ amountPaid: next.amountPaid, amountRefunded: next.amountRefunded, adjustments: next.adjustments, balance, status })
      .where(unchanged)
      .returning({ id: Invoice._id }),
  ]);
  if (updated.length === 0) throw new ActionError("This invoice was just updated by someone else. Refresh and try again.");
  return { paymentNo, balance, status };
}

function assertDateNotFuture(date: string, field = "date") {
  if (date > todayKey()) throw new ActionError("The date cannot be in the future.", { [field]: "Cannot be in the future" });
}

export async function recordPayment(id: string, input: Record<string, unknown>): Promise<ActionResult<{ paymentNo: string; receiptNo: string }>> {
  return runAction(async () => {
    const user = await actionPermission("invoices.payments");
    const data = parse(paymentSchema, input);
    const inv = await loadInvoice(id);
    if (!["issued", "partially_paid", "overdue"].includes(inv.status)) throw new ActionError("Payments can only be recorded against issued invoices with a balance due.");
    assertDateNotFuture(data.date);
    const amount = round2(data.amount);
    if (amount > inv.balance + 0.004) throw new ActionError(`The amount exceeds the balance due (${inr(inv.balance, true)}).`, { amount: `Maximum ${inr(inv.balance, true)}` });

    // The receipt number (PAY0001 …) is taken with the payment; a clash with a payment saved at the same moment retries.
    const { receiptNo, res } = await withNextNumber("receipt", async (no) => ({
      receiptNo: no,
      res: await applyMoneyEvent(inv, { type: "payment", receiptNo: no, date: data.date, amount, method: data.method, reference: data.reference, note: data.note }, user),
    }));
    await audit(user, { action: "payment", entity: "payment", entityId: inv._id, ref: label(inv), summary: `Recorded payment ${res.paymentNo} (receipt ${receiptNo}, ${data.method}) on ${label(inv)}` });
    const recipients = await usersWithPermission("invoices.manage");
    await notify(
      recipients,
      { type: "invoice", title: `Payment received: ${inr(amount, true)}`, body: `${label(inv)} · Receipt ${receiptNo} · ${data.method}${data.reference ? ` · ${data.reference}` : ""}. Balance ${inr(res.balance, true)}.`, link: `/invoices/${inv._id}` },
      [user._id],
    );
    return { paymentNo: res.paymentNo, receiptNo };
  }, (d) => `Payment recorded · Receipt ${d.receiptNo}`);
}

export async function recordRefund(id: string, input: Record<string, unknown>): Promise<ActionResult<{ paymentNo: string }>> {
  return runAction(async () => {
    const user = await actionPermission("invoices.payments");
    const data = parse(refundSchema, input);
    const inv = await loadInvoice(id);
    if (inv.status === "draft" || inv.status === "cancelled") throw new ActionError("Refunds can only be recorded against issued invoices.");
    assertDateNotFuture(data.date);
    const amount = round2(data.amount);
    const net = round2(inv.amountPaid - inv.amountRefunded);
    if (net <= 0) throw new ActionError("There is no payment left to refund on this invoice.");
    if (amount > net + 0.004) throw new ActionError(`A refund cannot exceed the net amount paid (${inr(net, true)}).`, { amount: `Maximum ${inr(net, true)}` });

    const res = await applyMoneyEvent(inv, { type: "refund", date: data.date, amount, method: data.method, reference: data.reference, note: data.note }, user);
    await audit(user, { action: "payment", entity: "payment", entityId: inv._id, ref: label(inv), summary: `Refunded on ${label(inv)} (${res.paymentNo}): ${data.note}` });
    await notifyPermission("invoices.manage", { type: "invoice", title: `Refund recorded: ${inr(amount, true)}`, body: `${label(inv)} · ${data.note}`, link: `/invoices/${inv._id}` }, [user._id]);
    return { paymentNo: res.paymentNo };
  }, "Refund recorded");
}

/** Write-off / adjustment: reduces the balance without a payment. A note is mandatory. */
export async function recordAdjustment(id: string, input: Record<string, unknown>): Promise<ActionResult<{ paymentNo: string }>> {
  return runAction(async () => {
    const user = await actionPermission("invoices.payments");
    const data = parse(adjustmentSchema, input);
    const inv = await loadInvoice(id);
    if (!["issued", "partially_paid", "overdue"].includes(inv.status)) throw new ActionError("Adjustments can only be recorded against issued invoices with a balance due.");
    assertDateNotFuture(data.date);
    const amount = round2(data.amount);
    if (amount > inv.balance + 0.004) throw new ActionError(`The adjustment exceeds the balance due (${inr(inv.balance, true)}).`, { amount: `Maximum ${inr(inv.balance, true)}` });

    const res = await applyMoneyEvent(inv, { type: "adjustment", date: data.date, amount, method: "Adjustment", note: data.note }, user);
    await audit(user, { action: "payment", entity: "payment", entityId: inv._id, ref: label(inv), summary: `Adjusted ${label(inv)} (${res.paymentNo}): ${data.note}` });
    await notifyPermission("invoices.manage", { type: "invoice", title: `Invoice adjusted: ${inr(amount, true)}`, body: `${label(inv)} · ${data.note}`, link: `/invoices/${inv._id}` }, [user._id]);
    return { paymentNo: res.paymentNo };
  }, "Adjustment recorded");
}

/** Emails an issued invoice to the client (or any address) from the company mailbox, with the invoice PDF attached. */
export async function emailInvoice(id: string, input: Record<string, unknown>): Promise<ActionResult<null>> {
  return runAction(async () => {
    const user = await actionPermission("invoices.manage");
    const data = parse(emailSchema, input);
    const inv = await loadInvoice(id);
    if (inv.status === "draft") throw new ActionError("Issue the invoice before sending it.");
    const [client] = await db().select({ confidential: Client.confidential, owner: Client.owner }).from(Client).where(eq(Client._id, inv.client)).limit(1);
    if (client && !canSeeClient(user, client)) throw new ActionError("Invoice not found.");

    const { doc, filename } = await invoicePdf(inv, { showContract: true });
    try {
      await deliverMail({
        to: data.to,
        cc: data.cc,
        replyTo: user.email || undefined,
        subject: data.subject,
        text: data.message,
        attachments: [{ filename, content: Buffer.from(doc.output("arraybuffer")), contentType: "application/pdf" }],
      });
    } catch (error) {
      console.error("[invoice] email failed", error);
      throw new ActionError(error instanceof Error && error.message.includes("not configured") ? "Email is not set up on the server yet. Use WhatsApp or the PDF link instead." : "The mail server did not accept the message. Check the address and try again.");
    }
    await db()
      .update(Invoice)
      .set({ history: jsonPush(Invoice.history, { _id: newId(), action: "emailed", by: user._id, byName: user.name, at: new Date(), note: [data.to, data.cc].filter(Boolean).join(", ") }) })
      .where(eq(Invoice._id, id));
    await audit(user, { action: "export", entity: "invoice", entityId: inv._id, ref: label(inv), summary: `Emailed invoice ${label(inv)} to ${data.to}${data.cc ? ` (cc ${data.cc})` : ""}` });
    return null;
  }, "Invoice emailed");
}
