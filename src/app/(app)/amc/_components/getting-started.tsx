import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { cn } from "@/lib/cn";

export interface SetupStep {
  title: string;
  text: string;
  done: boolean;
  optional?: boolean;
  /** Left out when the person cannot do this step themselves. */
  href?: string;
  action?: string;
}

/** First-run checklist for the AMC module: shown until the required steps are done. */
export function GettingStarted({ steps }: { steps: SetupStep[] }) {
  const doneCount = steps.filter((s) => s.done).length;
  return (
    <section aria-label="Getting started" className="rounded-card border border-line bg-white p-4 shadow-card sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-semibold text-ink">Getting started with AMCs</h2>
        <span className="text-xs font-semibold text-muted">
          {doneCount} of {steps.length} done
        </span>
      </div>
      <p className="mt-0.5 text-[13px] text-muted">Set these up once. After that, preparing an AMC for a client takes a few minutes.</p>
      <ol className="mt-3 flex flex-col divide-y divide-line-soft">
        {steps.map((s, i) => (
          <li key={s.title} className="flex items-start gap-3 py-2.5">
            <span
              className={cn(
                "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold",
                s.done ? "bg-success text-white" : "border-2 border-line-strong text-muted",
              )}
            >
              {s.done ? <Check className="size-3.5" aria-hidden /> : i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className={cn("text-sm font-semibold", s.done ? "text-muted line-through decoration-line-strong" : "text-ink")}>
                {s.title}
                {s.optional && <span className="ml-1.5 text-xs font-normal text-muted no-underline">(optional)</span>}
              </p>
              {!s.done && <p className="text-[13px] text-ink-2">{s.text}</p>}
            </div>
            {!s.done && s.href && (
              <Link href={s.href} className="flex shrink-0 items-center gap-1 self-center text-[13px] font-semibold text-brand-600 hover:text-brand-800">
                {s.action ?? "Start"}
                <ArrowRight className="size-3.5" aria-hidden />
              </Link>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
