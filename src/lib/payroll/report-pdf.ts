import "server-only";
import type { jsPDF } from "jspdf";
import type { AppSettings } from "@/lib/config-defaults";
import type { IPayrollRun, IPayslip } from "@/lib/models";
import { round2 } from "@/lib/format";
import { fmtDate } from "@/lib/time";
import { createDoc, finalize, heading, paragraph, pdfAmount, pdfMoney, PDF_COLORS, pdfText, table, type BrandedDoc } from "@/lib/pdf/base";
import { boxPair, ensureSpace, loadSignImages, signatureBlock, wordsAndTotals } from "@/lib/pdf/boxes";
import { periodLabel } from "./constants";
import { rupeesInWords } from "./words";

/** The run fields the report prints. `kind` is a plain string: runs may be "salary", "stipend" or "all" (both). */
export type PayrollReportRun = Pick<
  IPayrollRun,
  "runNo" | "period" | "status" | "workingDays" | "preparedByName" | "createdAt" | "verifiedByName" | "verifiedAt" | "approvedByName" | "approvedAt"
> & { kind: string };

/** The payslip fields the report prints. */
export type PayrollReportPayslip = Pick<IPayslip, "kind" | "snapshot" | "workingDays" | "payableDays" | "lopDays" | "gross" | "totalDeductions" | "net">;

const RUN_KIND_LABEL: Record<string, string> = { salary: "Salary", stipend: "Stipend", all: "Salary & stipend" };
const RUN_STATUS_LABEL: Record<IPayrollRun["status"], string> = { draft: "Draft", verified: "Verified", approved: "Approved", paid: "Paid", cancelled: "Cancelled" };
const SECTIONS = [
  { kind: "salary", title: "Salaries" },
  { kind: "stipend", title: "Stipends" },
] as const;

function totalsOf(slips: PayrollReportPayslip[]) {
  const sum = (pick: (s: PayrollReportPayslip) => number) => round2(slips.reduce((n, s) => n + pick(s), 0));
  return { count: slips.length, gross: sum((s) => s.gross), deductions: sum((s) => s.totalDeductions), net: sum((s) => s.net) };
}

/** "28 / 30", or "28 / 30 (LOP 2)" when pay was lost. */
function paidDays(s: PayrollReportPayslip): string {
  const days = `${round2(s.payableDays)} / ${round2(s.workingDays)}`;
  return s.lopDays > 0 ? `${days} (LOP ${round2(s.lopDays)})` : days;
}

/** "Name - 5 Dec 2026"; left out (undefined) when nobody did the step. */
function byAndDate(name: string | null, at: Date | null): string | undefined {
  if (!name) return undefined;
  return at ? `${name} - ${fmtDate(at)}` : name;
}

/** One section: heading, the table of payslips of one kind sorted by name, and its total row. Returns the y below it. */
function kindSection(b: BrandedDoc, y: number, title: string, slips: PayrollReportPayslip[]): number {
  const { doc } = b;
  const rightX = b.width - b.margin;
  const rows = [...slips].sort((a, c) => a.snapshot.name.localeCompare(c.snapshot.name));
  const t = totalsOf(rows);

  y = heading(b, title, ensureSpace(b, y, 30));
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...PDF_COLORS.muted);
  doc.text("All amounts in Indian Rupees (Rs.)", rightX, y - 1.5, { align: "right" });

  // The employee code goes on the line under the name; it is drawn muted in `didDrawCell` (same technique as the invoice descriptions).
  const codeLines = new Map<number, { lines: string[]; offset: number }>();
  const right = (content: string) => ({ content, styles: { halign: "right" as const } });
  return (
    table(b, {
      startY: y,
      head: [["Sl. No.", "Employee", "Designation", "Paid Days", "Gross", "Deductions", "Net"]],
      body: rows.map((s, idx) => [
        String(idx + 1),
        s.snapshot.employeeId ? `${s.snapshot.name}\n${s.snapshot.employeeId}` : s.snapshot.name,
        s.snapshot.designation ?? "",
        paidDays(s),
        pdfAmount(s.gross),
        pdfAmount(s.totalDeductions),
        pdfAmount(s.net),
      ]),
      foot: [[{ content: "Total", colSpan: 4, styles: { halign: "right" } }, right(pdfAmount(t.gross)), right(pdfAmount(t.deductions)), right(pdfAmount(t.net))]],
      // These replace the helper's styles, so they repeat its colours (same values as the invoice line-items table).
      styles: { font: "helvetica", fontSize: 8, cellPadding: 1.8, valign: "top", textColor: PDF_COLORS.ink, lineColor: PDF_COLORS.line, lineWidth: 0.2 },
      headStyles: { fontSize: 7.5, valign: "middle", halign: "center", fillColor: PDF_COLORS.field, textColor: PDF_COLORS.muted, fontStyle: "bold", lineColor: PDF_COLORS.line },
      columnStyles: {
        0: { halign: "center", cellWidth: 10 },
        2: { cellWidth: 34 },
        3: { halign: "center", cellWidth: 26 },
        4: { halign: "right", cellWidth: 23 },
        5: { halign: "right", cellWidth: 23 },
        6: { halign: "right", cellWidth: 24 },
      },
      showFoot: "lastPage",
      // A row stays on one page, so its name and code lines can be told apart below.
      rowPageBreak: "avoid",
      willDrawCell: (data) => {
        const slip = data.section === "body" && data.column.index === 1 ? rows[data.row.index] : undefined;
        if (!slip?.snapshot.employeeId) return;
        // The same wrapping autotable used for the whole cell, applied to the name alone, gives the number of name lines.
        const k = doc.internal.scaleFactor;
        const nameLines = doc.splitTextToSize(pdfText(slip.snapshot.name), data.cell.width - data.cell.padding("horizontal") + 1 / k, {
          fontSize: data.cell.styles.fontSize,
        }) as string[];
        codeLines.set(data.row.index, { lines: data.cell.text.slice(nameLines.length), offset: nameLines.length });
        data.cell.text = data.cell.text.slice(0, nameLines.length);
      },
      didDrawCell: (data) => {
        const d = data.section === "body" && data.column.index === 1 ? codeLines.get(data.row.index) : undefined;
        if (!d || d.lines.length === 0) return;
        // Mirrors autotable's own text placement (top-aligned, left), continuing below the name lines.
        const k = doc.internal.scaleFactor;
        const size = data.cell.styles.fontSize / k;
        const lineH = size * doc.getLineHeightFactor();
        const pos = data.cell.getTextPos();
        doc.setTextColor(...PDF_COLORS.muted);
        doc.text(d.lines, pos.x, pos.y + size * (2 - 1.15) + d.offset * lineH);
      },
    }) + 6
  );
}

