import { eq } from "drizzle-orm";
import { can, getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { PayrollRun, Payslip } from "@/lib/models";
import { getSettings } from "@/lib/settings";
import { isObjectId } from "@/lib/validation";
import { pdfResponse } from "@/lib/pdf/base";
import { payrollReportPdf } from "@/lib/payroll/report-pdf";

/** GET /api/pdf/payroll/<id> — printable payroll report for one run (requires `payroll.view`). */
export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("Not signed in", { status: 401 });
  if (!can(user, "payroll.view")) return new Response("You don't have access to payroll.", { status: 403 });
  const { id } = await ctx.params;
  if (!isObjectId(id)) return new Response("Not found", { status: 404 });

  const [[run], payslips, settings] = await Promise.all([
    db()
      .select({
        runNo: PayrollRun.runNo,
        period: PayrollRun.period,
        kind: PayrollRun.kind,
        status: PayrollRun.status,
        workingDays: PayrollRun.workingDays,
        preparedByName: PayrollRun.preparedByName,
        createdAt: PayrollRun.createdAt,
        verifiedByName: PayrollRun.verifiedByName,
        verifiedAt: PayrollRun.verifiedAt,
        approvedByName: PayrollRun.approvedByName,
        approvedAt: PayrollRun.approvedAt,
      })
      .from(PayrollRun)
      .where(eq(PayrollRun._id, id))
      .limit(1),
    db()
      .select({
        kind: Payslip.kind,
        snapshot: Payslip.snapshot,
        workingDays: Payslip.workingDays,
        payableDays: Payslip.payableDays,
        lopDays: Payslip.lopDays,
        gross: Payslip.gross,
        totalDeductions: Payslip.totalDeductions,
        net: Payslip.net,
      })
      .from(Payslip)
      .where(eq(Payslip.run, id)),
    getSettings(),
  ]);
  if (!run) return new Response("Not found", { status: 404 });

  const { doc, filename } = await payrollReportPdf(run, payslips, settings);
  return pdfResponse(doc, filename);
}
