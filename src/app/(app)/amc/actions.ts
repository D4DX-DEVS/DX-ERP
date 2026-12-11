"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { actionPermission, ActionError, parse, runAction, type ActionResult } from "@/lib/actions";
import { audit } from "@/lib/audit";
import { can, type CurrentUser } from "@/lib/auth/session";
import { ID_PREFIX, nextNumber } from "@/lib/counters";
import { db } from "@/lib/db";
import { usdInrRate } from "@/lib/fx";
import { resolveFileRefs } from "@/lib/files";
import { Amc, AmcCatalogItem, AmcDocument, Client, Contract, DocTemplate, newId, Project, type IAmc } from "@/lib/models";
import type { AmcLine } from "@/lib/models/amc";
import { getSettings } from "@/lib/settings";
import { amcShareUrl } from "@/lib/share-link";
import { inList, jsonPush } from "@/lib/sql";
import { todayKey } from "@/lib/time";
import { zs } from "@/lib/validation";
import { historyEntry } from "@/lib/work-access";
import { canSeeClient } from "@/app/(app)/crm/_lib/access";
import { gstComboError } from "@/app/(app)/invoices/totals";
import { actionAmc } from "./_lib/access";
import { activateAmc } from "./_lib/activate";
import { contentOf } from "./_lib/content";
import { currentVersionSent, renderAmcDocuments } from "./_lib/documents";
import { createInstalmentInvoice } from "./_lib/invoice";
import { inFee, priceAmc } from "./_lib/pricing";
import { BILLING, lineSchema, supportSchema, systemSchema } from "./_lib/schemas";

const amcSchema = z.object({
  title: zs.text("Title", 200),
  client: zs.id("Client"),
  projects: zs.ids(),
  owner: zs.optId(),
  validUntil: zs.optDate(),
  systems: z.array(systemSchema).max(50, "At most 50 systems"),
  lines: z.array(lineSchema).max(100, "At most 100 items"),
  support: supportSchema,
  startDate: zs.date("Start date"),
  termMonths: zs.num("Term", { min: 1, max: 120 }).pipe(z.number().int("Whole months only")),
  billingFrequency: z.enum(BILLING),
  discountPercent: zs.num("Discount", { min: 0, max: 100 }),
  contingencyPercent: zs.num("Contingency", { min: 0, max: 100 }),
  taxes: z.array(z.object({ name: zs.text("Tax", 40), rate: zs.num("Tax rate", { min: 0, max: 100 }) })).max(3),
  fxRate: zs.optNum({ min: 0, max: 10_000 }),
  escalationPercent: zs.num("Escalation", { min: 0, max: 100 }),
  noticeDays: zs.num("Notice period", { min: 0, max: 365 }).pipe(z.number().int()),
  paymentTermDays: zs.num("Payment term", { min: 0, max: 365 }).pipe(z.number().int()),
  vendorPriceChange: z.enum(["absorb", "pass_on"]),
  documents: zs.ids(),
  revisionNote: zs.optText(500),
});
type AmcInput = z.infer<typeof amcSchema>;

/**
 * Validates links, fills in what the user may not set, prices the AMC and returns the columns to store.
 * Without `amc.costs`, posted costs / markups / contingency / dollar rate are ignored: existing lines keep their
 * stored cost (matched by line id), catalog lines take the catalog cost, custom lines cost nothing.
 */
