import { index, sqliteTable, uniqueIndex } from "drizzle-orm/sqlite-core";
import { date, json, pk, ref, text, timestamps } from "./_base";

export type IdCardStatus = "active" | "revoked";

/** A photo in the public R2 bucket: its URL for pages, its key for PDFs. */
export interface IdCardPhoto {
  url: string;
  key: string;
}

/**
 * HR's framing of the photo on the card front, in card pixels (650 wide): `zoom` scales the fitted photo around the
 * bottom-centre of the photo area, then `x`/`y` move it. Null = fitted, standing on the bottom edge.
 */
export interface IdCardPhotoFit {
  zoom: number;
  x: number;
  y: number;
}

/**
 * Staff ID cards issued by HR, one row per person. The printed card's QR code opens `/api/id-card/<token>` (the card as a
 * PDF, no sign-in). Revoking the card, or the person leaving, makes that link stop working; issuing a card again after a
 * revoke gives it a new token, so the old printed card stays invalid. The text is what HR set for the card (a snapshot,
 * so the printed card and its QR PDF match until HR updates it).
 */
export const IdCard = sqliteTable(
  "id_cards",
  {
    _id: pk(),
    user: ref().notNull(),
    token: text().notNull(),
    status: text().$type<IdCardStatus>().notNull().default("active"),
    name: text().notNull(),
    designation: text(),
    email: text(),
    phone: text(),
    location: text(),
    bloodGroup: text(),
    /** Cut-out photo for the card; null = the profile photo. */
    photo: json<IdCardPhoto>(),
    photoFit: json<IdCardPhotoFit>(),
    issuedAt: date().notNull(),
    issuedBy: ref(),
    revokedAt: date(),
    revokedBy: ref(),
    ...timestamps(),
  },
  (t) => [uniqueIndex("id_cards_user").on(t.user), uniqueIndex("id_cards_token").on(t.token), index("id_cards_status").on(t.status)],
);
export type IIdCard = typeof IdCard.$inferSelect;
