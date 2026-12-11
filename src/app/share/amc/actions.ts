"use server";

import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { z } from "zod";
import { ActionError, parse, runAction, type ActionResult } from "@/lib/actions";
import { requestMeta } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { Amc } from "@/lib/models";
import { verifyShareToken } from "@/lib/share-link";
import { todayKey } from "@/lib/time";
import { zs } from "@/lib/validation";
import { activateAmc } from "@/app/(app)/amc/_lib/activate";

const acceptSchema = z.object({
  name: zs.text("Your name", 120),
  designation: zs.text("Designation", 120),
  email: z.email("Enter a valid email").max(200),
  agree: z.literal("on", { error: "Tick the box to accept" }),
});

/** The client accepts the sent AMC from its share link. No sign-in: the signed token names the AMC. */
export async function acceptAmcOnline(token: string, input: Record<string, unknown>): Promise<ActionResult<null>> {
  return runAction(async () => {
    const id = typeof token === "string" ? verifyShareToken("amc", token) : null;
    if (!id) throw new ActionError("This link is invalid or has expired. Please ask for a new one.");
    const data = parse(acceptSchema, input);
    const [amc] = await db().select().from(Amc).where(eq(Amc._id, id)).limit(1);
    if (!amc || amc.status !== "sent") throw new ActionError("This AMC can no longer be accepted online. Please contact us.");
    if (amc.validUntil && amc.validUntil < todayKey()) throw new ActionError("This quotation has expired. Please contact us for an updated one.");
    const h = await headers();
    const ip = h.get("cf-connecting-ip") ?? (await requestMeta()).ip;
    await activateAmc(amc, { method: "online", name: data.name, designation: data.designation, email: data.email, at: new Date(), on: todayKey(), ip, version: amc.version }, null);
    return null;
  }, "Thank you. Your acceptance has been recorded.");
}
