import { index, sqliteTable, uniqueIndex } from "drizzle-orm/sqlite-core";
import { bool, createdAt, date, int, json, pk, ref, text, timestamps, type HistoryEntry, type Id } from "./_base";

export type AttendanceStatus = "present" | "half_day" | "absent" | "on_leave" | "holiday" | "weekend";

export interface BreakEntry {
  _id?: Id;
  start: Date;
  end?: Date;
}

export const Attendance = sqliteTable(
  "attendances",
  {
    _id: pk(),
    user: ref().notNull(),
    date: text().notNull(),
    checkIn: date(),
    checkOut: date(),
    breaks: json<BreakEntry[]>()
      .notNull()
      .$defaultFn(() => []),
    breakMinutes: int().notNull().default(0),
    /** Net working minutes = (checkOut − checkIn) − breaks − deducted personal movement time (per policy). */
    workMinutes: int().notNull().default(0),
    movementMinutes: int().notNull().default(0),
    status: text().$type<AttendanceStatus>().notNull().default("present"),
    late: bool().notNull().default(false),
    lateMinutes: int().notNull().default(0),
    earlyDeparture: bool().notNull().default(false),
    earlyMinutes: int().notNull().default(0),
    missingCheckout: bool().notNull().default(false),
    source: text().$type<"self" | "manual" | "correction" | "system">().notNull().default("self"),
    remarks: text(),
    locked: bool().notNull().default(false),
    history: json<HistoryEntry[]>()
      .notNull()
      .$defaultFn(() => []),
    ...timestamps(),
  },
  (t) => [uniqueIndex("attendances_user_date").on(t.user, t.date), index("attendances_date_status").on(t.date, t.status)],
);
export type IAttendance = typeof Attendance.$inferSelect;

/**
 * A muster-roll code the admin set for one person and day (Settings → Attendance codes). Days without a mark show the
 * code filled in from check-ins, leave, holidays and weekly offs; a mark overrides it, in the summary and in payroll.
 */
export const AttendanceMark = sqliteTable(
  "attendance_marks",
  {
    _id: pk(),
    user: ref().notNull(),
    date: text().notNull(),
    /** `AttendanceCode.key` from settings: the whole day, or the first half when `code2` is set. */
    code: text().notNull(),
    /** Second half's code when the two halves differ (null = `code` covers the whole day). */
    code2: text(),
    note: text(),
    by: ref(),
    byName: text(),
    ...timestamps(),
  },
  (t) => [uniqueIndex("attendance_marks_user_date").on(t.user, t.date), index("attendance_marks_date").on(t.date)],
);
export type IAttendanceMark = typeof AttendanceMark.$inferSelect;

export interface AttendanceOriginal {
  checkIn?: Date;
  checkOut?: Date;
  status?: string;
}

export const AttendanceCorrection = sqliteTable(
  "attendancecorrections",
  {
    _id: pk(),
    user: ref().notNull(),
    date: text().notNull(),
    attendance: ref(),
    requestedCheckIn: date(),
    requestedCheckOut: date(),
    original: json<AttendanceOriginal>()
      .notNull()
      .$defaultFn(() => ({})),
    reason: text().notNull(),
    status: text().$type<"pending" | "approved" | "rejected" | "cancelled">().notNull().default("pending"),
    reviewer: ref(),
    reviewerName: text(),
    reviewedAt: date(),
    reviewNote: text(),
    ...timestamps(),
  },
  (t) => [index("attendancecorrections_user").on(t.user), index("attendancecorrections_status").on(t.status)],
);
export type IAttendanceCorrection = typeof AttendanceCorrection.$inferSelect;

/** A network (IPv4 address or IPv6 /64) a QR attendance screen was seen from. */
export interface KioskNetwork {
  net: string;
  at: Date;
}

/**
 * Office computer that shows the rotating attendance QR. The link token is stored only as a SHA-256 hash;
 * the first browser that opens the link binds itself (`deviceId`, kept in a signed cookie).
 */
export const AttendanceKiosk = sqliteTable(
  "attendance_kiosks",
  {
    _id: pk(),
    name: text().notNull(),
    tokenHash: text().notNull(),
    /** Mixed into every QR signature; replaced with the link, so old codes stop working. */
    codeSalt: text().notNull(),
    deviceId: text(),
    boundAt: date(),
    lastSeenAt: date(),
    /** Most recent networks the screen polled from (newest first, at most 5). */
    networks: json<KioskNetwork[]>()
      .notNull()
      .$defaultFn(() => []),
    createdBy: ref(),
    ...timestamps(),
  },
  (t) => [uniqueIndex("attendance_kiosks_token").on(t.tokenHash)],
);
export type IAttendanceKiosk = typeof AttendanceKiosk.$inferSelect;

/**
 * Local Wi-Fi handshake between a phone and a QR screen (WebRTC offer from the phone, answer from the screen).
 * Short-lived: a user's previous row is replaced by each new one, and rows older than a few minutes are purged.
 */
export const KioskLanSignal = sqliteTable(
  "kiosk_lan_signals",
  {
    _id: pk(),
    kiosk: ref().notNull(),
    user: ref().notNull(),
    offer: text().notNull(),
    answer: text(),
    createdAt: createdAt(),
  },
  (t) => [index("kiosk_lan_signals_kiosk").on(t.kiosk, t.createdAt), index("kiosk_lan_signals_user").on(t.user)],
);
