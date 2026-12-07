import Link from "next/link";
import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";
import { cn } from "@/lib/cn";
import { BackLink } from "./back-link";

/** Page title block: overline (section), H1, optional description and actions. */
export function PageHeader({
  overline,
  title,
  description,
  actions,
  back,
  className,
}: {
  overline?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  back?: { href: string; label: string };
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-end justify-between gap-3 sm:gap-4", className)}>
      <div className="min-w-0">
        {back && <BackLink href={back.href} label={back.label} className="mb-1" />}
        {overline && !back && <div className="text-xs text-muted sm:text-[13px]">{overline}</div>}
        <h1 className="mt-0.5 font-display text-[22px] leading-tight font-bold tracking-[-0.01em] text-ink sm:mt-1 sm:text-[30px]">{title}</h1>
        {description && <p className="mt-1 max-w-3xl text-[13px] text-muted sm:mt-1.5 sm:text-sm">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Standard content column inside the app shell. */
export function PageBody({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("mx-auto flex w-full max-w-[1280px] flex-col gap-4 px-4 pt-4 pb-24 sm:gap-[22px] sm:px-6 sm:pt-5 md:pb-12 lg:px-8 lg:pt-7", className)}>{children}</div>;
}

/** Shows `short` on phones and `children` from `sm` up (labels that must fit a narrow row). */
export function ShortOnPhone({ short, children }: { short: ReactNode; children: ReactNode }) {
  return (
    <>
      <span className="sm:hidden">{short}</span>
      <span className="max-sm:hidden">{children}</span>
    </>
  );
}

export function StatCard({
  label,
  value,
  sub,
  icon,
  href,
  tone = "default",
  compact = false,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  icon?: ReactNode;
  href?: string;
  tone?: "default" | "alert" | "brand";
  /** Phones: tighter card with a smaller value and no sub-line, so four fit on one row. */
  compact?: boolean;
  className?: string;
}) {
  const body = (
    <>
      {icon && (
        <span
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-xl sm:size-11 [&_svg]:size-5 sm:[&_svg]:size-[22px]",
            tone === "alert" ? "bg-outside-bg text-outside" : "bg-[#e8f0ff] text-brand-600",
            // Phones keep stat cards two (or four) to a row, so the tile only shows from `sm` up.
            "max-sm:hidden",
          )}
          aria-hidden
        >
          {icon}
        </span>
      )}
      <div className={cn("flex min-w-0 flex-1 flex-col", compact && "max-sm:h-full max-sm:justify-between")}>
        <span className={cn("text-xs font-medium text-muted sm:text-[13px]", compact && "max-sm:text-[11px] max-sm:leading-tight")}>{label}</span>
        <div className={cn("mt-1 font-display text-[22px] leading-none font-bold tabular sm:mt-1.5 sm:text-[26px]", compact && "max-sm:text-sm", tone === "alert" ? "text-outside" : "text-ink")}>{value}</div>
        {sub && <div className={cn("mt-1.5 text-[11px] text-muted sm:mt-2 sm:text-xs", compact && "max-sm:hidden")}>{sub}</div>}
      </div>
    </>
  );
  const cls = cn(
    "flex min-w-0 items-center gap-3.5 rounded-card border border-line bg-white p-3 shadow-card sm:p-5",
    compact && "max-sm:items-stretch max-sm:rounded-xl max-sm:p-2",
    href && "transition-colors hover:border-brand-200",
    className,
  );
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export function Progress({ value, tone = "brand", className, size = "md" }: { value: number; tone?: "brand" | "green" | "orange" | "red"; className?: string; size?: "sm" | "md" }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  const color = { brand: "bg-linear-to-r from-[#2f6bff] to-[#1747c8]", green: "bg-linear-to-r from-[#1fa35c] to-[#12b76a]", orange: "bg-chart-2", red: "bg-danger" }[tone];
  return (
    <div className={cn("w-full overflow-hidden rounded-full bg-track", size === "md" ? "h-2" : "h-1", className)} role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}>
      <div className={cn("h-full rounded-full transition-[width]", color)} style={{ width: `${v}%` }} />
    </div>
  );
}

export function EmptyState({ icon, title, description, action, className }: { icon?: ReactNode; title: ReactNode; description?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-2 px-4 py-8 text-center sm:px-6 sm:py-12", className)}>
      {icon && <span className="flex size-12 items-center justify-center rounded-xl bg-[#e8f0ff] text-brand-600">{icon}</span>}
      <div className="text-[15px] font-semibold text-ink">{title}</div>
      {description && <div className="max-w-sm text-[13px] text-muted">{description}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

const ALERT_TONES = {
  info: { cls: "bg-brand-50 text-ink-2 border-brand-100", icon: Info, iconCls: "text-brand-600" },
  success: { cls: "bg-success-bg text-[#0b5c40] border-[#c5ead8]", icon: CheckCircle2, iconCls: "text-success" },
  warning: { cls: "bg-warning-bg text-[#6f4000] border-[#f6dfb2]", icon: AlertTriangle, iconCls: "text-warning" },
  danger: { cls: "bg-danger-bg text-[#8a1b1b] border-[#f6c9c9]", icon: XCircle, iconCls: "text-danger" },
  outside: { cls: "bg-outside-bg text-[#8a2f08] border-[#fcd3bd]", icon: AlertTriangle, iconCls: "text-outside" },
};

export function Alert({ tone = "info", title, children, action, className }: { tone?: keyof typeof ALERT_TONES; title?: ReactNode; children?: ReactNode; action?: ReactNode; className?: string }) {
  const t = ALERT_TONES[tone];
  const Icon = t.icon;
  return (
    <div className={cn("flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-xs leading-relaxed sm:gap-3 sm:px-4 sm:py-3 sm:text-[13px]", t.cls, className)} role={tone === "danger" ? "alert" : "status"}>
      <Icon className={cn("mt-0.5 size-[18px] shrink-0", t.iconCls)} aria-hidden />
      <div className="min-w-0 flex-1">
        {title && <strong className="font-semibold">{title} </strong>}
        {children}
      </div>
      {action}
    </div>
  );
}

/** Small metric used inside cards (e.g. "9 Active"). */
export function MiniStat({ value, label, className }: { value: ReactNode; label: ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0 rounded-xl bg-brand-50 px-3 py-2.5", className)}>
      <div className="font-display text-xl font-bold text-ink tabular">{value}</div>
      <div className="text-xs text-muted">{label}</div>
    </div>
  );
}

export function SectionTitle({ children, action, className }: { children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-center justify-between gap-3", className)}>
      <h2 className="font-display text-[17px] font-semibold text-ink sm:text-lg">{children}</h2>
      {action}
    </div>
  );
}
