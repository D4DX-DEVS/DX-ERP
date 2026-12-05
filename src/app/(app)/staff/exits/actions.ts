"use server";

import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { actionPermission, actionUser, ActionError, parse, runAction, type ActionResult } from "@/lib/actions";
import { audit } from "@/lib/audit";
import { isStaff, type CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { CertificateRequest, Resignation, User } from "@/lib/models";
import { notify, notifyPermission } from "@/lib/notify";
import { jsonPush } from "@/lib/sql";
import { getSettings } from "@/lib/settings";
import { addDays, diffDays, fmtDate, todayKey } from "@/lib/time";
import { zs } from "@/lib/validation";
import { missingForCertificate } from "../_lib/completion";
import { loadProfileCompletion } from "../_lib/completion-data";
import { lifecycleEvent } from "../_lib/person";
import { EXITED_STATUS_KEYS } from "@/lib/staff-status";

const OWN_RECORD = "You can't decide on your own resignation. Ask another HR administrator.";
const EXITED = EXITED_STATUS_KEYS;

const personColumns = {
  _id: User._id,
  name: User.name,
  employeeId: User.employeeId,
  personType: User.personType,
  status: User.status,
  accountActive: User.accountActive,
  reportingManager: User.reportingManager,
  exit: User.exit,
};

async function person(id: string) {
  const [p] = await db().select(personColumns).from(User).where(eq(User._id, id)).limit(1);
  if (!p || p.personType === "admin") throw new ActionError("Person not found.");
  return p;
}

async function resignation(id: string) {
  const [r] = await db().select().from(Resignation).where(eq(Resignation._id, id)).limit(1);
  if (!r) throw new ActionError("Resignation not found.");
  return r;
}

/** Notice status (category "notice") and the label of the person's current status. */
async function statuses(current: string) {
  const settings = await getSettings();
  const notice = settings.employmentStatuses.find((s) => s.category === "notice") ?? { key: "notice", label: "Notice period" };
  const prevLabel = settings.employmentStatuses.find((s) => s.key === current)?.label ?? current;
  return { notice, prevLabel };
}

/** Last working day and notice length from either field: HR types the days or picks the day. */
function noticeFrom(resignationDate: string, lastWorkingDay: string | undefined, noticeDays: number | undefined): { lastWorkingDay: string; noticeDays: number } {
  if (lastWorkingDay) {
    const days = diffDays(resignationDate, lastWorkingDay);
    if (days < 0) throw new ActionError("The last working day can't be before the resignation date.", { lastWorkingDay: "Before the resignation date" });
    return { lastWorkingDay, noticeDays: days };
  }
  const days = Math.round(noticeDays ?? 30);
  return { lastWorkingDay: addDays(resignationDate, days), noticeDays: days };
}

/** Starts the notice period on the person's record (status, exit details, history). */
async function startNotice(
  actor: CurrentUser,
  p: Awaited<ReturnType<typeof person>>,
  e: { resignationDate: string; noticeDays: number; lastWorkingDay: string; reason?: string; requestId: string; note?: string },
) {
  const { notice, prevLabel } = await statuses(p.status);
  await db()
    .update(User)
    .set({
      status: notice.key,
      exit: {
        ...p.exit,
        stage: "notice",
        resignationDate: e.resignationDate,
        noticeDays: e.noticeDays,
        lastWorkingDay: e.lastWorkingDay,
        requestId: e.requestId,
        ...(e.reason ? { reason: e.reason } : {}),
      },
      history: jsonPush(
        User.history,
        lifecycleEvent(actor, {
          type: "resignation",
          date: e.resignationDate,
          summary: `Resignation accepted — ${e.noticeDays} days' notice, last working day ${fmtDate(e.lastWorkingDay)}`,
          from: prevLabel,
          to: notice.label,
          note: e.note ?? e.reason,
        }),
      ),
    })
    .where(eq(User._id, p._id));
  return { notice, prevLabel };
}

/* ------------------------------------------------------------------ */
/* Staff: resignation                                                  */
/* ------------------------------------------------------------------ */

/** A staff member resigns through the ERP: HR accepts it and sets the notice period, or rejects it. */
export async function submitResignation(input: Record<string, unknown>): Promise<ActionResult<null>> {
  return runAction(async () => {
    const user = await actionUser();
    if (!isStaff(user) || user.isSuperAdmin) throw new ActionError("Only staff members can resign through the ERP.");
    const data = parse(z.object({ reason: zs.text("Reason", 2000), preferredLastDay: zs.optDate() }), input);
    if (data.reason.trim().length < 10) throw new ActionError("Describe the reason in a sentence or two.", { reason: "At least 10 characters" });
    const p = await person(user._id);
    if (p.exit?.stage === "notice") throw new ActionError("Your resignation has already been accepted.");
    if (p.exit?.stage === "completed" || EXITED.includes(p.status)) throw new ActionError("Your employment has already ended.");
    const today = todayKey();
    if (data.preferredLastDay && data.preferredLastDay < today) throw new ActionError("Pick a day from today onwards.", { preferredLastDay: "In the past" });
    const [open] = await db()
      .select({ _id: Resignation._id })
      .from(Resignation)
      .where(and(eq(Resignation.user, p._id), eq(Resignation.status, "pending")))
      .limit(1);
    if (open) throw new ActionError("You already have a resignation awaiting HR. Withdraw it first to change it.");
    const [row] = await db()
      .insert(Resignation)
      .values({ user: p._id, reason: data.reason, submittedOn: today, preferredLastDay: data.preferredLastDay ?? null })
      .returning({ _id: Resignation._id });
    await audit(user, { action: "create", entity: "resignation", entityId: row._id, ref: p.employeeId, summary: `${p.name} submitted a resignation` });
    const body = `${p.name} (${p.employeeId}) resigned${data.preferredLastDay ? ` — asks for ${fmtDate(data.preferredLastDay)} as the last working day` : ""}.`;
    await notifyPermission("staff.edit", { type: "system", title: `Resignation from ${p.name}`, body, link: "/staff/exits", actionable: true, priority: "high" }, [p._id]);
    await notify([p.reportingManager], { type: "system", title: `${p.name} has submitted a resignation`, body, link: `/staff/${p._id}` }, [p._id]);
    return null;
  }, "Resignation submitted — HR will confirm your notice period");
}

/** Withdraws one's own resignation while it awaits HR. */
export async function withdrawResignation(id: string): Promise<ActionResult<null>> {
  return runAction(async () => {
    const user = await actionUser();
    const r = await resignation(id);
    if (r.user !== user._id) throw new ActionError("Resignation not found.");
    if (r.status !== "pending") throw new ActionError("HR has already decided on it. Talk to HR to withdraw an accepted resignation.");
    await db().update(Resignation).set({ status: "withdrawn", decidedAt: new Date(), decisionNote: "Withdrawn by the employee" }).where(eq(Resignation._id, id));
    await audit(user, { action: "update", entity: "resignation", entityId: id, summary: `${user.name} withdrew their resignation` });
    await notifyPermission("staff.edit", { type: "system", title: `${user.name} withdrew their resignation`, link: "/staff/exits" }, [user._id]);
    return null;
  }, "Resignation withdrawn");
}

/* ------------------------------------------------------------------ */
/* HR: decide                                                          */
/* ------------------------------------------------------------------ */

const acceptSchema = z.object({
  id: zs.id("Resignation"),
  resignationDate: zs.date("Resignation date"),
  noticeDays: zs.optNum({ min: 0, max: 365 }),
  lastWorkingDay: zs.date("Last working day"),
  note: zs.optText(1000),
});

/** Accepts a resignation: sets the notice period and the last working day the person works until (staff.edit). */
export async function acceptResignation(input: Record<string, unknown>): Promise<ActionResult<null>> {
  return runAction(async () => {
    const user = await actionPermission("staff.edit");
    const data = parse(acceptSchema, input);
    const r = await resignation(data.id);
    if (r.status !== "pending") throw new ActionError("This resignation has already been decided.");
    if (r.user === user._id) throw new ActionError(OWN_RECORD);
    const p = await person(r.user);
    if (p.exit?.stage === "completed" || EXITED.includes(p.status)) throw new ActionError(`${p.name} has already left.`);
    if (p.exit?.stage === "notice") throw new ActionError(`${p.name} is already serving a notice period.`);
    const { lastWorkingDay, noticeDays } = noticeFrom(data.resignationDate, data.lastWorkingDay, data.noticeDays);
    await db()
      .update(Resignation)
      .set({ status: "accepted", noticeDays, lastWorkingDay, decidedBy: user._id, decidedByName: user.name, decidedAt: new Date(), decisionNote: data.note ?? null })
      .where(eq(Resignation._id, r._id));
    const { notice, prevLabel } = await startNotice(user, p, { resignationDate: data.resignationDate, noticeDays, lastWorkingDay, reason: r.reason, requestId: r._id, note: data.note });
    await audit(user, {
      action: "status",
      entity: "user",
      entityId: p._id,
      ref: p.employeeId,
      summary: `Resignation of ${p.name} accepted; ${noticeDays} days' notice, last working day ${lastWorkingDay}`,
      changes: [
        { field: "status", from: prevLabel, to: notice.label },
        { field: "lastWorkingDay", from: undefined, to: lastWorkingDay },
      ],
    });
    const body = `Notice period ${noticeDays} days — last working day ${fmtDate(lastWorkingDay)}.${data.note ? ` ${data.note}` : ""}`;
    await notify([p._id], { type: "system", title: "Your resignation was accepted", body, link: "/profile#resignation", priority: "high" });
    await notify([p.reportingManager], { type: "system", title: `${p.name}'s resignation was accepted`, body: `Last working day ${fmtDate(lastWorkingDay)}.`, link: `/staff/${p._id}` }, [user._id, p._id]);
    return null;
  }, "Resignation accepted — notice period started");
}

/** Rejects a resignation with a reason the person sees (staff.edit). */
export async function rejectResignation(input: Record<string, unknown>): Promise<ActionResult<null>> {
  return runAction(async () => {
    const user = await actionPermission("staff.edit");
    const data = parse(z.object({ id: zs.id("Resignation"), note: zs.text("Reason", 1000) }), input);
    const r = await resignation(data.id);
    if (r.status !== "pending") throw new ActionError("This resignation has already been decided.");
    if (r.user === user._id) throw new ActionError(OWN_RECORD);
    const p = await person(r.user);
    await db()
      .update(Resignation)
      .set({ status: "rejected", decidedBy: user._id, decidedByName: user.name, decidedAt: new Date(), decisionNote: data.note })
      .where(eq(Resignation._id, r._id));
    await audit(user, { action: "update", entity: "resignation", entityId: r._id, ref: p.employeeId, summary: `Resignation of ${p.name} not accepted` });
    await notify([p._id], { type: "system", title: "Your resignation was not accepted", body: data.note, link: "/profile#resignation", priority: "high" });
    return null;
  }, "Resignation rejected");
}

/** Changes the last working day of someone serving notice (staff.edit); the notice length follows. */
export async function changeLastWorkingDay(input: Record<string, unknown>): Promise<ActionResult<null>> {
  return runAction(async () => {
    const user = await actionPermission("staff.edit");
    const data = parse(z.object({ userId: zs.id("Person"), lastWorkingDay: zs.date("Last working day"), note: zs.optText(500) }), input);
    const p = await person(data.userId);
    if (p._id === user._id) throw new ActionError("You can't change your own employment record. Ask another HR administrator.");
    if (p.exit?.stage !== "notice") throw new ActionError(`${p.name} is not serving a notice period.`);
    const prev = p.exit.lastWorkingDay;
    if (prev === data.lastWorkingDay) throw new ActionError("This is already the last working day.", { lastWorkingDay: "Already set" });
    const start = p.exit.resignationDate ?? todayKey();
    const { lastWorkingDay, noticeDays } = noticeFrom(start, data.lastWorkingDay, undefined);
    await db()
      .update(User)
      .set({
        exit: { ...p.exit, lastWorkingDay, noticeDays },
        history: jsonPush(
          User.history,
          lifecycleEvent(user, { type: "resignation", summary: `Last working day changed to ${fmtDate(lastWorkingDay)} (${noticeDays} days' notice)`, from: prev ? fmtDate(prev) : undefined, to: fmtDate(lastWorkingDay), note: data.note }),
        ),
      })
      .where(eq(User._id, p._id));
    if (p.exit.requestId) await db().update(Resignation).set({ lastWorkingDay, noticeDays }).where(eq(Resignation._id, p.exit.requestId));
    await audit(user, {
      action: "update",
      entity: "user",
      entityId: p._id,
      ref: p.employeeId,
      summary: `Last working day of ${p.name} changed to ${lastWorkingDay}`,
      changes: [{ field: "lastWorkingDay", from: prev, to: lastWorkingDay }],
    });
    const body = `Your last working day is now ${fmtDate(lastWorkingDay)}.`;
    await notify([p._id], { type: "system", title: "Last working day changed", body, link: "/profile#resignation" }, [user._id]);
    await notify([p.reportingManager], { type: "system", title: `${p.name}'s last working day changed`, body: `Now ${fmtDate(lastWorkingDay)}.`, link: `/staff/${p._id}` }, [user._id, p._id]);
    return null;
  }, "Last working day updated");
}

/* ------------------------------------------------------------------ */
/* Experience certificate                                              */
/* ------------------------------------------------------------------ */

/** Columns the profile-completion check reads. */
const completionColumns = {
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
};

/**
 * Someone who resigned asks for an experience certificate. Only with a complete profile: personal details with the
 * emergency contact, every required document, education and bank details.
 */
export async function requestCertificate(input: Record<string, unknown>): Promise<ActionResult<null>> {
  return runAction(async () => {
    const user = await actionUser();
    if (!isStaff(user) || user.isSuperAdmin) throw new ActionError("Only staff members can request a certificate.");
    const data = parse(z.object({ note: zs.optText(1000) }), input);
    const p = await person(user._id);
    if (p.exit?.stage !== "notice" && p.exit?.stage !== "completed") throw new ActionError("You can request an experience certificate once your resignation has been accepted.");
    const [facts] = await db().select(completionColumns).from(User).where(eq(User._id, user._id)).limit(1);
    const missing = missingForCertificate(await loadProfileCompletion(facts, await getSettings()));
    if (missing.length) throw new ActionError(`Complete your profile first — still missing: ${missing.map((m) => m.label).join(", ")}.`);
    const [open] = await db()
      .select({ _id: CertificateRequest._id, status: CertificateRequest.status })
      .from(CertificateRequest)
      .where(and(eq(CertificateRequest.user, p._id), inArray(CertificateRequest.status, ["pending", "approved"])))
      .limit(1);
    if (open) throw new ActionError(open.status === "approved" ? "Your experience certificate has already been approved." : "Your request is already with HR.");
    const [row] = await db().insert(CertificateRequest).values({ user: p._id, note: data.note ?? null }).returning({ _id: CertificateRequest._id });
    await audit(user, { action: "create", entity: "certificate_request", entityId: row._id, ref: p.employeeId, summary: `${p.name} requested an experience certificate` });
    await notifyPermission("staff.edit", { type: "system", title: `Experience certificate request · ${p.name}`, body: data.note, link: "/staff/exits", actionable: true }, [p._id]);
    return null;
  }, "Request sent to HR");
}

/** Cancels one's own pending certificate request. */
export async function cancelCertificateRequest(id: string): Promise<ActionResult<null>> {
  return runAction(async () => {
    const user = await actionUser();
    const [r] = await db().select({ user: CertificateRequest.user, status: CertificateRequest.status }).from(CertificateRequest).where(eq(CertificateRequest._id, id)).limit(1);
    if (!r || r.user !== user._id) throw new ActionError("Request not found.");
    if (r.status !== "pending") throw new ActionError("HR has already decided on this request.");
    await db().update(CertificateRequest).set({ status: "cancelled", decidedAt: new Date() }).where(eq(CertificateRequest._id, id));
    await audit(user, { action: "update", entity: "certificate_request", entityId: id, summary: `${user.name} cancelled their certificate request` });
    return null;
  }, "Request cancelled");
}

/** HR approves (the physical certificate is handed over) or rejects a certificate request (staff.edit). */
export async function decideCertificate(input: Record<string, unknown>): Promise<ActionResult<null>> {
  return runAction(async () => {
    const user = await actionPermission("staff.edit");
    const data = parse(z.object({ id: zs.id("Request"), decision: z.enum(["approved", "rejected"]), note: zs.optText(1000) }), input);
    if (data.decision === "rejected" && !data.note) throw new ActionError("Give the reason.", { note: "Required to reject" });
    const [r] = await db().select().from(CertificateRequest).where(eq(CertificateRequest._id, data.id)).limit(1);
    if (!r) throw new ActionError("Request not found.");
    if (r.status !== "pending") throw new ActionError("This request has already been decided.");
    if (r.user === user._id) throw new ActionError("You can't decide on your own request. Ask another HR administrator.");
    const p = await person(r.user);
    await db()
      .update(CertificateRequest)
      .set({ status: data.decision, decidedBy: user._id, decidedByName: user.name, decidedAt: new Date(), decisionNote: data.note ?? null })
      .where(eq(CertificateRequest._id, r._id));
    if (data.decision === "approved") {
      await db()
        .update(User)
        .set({ history: jsonPush(User.history, lifecycleEvent(user, { type: "certificate", summary: "Experience certificate approved", note: data.note })) })
        .where(eq(User._id, p._id));
    }
    await audit(user, {
      action: "update",
      entity: "certificate_request",
      entityId: r._id,
      ref: p.employeeId,
      summary: `Experience certificate for ${p.name} ${data.decision === "approved" ? "approved" : "rejected"}`,
    });
    await notify([p._id], {
      type: "system",
      title: data.decision === "approved" ? "Your experience certificate is approved" : "Your certificate request was not approved",
      body: data.note ?? (data.decision === "approved" ? "HR will hand over the certificate." : undefined),
      link: "/profile#resignation",
    });
    return null;
  }, "Certificate request updated");
}

/** HR records a certificate handed over without a request, e.g. to someone who left before the ERP (staff.edit). */
export async function recordCertificate(input: Record<string, unknown>): Promise<ActionResult<null>> {
  return runAction(async () => {
    const user = await actionPermission("staff.edit");
    const data = parse(z.object({ userId: zs.id("Person"), note: zs.optText(1000) }), input);
    const p = await person(data.userId);
    if (p._id === user._id) throw new ActionError("You can't record your own certificate. Ask another HR administrator.");
    if (p.exit?.stage !== "notice" && p.exit?.stage !== "completed") throw new ActionError(`${p.name} hasn't resigned.`);
    const [done] = await db()
      .select({ _id: CertificateRequest._id, status: CertificateRequest.status })
      .from(CertificateRequest)
      .where(and(eq(CertificateRequest.user, p._id), inArray(CertificateRequest.status, ["pending", "approved"])))
      .orderBy(desc(CertificateRequest.createdAt))
      .limit(1);
    if (done?.status === "approved") throw new ActionError("A certificate is already recorded for this person.");
    if (done) throw new ActionError("This person has a pending request — approve it instead.");
    const now = new Date();
    const [row] = await db()
      .insert(CertificateRequest)
      .values({ user: p._id, status: "approved", recordedBy: user._id, recordedByName: user.name, decidedBy: user._id, decidedByName: user.name, decidedAt: now, decisionNote: data.note ?? null })
      .returning({ _id: CertificateRequest._id });
    await db()
      .update(User)
      .set({ history: jsonPush(User.history, lifecycleEvent(user, { type: "certificate", summary: "Experience certificate issued", note: data.note })) })
      .where(eq(User._id, p._id));
    await audit(user, { action: "create", entity: "certificate_request", entityId: row._id, ref: p.employeeId, summary: `Experience certificate issued to ${p.name}` });
    return null;
  }, "Certificate recorded");
}
