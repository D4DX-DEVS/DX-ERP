import { audit } from "@/lib/audit";
import { getCurrentUser } from "@/lib/auth/session";
import { codeViews } from "@/lib/domain/attendance-codes";
import { exportResponse, type ExportColumn } from "@/lib/export";
import { pdfResponse } from "@/lib/pdf/base";
import { idParam, param, type SearchParams } from "@/lib/query";
import { getSettings } from "@/lib/settings";
import { addMonths, fmtDate, monthKey, todayKey } from "@/lib/time";
import { attendanceAccess } from "../../_lib/access";
import { currentTime } from "../../_lib/clock";
import { musterRows } from "../../_lib/muster";
import { musterPdf, musterXlsx } from "../../_lib/muster-export";
import { validMonthParam } from "../../_lib/params";
import { loadSummary } from "../../_lib/register";
import { updateMusterRows, type UpdateDayState, type UpdateMusterRow } from "../../_lib/update-muster";

const UPDATE_MARK: Record<UpdateDayState, string> = { done: "✓", missed: "✗", pending: "…", leave: "L", absent: "A", off: "–", upcoming: "" };

/** Muster roll download (XLSX / PDF) for HR and admins: every person matching the page's filters, not just one page. */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("Please sign in.", { status: 401 });
  const access = await attendanceAccess(user);
  if (!access.viewAll) return new Response("Only HR and admins can download the muster roll.", { status: 403 });

  const sp: SearchParams = Object.fromEntries(new URL(request.url).searchParams.entries());
  const format = param(sp, "format");
  const updates = param(sp, "view") === "updates";
  if (updates ? format !== "xlsx" && format !== "csv" : format !== "xlsx" && format !== "pdf") return new Response("Unknown export format.", { status: 400 });
  const thisMonth = monthKey(currentTime());
  const requested = validMonthParam(sp, "month") ?? thisMonth;
  const month = requested > addMonths(thisMonth, 1) ? addMonths(thisMonth, 1) : requested;
  const q = param(sp, "q");
  const dept = idParam(sp, "dept");

  const [{ rows, departments, monthDays }, settings] = await Promise.all([
    loadSummary(access, { month, q, dept, selfId: access.staff ? user._id : undefined }),
    getSettings(),
  ]);
  const monthName = fmtDate(`${month}-01`, "MMMM yyyy");
  const subtitle = [q && `search "${q}"`, dept && `department ${departments.find((d) => d.id === dept)?.name ?? ""}`].filter(Boolean).join(", ") || undefined;

  if (updates) {
    // Daily-updates muster roll: ✓ posted, ✗ missed working day, L leave, A absent, – off.
    const grid = await updateMusterRows(rows, month, settings, todayKey());
    await audit(user, { action: "export", entity: "attendance", ref: month, summary: `Downloaded the daily-updates muster roll for ${monthName} (${rows.length} people, ${format.toUpperCase()})` });
    const columns: ExportColumn<UpdateMusterRow>[] = [
      { header: "Name", value: (r) => r.name, width: 26 },
      { header: "Designation", value: (r) => r.designation, width: 20 },
      { header: "Last working day", value: (r) => (r.lastWorkingDay ? fmtDate(r.lastWorkingDay) : ""), width: 14 },
      ...monthDays.map((d, i): ExportColumn<UpdateMusterRow> => ({ header: d.date.slice(8), value: (r) => (r.days[i] ? UPDATE_MARK[r.days[i]!.state] : ""), width: 4 })),
      { header: "Posted", value: (r) => r.totals.done, type: "number", width: 8 },
      { header: "Missed", value: (r) => r.totals.missed, type: "number", width: 8 },
      { header: "Rate %", value: (r) => (r.totals.expected ? Math.round((r.totals.done * 100) / r.totals.expected) : ""), type: "number", width: 8 },
    ];
    return exportResponse({
      title: `Daily updates muster roll · ${monthName}`,
      filename: `daily-updates-muster-${month}`,
      subtitle: ["✓ posted · ✗ missed · L leave · A absent · – weekly off / holiday", subtitle].filter(Boolean).join(" · "),
      columns,
      rows: grid,
      format: format as "xlsx" | "csv",
    });
  }

  const { balances, rows: grid } = await musterRows(rows, settings, todayKey());
  await audit(user, { action: "export", entity: "attendance", ref: month, summary: `Downloaded the muster roll for ${monthName} (${rows.length} people, ${format.toUpperCase()})` });

  const sheet = {
    company: settings.company.name,
    month: monthName,
    monthLabel: `01 – ${monthDays.length} ${monthName}`,
    subtitle,
    days: monthDays.map((d) => ({ day: d.date.slice(8), dow: fmtDate(d.date, "EEE").toUpperCase(), off: !d.working })),
    balances,
    rows: grid,
    codes: codeViews(settings.attendanceCodes),
  };
  const filename = `muster-roll-${month}`;

  if (format === "pdf") return pdfResponse(musterPdf(sheet, settings.company), `${filename}.pdf`, false);
  return new Response(await musterXlsx(sheet), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}.xlsx"`,
      "Cache-Control": "private, no-store",
    },
  });
}
