import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { can, getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { documentPdf } from "@/lib/documents/pdf";
import { sampleContext } from "@/lib/documents/placeholders";
import { renderTemplate } from "@/lib/documents/render";
import { DocClause, DocTemplate } from "@/lib/models";
import { pdfResponse } from "@/lib/pdf/base";
import { getSettings } from "@/lib/settings";
import { isObjectId } from "@/lib/validation";

/** A template's saved draft filled with sample values. */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/login", request.url));
  if (!can(user, "documents.templates")) return new NextResponse("You don't have access to document templates.", { status: 403 });
  const { id } = await ctx.params;
  if (!isObjectId(id)) return new NextResponse("Not found", { status: 404 });
  const [[t], clauses, settings] = await Promise.all([
    db().select().from(DocTemplate).where(eq(DocTemplate._id, id)).limit(1),
    db().select({ key: DocClause.key, body: DocClause.body }).from(DocClause).where(eq(DocClause.active, true)),
    getSettings(),
  ]);
  if (!t) return new NextResponse("Not found", { status: 404 });
  const blocks = renderTemplate(t.draft ?? t.body, sampleContext(), new Map(clauses.map((c) => [c.key, c.body])));
  const b = documentPdf({ title: t.name, company: settings.company, meta: ["Sample values", "AMC-0001 v1"], blocks, draft: true });
  return pdfResponse(b.doc, `${t.name} (preview).pdf`);
}