async function prepare(user: CurrentUser, data: AmcInput, prev: IAmc | null) {
  const settings = await getSettings();
  const canCosts = can(user, "amc.costs");

  const [client] = await db().select({ confidential: Client.confidential, owner: Client.owner }).from(Client).where(eq(Client._id, data.client)).limit(1);
  if (!client || !canSeeClient(user, client)) throw new ActionError("Client not found.", { client: "Choose a client" });
  const projectIds = [...new Set(data.projects)];
  if (projectIds.length) {
    const rows = await db().select({ id: Project._id, client: Project.client }).from(Project).where(inList(Project._id, projectIds));
    if (rows.length !== projectIds.length || rows.some((r) => r.client !== data.client)) {
      throw new ActionError("Linked projects must belong to the selected client.", { projects: "Choose this client's projects" });
    }
  }

  const catalogIds = [...new Set(data.lines.flatMap((l) => (l.catalogItem ? [l.catalogItem] : [])))];
  const catalog = catalogIds.length ? await db().select().from(AmcCatalogItem).where(inList(AmcCatalogItem._id, catalogIds)) : [];
  const catalogById = new Map(catalog.map((c) => [c._id, c]));
  const prevLines = new Map((prev?.lines ?? []).map((l) => [l._id, l]));

  const lines: AmcLine[] = data.lines.map((l, i) => {
    if (l.frequency === "per_use" && inFee(l)) throw new ActionError(`“${l.name}” is per use: bill it at actuals.`, { [`lines.${i}.charging`]: "Billed at actuals" });
    const kept = l._id ? prevLines.get(l._id) : undefined;
    const item = l.catalogItem ? catalogById.get(l.catalogItem) : undefined;
    const cost = canCosts
      ? { unitCost: l.unitCost, costCurrency: l.costCurrency, markupPercent: l.markupPercent }
      : kept
        ? { unitCost: kept.unitCost, costCurrency: kept.costCurrency, markupPercent: kept.markupPercent }
        : item
          ? { unitCost: item.cost, costCurrency: item.costCurrency, markupPercent: item.markupPercent }
          : { unitCost: 0, costCurrency: "INR" as const, markupPercent: 0 };
    return {
      _id: kept?._id ?? newId(),
      ...(item ? { catalogItem: item._id } : {}),
      name: l.name,
      ...(l.details ? { details: l.details } : {}),
      category: l.category,
      frequency: l.frequency,
      unit: l.unit,
      quantity: l.quantity,
      ...(l.answer ? { answer: l.answer } : {}),
      ...cost,
      unitPrice: l.unitPrice,
      charging: l.charging,
      ...(l.sac ? { sac: l.sac } : {}),
      ...(l.vendor ? { vendor: l.vendor } : {}),
      ...(l.plan ? { plan: l.plan } : {}),
    };
  });

  const usesUsd = lines.some((l) => l.costCurrency === "USD");
  const fxRate = (canCosts ? data.fxRate : undefined) || prev?.fxRate || (usesUsd ? (await usdInrRate())?.rate : undefined) || 0;
  if (usesUsd && !fxRate) throw new ActionError("Enter the dollar rate for the USD costs.", { fxRate: "Rupees per $1" });

  const support = { ...data.support, costPerHour: canCosts ? data.support.costPerHour : (prev?.support.costPerHour ?? settings.amc.support.costPerHour) };
  const contingencyPercent = canCosts ? data.contingencyPercent : (prev?.contingencyPercent ?? settings.amc.contingencyPercent);

  const taxError = gstComboError(data.taxes);
  if (taxError) throw new ActionError(taxError, { taxes: taxError });

  const priced = priceAmc({
    lines,
    support,
    termMonths: data.termMonths,
    billingFrequency: data.billingFrequency,
    startDate: data.startDate,
    contingencyPercent,
    discountPercent: data.discountPercent,
    taxRates: data.taxes.map((t) => t.rate),
    fxRate,
  });
  if (priced.errors.length) throw new ActionError(priced.errors[0], { billingFrequency: priced.errors[0] });
  if (priced.net <= 0) throw new ActionError("Add at least one priced item or support hours.");

  const templateIds = [...new Set(data.documents)];
  const templates = templateIds.length
    ? await db().select({ id: DocTemplate._id, name: DocTemplate.name, status: DocTemplate.status, version: DocTemplate.version }).from(DocTemplate).where(inList(DocTemplate._id, templateIds))
    : [];
  const prevDocs = new Map((prev?.documents ?? []).map((d) => [d.template, d]));
  const documents = templateIds.flatMap((id) => {
    const t = templates.find((x) => x.id === id);
    if (!t || t.status !== "active" || t.version === 0) return [];
    const override = prevDocs.get(id)?.bodyOverride;
    return [{ template: id, title: t.name, ...(override ? { bodyOverride: override } : {}) }];
  });

  return {
    title: data.title,
    client: data.client,
    owner: data.owner ?? null,
    projects: projectIds,
    validUntil: data.validUntil ?? null,
    systems: data.systems.map((s) => ({ ...s, _id: s._id ?? newId() })),
    lines,
    support,
    startDate: data.startDate,
    endDate: priced.endDate,
    termMonths: data.termMonths,
    billingFrequency: data.billingFrequency,
    discountPercent: data.discountPercent,
    contingencyPercent,
    taxes: data.taxes,
    fxRate,
    escalationPercent: data.escalationPercent,
    noticeDays: data.noticeDays,
    paymentTermDays: data.paymentTermDays,
    vendorPriceChange: data.vendorPriceChange,
    documents,
    recurringFee: priced.recurringFee,
    oneTimeFee: priced.oneTimeFee,
    contingency: priced.contingency,
    discount: priced.discount,
    net: priced.net,
    taxTotal: priced.taxTotal,
    total: priced.total,
    costTotal: priced.costTotal,
    margin: priced.margin,
    marginPercent: priced.marginPercent,
    instalments: priced.instalments.map((i) => ({ ...i, _id: newId() })),
  };
}

