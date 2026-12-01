import { and, asc, gte, lte } from "drizzle-orm";
import { audit } from "@/lib/audit";
import { can, getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { Bill, Project } from "@/lib/models";
import { inList } from "@/lib/sql";
import { usdInrRate } from "@/lib/fx";
import { pdfResponse } from "@/lib/pdf/base";
import { monthParam, param, type SearchParams } from "@/lib/query";
import { getSettings } from "@/lib/settings";
import { addMonths, fmtDate, monthKey, monthRange } from "@/lib/time";
import { sumBills } from "../money";
import { billsReportPdf } from "../report-pdf";

/** Monthly company-bills report (PDF) in rupees (default) or `?currency=USD`. */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("Please sign in.", { status: 401 });
  if (!can(user, "bills.manage")) return new Response("You don't have access to company bills.", { status: 403 });

  const sp: SearchParams = Object.fromEntries(new URL(request.url).searchParams.entries());
  const month = monthParam(sp, "month") ?? monthKey();
  const range = monthRange(month);
  const prev = monthRange(addMonths(month, -1));
  const wantsUsd = param(sp, "currency") === "USD";

  const [settings, rows, previous, fx] = await Promise.all([
    getSettings(),
    db()
      .select({ date: Bill.date, name: Bill.name, category: Bill.category, currency: Bill.currency, amount: Bill.amount, rate: Bill.rate, amountInr: Bill.amountInr, notes: Bill.notes, attachments: Bill.attachments, allocations: Bill.allocations })
      .from(Bill)
      .where(and(gte(Bill.date, range.from), lte(Bill.date, range.to)))
      .orderBy(asc(Bill.date), asc(Bill.createdAt))
      .limit(1000),
    db()
      .select({ currency: Bill.currency, amount: Bill.amount, amountInr: Bill.amountInr })
      .from(Bill)
      .where(and(gte(Bill.date, prev.from), lte(Bill.date, prev.to)))
      .limit(1000),
    wantsUsd ? usdInrRate() : Promise.resolve(null),
  ]);
  // A dollar report needs a rate for the rupee bills; without one it falls back to rupees.
  const view = wantsUsd && fx ? "USD" : "INR";
  const usdRate = fx?.rate ?? null;

  const projectIds = [...new Set(rows.flatMap((r) => r.allocations.map((a) => a.project)))];
  const projects = projectIds.length ? await db().select({ _id: Project._id, projectNo: Project.projectNo, title: Project.title }).from(Project).where(inList(Project._id, projectIds)) : [];
  const projectLabels = new Map(projects.map((p) => [p._id, `${p.projectNo} - ${p.title}`]));

  const monthLabel = fmtDate(range.from, "MMMM yyyy");
  const doc = billsReportPdf({ company: settings.company, month, rows, prevTotal: sumBills(previous, view, usdRate), preparedBy: user.name, view, usdRate, projectLabels });
  await audit(user, { action: "export", entity: "bill", ref: month, summary: `Downloaded the expense report for ${monthLabel} (${rows.length} bills, ${view})` });
  return pdfResponse(doc, `expense-report-${month}${view === "USD" ? "-usd" : ""}.pdf`, false);
}
