import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * Underlined tab strip driven by URLs (works in Server Components). Tabs with an `icon` show only the icon
 * on phones (label kept for screen readers) and share the width equally, so long tab lists stay on one row.
 */
export function LinkTabs({ items, className }: { items: { href: string; label: ReactNode; icon?: ReactNode; active?: boolean; count?: number | string }[]; className?: string }) {
  return (
    <nav className={cn("-mb-px flex flex-wrap gap-x-1 border-b border-line", className)} aria-label="Sections">
      {items.map((item) => {
        const countClass = cn("rounded-full font-semibold tabular", item.active ? "bg-brand-100 text-brand-600" : "bg-track text-tone-gray");
        return (
          <Link
            key={item.href}
            href={item.href}
            scroll={false}
            aria-current={item.active ? "page" : undefined}
            className={cn(
              "flex h-10 shrink-0 items-center gap-1.5 border-b-2 px-2.5 text-[13px] font-medium whitespace-nowrap transition-colors sm:h-11 sm:gap-2 sm:px-3 sm:text-sm",
              item.icon && "relative max-sm:min-w-0 max-sm:flex-1 max-sm:justify-center max-sm:px-1",
              item.active ? "border-brand-600 font-semibold text-brand-600" : "border-transparent text-muted hover:text-ink",
            )}
          >
            {item.icon && (
              <span className="relative sm:hidden" aria-hidden>
                {item.icon}
                {item.count !== undefined && <span className={cn(countClass, "absolute -top-1.5 left-3 px-1 text-[10px] leading-4")}>{item.count}</span>}
              </span>
            )}
            <span className={cn(item.icon && "max-sm:sr-only")}>{item.label}</span>
            {item.count !== undefined && <span className={cn(countClass, "px-1.5 py-0.5 text-[11px]", item.icon && "max-sm:sr-only")}>{item.count}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

/** Segmented control (design: "My day / Organisation" pills — blue when active). */
export function Segmented({ items, className }: { items: { href: string; label: ReactNode; active?: boolean }[]; className?: string }) {
  return (
    <div role="group" className={cn("inline-flex max-w-full flex-wrap gap-1.5 sm:gap-2", className)}>
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          scroll={false}
          aria-current={item.active ? "true" : undefined}
          className={cn(
            "flex h-8 items-center rounded-[10px] px-3 text-xs font-semibold whitespace-nowrap transition-colors sm:h-9 sm:px-[18px] sm:text-sm",
            item.active ? "bg-brand-500 text-white" : "bg-segment text-ink-2 hover:bg-line-strong hover:text-ink",
          )}
        >
          {item.label}
        </Link>
      ))}
    </div>
  );
}
