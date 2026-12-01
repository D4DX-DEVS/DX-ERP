"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useServerAction } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/cn";
import { fitsHalf, textOn, type CodeView } from "@/lib/domain/attendance-codes";
import { fmtDate } from "@/lib/time";
import { markAttendanceDay } from "../actions";

export interface DayCodeView {
  /** The whole day's code, or the first half's when `code2` is set. */
  code: string | null;
  /** Second half's code when the halves differ. */
  code2?: string | null;
  marked: boolean;
  note?: string;
  byName?: string;
}

export type DayPart = "day" | "first" | "second";

export interface MarkTarget {
  userId: string;
  name: string;
  date: string;
  day: DayCodeView;
  /** The half that was clicked (muster roll rows). */
  half?: "first" | "second";
}

/** Coloured code box (legend style). A marked day gets a corner notch, like a commented spreadsheet cell. */
export function CodeBadge({ view, marked, className }: { view?: CodeView; marked?: boolean; className?: string }) {
  if (!view) return <span className={cn("text-muted", className)}>—</span>;
  return (
    <span
      className={cn("relative inline-flex h-6 min-w-8 items-center justify-center rounded-md px-1.5 text-[11px] leading-none font-bold tracking-tight", className)}
      style={{ background: view.color, color: textOn(view.color) }}
    >
      {view.code}
      {marked && <span aria-hidden className="absolute top-0 right-0 size-0 border-t-[7px] border-l-[7px] border-t-white border-l-transparent" />}
    </span>
  );
}

/** A day's code: one badge, or two half-day badges (first half · second half) when the halves differ. */
export function DayCodes({ day, codes, className }: { day: DayCodeView; codes: CodeView[]; className?: string }) {
  const view = (key?: string | null) => (key ? codes.find((c) => c.key === key) : undefined);
  if (!day.code2) return <CodeBadge view={view(day.code)} marked={day.marked} className={className} />;
  return (
    <span className="inline-flex items-center gap-0.5" title="First half · second half">
      <CodeBadge view={view(day.code)} marked={day.marked} className={className} />
      <CodeBadge view={view(day.code2)} className={className} />
    </span>
  );
}

const PARTS: { value: DayPart; label: string }[] = [
  { value: "day", label: "Whole day" },
  { value: "first", label: "First half" },
  { value: "second", label: "Second half" },
];

function MarkBody({ target, codes, onDone }: { target: MarkTarget; codes: CodeView[]; onDone: () => void }) {
  const { pending, run } = useServerAction();
  const [note, setNote] = useState("");
  const split = Boolean(target.day.code2);
  const [part, setPart] = useState<DayPart>(split && target.half ? target.half : "day");
  const firstCode = target.day.code;
  const secondCode = target.day.code2 ?? target.day.code;
  const current = part === "second" ? secondCode : part === "first" || !split ? firstCode : null;
  const offered = codes.filter((c) => c.active && (part === "day" || fitsHalf(c.kind)));

  const save = (code: string) =>
    run(() => markAttendanceDay({ userId: target.userId, date: target.date, code, half: code ? part : "day", other: part === "first" ? secondCode : firstCode, note }), {
      successMessage: code ? "Day marked" : "Mark removed",
      onSuccess: onDone,
    });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <span className="text-muted">Now</span>
        <DayCodes day={target.day} codes={codes} />
        {!split && target.day.code && <span className="font-medium text-ink">{codes.find((c) => c.key === target.day.code)?.label}</span>}
        <span className="text-muted">
          {split ? "first half · second half " : ""}
          {target.day.marked ? `· marked${target.day.byName ? ` by ${target.day.byName}` : ""}` : target.day.code ? "· automatic" : "· nothing recorded yet"}
        </span>
        {target.day.note && <span className="w-full text-xs text-muted">Note: {target.day.note}</span>}
      </div>
      <div role="radiogroup" aria-label="Mark" className="grid grid-cols-3 gap-1 rounded-xl bg-field p-1">
        {PARTS.map((p) => (
          <button
            key={p.value}
            type="button"
            role="radio"
            aria-checked={part === p.value}
            onClick={() => setPart(p.value)}
            className={cn("h-9 rounded-lg text-[13px] font-semibold transition-colors", part === p.value ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink")}
          >
            {p.label}
          </button>
        ))}
      </div>
      {part !== "day" && <p className="-mt-2 text-xs text-muted">The other half keeps its code. Half-day codes (HL, HLOP, HML) are for whole-day marking.</p>}
      <label className="flex flex-col gap-1">
        <span className="text-xs font-semibold text-muted">Note (optional)</span>
        <Input value={note} maxLength={300} placeholder="e.g. Client visit at Kochi" onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {offered.map((c) => (
          <button
            key={c.key}
            type="button"
            disabled={pending}
            onClick={() => save(c.key)}
            className={cn(
              "flex min-h-11 items-center gap-2.5 rounded-xl border px-2.5 text-left text-[13px] font-medium text-ink transition-colors hover:bg-field disabled:opacity-50",
              target.day.marked && current === c.key ? "border-brand-600 bg-brand-50" : "border-line",
            )}
          >
            <CodeBadge view={c} className="min-w-11" />
            <span className="min-w-0 break-words">{c.label}</span>
          </button>
        ))}
      </div>
      {target.day.marked && (
        <div className="flex justify-end border-t border-line-soft pt-3">
          <Button variant="secondary" size="sm" disabled={pending} onClick={() => save("")}>
            Remove mark (use automatic)
          </Button>
        </div>
      )}
    </div>
  );
}

/** Pick a code for one person's day (or one half of it); clearing the mark returns the day to its automatic code. */
export function MarkDialog({ target, codes, onClose }: { target: MarkTarget | null; codes: CodeView[]; onClose: () => void }) {
  return (
    <Dialog
      open={Boolean(target)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={target ? target.name : "Mark day"}
      description={target ? fmtDate(target.date, "EEEE, d MMMM yyyy") : undefined}
      size="md"
      centered
    >
      {target && <MarkBody key={`${target.userId}:${target.date}:${target.half ?? ""}`} target={target} codes={codes} onDone={onClose} />}
    </Dialog>
  );
}

/** One day's code that opens the mark dialog (daily register). */
export function CodeCell({ target, codes, canMark }: { target: MarkTarget; codes: CodeView[]; canMark: boolean }) {
  const [open, setOpen] = useState<MarkTarget | null>(null);
  if (!canMark) return <DayCodes day={target.day} codes={codes} />;
  return (
    <>
      <button type="button" onClick={() => setOpen(target)} className="rounded-md outline-offset-2 hover:opacity-80" aria-label={`Change code for ${target.name}`} title={target.day.note}>
        {target.day.code ? <DayCodes day={target.day} codes={codes} /> : <span className="inline-flex h-6 min-w-8 items-center justify-center rounded-md border border-dashed border-line-strong text-[11px] text-muted">Mark</span>}
      </button>
      <MarkDialog target={open} codes={codes} onClose={() => setOpen(null)} />
    </>
  );
}
