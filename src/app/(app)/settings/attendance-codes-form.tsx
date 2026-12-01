"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/form";
import { Input, Select, Switch } from "@/components/ui/input";
import { ATTENDANCE_CODE_KINDS, type AppSettings, type AttendanceCodeKind } from "@/lib/config-defaults";
import { AUTO_SLOTS, KIND_INFO, textOn } from "@/lib/domain/attendance-codes";
import { saveAttendanceCodes } from "./actions";
import { ListRow, RowTools, SaveRow, SettingsCard, useRows } from "./ui";

interface CodeRow {
  key: string;
  code: string;
  label: string;
  color: string;
  kind: AttendanceCodeKind;
  leaveType: string;
  active: boolean;
}

type Auto = AppSettings["attendanceCodes"]["auto"];

const takesLeaveType = (kind: AttendanceCodeKind) => kind !== "present" && kind !== "off";

export function AttendanceCodesForm({
  config,
  leaveTypes,
  usage,
}: {
  config: AppSettings["attendanceCodes"];
  leaveTypes: { code: string; name: string }[];
  /** Marked days per code key. */
  usage: Record<string, number>;
}) {
  const list = useRows<CodeRow>(config.codes.map((c) => ({ ...c, leaveType: c.leaveType ?? "" })));
  const [auto, setAuto] = useState<Auto>(config.auto);
  const autoDirty = JSON.stringify(auto) !== JSON.stringify(config.auto);
  const usedByAuto = new Set(Object.values(auto));
  const typeOptions = [...leaveTypes];
  for (const r of list.rows) if (r.leaveType && !typeOptions.some((t) => t.code === r.leaveType)) typeOptions.push({ code: r.leaveType, name: "not a current leave type" });

  return (
    <ActionForm action={saveAttendanceCodes} values={{ codes: list.rows, auto }} className="flex flex-col gap-4">
      <SettingsCard
        title="Attendance codes"
        description="The codes used in the muster roll. Admins mark any day with one of them; days nobody marked are filled in automatically. “Counts as” decides how the day is paid in payroll and totalled in the monthly summary."
      >
        <div className="flex flex-col gap-3">
          {list.rows.map((row, i) => {
            const used = row.key ? (usage[row.key] ?? 0) : 0;
            const inAuto = Boolean(row.key) && usedByAuto.has(row.key);
            return (
              <ListRow key={i} className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="relative flex h-10 min-w-14 cursor-pointer items-center justify-center rounded-lg px-2 text-sm font-bold" style={{ background: row.color, color: textOn(row.color) }} title="Change colour">
                    {row.code || "—"}
                    <input type="color" aria-label={`Colour of ${row.code || "code"}`} value={row.color} onChange={(e) => list.update(i, { color: e.target.value })} className="absolute inset-0 size-full cursor-pointer opacity-0" />
                  </label>
                  <Input aria-label="Code" value={row.code} maxLength={6} placeholder="Code" onChange={(e) => list.update(i, { code: e.target.value.replace(/\s/g, "") })} className="w-24" />
                  <Input aria-label="Name" value={row.label} maxLength={60} placeholder="e.g. Casual leave" onChange={(e) => list.update(i, { label: e.target.value })} className="min-w-40 flex-1" />
                  <Switch aria-label={`${row.code || "Code"} is active`} checked={row.active} onChange={(e) => list.update(i, { active: e.target.checked })} label="Active" />
                  <RowTools
                    index={i}
                    count={list.rows.length}
                    label={row.code || "code"}
                    onMove={(d) => list.move(i, d)}
                    onRemove={() => list.remove(i)}
                    removeDisabled={used > 0 || inAuto}
                    removeHint={inAuto ? "Used for auto-fill; pick another code there first" : `${used} marked days use it; make it inactive instead`}
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 @lg:grid-cols-2">
                  <label className="flex min-w-0 flex-col gap-1">
                    <span className="text-xs font-semibold text-muted">Counts as</span>
                    <Select aria-label="Counts as" value={row.kind} onChange={(e) => {
                      const kind = e.target.value as AttendanceCodeKind;
                      list.update(i, { kind, ...(takesLeaveType(kind) ? {} : { leaveType: "" }) });
                    }}>
                      {ATTENDANCE_CODE_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {KIND_INFO[k].label} · {KIND_INFO[k].hint}
                        </option>
                      ))}
                    </Select>
                  </label>
                  <label className="flex min-w-0 flex-col gap-1">
                    <span className="text-xs font-semibold text-muted">Filled from approved leave</span>
                    <Select aria-label="Leave type" value={row.leaveType} disabled={!takesLeaveType(row.kind)} onChange={(e) => list.update(i, { leaveType: e.target.value })}>
                      <option value="">{takesLeaveType(row.kind) ? "No leave type" : "Not a leave code"}</option>
                      {typeOptions.map((t) => (
                        <option key={t.code} value={t.code}>
                          {t.code} · {t.name}
                          {KIND_INFO[row.kind].half ? " (half days)" : ""}
                        </option>
                      ))}
                    </Select>
                  </label>
                </div>
                {used > 0 && <span className="text-[11px] text-muted">{used} marked {used === 1 ? "day" : "days"}</span>}
              </ListRow>
            );
          })}
          <Button
            variant="secondary"
            size="sm"
            icon={<Plus className="size-4" />}
            className="self-start"
            onClick={() => list.add({ key: "", code: "", label: "", color: "#6B7280", kind: "present", leaveType: "", active: true })}
          >
            Add code
          </Button>
          <p className="text-xs text-muted">
            Codes keep their identity when renamed, so marked days follow the change. A code days are marked with can be made inactive (no longer offered) but not removed.
          </p>
        </div>
      </SettingsCard>

      <SettingsCard title="Auto-fill" description="The code a day gets when nobody marked it. Marking a day in the muster roll always wins.">
        <div className="grid grid-cols-1 gap-4 @lg:grid-cols-2">
          {AUTO_SLOTS.map((slot) => {
            const options = list.rows.filter((r) => r.key && slot.kinds.includes(r.kind));
            return (
              <label key={slot.key} className="flex min-w-0 flex-col gap-1">
                <span className="text-[13px] font-semibold text-ink">{slot.label}</span>
                <Select aria-label={slot.label} value={auto[slot.key]} onChange={(e) => setAuto((a) => ({ ...a, [slot.key]: e.target.value }))}>
                  {!options.some((o) => o.key === auto[slot.key]) && <option value={auto[slot.key]}>Choose a code</option>}
                  {options.map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.code} · {o.label}
                    </option>
                  ))}
                </Select>
                <span className="text-xs text-muted">{slot.hint}</span>
              </label>
            );
          })}
        </div>
        <p className="mt-3 text-xs text-muted">Approved leave uses the code linked to its leave type above (CL → CL, SL → ML …); new codes appear here once saved.</p>
        <SaveRow dirty={list.dirty || autoDirty} />
      </SettingsCard>
    </ActionForm>
  );
}
