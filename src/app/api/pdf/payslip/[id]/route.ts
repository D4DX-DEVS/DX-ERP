import { eq } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { PayrollRun, Payslip } from "@/lib/models";
import { getSettings } from "@/lib/settings";
import { isObjectId } from "@/lib/validation";
import { pdfResponse } from "@/lib/pdf/base";
import { loadSignImages } from "@/lib/pdf/boxes";
import { periodLabel } from "@/lib/payroll/constants";
import { payslipPdf } from "@/lib/payroll/payslip-pdf";
import { audit } from "@/lib/audit";
import { payslipAccess } from "@/app/(app)/payslips/data";

/** GET /api/pdf/payslip/<id> — payslip PDF for its owner (once paid) and for `payroll.view` users. */
export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("Not signed in", { status: 401 });
  const { id } = await ctx.params;
  if (!isObjectId(id)) return new Response("Not found", { status: 404 });

  const [slip] = await db().select().from(Payslip).where(eq(Payslip._id, id)).limit(1);
  if (!slip) return new Response("Not found", { status: 404 });
  const access = payslipAccess(user, slip);
  if (access === "hidden") return new Response("Not found", { status: 404 });
  if (access === "forbidden") return new Response("You don't have access to this payslip.", { status: 403 });

  const [settings, [run]] = await Promise.all([getSettings(), db().select({ runNo: PayrollRun.runNo }).from(PayrollRun).where(eq(PayrollRun._id, slip.run)).limit(1)]);
  // Only a paid payslip is signed and sealed.
  const sign = slip.status === "paid" ? await loadSignImages(settings.company) : {};
  const doc = payslipPdf(slip, { company: settings.company, footer: settings.documents.payslipFooter, runNo: run?.runNo, sign });

  if (slip.user !== user.id) {
    await audit(user, { action: "access", entity: "payslip", entityId: slip._id, ref: slip.snapshot.name, summary: `Downloaded the ${periodLabel(slip.period)} payslip of ${slip.snapshot.name}` });
  }
  return pdfResponse(doc, `Payslip-${slip.period}-${slip.snapshot.employeeId}.pdf`);
}
