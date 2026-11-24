"use client";

import { useState } from "react";
import { FolderKanban, Plus, Trash2, X } from "lucide-react";
import { ActionButton } from "@/components/ui/actions";
import { Button } from "@/components/ui/button";
import { ActionForm, SubmitButton, useFormState } from "@/components/ui/form";
import { Select, Textarea } from "@/components/ui/input";
import { deleteDailyUpdate, saveDailyUpdate } from "./actions";
import { MAX_PROJECTS } from "./limits";

export interface ProjectOption {
  id: string;
  label: string;
}

interface Entry {
  project: string;
  /** Free-form notes; every non-empty line is saved as one point. */
  text: string;
}

const pointCount = (text: string) => text.split("\n").filter((line) => line.trim()).length;

/** Notes for one project: type freely, one point per line. */
function ProjectBlock({ entry, label, autoFocus, onChange, onRemove }: { entry: Entry; label: string; autoFocus: boolean; onChange: (text: string) => void; onRemove: () => void }) {
  const { errors } = useFormState();
  const error = errors[`points.${entry.project}`];
  const count = pointCount(entry.text);

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-white" data-invalid={error ? "" : undefined}>
      <div className="flex items-center justify-between gap-2 border-b border-line-soft bg-field/60 py-1.5 pr-1.5 pl-3">
        <span className="flex min-w-0 items-center gap-2 text-[13px] font-semibold text-ink">
          <FolderKanban className="size-4 shrink-0 text-brand-600" aria-hidden />
          <span className="break-words">{label}</span>
        </span>
        <Button variant="ghost" size="icon-sm" aria-label={`Remove ${label}`} onClick={onRemove}>
          <X className="size-4" aria-hidden />
        </Button>
      </div>
      <div className="flex flex-col gap-1.5 p-2 sm:p-3">
        <Textarea
          aria-label={`What you worked on for ${label}`}
          value={entry.text}
          autoFocus={autoFocus}
          rows={Math.max(4, entry.text.split("\n").length + 1)}
          placeholder={"One point per line, for example:\nFixed the invoice PDF layout\nReviewed the leave approval flow"}
          aria-invalid={error ? true : undefined}
          className="field-sizing-content min-h-28 resize-y"
          onChange={(e) => onChange(e.target.value)}
        />
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-muted">{count === 0 ? "Each line becomes a point." : `${count} point${count === 1 ? "" : "s"} · each line becomes a point.`}</span>
          {error && <p className="font-medium text-danger">{error}</p>}
        </div>
      </div>
    </div>
  );
}

/** Compact "+ Add project" dropdown of the assigned projects not yet in the update. */
function AddProject({ options, disabled, onAdd }: { options: ProjectOption[]; disabled: boolean; onAdd: (id: string) => void }) {
  const { errors } = useFormState();
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="relative w-44 max-w-full">
        <Plus className="pointer-events-none absolute top-1/2 left-3 z-10 size-4 -translate-y-1/2 text-brand-600" aria-hidden />
        <Select
          id="projects"
          aria-label="Add a project"
          value=""
          disabled={disabled}
          aria-invalid={errors.projects ? true : undefined}
          onChange={(e) => onAdd(e.target.value)}
          className="h-9 border-dashed border-brand-300 bg-brand-50/60 pl-9 text-sm font-semibold text-brand-700 hover:border-brand-500 hover:bg-brand-50 sm:h-9 sm:pl-9"
        >
          {/* Hidden from the list: it only labels the closed button. */}
          <option value="" hidden>
            Add project
          </option>
          {options.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </Select>
      </div>
      {errors.projects && <p className="text-xs font-medium text-danger">{errors.projects}</p>}
    </div>
  );
}

/** The signed-in person's update for one day: pick projects, then write notes under each (one point per line). */
export function UpdateEditor({ date, projects, initial, exists, allProjects = false }: { date: string; projects: ProjectOption[]; initial: { project: string; points: string[] }[]; exists: boolean; allProjects?: boolean }) {
  const [entries, setEntries] = useState<Entry[]>(() => initial.map((e) => ({ project: e.project, text: e.points.join("\n") })));
  const [focusProject, setFocusProject] = useState<string>();
  const labels = new Map(projects.map((p) => [p.id, p.label]));
  const chosen = new Set(entries.map((e) => e.project));
  const available = projects.filter((p) => !chosen.has(p.id));

  const addProject = (id: string) => {
    if (!id || chosen.has(id) || entries.length >= MAX_PROJECTS) return;
    setEntries([...entries, { project: id, text: "" }]);
    setFocusProject(id);
  };
  const setText = (project: string, text: string) => setEntries(entries.map((e) => (e.project === project ? { ...e, text } : e)));

  return (
    <ActionForm action={saveDailyUpdate} values={{ date, entries: entries.map((e) => ({ project: e.project, points: e.text.split("\n") })) }} successMessage="Daily update saved">
      {entries.length > 0 && (
        <div className="flex flex-col gap-3">
          {entries.map((entry) => (
            <ProjectBlock
              key={entry.project}
              entry={entry}
              label={labels.get(entry.project) ?? "Project"}
              autoFocus={entry.project === focusProject}
              onChange={(text) => setText(entry.project, text)}
              onRemove={() => setEntries(entries.filter((e) => e.project !== entry.project))}
            />
          ))}
        </div>
      )}

      {projects.length === 0 && entries.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line-strong px-4 py-5 text-center text-sm text-muted">You&apos;re not assigned to any project yet. Ask your project lead to add you to a team.</p>
      ) : (
        // The picker follows the last project, so the next one is added where the points end — no scrolling back up.
        <div className="flex flex-wrap items-start justify-between gap-2">
          {available.length > 0 ? <AddProject options={available} disabled={entries.length >= MAX_PROJECTS} onAdd={addProject} /> : <span />}
          <div className="flex items-center gap-1.5">
            {exists && (
              <ActionButton
                action={() => deleteDailyUpdate(date)}
                variant="ghost"
                size="icon-sm"
                aria-label="Delete this day's update"
                confirm="This removes every point you posted for this day."
                confirmTitle="Delete this day's update?"
                confirmLabel="Delete"
                confirmTone="danger"
                onSuccess={() => setEntries([])}
              >
                <Trash2 className="size-4 text-danger" aria-hidden />
              </ActionButton>
            )}
            <SubmitButton disabled={entries.length === 0}>{exists ? "Save changes" : "Post update"}</SubmitButton>
          </div>
        </div>
      )}
      {entries.length === 0 && projects.length > 0 && <p className="-mt-1 text-xs text-muted">{allProjects ? "Every running project is listed." : "Only the projects you're assigned to are listed."} Add each one you worked on.</p>}
    </ActionForm>
  );
}
