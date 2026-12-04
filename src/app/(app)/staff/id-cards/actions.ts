"use server";

import { z } from "zod";
import { eq } from "drizzle-orm";
import { actionPermission, ActionError, parse, runAction, type ActionResult } from "@/lib/actions";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { newCardToken } from "@/lib/id-card/card";
import { PHOTO_SHIFT, PHOTO_ZOOM } from "@/lib/id-card/layout";
import { IdCard, StoredFile, User, type IdCardPhoto, type IdCardPhotoFit } from "@/lib/models";
import { notify } from "@/lib/notify";
import { EXITED_STATUSES } from "@/lib/people";
import { saveSettingsSection } from "@/lib/settings";
import { isObjectId, objectIdPattern, zs } from "@/lib/validation";

const cardSchema = z.object({
  name: zs.text("Name on the card", 60),
  designation: zs.optText(60),
  email: zs.optEmail(),
  phone: zs.optText(30),
  location: zs.optText(60),
  bloodGroup: zs.optText(12),
  /** "keep" the card's photo, use the "profile" photo, or the id of a newly uploaded one. */
  photo: z.union([z.literal("keep"), z.literal("profile"), z.string().regex(objectIdPattern)]).default("keep"),
  /** Framing of the photo (zoom × the fitted size, then a move in card pixels). */
  photoZoom: zs.optNum({ min: PHOTO_ZOOM.min, max: PHOTO_ZOOM.max }),
  photoX: zs.optNum({ min: -PHOTO_SHIFT, max: PHOTO_SHIFT }),
  photoY: zs.optNum({ min: -PHOTO_SHIFT, max: PHOTO_SHIFT }),
});

/** The framing to store: null when the photo is simply fitted (no zoom, no move). */
function photoFit(zoom = 1, x = 0, y = 0): IdCardPhotoFit | null {
  const fit = { zoom: Math.round(zoom * 1000) / 1000, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
  return fit.zoom === 1 && fit.x === 0 && fit.y === 0 ? null : fit;
}

/**
 * Issues the person's ID card, or updates the one they have (its PDF link stays the same). A revoked card is issued
 * again with a new PDF link.
 */
export async function saveIdCard(userId: string, input: Record<string, unknown>): Promise<ActionResult<{ issued: boolean }>> {
  return runAction(
    async () => {
      const user = await actionPermission("staff.edit");
      if (!isObjectId(userId)) throw new ActionError("Person not found.");
      const data = parse(cardSchema, input);
      const [person] = await db()
        .select({ _id: User._id, name: User.name, employeeId: User.employeeId, personType: User.personType, status: User.status, exit: User.exit })
        .from(User)
        .where(eq(User._id, userId))
        .limit(1);
      if (!person || person.personType === "admin") throw new ActionError("Person not found.");
      if (person.exit?.stage === "completed" || EXITED_STATUSES.includes(person.status)) throw new ActionError(`${person.name} has left — an ID card can't be issued.`);
      const [existing] = await db().select({ _id: IdCard._id, status: IdCard.status, photo: IdCard.photo }).from(IdCard).where(eq(IdCard.user, userId)).limit(1);

      let photo: IdCardPhoto | null = existing?.photo ?? null;
      if (data.photo === "profile") photo = null;
      else if (data.photo !== "keep") {
        const [file] = await db()
          .select({ key: StoredFile.key, url: StoredFile.url, entityType: StoredFile.entityType, entityId: StoredFile.entityId, isPublic: StoredFile.isPublic, uploadedBy: StoredFile.uploadedBy, deletedAt: StoredFile.deletedAt })
          .from(StoredFile)
          .where(eq(StoredFile._id, data.photo))
          .limit(1);
        if (!file || file.deletedAt || file.entityType !== "avatar" || !file.isPublic || !file.url || file.uploadedBy !== user.id || file.entityId !== userId) {
          throw new ActionError("Uploaded photo not found. Please upload it again.", { photo: "Upload the photo again." });
        }
        photo = { url: file.url, key: file.key };
      }

      const fields = {
        name: data.name,
        designation: data.designation ?? null,
        email: data.email ?? null,
        phone: data.phone ?? null,
        location: data.location ?? null,
        bloodGroup: data.bloodGroup ?? null,
        photo,
        photoFit: photoFit(data.photoZoom, data.photoX, data.photoY),
      };
      const now = new Date();
      const issue = { ...fields, token: newCardToken(), status: "active" as const, issuedAt: now, issuedBy: user._id, revokedAt: null, revokedBy: null };
      const issued = !existing || existing.status === "revoked";
      if (!existing) await db().insert(IdCard).values({ user: userId, ...issue });
      else await db().update(IdCard).set(issued ? issue : fields).where(eq(IdCard._id, existing._id));

      await audit(user, {
        action: issued ? "create" : "update",
        entity: "id_card",
        entityId: userId,
        ref: person.employeeId,
        summary: `${issued ? (existing ? "Re-issued" : "Issued") : "Updated"} the ID card of ${person.name}`,
      });
      if (issued) {
        await notify([userId], { type: "document", title: "Your ID card is ready", body: "View it and download the PDF under My ID card.", link: "/id-card" }, [user._id]);
      }
      return { issued };
    },
    (d) => (d.issued ? "ID card issued" : "ID card updated"),
  );
}

/** Revokes the person's card: its PDF link stops working at once. */
export async function revokeIdCard(userId: string): Promise<ActionResult<null>> {
  return runAction(async () => {
    const user = await actionPermission("staff.edit");
    if (!isObjectId(userId)) throw new ActionError("Person not found.");
    const [card] = await db()
      .select({ _id: IdCard._id, status: IdCard.status, name: User.name, employeeId: User.employeeId })
      .from(IdCard)
      .innerJoin(User, eq(User._id, IdCard.user))
      .where(eq(IdCard.user, userId))
      .limit(1);
    if (!card || card.status !== "active") throw new ActionError("There is no active ID card to revoke.");
    await db().update(IdCard).set({ status: "revoked", revokedAt: new Date(), revokedBy: user._id }).where(eq(IdCard._id, card._id));
    await audit(user, { action: "cancel", entity: "id_card", entityId: userId, ref: card.employeeId, summary: `Revoked the ID card of ${card.name}` });
    return null;
  }, "ID card revoked");
}

const footerSchema = z.object({ address: zs.optText(120), website: zs.optText(60), email: zs.optText(60), phone: zs.optText(30) });

/** The company details printed on every card: address and website on the front, email and phone on the back. */
export async function saveIdCardFooter(input: Record<string, unknown>): Promise<ActionResult<null>> {
  return runAction(async () => {
    const user = await actionPermission("staff.edit");
    const data = parse(footerSchema, input);
    await saveSettingsSection("idCard", { address: data.address ?? "", website: data.website ?? "", email: data.email ?? "", phone: data.phone ?? "" }, user._id);
    await audit(user, { action: "config", entity: "settings", entityId: "idCard", summary: "Updated the company details on ID cards" });
    return null;
  }, "Company details saved");
}
