import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { documentPdf } from "@/lib/documents/pdf";
import { AmcDocument, Client, type IAmc } from "@/lib/models";
import type { DocBlock } from "@/lib/models/amc";
import { loadSignImages } from "@/lib/pdf/boxes";
import { pdfResponse } from "@/lib/pdf/base";
import { getSettings } from "@/lib/settings";
import { fmtDate } from "@/lib/time";
import { isObjectId } from "@/lib/validation";
import { renderAmcDocuments } from "./documents";

/** A document sent with an AMC, frozen at the version the client saw. */
export async function storedDocument(amc: IAmc, docId: string) {
  if (!isObjectId(docId)) return undefined;
  const [d] = await db()
    .select()
    .from(AmcDocument)
    .where(and(eq(AmcDocument._id, docId), eq(AmcDocument.amc, amc._id)))
    .limit(1);
  return d;
}

/**
 * PDF of one AMC document. `doc` is a stored document id (as sent, with both signatures) or, for a preview before
 * sending, a chosen template id (rendered now and marked draft).
 */
export async function amcPdfResponse(amc: IAmc, doc: string, allowPreview: boolean): Promise<Response | null> {
  const stored = await storedDocument(amc, doc);
  let title: string;
  let blocks: DocBlock[];
  let version: number;
  let draft = false;
  if (stored) {
    ({ title, blocks } = stored);
    version = stored.amcVersion;
  } else {
    if (!allowPreview) return null;
    const [rendered] = await renderAmcDocuments(amc, doc);
    if (!rendered) return null;
    ({ title, blocks } = rendered);
    version = amc.version;
    draft = true;
  }
  const settings = await getSettings();
  const [client] = await db().select({ name: Client.name }).from(Client).where(eq(Client._id, amc.client)).limit(1);
  const accepted = amc.acceptance && amc.acceptance.version === version ? amc.acceptance : undefined;
  const b = documentPdf({
    title,
    company: settings.company,
    meta: [`${amc.amcNo} v${version}`, `Date ${fmtDate(stored?.createdAt ?? new Date())}`, client?.name ?? ""].filter(Boolean),
    blocks,
    draft,
    signature: draft
      ? undefined
      : {
          clientName: client?.name ?? "the client",
          accepted: accepted ? { method: accepted.method, name: accepted.name, designation: accepted.designation, on: fmtDate(accepted.on) } : undefined,
          images: await loadSignImages(settings.company),
        },
  });
  return pdfResponse(b.doc, `${amc.amcNo}-v${version}-${title}.pdf`);
}
