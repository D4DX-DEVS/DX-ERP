"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { UserRoundPen, X } from "lucide-react";

/**
 * Reminder on every page for staff whose profile is incomplete (personal details, emergency contact, required documents,
 * education, bank). Hidden on My profile itself. It can be put away for the visit, except while the mandatory emergency
 * contact is missing.
 */
export function ProfileReminder({ pct, missing, emergency }: { pct: number; missing: string[]; emergency: boolean }) {
  const pathname = usePathname();
  const [dismissed, setDismissed] = useState(false);
  // The dashboard has its own "Complete your profile" banner; this strip stays there only for the mandatory emergency contact.
  if (pathname === "/profile" || ((dismissed || pathname === "/dashboard") && !emergency)) return null;
  const shown = missing.slice(0, 3).join(", ");
  return (
    <div className="mx-auto w-full max-w-[1280px] px-4 pt-3 sm:px-6 lg:px-8">
      <div
        role="status"
        className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border px-3 py-2.5 text-xs sm:px-4 sm:text-[13px] ${emergency ? "border-[#f3c2c2] bg-danger-bg text-danger" : "border-[#cddcf8] bg-linear-100 from-[#f1f6ff] to-[#e6efff] text-ink-2"}`}
      >
        <UserRoundPen className="size-[18px] shrink-0" aria-hidden />
        <span className="min-w-0 flex-1 basis-60">
          <strong className="font-semibold">{emergency ? "Add your emergency contact — it is mandatory." : `Your profile is ${pct}% complete.`}</strong>{" "}
          Still missing: {shown}
          {missing.length > 3 ? ` and ${missing.length - 3} more` : ""}.
        </span>
        <Link href="/profile#completion" className="shrink-0 rounded-lg bg-white/70 px-2.5 py-1 font-semibold underline-offset-2 hover:underline">
          Complete profile
        </Link>
        {!emergency && (
          <button type="button" onClick={() => setDismissed(true)} className="shrink-0 rounded-md p-1 hover:bg-black/5" aria-label="Hide until next visit">
            <X className="size-4" aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
}
