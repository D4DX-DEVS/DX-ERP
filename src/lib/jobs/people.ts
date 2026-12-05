import "server-only";
import { and, asc, eq, gt, gte, isNotNull, isNull, lte, ne, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { BankAccount, Education, PERSON_TYPES, Review, StoredFile, User } from "@/lib/models";
import { usersWithPermission } from "@/lib/notify";
import { getSettings } from "@/lib/settings";
import { inList, jsonPath, notInList } from "@/lib/sql";
import { addDays, fmtDate, monthKey, todayKey, weekStart } from "@/lib/time";
import { BANK_PROOF_TYPES } from "@/app/(app)/staff/_lib/bank";
import { missingForCertificate, profileCompletion } from "@/app/(app)/staff/_lib/completion";
import { notifyBatch, type BatchedNotification } from "./batch";
import type { Job } from "./registry";
import { EXITED_STATUS_KEYS } from "@/lib/staff-status";

const EXITED = EXITED_STATUS_KEYS;
/** Employees, trainees and interns who have not left. */
const activeStaff = () => and(inList(User.personType, PERSON_TYPES), notInList(User.status, EXITED));

/**
 * Document expiry reminders: a document that is about to expire (within `reminderDaysBefore`) or
 * already expired notifies its owner and everyone who can edit staff records. Reminders are deduped per
 * document + expiry date (and once more when it actually expires).
 */
async function documentExpiry(): Promise<string> {
  const settings = await getSettings();
  const today = todayKey();
  const horizon = addDays(today, Math.max(1, settings.notifications.reminderDaysBefore));
  const files = await db()
    .select({ id: StoredFile._id, entityId: StoredFile.entityId, category: StoredFile.category, expiryDate: StoredFile.expiryDate, name: StoredFile.name })
    .from(StoredFile)
    .where(
      and(
        eq(StoredFile.entityType, "user"),
        isNull(StoredFile.deletedAt),
        isNull(StoredFile.replacedBy),
        isNotNull(StoredFile.category),
        ne(StoredFile.category, ""),
        gt(StoredFile.expiryDate, ""),
        lte(StoredFile.expiryDate, horizon),
      ),
    )
    .orderBy(asc(StoredFile.expiryDate))
    .limit(500);
  if (files.length === 0) return "no documents expiring";

  const [owners, editors] = await Promise.all([
    db()
      .select({ id: User._id, name: User.name, employeeId: User.employeeId })
      .from(User)
      .where(and(inList(User._id, [...new Set(files.flatMap((f) => (f.entityId ? [f.entityId] : [])))]), activeStaff())),
    usersWithPermission("staff.edit"),
  ]);
  const ownerById = new Map(owners.map((o) => [o.id, o]));
  const labels = new Map(settings.documentCategories.map((c) => [c.key, c.label]));

  const items: BatchedNotification[] = [];
  let sent = 0;
  for (const f of files) {
    const owner = f.entityId ? ownerById.get(f.entityId) : undefined;
    if (!owner || !f.expiryDate) continue;
    const expired = f.expiryDate < today;
    const label = labels.get(f.category ?? "") ?? f.name;
    const when = fmtDate(f.expiryDate);
    const dedupeKey = `doc-expiry:${f.id}:${f.expiryDate}${expired ? ":expired" : ""}`;
    items.push({
      recipients: [owner.id],
      input: {
        type: "document",
        title: expired ? `Your ${label} has expired` : `Your ${label} expires on ${when}`,
        body: expired ? `It expired on ${when}. Please upload a renewed copy.` : "Please upload a renewed copy before it expires.",
        link: "/profile#documents",
        priority: expired ? "high" : "normal",
        dedupeKey,
      },
    });
    items.push({
      recipients: editors,
      exclude: [owner.id],
      input: {
        type: "document",
        title: expired ? `${owner.name}: ${label} expired` : `${owner.name}: ${label} expires on ${when}`,
        body: `${owner.name} (${owner.employeeId}) — follow up for a renewed document.`,
        link: `/staff/${owner.id}?tab=documents`,
        priority: expired ? "high" : "normal",
        dedupeKey,
      },
    });
    sent++;
  }
  await notifyBatch(items);
  return `${sent} document reminder${sent === 1 ? "" : "s"} processed`;
}

/** Notice periods ending within 7 days → people who can edit staff records (+ the manager). */
async function noticeEnding(): Promise<string> {
  const today = todayKey();
  const lastWorkingDay = jsonPath<string | null>(User.exit, "lastWorkingDay");
  const people = await db()
    .select({ id: User._id, name: User.name, employeeId: User.employeeId, reportingManager: User.reportingManager, exit: User.exit })
    .from(User)
    .where(and(inList(User.personType, PERSON_TYPES), eq(jsonPath(User.exit, "stage"), "notice"), gte(lastWorkingDay, today), lte(lastWorkingDay, addDays(today, 7))));
  if (people.length === 0) return "0 notice periods ending soon";
  const editors = await usersWithPermission("staff.edit");
  const items: BatchedNotification[] = [];
  for (const p of people) {
    const last = p.exit?.lastWorkingDay;
    if (!last) continue;
    const input = {
      type: "system",
      title: `${p.name}'s notice period ends ${last === today ? "today" : `on ${fmtDate(last)}`}`,
      body: `${p.name} (${p.employeeId}) — complete the exit: assets, handover and access.`,
      link: `/staff/${p.id}?tab=history`,
      actionable: true,
      dedupeKey: `notice-end:${p.id}:${last}`,
    };
    items.push({ recipients: editors, input });
    items.push({ recipients: [p.reportingManager], input });
  }
  await notifyBatch(items);
  return `${people.length} notice period${people.length === 1 ? "" : "s"} ending soon`;
}

/**
 * Contract periods (User.contractEnd) ending within 30 days, within 7 days, and just ended (up to a week ago) →
 * people who can edit staff records + the reporting manager. One reminder per stage (deduped per end date).
 */
async function contractEnding(): Promise<string> {
  const today = todayKey();
  const people = await db()
    .select({ id: User._id, name: User.name, employeeId: User.employeeId, reportingManager: User.reportingManager, contractEnd: User.contractEnd })
    .from(User)
    .where(and(activeStaff(), gte(User.contractEnd, addDays(today, -7)), lte(User.contractEnd, addDays(today, 30))));
  if (people.length === 0) return "0 contracts ending soon";
  const editors = await usersWithPermission("staff.edit");
  const items: BatchedNotification[] = [];
  for (const p of people) {
    const end = p.contractEnd;
    if (!end) continue;
    const stage = end < today ? "ended" : end <= addDays(today, 7) ? "7d" : "30d";
    const input = {
      type: "system",
      title: stage === "ended" ? `${p.name}'s contract ended on ${fmtDate(end)}` : `${p.name}'s contract ends ${end === today ? "today" : `on ${fmtDate(end)}`}`,
      body: `${p.name} (${p.employeeId}) — renew the contract period on the profile, or start the exit.`,
      link: `/staff/${p.id}`,
      actionable: true,
      priority: stage === "30d" ? ("normal" as const) : ("high" as const),
      dedupeKey: `contract-end:${p.id}:${end}:${stage}`,
    };
    items.push({ recipients: editors, input });
    items.push({ recipients: [p.reportingManager], exclude: editors, input });
  }
  await notifyBatch(items);
  return `${people.length} contract${people.length === 1 ? "" : "s"} ending soon`;
}

/** Internships ending within 7 days (or already past their end date) → mentor + interns.manage. */
async function internshipEnding(): Promise<string> {
  const today = todayKey();
  const people = await db()
    .select({ id: User._id, name: User.name, employeeId: User.employeeId, internship: User.internship })
    .from(User)
    .where(
      and(
        inList(User.personType, ["trainee", "intern"]),
        notInList(User.status, EXITED),
        inList(jsonPath(User.internship, "status"), ["active", "extended"]),
        lte(jsonPath<string | null>(User.internship, "endDate"), addDays(today, 7)),
      ),
    );
  if (people.length === 0) return "0 internships ending soon";
  const managers = await usersWithPermission("interns.manage");
  const items: BatchedNotification[] = [];
  for (const p of people) {
    const end = p.internship?.endDate;
    if (!end) continue;
    const over = end < today;
    const input = {
      type: "internship",
      title: over ? `${p.name}'s internship end date has passed` : `${p.name}'s internship ends ${end === today ? "today" : `on ${fmtDate(end)}`}`,
      body: over ? "Complete or extend the internship." : "Schedule the final evaluation and complete or extend the internship.",
      link: `/interns/${p.id}?tab=completion`,
      actionable: true,
      dedupeKey: `${over ? "internship-ended" : "internship-end"}:${p.id}:${end}`,
    };
    const mentor = p.internship?.mentor;
    items.push({ recipients: [mentor], input });
    items.push({ recipients: managers, exclude: [mentor], input });
  }
  await notifyBatch(items);
  return `${people.length} internship${people.length === 1 ? "" : "s"} ending soon`;
}

/** Monthly evaluation reminder: running internships with no shared evaluation in the last 30 days → mentor. */
async function reviewDue(): Promise<string> {
  const today = todayKey();
  const month = monthKey();
  const running = await db()
    .select({ id: User._id, name: User.name, internship: User.internship })
    .from(User)
    .where(
      and(
        inList(User.personType, ["trainee", "intern"]),
        notInList(User.status, EXITED),
        inList(jsonPath(User.internship, "status"), ["active", "extended"]),
        lte(jsonPath<string | null>(User.internship, "startDate"), addDays(today, -30)),
      ),
    );
  if (running.length === 0) return "no running internships";
  const reviewed = await db()
    .selectDistinct({ user: Review.user })
    .from(Review)
    .where(and(inList(Review.user, running.map((p) => p.id)), eq(Review.status, "shared"), gte(Review.date, addDays(today, -30))));
  const recent = new Set(reviewed.map((r) => r.user));
  const due = running.filter((p) => !recent.has(p.id));
  const managers = due.some((p) => !p.internship?.mentor) ? await usersWithPermission("interns.manage") : [];
  const items: BatchedNotification[] = due.map((p) => ({
    recipients: p.internship?.mentor ? [p.internship.mentor] : managers,
    input: {
      type: "internship",
      title: `Evaluation due for ${p.name}`,
      body: "No evaluation has been shared in the last 30 days.",
      link: `/interns/${p.id}?tab=evaluations`,
      actionable: true,
      dedupeKey: `review-due:${p.id}:${month}`,
    },
  }));
  await notifyBatch(items);
  return `${due.length} evaluation reminder${due.length === 1 ? "" : "s"} due`;
}

/** Registered internships whose start date has arrived become active. */
async function activateInternships(): Promise<string> {
  const res = await db()
    .update(User)
    .set({ internship: sql`json_set(${User.internship}, '$.status', 'active')` })
    .where(
      and(
        inList(User.personType, ["trainee", "intern"]),
        notInList(User.status, EXITED),
        eq(jsonPath(User.internship, "status"), "registered"),
        lte(jsonPath<string | null>(User.internship, "startDate"), todayKey()),
      ),
    )
    .run();
  const n = res.meta.changes;
  return `${n} internship${n === 1 ? "" : "s"} activated`;
}

/**
 * Appraisals (User.appraisalDate) due within 7 days or overdue (up to 60 days) → people who can edit staff records +
 * the reporting manager. One reminder per stage, deduped per due date. People serving notice are skipped.
 */
async function appraisalDue(): Promise<string> {
  const today = todayKey();
  const people = await db()
    .select({ id: User._id, name: User.name, employeeId: User.employeeId, reportingManager: User.reportingManager, appraisalDate: User.appraisalDate })
    .from(User)
    .where(and(activeStaff(), ne(jsonPath(User.exit, "stage"), "notice"), gte(User.appraisalDate, addDays(today, -60)), lte(User.appraisalDate, addDays(today, 7))));
  if (people.length === 0) return "0 appraisals due";
  const editors = await usersWithPermission("staff.edit");
  const items: BatchedNotification[] = [];
  for (const p of people) {
    const due = p.appraisalDate;
    if (!due) continue;
    const stage = due < today ? "overdue" : "7d";
    const input = {
      type: "system",
      title: stage === "overdue" ? `${p.name}'s appraisal was due on ${fmtDate(due)}` : `${p.name}'s appraisal is due ${due === today ? "today" : `on ${fmtDate(due)}`}`,
      body: `${p.name} (${p.employeeId}) — record it under Lifecycle action → Record appraisal.`,
      link: `/staff/${p.id}`,
      actionable: true,
      priority: stage === "overdue" ? ("high" as const) : ("normal" as const),
      dedupeKey: `appraisal-due:${p.id}:${due}:${stage}`,
    };
    items.push({ recipients: editors, input });
    items.push({ recipients: [p.reportingManager], exclude: editors, input });
  }
  await notifyBatch(items);
  return `${people.length} appraisal${people.length === 1 ? "" : "s"} due`;
}

/**
 * Weekly nudge to everyone whose own part of the profile is incomplete: personal details with the emergency contact
 * (mandatory), required documents, education and bank details. Four queries for all staff.
 */
async function profileIncomplete(): Promise<string> {
  const settings = await getSettings();
  const week = weekStart(todayKey());
  const [people, files, education, bank] = await Promise.all([
    db()
      .select({
        _id: User._id,
        personType: User.personType,
        photo: User.photo,
        phone: User.phone,
        whatsapp: User.whatsapp,
        personalEmail: User.personalEmail,
        dob: User.dob,
        gender: User.gender,
        bloodGroup: User.bloodGroup,
        address: User.address,
        emergencyContact: User.emergencyContact,
        department: User.department,
        designation: User.designation,
        joiningDate: User.joiningDate,
        reportingManager: User.reportingManager,
        reportsToSelf: User.reportsToSelf,
        internship: User.internship,
      })
      .from(User)
      .where(and(activeStaff(), eq(User.accountActive, true))),
    db()
      .selectDistinct({ user: StoredFile.entityId, category: StoredFile.category })
      .from(StoredFile)
      .where(and(eq(StoredFile.entityType, "user"), isNull(StoredFile.deletedAt), isNull(StoredFile.replacedBy), isNotNull(StoredFile.category), ne(StoredFile.category, ""))),
    db().select({ user: Education.user, level: Education.level, qualification: Education.qualification, certificates: sql<number>`json_array_length(${Education.certificates})` }).from(Education),
    db().select({ user: BankAccount.user, primary: BankAccount.isPrimary, documents: BankAccount.documents }).from(BankAccount),
  ]);
  const group = <T extends { user: string | null }>(rows: T[]) => {
    const map = new Map<string, T[]>();
    for (const r of rows) if (r.user) map.set(r.user, [...(map.get(r.user) ?? []), r]);
    return map;
  };
  const filesOf = group(files);
  const eduOf = group(education);
  const bankOf = group(bank);
  const items: BatchedNotification[] = [];
  for (const p of people) {
    const completion = profileCompletion(
      {
        person: p,
        documentCategories: (filesOf.get(p._id) ?? []).map((f) => f.category!),
        education: eduOf.get(p._id) ?? [],
        bank: (bankOf.get(p._id) ?? []).map((b) => ({ primary: b.primary, hasProof: b.documents.some((d) => BANK_PROOF_TYPES.includes(d.type)) })),
      },
      settings.documentCategories,
    );
    const missing = missingForCertificate(completion);
    if (missing.length === 0) continue;
    const emergency = missing.some((m) => m.label === "Emergency contact");
    items.push({
      recipients: [p._id],
      input: {
        type: "system",
        title: emergency ? "Add your emergency contact — it is mandatory" : "Complete your profile",
        body: `Still missing: ${missing
          .slice(0, 4)
          .map((m) => m.label)
          .join(", ")}${missing.length > 4 ? ` and ${missing.length - 4} more` : ""}.`,
        link: "/profile#completion",
        priority: emergency ? ("high" as const) : ("normal" as const),
        dedupeKey: `profile-incomplete:${p._id}:${week}`,
      },
    });
  }
  await notifyBatch(items);
  return `${items.length} incomplete profile${items.length === 1 ? "" : "s"} reminded`;
}

export const peopleJobs: Job[] = [
  { name: "people-document-expiry", intervalMinutes: 360, run: documentExpiry },
  { name: "people-notice-ending", intervalMinutes: 720, run: noticeEnding },
  { name: "people-contract-ending", intervalMinutes: 720, run: contractEnding },
  { name: "people-internship-ending", intervalMinutes: 720, run: internshipEnding },
  { name: "people-internship-review-due", intervalMinutes: 720, run: reviewDue },
  { name: "people-internship-activate", intervalMinutes: 360, run: activateInternships },
  { name: "people-appraisal-due", intervalMinutes: 720, run: appraisalDue },
  { name: "people-profile-incomplete", intervalMinutes: 720, run: profileIncomplete },
];
