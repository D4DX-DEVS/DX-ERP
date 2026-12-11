import { NextResponse } from "next/server";
import { can, getCurrentUser } from "@/lib/auth/session";
import { lookupAmc } from "@/app/(app)/amc/_lib/access";
import { amcPdfResponse } from "@/app/(app)/amc/_lib/pdf";

/** Staff PDF of an AMC document: as sent (stored id) or a draft preview (template id). */
export async function GET(request: Request, ctx: { params: Promise<{ id: string; doc: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/login", request.url));
  if (!can(user, "amc.view")) return new NextResponse("You don't have access to AMCs.", { status: 403 });
  const { id, doc } = await ctx.params;
  const found = await lookupAmc(user, id);
  if (found.status === "missing") return new NextResponse("Not found", { status: 404 });
  if (found.status === "forbidden") return new NextResponse("You don't have access to this AMC.", { status: 403 });
  return (await amcPdfResponse(found.doc, doc, true)) ?? new NextResponse("Not found", { status: 404 });
}
