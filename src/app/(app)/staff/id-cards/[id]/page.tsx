import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Download, ExternalLink, IdCard as IdCardIcon } from "lucide-react";
import { eq } from "drizzle-orm";
import { requirePagePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { cardView, publicPhoto } from "@/lib/id-card/card";
import { Designation, IdCard, User } from "@/lib/models";
import { EXITED_STATUSES } from "@/lib/people";
import { getSettings } from "@/lib/settings";
import { fmtDate } from "@/lib/time";
import { isObjectId } from "@/lib/validation";
import { ActionButton } from "@/components/ui/actions";
import { buttonClass, ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { Alert, EmptyState, PageBody, PageHeader } from "@/components/ui/page";
import { revokeIdCard } from "../actions";
import { IdCardForm } from "../_components/card-form";
import { IdCardPair } from "../_components/id-card-face";

export const metadata: Metadata = { title: "ID card" };

export default async function IdCardPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePagePermission("staff.edit");
  const { id } = await params;
  if (!isObjectId(id)) notFound();

  const [[person], [card], settings] = await Promise.all([
    db()
      .select({
        _id: User._id,
        name: User.name,
        employeeId: User.employeeId,
        email: User.email,
        phone: User.phone,
        whatsapp: User.whatsapp,
        photo: User.photo,
        personType: User.personType,
        status: User.status,
        exit: User.exit,
        bloodGroup: User.bloodGroup,
        address: User.address,
        designation: Designation.name,
      })
      .from(User)
      .leftJoin(Designation, eq(Designation._id, User.designation))
      .where(eq(User._id, id))
      .limit(1),
    db().select().from(IdCard).where(eq(IdCard.user, id)).limit(1),
    getSettings(),
  ]);
  if (!person || person.personType === "admin") notFound();

  const exited = person.exit?.stage === "completed" || EXITED_STATUSES.includes(person.status);
  const active = card?.status === "active";
  const profilePhoto = publicPhoto(person.photo);
  const view = card ? cardView({ ...card, photo: card.photo ?? profilePhoto }, settings) : null;
  const pdf = card ? `/api/id-card/${card.token}` : "";
  // A new card starts from the profile; afterwards the form shows what is printed.
  const defaults = card
    ? {
        name: card.name,
        designation: card.designation ?? "",
        email: card.email ?? "",
        phone: card.phone ?? "",
        location: card.location ?? "",
        bloodGroup: card.bloodGroup ?? "",
      }
    : {
        name: person.name,
        designation: person.designation ?? "",
        email: person.email,
        phone: person.whatsapp || person.phone || "",
        location: [person.address?.city, person.address?.state].filter(Boolean).join(", "),
        bloodGroup: person.bloodGroup ?? "",
      };
  // What the photo is framed on in the form: the saved card, or the card the profile would print.
  const formView = view ?? cardView({ ...defaults, token: "0".repeat(16), photo: profilePhoto }, settings);

  return (
    <PageBody>
      <PageHeader
        back={{ href: "/staff/id-cards", label: "ID cards" }}
        title={person.name}
        description={[person.employeeId, person.designation].filter(Boolean).join(" · ")}
        actions={
          <ButtonLink href={`/staff/${id}`} variant="secondary">
            Profile
          </ButtonLink>
        }
      />

      {exited && (
        <Alert tone="warning" title={`${person.name} has left.`}>
          {card ? "The card's QR code no longer opens it." : "ID cards are issued to current staff only."}
        </Alert>
      )}
      {!exited && card?.status === "revoked" && (
        <Alert tone="info" title={`Revoked${card.revokedAt ? ` on ${fmtDate(card.revokedAt)}` : ""}.`}>
          The old card&apos;s QR code no longer works. Issuing the card again gives it a new QR code — print the new one.
        </Alert>
      )}

      <div className="grid items-start gap-4 xl:grid-cols-2">
        {!exited && (
          <Card>
            <CardHeader title="Card details" subtitle={card ? "What is printed on the card. Saving updates the card; its QR code stays the same." : "Taken from the profile — adjust before issuing."} />
            <CardBody>
              <IdCardForm
                userId={id}
                defaults={defaults}
                cardPhoto={card?.photo?.url}
                profilePhoto={profilePhoto?.url}
                photoFit={card?.photoFit ?? undefined}
                view={formView}
                submitLabel={active ? "Save changes" : card ? "Issue again" : "Issue ID card"}
              />
            </CardBody>
          </Card>
        )}

        <Card>
          <CardHeader
            title="Preview"
            subtitle={card ? `${active ? "Issued" : "Last issued"} ${fmtDate(card.issuedAt)} · 55 × 85 mm, print-ready PDF` : undefined}
            action={
              card ? (
                <Chip tone={active && !exited ? "green" : "red"} size="sm">
                  {active ? (exited ? "Invalid" : "Active") : "Revoked"}
                </Chip>
              ) : undefined
            }
          />
          <CardBody className="flex flex-col gap-4">
            {view ? (
              <>
                <div className="mx-auto w-full max-w-[520px]">
                  <IdCardPair view={view} />
                </div>
                {active && !exited && (
                  <div className="flex flex-wrap items-center gap-2">
                    <a href={`${pdf}?download=1`} className={buttonClass("primary", "md")}>
                      <Download className="size-4" aria-hidden /> Download PDF
                    </a>
                    <a href={pdf} target="_blank" rel="noopener" className={buttonClass("secondary", "md")}>
                      <ExternalLink className="size-4" aria-hidden /> Open
                    </a>
                    <ActionButton
                      action={revokeIdCard.bind(null, id)}
                      variant="danger-outline"
                      confirmTitle="Revoke this ID card?"
                      confirm="The QR code on the printed card stops working at once. You can issue the card again later; it then gets a new QR code."
                      confirmLabel="Revoke"
                    >
                      Revoke
                    </ActionButton>
                  </div>
                )}
              </>
            ) : (
              <EmptyState icon={<IdCardIcon className="size-5" />} title="No ID card yet" description="Fill in the details and issue the card to see it here." />
            )}
          </CardBody>
        </Card>
      </div>
    </PageBody>
  );
}