export async function createAmc(input: Record<string, unknown>): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await actionPermission("amc.manage");
    const data = parse(amcSchema, input);
    const fields = await prepare(user, data, null);
    const amcNo = await nextNumber("amc", ID_PREFIX.amc, 4);
    const [doc] = await db()
      .insert(Amc)
      .values({ ...fields, amcNo, status: "draft", createdBy: user._id, history: [historyEntry(user, "created")] })
      .returning({ id: Amc._id });
    await audit(user, { action: "create", entity: "amc", entityId: doc.id, ref: amcNo, summary: `Created ${amcNo} · ${fields.title}` });
    return { id: doc.id };
  }, "AMC saved");
}

/**
 * Edits a draft, sent or negotiation AMC. When the client has seen the current version, it is kept as a revision,
 * the edit becomes the next version and a sent AMC moves to negotiation. Any edit clears a margin approval.
 */
export async function updateAmc(id: string, input: Record<string, unknown>): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await actionPermission("amc.manage");
    const before = await actionAmc(user, id);
    if (!["draft", "sent", "negotiation"].includes(before.status)) throw new ActionError("Only draft, sent or negotiation AMCs can be edited.");
    const data = parse(amcSchema, input);
    const fields = await prepare(user, data, before);
    // Only a version the client has seen is kept as a revision; further edits before re-sending stay on the new one.
    const revised = await currentVersionSent(before);
    const [row] = await db()
      .update(Amc)
      .set({
        ...fields,
        status: before.status === "sent" ? "negotiation" : before.status,
        marginApprovedBy: null,
        marginApprovedByName: null,
        marginApprovedAt: null,
        ...(revised
          ? {
              version: before.version + 1,
              revisions: jsonPush(Amc.revisions, { _id: newId(), version: before.version, snapshot: contentOf(before), note: data.revisionNote, by: user._id, byName: user.name, at: new Date() }),
            }
          : {}),
        history: jsonPush(Amc.history, historyEntry(user, revised ? "revised" : "edited", revised ? { note: data.revisionNote ?? `Version ${before.version + 1}` } : {})),
      })
      .where(and(eq(Amc._id, id), eq(Amc.updatedAt, before.updatedAt)))
      .returning({ id: Amc._id });
    if (!row) throw new ActionError("Someone else changed this AMC. Reload and try again.");
    await audit(user, { action: "update", entity: "amc", entityId: id, ref: before.amcNo, summary: `${revised ? "Revised" : "Updated"} ${before.amcNo}` });
    return { id };
  }, "AMC saved");
}

export async function deleteAmc(id: string): Promise<ActionResult<null>> {
  return runAction(async () => {
    const user = await actionPermission("amc.manage");
    const amc = await actionAmc(user, id);
    if (amc.status !== "draft" || amc.sentAt) throw new ActionError("Only drafts that were never sent can be deleted.");
    const done = await db()
      .delete(Amc)
      .where(and(eq(Amc._id, id), eq(Amc.status, "draft")))
      .returning({ id: Amc._id });
    if (!done.length) throw new ActionError("This AMC is no longer a draft.");
    await audit(user, { action: "delete", entity: "amc", entityId: id, ref: amc.amcNo, summary: `Deleted draft ${amc.amcNo}` });
    return null;
  }, "Draft deleted");
}

