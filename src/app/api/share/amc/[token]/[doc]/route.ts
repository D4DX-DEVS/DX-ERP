import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { Amc } from "@/lib/models";
import { verifyShareToken } from "@/lib/share-link";
import { amcPdfResponse } from "@/app/(app)/amc/_lib/pdf";

/** GET /api/share/amc/<token>/<document id> — a sent AMC document as PDF for the holder of the client link. */
export async function GET(_request: Request, ctx: { params: Promise<{ token: string; doc: string }> }) {
  const { token, doc } = await ctx.params;
  const id = verifyShareToken("amc", token);
  if (!id) return new Response("This link is invalid or has expired. Please ask for a new one.", { status: 404 });
  const [amc] = await db().select().from(Amc).where(eq(Amc._id, id)).limit(1);
  if (!amc || !amc.sentAt || amc.status === "draft" || amc.status === "terminated") return new Response("This document is no longer available.", { status: 404 });
  // Only documents as sent: no previews of unsent drafts.
  return (await amcPdfResponse(amc, doc, false)) ?? new Response("Not found", { status: 404 });
}
