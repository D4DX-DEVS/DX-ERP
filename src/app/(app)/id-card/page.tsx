import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Download, ExternalLink, IdCard as IdCardIcon } from "lucide-react";
import { and, eq } from "drizzle-orm";
import { isStaff, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { cardView, publicPhoto } from "@/lib/id-card/card";
import { IdCard, User } from "@/lib/models";
import { getSettings } from "@/lib/settings";
import { fmtDate } from "@/lib/time";
import { buttonClass } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { EmptyState, PageBody, PageHeader } from "@/components/ui/page";
import { IdCardFace } from "../staff/id-cards/_components/id-card-face";

export const metadata: Metadata = { title: "My ID card" };

/** The signed-in person's staff ID card: both sides, with the PDF to download or print. */
export default async function MyIdCardPage() {
  const user = await requireUser();
  if (user.isSuperAdmin || !isStaff(user)) notFound();

  const [[card], [me], settings] = await Promise.all([
    db()
      .select()
      .from(IdCard)
      .where(and(eq(IdCard.user, user.id), eq(IdCard.status, "active")))
      .limit(1),
    db().select({ photo: User.photo, employeeId: User.employeeId }).from(User).where(eq(User._id, user.id)).limit(1),
    getSettings(),
  ]);
  const pdf = card ? `/api/id-card/${card.token}` : "";
  const view = card ? cardView({ ...card, employeeId: me?.employeeId, photo: card.photo ?? publicPhoto(me?.photo) }, settings) : null;

  return (
    <PageBody>
      <PageHeader
        overline="Account"
        title="My ID card"
        description={card ? `Issued ${fmtDate(card.issuedAt)} · 55 × 85 mm` : undefined}
        actions={
          card ? (
            <>
              <a href={`${pdf}?download=1`} className={buttonClass("primary", "md")}>
                <Download className="size-4" aria-hidden /> Download PDF
              </a>
              <a href={pdf} target="_blank" rel="noopener" className={buttonClass("secondary", "md")}>
                <ExternalLink className="size-4" aria-hidden /> Open
              </a>
            </>
          ) : undefined
        }
      />
      <Card>
        <CardBody>
          {view ? (
            <div className="flex flex-col gap-5">
              <div className="mx-auto grid w-full max-w-[300px] gap-6 sm:max-w-[620px] sm:grid-cols-2">
                {(["front", "back"] as const).map((side) => (
                  <figure key={side} className="flex flex-col gap-2">
                    <IdCardFace view={view} side={side} />
                    <figcaption className="text-center text-xs font-medium text-muted">{side === "front" ? "Front" : "Back"}</figcaption>
                  </figure>
                ))}
              </div>
              <p className="mx-auto max-w-[620px] text-center text-[13px] text-ink-2">
                The QR code on the back opens the company website. If you lose your card or something on it is wrong, tell HR — they can
                correct it or issue a new one.
              </p>
            </div>
          ) : (
            <EmptyState
              icon={<IdCardIcon className="size-5" />}
              title="Your ID card hasn't been issued yet"
              description="HR issues staff ID cards. You'll get a notification when yours is ready."
            />
          )}
        </CardBody>
      </Card>
    </PageBody>
  );
}