/** Lets an AMC below the minimum margin be sent. Any later edit clears the approval. */
export async function approveMargin(id: string, note: string): Promise<ActionResult<null>> {
  return runAction(async () => {
    const user = await actionPermission("amc.approve");
    const amc = await actionAmc(user, id);
    if (!["draft", "negotiation"].includes(amc.status)) throw new ActionError("Only draft or negotiation AMCs need a margin approval.");
    if (amc.marginApprovedAt) throw new ActionError("The margin is already approved.");
    const done = await db()
      .update(Amc)
      .set({
        marginApprovedBy: user._id,
        marginApprovedByName: user.name,
        marginApprovedAt: new Date(),
        history: jsonPush(Amc.history, historyEntry(user, "margin_approved", { note: note.trim() || undefined })),
      })
      .where(and(eq(Amc._id, id), eq(Amc.updatedAt, amc.updatedAt)))
      .returning({ id: Amc._id });
    if (!done.length) throw new ActionError("Someone else changed this AMC. Reload and try again.");
    await audit(user, { action: "approve", entity: "amc", entityId: id, ref: amc.amcNo, summary: `Approved the margin on ${amc.amcNo}` });
    return null;
  }, "Margin approved");
}

/** Moves a sent AMC to negotiation so it can be revised. */
export async function startNegotiation(id: string): Promise<ActionResult<null>> {
  return runAction(async () => {
    const user = await actionPermission("amc.manage");
    const amc = await actionAmc(user, id);
    const done = await db()
      .update(Amc)
      .set({ status: "negotiation", history: jsonPush(Amc.history, historyEntry(user, "negotiation")) })
      .where(and(eq(Amc._id, id), eq(Amc.status, "sent")))
      .returning({ id: Amc._id });
    if (!done.length) throw new ActionError("Only an AMC that is with the client can move to negotiation.");
    await audit(user, { action: "status", entity: "amc", entityId: id, ref: amc.amcNo, summary: `${amc.amcNo} moved to negotiation` });
    return null;
  }, "Moved to negotiation");
}

export async function rejectAmc(id: string, reason: string): Promise<ActionResult<null>> {
  return runAction(async () => {
    const user = await actionPermission("amc.manage");
    const note = parse(zs.text("Reason", 1000), reason);
    const amc = await actionAmc(user, id);
    const done = await db()
      .update(Amc)
      .set({ status: "rejected", decidedAt: new Date(), decisionNote: note, history: jsonPush(Amc.history, historyEntry(user, "rejected", { note })) })
      .where(and(eq(Amc._id, id), inList(Amc.status, ["sent", "negotiation"])))
      .returning({ id: Amc._id });
    if (!done.length) throw new ActionError("Only an AMC with the client or in negotiation can be rejected.");
    await audit(user, { action: "reject", entity: "amc", entityId: id, ref: amc.amcNo, summary: `${amc.amcNo} rejected by the client` });
    return null;
  }, "Marked rejected");
}

/** Ends an accepted or active AMC early. No further instalment invoices are raised; the contract is terminated too. */
export async function terminateAmc(id: string, reason: string): Promise<ActionResult<null>> {
  return runAction(async () => {
    const user = await actionPermission("amc.manage");
    const note = parse(zs.text("Reason", 1000), reason);
    const amc = await actionAmc(user, id);
    const done = await db()
      .update(Amc)
      .set({ status: "terminated", decisionNote: note, history: jsonPush(Amc.history, historyEntry(user, "terminated", { note })) })
      .where(and(eq(Amc._id, id), inList(Amc.status, ["accepted", "active"])))
      .returning({ id: Amc._id });
    if (!done.length) throw new ActionError("Only an accepted or active AMC can be terminated.");
    if (amc.contract) {
      await db()
        .update(Contract)
        .set({ status: "terminated", history: jsonPush(Contract.history, historyEntry(user, "terminated", { note: `${amc.amcNo} terminated: ${note}` })) })
        .where(and(eq(Contract._id, amc.contract), eq(Contract.status, "active")));
    }
    await audit(user, { action: "status", entity: "amc", entityId: id, ref: amc.amcNo, summary: `Terminated ${amc.amcNo}` });
    return null;
  }, "AMC terminated");
}

/**
 * Finalises the current version for the client: checks the margin approval and validity and freezes the AMC's own
 * document and any extra documents as they read now, so the printed PDF never changes. Also returns the online
 * review link (not offered in the app at present: AMCs are printed and signed on paper).
 */
