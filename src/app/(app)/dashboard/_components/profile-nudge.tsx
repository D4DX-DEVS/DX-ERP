import Link from "next/link";
import { ArrowRight, UserRoundPen } from "lucide-react";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { User } from "@/lib/models";
import { getSettings } from "@/lib/settings";
import { loadProfileCompletion } from "@/app/(app)/staff/_lib/completion-data";

const listOf = (items: string[], max = 4) => `${items.slice(0, max).join(" · ")}${items.length > max ? ` and ${items.length - max} more` : ""}`;

/**
 * Shown on a staff member's dashboard until their profile is complete: how far along it is, what is missing, and a
 * link to the checklist on My profile. Employment details are HR's to fill in, so they are called out separately.
 */
export async function ProfileCompletionNudge({ userId }: { userId: string }) {
  const [me] = await db()
    .select({
      _id: User._id,
      personType: User.personType,
      photo: User.photo,
      phone: User.phone,
      whatsapp: User.whatsapp,
      personalEmail: User.personalEmail,
      dob: User.dob,
      gender: User.gender,
      bloodGroup: User.bloodGroup,
      address: User.address,
      emergencyContact: User.emergencyContact,
      department: User.department,
      designation: User.designation,
      joiningDate: User.joiningDate,
      reportingManager: User.reportingManager,
      reportsToSelf: User.reportsToSelf,
      internship: User.internship,
    })
    .from(User)
    .where(eq(User._id, userId))
    .limit(1);
  if (!me) return null;
  const completion = await loadProfileCompletion(me, await getSettings());
  if (completion.pct >= 100) return null;

  const missingIn = (hr: boolean) => completion.sections.filter((s) => (s.key === "employment") === hr).flatMap((s) => s.items.filter((i) => !i.done).map((i) => i.label));
  const yours = missingIn(false);
  const hr = missingIn(true);

  return (
    <Link
      href="/profile#completion"
      className="group flex flex-wrap items-center gap-x-5 gap-y-3 rounded-card border border-[#cddcf8] bg-linear-100 from-[#f1f6ff] to-[#e6efff] p-4 shadow-[0_8px_24px_rgba(36,89,236,0.08)] transition-colors hover:border-brand-200 sm:px-[26px] sm:py-[18px]"
    >
      <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-white text-brand-600 shadow-sm sm:size-14" aria-hidden>
        <UserRoundPen className="size-6" />
      </span>
      <span className="flex min-w-0 flex-[2_1_300px] flex-col gap-1.5">
        <span className="font-display text-base font-bold text-ink sm:text-lg">{yours.length ? "Complete your profile" : "Your part of the profile is done"}</span>
        <span className="text-xs leading-relaxed break-words text-ink-2 sm:text-[13px]">
          {yours.length > 0 ? `Missing: ${listOf(yours)}` : `HR still needs to add: ${listOf(hr)}`}
          {yours.length > 0 && hr.length > 0 ? ` · HR adds your ${listOf(hr, 2).toLowerCase()}` : ""}
        </span>
      </span>
      <span className="flex min-w-0 flex-[1_1_220px] flex-col gap-2">
        <span className="text-[13px] text-ink sm:text-right">
          <b className="tabular">{completion.pct}%</b> · {completion.done} of {completion.total} items
        </span>
        <span className="h-3 overflow-hidden rounded-full bg-white" role="progressbar" aria-valuenow={completion.pct} aria-valuemin={0} aria-valuemax={100} aria-label="Profile completion">
          <span className="block h-full rounded-full bg-linear-to-r from-[#2f6bff] to-[#1747c8]" style={{ width: `${completion.pct}%` }} />
        </span>
      </span>
      {yours.length > 0 && (
        <span className="inline-flex h-11 shrink-0 items-center gap-2 rounded-[10px] bg-brand-gradient px-5 text-[13px] font-semibold text-white shadow-brand group-hover:bg-brand-gradient-hover sm:h-[46px] sm:px-[22px]">
          Finish profile
          <ArrowRight className="size-4" aria-hidden />
        </span>
      )}
    </Link>
  );
}
