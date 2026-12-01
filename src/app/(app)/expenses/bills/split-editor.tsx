"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { Search, X } from "lucide-react";
import { useFormState } from "@/components/ui/form";
import { Checkbox, Input } from "@/components/ui/input";
import { splitBill } from "./money";

export interface ProjectOption {
  id: string;
  label: string;
}

/** A project in the split being edited: `fixed` is "" for an equal share. */
export interface SplitRow {
  project: string;
  fixed: string;
}

const ProjectsContext = createContext<ProjectOption[]>([]);

/** Gives every bill form on the page the project list once (instead of once per row). */
export function BillProjects({ projects, children }: { projects: ProjectOption[]; children: ReactNode }) {
  return <ProjectsContext.Provider value={projects}>{children}</ProjectsContext.Provider>;
}

export function useBillProjects(): ProjectOption[] {
  return useContext(ProjectsContext);
}

/**
 * Split a bill across projects: tick the projects, then leave a share blank to split equally, or type a fixed amount
 * for a project (e.g. a $20 server) and the rest is shared equally by the others.
 */
export function SplitEditor({ amount, symbol, value, onChange }: { amount: number; symbol: string; value: SplitRow[]; onChange: (rows: SplitRow[]) => void }) {
  const projects = useBillProjects();
  const { errors } = useFormState();
  const [query, setQuery] = useState("");
  const label = new Map(projects.map((p) => [p.id, p.label]));
  const chosen = new Set(value.map((r) => r.project));
  const q = query.trim().toLowerCase();
  const shown = projects.filter((p) => !q || p.label.toLowerCase().includes(q));
  const split = splitBill(
    amount,
    value.map((r) => ({ project: r.project, fixed: r.fixed.trim() === "" || Number.isNaN(Number(r.fixed)) ? null : Number(r.fixed) })),
  );
  const equal = split.shares.filter((s) => !s.fixed);
  const money = (n: number) => `${symbol}${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const toggle = (id: string, on: boolean) => onChange(on ? [...value, { project: id, fixed: "" }] : value.filter((r) => r.project !== id));
  const setFixed = (id: string, fixed: string) => onChange(value.map((r) => (r.project === id ? { ...r, fixed } : r)));

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-xl border border-line">
        <div className="flex items-center gap-2 border-b border-line-soft px-3 py-2">
          <Search className="size-4 shrink-0 text-muted" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search projects"
            aria-label="Search projects"
            className="min-w-0 flex-1 bg-transparent text-base outline-none sm:text-sm"
          />
          {shown.some((p) => !chosen.has(p.id)) && (
            <button
              type="button"
              className="shrink-0 text-xs font-semibold text-brand-600 hover:underline"
              onClick={() => onChange([...value, ...shown.filter((p) => !chosen.has(p.id)).map((p) => ({ project: p.id, fixed: "" }))])}
            >
              Select {q ? "these" : "all"}
            </button>
          )}
        </div>
        <ul className="scrollbar-thin max-h-40 overflow-y-auto p-1.5">
          {shown.length === 0 && <li className="px-2 py-1.5 text-[13px] text-muted">No projects match.</li>}
          {shown.map((p) => (
            <li key={p.id} className="rounded-lg px-2 py-1 hover:bg-field [&>label]:w-full">
              <Checkbox label={p.label} checked={chosen.has(p.id)} onChange={(e) => toggle(p.id, e.target.checked)} />
            </li>
          ))}
        </ul>
      </div>

      {value.length > 0 && (
        <div className="rounded-xl bg-field p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <span>Leave the amount blank to share equally; type an amount to fix that project&rsquo;s part.</span>
            {value.some((r) => r.fixed !== "") && (
              <button type="button" className="font-semibold text-brand-600 hover:underline" onClick={() => onChange(value.map((r) => ({ ...r, fixed: "" })))}>
                Split all equally
              </button>
            )}
          </div>
          <ul className="flex flex-col gap-1.5">
            {value.map((r, i) => (
              <li key={r.project} className="grid grid-cols-[minmax(0,1fr)_6.5rem_5.5rem_2rem] items-center gap-2 text-[13px]">
                <span className="min-w-0 break-words text-ink">{label.get(r.project) ?? "Project"}</span>
                <Input
                  aria-label={`Fixed amount for ${label.get(r.project) ?? "project"}`}
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.01"
                  placeholder="Equal"
                  value={r.fixed}
                  onChange={(e) => setFixed(r.project, e.target.value)}
                  className="h-8 text-right"
                />
                <span className={split.shares[i]?.fixed ? "text-right font-semibold text-ink tabular" : "text-right text-ink-2 tabular"}>{money(split.shares[i]?.amount ?? 0)}</span>
                <button type="button" aria-label={`Remove ${label.get(r.project) ?? "project"}`} onClick={() => toggle(r.project, false)} className="flex size-8 items-center justify-center rounded-lg text-muted hover:bg-white hover:text-danger">
                  <X className="size-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-2 border-t border-line pt-2 text-xs text-ink-2">
            {value.length} project{value.length === 1 ? "" : "s"}
            {split.fixedTotal > 0 && ` · fixed ${money(split.fixedTotal)}`}
            {equal.length > 0 && amount > 0 && ` · equal share ≈ ${money(equal[0].amount)} × ${equal.length}`}
            {` · bill ${money(amount)}`}
          </div>
          {split.over > 0 && <p className="mt-1 text-xs font-medium text-danger">The fixed amounts are {money(split.over)} more than the bill.</p>}
          {split.unallocated > 0 && <p className="mt-1 text-xs font-medium text-warning">{money(split.unallocated)} is not given to any project (stays a company cost).</p>}
        </div>
      )}
      {errors.allocations && <p className="text-xs font-medium text-danger">{errors.allocations}</p>}
    </div>
  );
}
