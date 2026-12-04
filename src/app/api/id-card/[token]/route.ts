import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { idCardPdf, ID_CARD_TOKEN, publicPhoto } from "@/lib/id-card/card";
import { IdCard, User } from "@/lib/models";
import { pdfResponse } from "@/lib/pdf/base";
import { EXITED_STATUSES } from "@/lib/people";
import { getSettings } from "@/lib/settings";

/**
 * GET /api/id-card/<token>[?download=1] — the staff ID card (front and back) as a PDF. This is what the QR code on the
 * printed card opens, so there is no sign-in: the token is random and only printed on that card. It stops working when
 * HR revokes the card or the person leaves.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/id-card/[token]">) {
  const { token } = await ctx.params;
  const text = (body: string, status: number) => new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  if (!ID_CARD_TOKEN.test(token)) return text("ID card not found.", 404);

  const [row] = await db()
    .select({ card: IdCard, employeeId: User.employeeId, personType: User.personType, status: User.status, exit: User.exit, photo: User.photo })
    .from(IdCard)
    .innerJoin(User, eq(User._id, IdCard.user))
    .where(eq(IdCard.token, token))
    .limit(1);
  if (!row || row.personType === "admin") return text("ID card not found.", 404);
  if (row.card.status !== "active" || row.exit?.stage === "completed" || EXITED_STATUSES.includes(row.status)) {
    return text("This ID card is no longer valid.", 410);
  }

  const settings = await getSettings();
  const doc = await idCardPdf({ ...row.card, photo: row.card.photo ?? publicPhoto(row.photo) }, settings);
  const download = new URL(request.url).searchParams.get("download") === "1";
  return pdfResponse(doc, `ID-Card-${row.employeeId}.pdf`, !download);
}
