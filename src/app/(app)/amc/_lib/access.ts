import "server-only";
import { forbidden, notFound } from "next/navigation";
import { eq, type SQL } from "drizzle-orm";
import { ActionError } from "@/lib/action-result";
import type { CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { Amc, Client, type IAmc, type Id } from "@/lib/models";
import { isObjectId } from "@/lib/validation";
import { canSeeClient, recordScope } from "@/app/(app)/crm/_lib/access";

type Lookup = { status: "ok"; doc: IAmc } | { status: "missing" } | { status: "forbidden" };

/** An AMC of a restricted client is visible to people who may see the client, and to its owner or creator. */
export async function lookupAmc(user: CurrentUser, id: string): Promise<Lookup> {
  if (!isObjectId(id)) return { status: "missing" };
  const [doc] = await db().select().from(Amc).where(eq(Amc._id, id)).limit(1);
  if (!doc) return { status: "missing" };
  if (doc.createdBy !== user.id && doc.owner !== user.id) {
    const [client] = await db().select({ confidential: Client.confidential, owner: Client.owner }).from(Client).where(eq(Client._id, doc.client)).limit(1);
    if (client && !canSeeClient(user, client)) return { status: "forbidden" };
  }
  return { status: "ok", doc };
}

export async function pageAmc(user: CurrentUser, id: string): Promise<IAmc> {
  const r = await lookupAmc(user, id);
  if (r.status === "missing") notFound();
  if (r.status === "forbidden") forbidden();
  return r.doc;
}

export async function actionAmc(user: CurrentUser, id: string): Promise<IAmc> {
  const r = await lookupAmc(user, id);
  if (r.status === "missing") throw new ActionError("This AMC no longer exists.");
  if (r.status === "forbidden") throw new ActionError("You don't have access to this AMC.");
  return r.doc;
}

/** List condition: AMCs of hidden clients only for their owner / creator. */
export function amcScope(hidden: Id[], user: CurrentUser): SQL | undefined {
  return recordScope(hidden, user, Amc.client, [Amc.owner, Amc.createdBy]);
}
