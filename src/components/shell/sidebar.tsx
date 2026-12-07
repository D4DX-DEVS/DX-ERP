"use client";

import Image from "next/image";
import Link from "next/link";
import { useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ChevronRight, LogOut } from "lucide-react";
import { cn } from "@/lib/cn";
import type { NavSection } from "@/lib/nav";
import { Avatar } from "@/components/ui/avatar";
import { ConfirmDialog } from "@/components/ui/confirm";
import { NAV_ICONS } from "./nav-icon";
import type { ShellUser } from "./types";

export function isActive(pathname: string, href: string): boolean {
  if (href === "/dashboard") return pathname === "/dashboard";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SignOutButton({ className, label = false }: { className?: string; label?: boolean }) {
  const form = useRef<HTMLFormElement>(null);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  return (
    <form ref={form} action="/api/auth/logout" method="post">
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        pending={pending}
        onConfirm={() => {
          setPending(true);
          form.current?.requestSubmit();
        }}
        title="Sign out?"
        description="You'll be signed out of D4DX ERP on this device. Unsaved changes on open forms will be lost."
        confirmLabel="Sign out"
        tone="danger"
        icon="logout"
        trigger={
          <button type="button" aria-label="Sign out" className={className}>
            <LogOut className="size-[18px]" />
            {label && <span>Sign out</span>}
          </button>
        }
      />
    </form>
  );
}

/** D4DX mark + wordmark in white, for the navy shell. */
function ShellLogo({ priority }: { priority?: boolean }) {
  return (
    <>
      <Image src="/brand/d4dx-mark-white.png" alt="" width={89} height={72} className="h-9 w-auto" priority={priority} />
      <span className="flex flex-col leading-none">
        <span className="font-display text-[21px] font-bold tracking-[0.06em]">D4DX</span>
        <span className="mt-1 text-[10.5px] font-medium tracking-[0.14em] text-navy-soft uppercase">Innovations LLP</span>
      </span>
    </>
  );
}

/** Full navy sidebar (≥1024px). */
export function Sidebar({ sections, user }: { sections: NavSection[]; user: ShellUser }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="sticky top-0 hidden h-dvh w-[248px] shrink-0 flex-col bg-shell px-3.5 pt-6 pb-4 text-white lg:flex">
      <Link href="/dashboard" aria-label="D4DX Innovations LLP home" className="flex items-center gap-3 px-2 pb-3">
        <ShellLogo priority />
      </Link>
      <div className="scrollbar-thin -mx-1 flex flex-1 flex-col gap-0.5 overflow-y-auto px-1 pt-2 [scrollbar-color:rgba(255,255,255,0.15)_transparent]">
        {sections.map((section, si) => (
          <div key={si} className="flex flex-col gap-0.5">
            {section.label && (
              <div className="flex items-center gap-3 px-3 pt-[18px] pb-1.5 text-[11px] font-semibold tracking-[0.1em] text-navy-muted uppercase after:h-px after:flex-1 after:bg-white/18 after:content-['']">
                {section.label}
              </div>
            )}
            {section.items.map((it) => {
              const Icon = NAV_ICONS[it.icon];
              const active = isActive(pathname, it.href);
              return (
                <Link
                  key={it.key}
                  href={it.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-10 shrink-0 items-center gap-3 rounded-[10px] border px-3 text-sm transition-colors",
                    active
                      ? "border-white/35 bg-linear-135 from-[#3a74ff] to-[#1f55e0] font-semibold text-white shadow-[0_6px_16px_rgba(0,0,0,0.25)]"
                      : "border-transparent font-medium text-navy-text hover:bg-white/10 hover:text-white",
                  )}
                >
                  <Icon className="size-[19px] shrink-0" strokeWidth={1.8} />
                  <span className="flex-1 truncate">{it.label}</span>
                  {it.badge ? (
                    <span className={cn("flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold", it.badgeTone === "alert" ? "bg-outside text-white" : "bg-white/16 text-white")}>
                      {it.badge > 99 ? "99+" : it.badge}
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center rounded-[14px] border border-white/18 bg-white/8">
        <Link href="/profile" className="flex min-w-0 flex-1 items-center gap-2.5 rounded-l-[14px] p-3 pr-1.5 hover:bg-white/6">
          <Avatar name={user.name} src={user.photo} size="md" className="bg-white text-brand-600" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm font-semibold">{user.name}</span>
            <span className="truncate text-xs text-navy-soft">{user.title}</span>
          </span>
          <ChevronRight className="size-[18px] shrink-0 text-navy-text" aria-hidden />
        </Link>
        <SignOutButton className="mr-2 flex size-8 shrink-0 items-center justify-center rounded-lg text-navy-text hover:bg-white/10 hover:text-white" />
      </div>
    </nav>
  );
}

/** Icon rail (768–1023px). */
export function Rail({ sections }: { sections: NavSection[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="sticky top-0 hidden h-dvh w-[72px] shrink-0 flex-col items-center gap-1 bg-shell py-4 md:flex lg:hidden">
      <Link href="/dashboard" className="mb-3">
        <Image src="/brand/d4dx-mark-white.png" alt="D4DX" width={89} height={72} className="h-8 w-auto" />
      </Link>
      <div className="scrollbar-thin flex w-full flex-1 flex-col items-center gap-1 overflow-y-auto">
        {sections.flatMap((s) => s.items).map((it) => {
          const Icon = NAV_ICONS[it.icon];
          const active = isActive(pathname, it.href);
          return (
            <Link
              key={it.key}
              href={it.href}
              title={it.label}
              aria-label={it.label}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex size-11 shrink-0 items-center justify-center rounded-xl border",
                active ? "border-white/35 bg-linear-135 from-[#3a74ff] to-[#1f55e0] text-white shadow-[0_6px_16px_rgba(0,0,0,0.25)]" : "border-transparent text-navy-text hover:bg-white/10 hover:text-white",
              )}
            >
              <Icon className="size-5" strokeWidth={1.8} />
              {it.badge ? <span className={cn("absolute top-1 right-1 size-2 rounded-full", it.badgeTone === "alert" ? "bg-outside" : "bg-white/70")} /> : null}
            </Link>
          );
        })}
      </div>
      <SignOutButton className="flex size-10 items-center justify-center rounded-lg text-navy-text hover:bg-white/10 hover:text-white" />
    </nav>
  );
}
