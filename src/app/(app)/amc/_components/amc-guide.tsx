import Link from "next/link";
import { ArrowRight, Check, Lightbulb, X } from "lucide-react";
import type { IAmc } from "@/lib/models/amc";
import { cn } from "@/lib/cn";
import { addDays, fmtDate } from "@/lib/time";

/*
 * Where an AMC is in its life and what to do next, in plain words, for people who do not know the workflow.
 * Never mentions margins or costs (it is shown to everyone who can open the AMC).
 */

const STEPS = ["Prepare", "With client", "Accepted", "Running"] as const;

function stepOf(status: IAmc["status"]): { at: number; failed?: string } {
  switch (status) {
    case "draft":
      return { at: 0 };
    case "sent":
    case "negotiation":
      return { at: 1 };
    case "accepted":
      return { at: 2 };
    case "active":
      return { at: 3 };
    case "rejected":
      return { at: 1, failed: "Rejected" };
    case "terminated":
      return { at: 3, failed: "Ended" };
  }
}

interface Next {
  title: string;
  text: string;
  /** `newTab` for the PDF (a download, not a page in the app). */
  link?: { href: string; label: string; newTab?: boolean };
}

function nextStep(a: AmcGuideProps): Next {
  const { amc, clientName, today } = a;
  const tab = (t: string) => `/amc/${amc._id}?tab=${t}`;
  const pdf = (label: string) => ({ href: `/api/pdf/amc/${amc._id}/contract`, label, newTab: true });
  switch (amc.status) {
    case "draft":
      if (a.needsApproval)
        return a.canApprove
          ? { title: "Approve the price, then finalise it", text: "The price leaves less profit than the company minimum. Click Approve margin if that is acceptable, or Edit to change the prices." }
          : { title: "Waiting for price approval", text: "The price leaves less profit than the company minimum, so a manager must approve it before it can be finalised. You can still change the prices with Edit." };
      return {
        title: "Check the PDF, then finalise it",
        text: "Open the draft PDF to read the AMC exactly as the client will. When it is right, click Finalise for client: the PDF loses its DRAFT mark and gets the company seal and signature, ready to print and hand over.",
        link: pdf("Open the draft PDF"),
      };
    case "sent":
      if (amc.validUntil && amc.validUntil < today)
        return { title: "The quotation has expired", text: `It was valid until ${fmtDate(amc.validUntil)}. Click Edit, set a new “Quotation valid until” date, then finalise it again.` };
      return {
        title: `Give the AMC to ${clientName} to sign`,
        text: `Download the PDF, print it and hand it over. When the signed copy comes back, click Record signed copy and upload a scan of it. If they ask for changes, click Edit and finalise the new version.${amc.validUntil ? ` The quotation is valid until ${fmtDate(amc.validUntil)}.` : ""}`,
        link: pdf("Download the PDF"),
      };
    case "negotiation":
      return { title: "Make the changes the client asked for", text: "Click Edit to change prices, services or terms, then Finalise for client again. Every earlier version is kept in History." };
    case "accepted":
      return {
        title: `Starts on ${fmtDate(amc.startDate)}`,
        text: `${amc.acceptance ? `Accepted by ${amc.acceptance.name} on ${fmtDate(amc.acceptance.at)}. ` : ""}It becomes active by itself on the start date. Invoices are drafted automatically ${a.leadDays} days before each is due.`,
        link: { href: tab("schedule"), label: "See the billing schedule" },
      };
    case "active": {
      const next = amc.instalments.find((i) => !i.invoice);
      if (!next) return { title: "All instalments are invoiced", text: `The AMC runs until ${fmtDate(amc.endDate)}. Plan the renewal before then; the contract will remind you.` };
      const drafted = addDays(next.dueOn, -a.leadDays);
      return {
        title: `Next invoice: instalment ${next.seq} of ${amc.instalments.length}, due ${fmtDate(next.dueOn)}`,
        text:
          drafted <= today
            ? "It is due now: it will be drafted automatically within the hour, or create it yourself from the Schedule tab. Finance then checks and issues it."
            : `A draft invoice is created automatically on ${fmtDate(drafted)}. Finance then checks and issues it. You can also create it early from the Schedule tab.`,
        link: { href: tab("schedule"), label: "Open the schedule" },
      };
    }
    case "rejected":
      return { title: "Closed: the client did not accept", text: "Nothing more to do. To try again, prepare a new AMC for this client." };
    case "terminated":
      return { title: "This AMC has ended", text: "No more invoices are created. Invoices already raised are not changed." };
  }
}

export interface AmcGuideProps {
  amc: Pick<IAmc, "_id" | "status" | "validUntil" | "startDate" | "endDate" | "acceptance" | "instalments">;
  clientName: string;
  today: string;
  needsApproval: boolean;
  canApprove: boolean;
  leadDays: number;
}

export function AmcGuide(props: AmcGuideProps) {
  const { at, failed } = stepOf(props.amc.status);
  const next = nextStep(props);
  return (
    <section aria-label="Progress" className="rounded-card border border-line bg-white p-4 shadow-card sm:p-5">
      <ol className="flex items-start">
        {STEPS.map((label, i) => {
          const done = i < at || (i === at && !failed && props.amc.status === "active");
          const current = i === at;
          const bad = current && failed;
          return (
            <li key={label} className="flex min-w-0 flex-1 flex-col items-center gap-1.5 text-center">
              <div className="flex w-full items-center">
                <span className={cn("h-0.5 flex-1", i === 0 ? "invisible" : i <= at ? "bg-brand-500" : "bg-line")} />
                <span
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold",
                    bad ? "border-danger bg-danger text-white" : done ? "border-brand-500 bg-brand-500 text-white" : current ? "border-brand-500 bg-white text-brand-600" : "border-line-strong bg-white text-subtle",
                  )}
                  aria-current={current ? "step" : undefined}
                >
                  {bad ? <X className="size-4" aria-hidden /> : done ? <Check className="size-4" aria-hidden /> : i + 1}
                </span>
                <span className={cn("h-0.5 flex-1", i === STEPS.length - 1 ? "invisible" : i < at ? "bg-brand-500" : "bg-line")} />
              </div>
              <span className={cn("px-1 text-[11px] leading-tight font-semibold sm:text-xs", bad ? "text-danger" : current ? "text-ink" : i < at ? "text-ink-2" : "text-subtle")}>
                {bad ? failed : label}
              </span>
            </li>
          );
        })}
      </ol>
      <div className="mt-4 flex items-start gap-3 rounded-xl bg-brand-50 px-3.5 py-3">
        <Lightbulb className="mt-0.5 size-[18px] shrink-0 text-brand-600" aria-hidden />
        <div className="min-w-0 flex-1 text-[13px] leading-relaxed">
          <p className="font-semibold text-ink">
            <span className="text-brand-700">What to do next: </span>
            {next.title}
          </p>
          <p className="text-ink-2">{next.text}</p>
          {next.link &&
            (next.link.newTab ? (
              <a href={next.link.href} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 font-semibold text-brand-600 hover:text-brand-800">
                {next.link.label}
                <ArrowRight className="size-3.5" aria-hidden />
              </a>
            ) : (
              <Link href={next.link.href} className="mt-1 inline-flex items-center gap-1 font-semibold text-brand-600 hover:text-brand-800">
                {next.link.label}
                <ArrowRight className="size-3.5" aria-hidden />
              </Link>
            ))}
        </div>
      </div>
    </section>
  );
}
