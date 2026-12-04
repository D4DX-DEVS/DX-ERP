import { index, sqliteTable } from "drizzle-orm/sqlite-core";
import { date, int, pk, ref, text, timestamps } from "./_base";

export type ResignationStatus = "pending" | "accepted" | "rejected" | "withdrawn";

/**
 * Resignations, as submitted by the staff member through the ERP (or recorded by HR on their behalf). HR accepts one
 * and sets the notice period and last working day — that starts the person's notice (`User.exit`) — or rejects it.
 * Rows are never deleted: they are the record of who resigned when and why.
 */
export const Resignation = sqliteTable(
  "resignations",
  {
    _id: pk(),
    user: ref().notNull(),
    status: text().$type<ResignationStatus>().notNull().default("pending"),
    reason: text().notNull(),
    /** Day the resignation was submitted ("yyyy-MM-dd"); the notice period counts from it. */
    submittedOn: text().notNull(),
    /** Last working day the person asked for (optional). */
    preferredLastDay: text(),
    /** Set when accepted. */
    noticeDays: int(),
    lastWorkingDay: text(),
    /** HR recorded it on the person's behalf. */
    recordedBy: ref(),
    recordedByName: text(),
    decidedBy: ref(),
    decidedByName: text(),
    decidedAt: date(),
    decisionNote: text(),
    ...timestamps(),
  },
  (t) => [index("resignations_user").on(t.user), index("resignations_status").on(t.status)],
);
export type IResignation = typeof Resignation.$inferSelect;

export type CertificateRequestStatus = "pending" | "approved" | "rejected" | "cancelled";

/**
 * Experience certificate requests from staff who resigned. HR hands over a physical certificate, so the ERP only tracks
 * the request and its approval.
 */
export const CertificateRequest = sqliteTable(
  "certificate_requests",
  {
    _id: pk(),
    user: ref().notNull(),
    kind: text().$type<"experience">().notNull().default("experience"),
    status: text().$type<CertificateRequestStatus>().notNull().default("pending"),
    /** The staff member's message (purpose, address on the certificate, …). */
    note: text(),
    recordedBy: ref(),
    recordedByName: text(),
    decidedBy: ref(),
    decidedByName: text(),
    decidedAt: date(),
    decisionNote: text(),
    ...timestamps(),
  },
  (t) => [index("certificate_requests_user").on(t.user), index("certificate_requests_status").on(t.status)],
);
export type ICertificateRequest = typeof CertificateRequest.$inferSelect;
