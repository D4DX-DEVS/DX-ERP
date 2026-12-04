import { and, asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { activePolicy, weekLabel } from "@/lib/domain/staff-policy";
import { LeaveType } from "@/lib/models";
import { fmtDate, formatDuration } from "@/lib/time";
import { Card, CardBody, CardHeader, DetailList } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { SpecialPolicyButton } from "../../_components/special-policy";
import type { TabProps } from "./types";

/**
 * Attendance policy of one person: the company policy, or their special treatment (own week, hours and leave quotas).
 * HR (staff.edit) switches it on and edits it here.
 */
export async function PolicyCard({ person, access, settings, today }: TabProps) {
  const company = settings.attendance;
  const policy = activePolicy(person.policy);
  const types =
    access.canEdit || policy
      ? (
          await db()
            .select({ _id: LeaveType._id, name: LeaveType.name, annualQuota: LeaveType.annualQuota, applicableTo: LeaveType.applicableTo })
            .from(LeaveType)
            .where(and(eq(LeaveType.active, true), eq(LeaveType.kind, "standard")))
            .orderBy(asc(LeaveType.order), asc(LeaveType.name))
        ).filter((t) => t.applicableTo.includes(person.personType))
      : [];

  const own = policy ? types.filter((t) => typeof policy.leaveQuotas?.[t._id] === "number") : [];
  const items = policy
    ? [
        { label: "Working week", value: weekLabel(policy), full: true },
        { label: "Office hours", value: `${policy.officeStart}–${policy.officeEnd} · ${policy.graceMinutes} min grace` },
        { label: "Full / half day", value: `${formatDuration(policy.fullDayMinutes)} / ${formatDuration(policy.halfDayMinutes)}` },
        { label: "Applies from", value: policy.from ? fmtDate(policy.from) : "Always" },
        {
          label: "Leave per year",
          value: own.length ? own.map((t) => `${t.name} ${policy.leaveQuotas[t._id]} (company ${t.annualQuota})`).join(" · ") : "Company quotas",
          full: true,
        },
        ...(policy.note && access.canEdit ? [{ label: "Reason", value: policy.note, full: true }] : []),
      ]
    : [];

  return (
    <Card>
      <CardHeader
        title="Attendance policy"
        action={
          access.canEdit ? (
            <SpecialPolicyButton
              userId={person._id}
              name={person.name}
              today={today}
              company={company}
              policy={person.policy ?? null}
              leaveTypes={types.map((t) => ({ id: t._id, name: t.name, quota: t.annualQuota }))}
            />
          ) : undefined
        }
      />
      <CardBody className="flex flex-col gap-3">
        {policy ? (
          <>
            <Chip tone="purple" className="self-start">
              Special treatment
            </Chip>
            <DetailList items={items} columns={1} />
          </>
        ) : (
          <p className="text-[13px] text-ink-2">
            Company policy: {weekLabel(company)} · {company.officeStart}–{company.officeEnd}
          </p>
        )}
      </CardBody>
    </Card>
  );
}
