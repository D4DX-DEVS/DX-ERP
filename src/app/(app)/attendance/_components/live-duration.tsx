"use client";

import { Progress } from "@/components/ui/page";
import { useNow } from "@/components/ui/use-now";
import { formatDuration } from "@/lib/time";

/**
 * Minutes passed since `renderedAt` (epoch ms, from the server render) while `running`; 0 until the clock is available,
 * so the first client render matches the server. Every live attendance figure uses this one 15 s clock to stay in step.
 */
export function useLiveMinutes(renderedAt: number, running: boolean): number {
  const now = useNow(15_000);
  return running && now !== null ? Math.max(0, Math.floor((now - renderedAt) / 60_000)) : 0;
}

/** A duration that keeps counting up while `running`. `baseMinutes` is the value at `renderedAt`. */
export function LiveDuration({ baseMinutes, renderedAt, running, className }: { baseMinutes: number; renderedAt: number; running: boolean; className?: string }) {
  const extra = useLiveMinutes(renderedAt, running);
  return <span className={className}>{formatDuration(baseMinutes + extra)}</span>;
}

/** Progress of worked time against `target` minutes, growing while `running`. `baseMinutes` is the value at `renderedAt`. */
export function LiveProgress({ baseMinutes, target, renderedAt, running, className }: { baseMinutes: number; target: number; renderedAt: number; running: boolean; className?: string }) {
  const extra = useLiveMinutes(renderedAt, running);
  return <Progress value={target > 0 ? ((baseMinutes + extra) / target) * 100 : 0} tone="green" className={className} />;
}