/**
 * The printable payroll report: run details and summary, one table of payslips per kind present (salaries, then stipends),
 * the net total in words and the company signature (not on drafts or cancelled runs). Does no database access; the caller loads
 * the run, its payslips and the settings and checks access.
 */
export async function payrollReportPdf(
  run: PayrollReportRun,
  payslips: PayrollReportPayslip[],
  settings: AppSettings,
): Promise<{ doc: jsPDF; filename: string }> {
  const b = createDoc({ title: "PAYROLL REPORT", company: settings.company, meta: [run.runNo, periodLabel(run.period)] });
  const { doc } = b;

  const all = totalsOf(payslips);
  const groups = SECTIONS.map((s) => ({ ...s, slips: payslips.filter((p) => p.kind === s.kind) })).filter((g) => g.slips.length > 0);

  // --- run details / summary -----------------------------------------------------------------------------
  let y = boxPair(
    b,
    b.y,
    {
      title: "PAYROLL DETAILS",
      labelW: 28,
      rows: [
        { label: "Run no.", value: run.runNo, bold: true },
        { label: "Period", value: periodLabel(run.period) },
        { label: "Kind", value: RUN_KIND_LABEL[run.kind] ?? run.kind },
        { label: "Status", value: RUN_STATUS_LABEL[run.status] },
        { label: "Pay-basis days", value: run.workingDays > 0 ? String(round2(run.workingDays)) : undefined },
        { label: "Prepared by", value: byAndDate(run.preparedByName, run.createdAt) },
        { label: "Verified by", value: byAndDate(run.verifiedByName, run.verifiedAt) },
        { label: "Approved by", value: byAndDate(run.approvedByName, run.approvedAt) },
      ],
    },
    {
      title: "SUMMARY",
      labelW: 28,
      rows: [
        { label: "Headcount", value: String(all.count) },
        { label: "Gross", value: pdfMoney(all.gross) },
        { label: "Deductions", value: pdfMoney(all.deductions) },
        { label: "Net payable", value: pdfMoney(all.net), bold: true },
        // Runs with both kinds also show each kind's net.
        ...(groups.length > 1 ? groups.map((g) => ({ label: `${g.kind === "salary" ? "Salary" : "Stipend"} net`, value: pdfMoney(totalsOf(g.slips).net) })) : []),
      ],
    },
  );

  // --- payslips, one section per kind ------------------------------------------------------------------------
  if (groups.length === 0) y = paragraph(b, "This run has no payslips.", y, { size: 8.5, color: PDF_COLORS.muted });
  for (const g of groups) y = kindSection(b, y, g.title, g.slips);

  // --- amount in words / totals ----------------------------------------------------------------------------
  y = wordsAndTotals(b, y, rupeesInWords(all.net), [
    ["Gross total", pdfMoney(all.gross)],
    ["Deductions", pdfMoney(all.deductions)],
    ["Net payable", pdfMoney(all.net), true],
  ]);

  // --- signature from Configuration (not on runs that are not final) ---------------------------------------------
  const unsigned = run.status === "draft" || run.status === "cancelled";
  signatureBlock(b, y, settings.company.legalName || settings.company.name, unsigned ? {} : await loadSignImages(settings.company, ["signature"]));

  finalize(b, run.status === "draft" || run.status === "verified" ? "Draft - not final until approved" : "This is a computer-generated payroll report");
  return { doc, filename: `${run.runNo}-${run.period}.pdf` };
}