export async function sendAmc(id: string): Promise<ActionResult<{ url: string }>> {
  return runAction(async () => {
    const user = await actionPermission("amc.manage");
    const amc = await actionAmc(user, id);
    if (amc.status !== "draft" && amc.status !== "negotiation") throw new ActionError("Only a draft or negotiation AMC can be finalised.");
    const settings = await getSettings();
    if (amc.marginPercent < settings.amc.minMarginPercent && !amc.marginApprovedAt) {
      throw new ActionError("The margin is below the minimum and needs approval before the AMC is finalised.");
    }
    if (amc.validUntil && amc.validUntil < todayKey()) throw new ActionError("The quotation validity date has passed. Edit the AMC and set a later date.");
    const rendered = await renderAmcDocuments(amc);

    const [claimed] = await db()
      .update(Amc)
      .set({ status: "sent", sentAt: new Date(), history: jsonPush(Amc.history, historyEntry(user, "sent", { note: `Version ${amc.version} · ${rendered.map((d) => d.title).join(", ")}` })) })
      .where(and(eq(Amc._id, id), eq(Amc.updatedAt, amc.updatedAt)))
      .returning({ id: Amc._id });
    if (!claimed) throw new ActionError("Someone else changed this AMC. Reload and try again.");
    try {
      // Finalising the same version again (after negotiation without edits) replaces its documents.
      await db().delete(AmcDocument).where(and(eq(AmcDocument.amc, id), eq(AmcDocument.amcVersion, amc.version)));
      await db()
        .insert(AmcDocument)
        .values(rendered.map((d) => ({ amc: id, amcVersion: amc.version, template: d.template, templateVersion: d.templateVersion, title: d.title, blocks: d.blocks })));
    } catch (error) {
      await db().update(Amc).set({ status: amc.status, sentAt: amc.sentAt, history: amc.history }).where(eq(Amc._id, id));
      throw error;
    }
    await audit(user, { action: "submit", entity: "amc", entityId: id, ref: amc.amcNo, summary: `Finalised ${amc.amcNo} v${amc.version} for the client` });
    return { url: amcShareUrl(id) };
  }, "Finalised. Download the PDF to print it.");
}

/** The client's review-and-accept link for a sent AMC (valid for 30 days from today). */
export async function amcShareLink(id: string): Promise<ActionResult<{ url: string }>> {
  return runAction(async () => {
    const user = await actionPermission("amc.manage");
    const amc = await actionAmc(user, id);
    if (!amc.sentAt || ["draft", "rejected", "terminated"].includes(amc.status)) throw new ActionError("Send the AMC first.");
    return { url: amcShareUrl(id) };
  });
}

const signedCopySchema = z.object({
  name: zs.text("Signed by", 120),
  designation: zs.optText(120),
  signedOn: zs.date("Signed on"),
  attachments: zs.ids(),
});

/** Records a signed copy of the version that was sent, received by email or on paper. */
export async function acceptSignedCopy(id: string, input: Record<string, unknown>): Promise<ActionResult<{ status: string }>> {
  return runAction(async () => {
    const user = await actionPermission("amc.manage");
    const data = parse(signedCopySchema, input);
    const amc = await actionAmc(user, id);
    if (amc.status !== "sent") throw new ActionError("Only an AMC that is with the client can be accepted. Finalise the revised version first.");
    if (data.signedOn > todayKey()) throw new ActionError("The signing date cannot be in the future.", { signedOn: "Not in the future" });
    const [file] = await resolveFileRefs(user, data.attachments);
    if (!file) throw new ActionError("Upload the signed copy.", { attachments: "Upload the signed copy" });
    const { status } = await activateAmc(
      amc,
      { method: "signed_copy", name: data.name, designation: data.designation, at: new Date(), on: data.signedOn, by: user._id, byName: user.name, version: amc.version },
      user,
      { ...file, _id: newId() },
    );
    return { status };
  }, (d) => (d.status === "active" ? "Accepted. The AMC is active and its contract was created." : "Accepted. The contract was created; the AMC starts on its start date."));
}

/** Drafts the invoice for one instalment now, instead of waiting for the scheduled job. */
export async function createInvoiceNow(id: string, seq: number): Promise<ActionResult<{ id: string; draftNo: string }>> {
  return runAction(async () => {
    const user = await actionPermission("invoices.manage");
    const amc = await actionAmc(user, id);
    const [[client], settings] = await Promise.all([
      db().select({ name: Client.name, address: Client.address, gstin: Client.gstin }).from(Client).where(eq(Client._id, amc.client)).limit(1),
      getSettings(),
    ]);
    if (!client) throw new ActionError("The client of this AMC no longer exists.");
    return createInstalmentInvoice(amc, Number(seq), client, settings, user);
  }, (d) => `Draft invoice ${d.draftNo} created`);
}
