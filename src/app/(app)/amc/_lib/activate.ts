import "server-only";
import { and, eq } from "drizzle-orm";
import { ActionError } from "@/lib/action-result";
import { audit } from "@/lib/audit";
import type { CurrentUser } from "@/lib/auth/session";
import { ID_PREFIX, nextNumber } from "@/lib/counters";
import { db } from "@/lib/db";
import { Amc, Contract, newId, type IAmc } from "@/lib/models";
import type { AmcAcceptance } from "@/lib/models/amc";
import type { FileRef, HistoryEntry } from "@/lib/models";
import { notify, usersWithPermission } from "@/lib/notify";
import { getSettings } from "@/lib/settings";
import { jsonPush } from "@/lib/sql";
import { todayKey } from "@/lib/time";

type Actor = Pick<CurrentUser, "_id" | "name" | "role"> | null;

const entry = (actor: Actor, action: string, note?: string): HistoryEntry => ({
  _id: newId(),
  action,
  by: actor?._id,
  byName: actor?.name ?? "Client (online)",
  at: new Date(),
  ...(note ? { note } : {}),
});

/**
 * Records the client's acceptance of the version that was sent: the AMC becomes accepted (or active when it has
 * already started), its billing schedule is fixed from then on, and an AMC contract is created. Shared by online
 * acceptance and a signed copy recorded by staff. If the contract cannot be created the acceptance is undone.
 */
export async function activateAmc(amc: IAmc, acceptance: AmcAcceptance, actor: Actor, signedCopy?: FileRef): Promise<{ status: "accepted" | "active"; contractId: string }> {
  const startsNow = amc.startDate <= todayKey();
  const status = startsNow ? "active" : "accepted";
  const how = acceptance.method === "online" ? "online" : "signed copy";
  const [claimed] = await db()
    .update(Amc)
    .set({
      status,
      acceptance,
      decidedAt: acceptance.at,
      ...(signedCopy ? { attachments: jsonPush(Amc.attachments, signedCopy) } : {}),
      history: jsonPush(Amc.history, entry(actor, "accepted", `${acceptance.name}${acceptance.designation ? `, ${acceptance.designation}` : ""} (${how})`)),
    })
    .where(and(eq(Amc._id, amc._id), eq(Amc.status, "sent"), eq(Amc.version, acceptance.version)))
    .returning({ id: Amc._id });
  if (!claimed) throw new ActionError("This AMC was changed or already decided. Reload and check its current version.");

  let contractId: string;
  try {
    const settings = await getSettings();
    const contractNo = await nextNumber("contract", ID_PREFIX.contract, 4);
    const [contract] = await db()
      .insert(Contract)
      .values({
        contractNo,
        title: amc.title,
        client: amc.client,
        project: amc.projects[0] ?? null,
        type: "AMC",
        startDate: amc.startDate,
        endDate: amc.endDate,
        value: amc.total,
        signedOn: acceptance.on,
        status: "active",
        confidential: false,
        renewalReminderDays: settings.amc.renewalReminderDays,
        autoRenew: false,
        notes: `Created from ${amc.amcNo} v${acceptance.version}, accepted ${how} by ${acceptance.name}.`,
        history: [entry(actor, "created", `From ${amc.amcNo}`)],
        createdBy: actor?._id ?? amc.owner ?? amc.createdBy,
      })
      .returning({ id: Contract._id });
    contractId = contract.id;
    await db().update(Amc).set({ contract: contractId }).where(eq(Amc._id, amc._id));
  } catch (error) {
    await db()
      .update(Amc)
      .set({ status: "sent", acceptance: null, decidedAt: null, attachments: amc.attachments, history: amc.history })
      .where(eq(Amc._id, amc._id));
    throw error;
  }

  await audit(actor ?? { name: `Client (${acceptance.name})` }, {
    action: "approve",
    entity: "amc",
    entityId: amc._id,
    ref: amc.amcNo,
    summary: `${amc.amcNo} v${acceptance.version} accepted ${how} by ${acceptance.name}`,
  });
  const finance = await usersWithPermission("invoices.manage");
  await notify(
    [amc.owner, amc.createdBy, ...finance],
    {
      type: "amc",
      title: `${amc.amcNo} accepted`,
      body: `${amc.title} was accepted ${how} by ${acceptance.name}. ${startsNow ? "It is active now" : `It starts on ${amc.startDate}`}; instalment invoices are drafted ahead of each period.`,
      link: `/amc/${amc._id}`,
    },
    actor ? [actor._id] : [],
  );
  return { status, contractId };
}
