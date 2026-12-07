import "server-only";
import type { jsPDF } from "jspdf";
import type { UserOptions } from "jspdf-autotable";
import type { AppSettings } from "@/lib/config-defaults";
import type { IPayrollRun, IPayslip } from "@/lib/models";
import { round2 } from "@/lib/format";
import { createDoc, finalize, heading, paragraph, pdfAmount, PDF_COLORS, pdfText, table, type BrandedDoc } from "@/lib/pdf/base";
import { ensureSpace, loadSignImages, signatureBlock, type SignImages } from "@/lib/pdf/boxes";
import { periodLabel } from "./constants";
import { rupeesInWords } from "./words";

/** The run fields the report prints. `kind` is a plain string: runs may be "salary", "stipend" or "all" (both). */
export type PayrollReportRun = Pick<IPayrollRun, "runNo" | "period" | "status"> & { kind: string };

/** The payslip fields the report prints. */
export type PayrollReportPayslip = Pick<IPayslip, "kind" | "snapshot" | "workingDays" | "payableDays" | "lopDays" | "gross" | "totalDeductions" | "net">;

const RUN_KIND_LABEL: Record<string, string> = { salary: "Salary", stipend: "Stipend", all: "Salary & stipend" };
const RUN_STATUS_LABEL: Record<IPayrollRun["status"], string> = { draft: "Draft", verified: "Verified", approved: "Approved", paid: "Paid", cancelled: "Cancelled" };
const SECTIONS = [
  { kind: "salary", title: "Salaries" },
  { kind: "stipend", title: "Stipends" },
] as const;

/**
 * Table density, tried in order until the report fits on one page: the employee code under the name, then tighter
 * rows, then one line per person (the code in a column of its own, long text cut short).
 */
const DENSITIES = [
  { fontSize: 8, padding: 1.6, oneLine: false },
  { fontSize: 7.4, padding: 1.1, oneLine: false },
  { fontSize: 6.8, padding: 0.7, oneLine: true },
] as const;
type Density = (typeof DENSITIES)[number];

function totalsOf(slips: PayrollReportPayslip[]) {
  const sum = (pick: (s: PayrollReportPayslip) => number) => round2(slips.reduce((n, s) => n + pick(s), 0));
  return { count: slips.length, gross: sum((s) => s.gross), deductions: sum((s) => s.totalDeductions), net: sum((s) => s.net) };
}

/** "28 / 30", or "28 / 30 (LOP 2)" when pay was lost. */
function paidDays(s: PayrollReportPayslip): string {
  const days = `${round2(s.payableDays)} / ${round2(s.workingDays)}`;
  return s.lopDays > 0 ? `${days} (LOP ${round2(s.lopDays)})` : days;
}

/** One slim shaded strip of label / value cells (the run summary). Returns the y below it. */
function summaryStrip(b: BrandedDoc, y: number, cells: [label: string, value: string, strong?: boolean][]): number {
  const { doc } = b;
  const x0 = b.margin;
  const w = b.width - b.margin * 2;
  const h = 12;
  const cw = w / cells.length;
  doc.setFillColor(...PDF_COLORS.field);
  doc.setDrawColor(...PDF_COLORS.line);
  doc.setLineWidth(0.2);
  doc.roundedRect(x0, y, w, h, 2, 2, "FD");
  cells.forEach(([label, value, strong], i) => {
    const x = x0 + i * cw;
    if (i > 0) doc.line(x, y + 2.5, x, y + h - 2.5);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(...PDF_COLORS.muted);
    doc.text(pdfText(label), x + 3.5, y + 4.8);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(...(strong ? PDF_COLORS.brand : PDF_COLORS.ink));
    doc.text(pdfText(value), x + 3.5, y + 9.4);
  });
  return y + h;
}

/** One section: heading, the table of payslips of one kind sorted by name, and its total row. Returns the y below it. */
function kindSection(b: BrandedDoc, y: number, title: string, slips: PayrollReportPayslip[], density: Density): number {
  const { doc } = b;
  const rightX = b.width - b.margin;
  const rows = [...slips].sort((a, c) => a.snapshot.name.localeCompare(c.snapshot.name));
  const t = totalsOf(rows);

  y = heading(b, title, ensureSpace(b, y, 24));
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...PDF_COLORS.muted);
  doc.text("All amounts in Indian Rupees (Rs.)", rightX, y - 1.5, { align: "right" });

  // The employee code goes on the line under the name; it is drawn muted in `didDrawCell` (same technique as the invoice
  // descriptions). The one-line density gives it a column of its own instead.
  const codeLines = new Map<number, { lines: string[]; offset: number }>();
  const right = (content: string) => ({ content, styles: { halign: "right" as const } });
  const one = density.oneLine;
  const money = (s: PayrollReportPayslip) => [pdfAmount(s.gross), pdfAmount(s.totalDeductions), pdfAmount(s.net)];
  const cut = { overflow: "ellipsize" as const };
  // One line per person: the code and the loss-of-pay days get columns of their own, long text is cut short.
  const layout: { head: string[]; row: (s: PayrollReportPayslip, i: number) => string[]; span: number; cols: UserOptions["columnStyles"] } = one
    ? {
        head: ["Sl.", "Employee", "Code", "Designation", "Paid days", "LOP", "Gross", "Deductions", "Net"],
        row: (s, i) => [
          String(i + 1),
          s.snapshot.name,
          s.snapshot.employeeId ?? "",
          s.snapshot.designation ?? "",
          `${round2(s.payableDays)} / ${round2(s.workingDays)}`,
          s.lopDays > 0 ? String(round2(s.lopDays)) : "-",
          ...money(s),
        ],
        span: 6,
        cols: {
          0: { halign: "center", cellWidth: 8 },
          1: cut,
          2: { cellWidth: 26, textColor: PDF_COLORS.muted, ...cut },
          3: { cellWidth: 28, ...cut },
          4: { halign: "center", cellWidth: 15 },
          5: { halign: "center", cellWidth: 10 },
          6: { halign: "right", cellWidth: 21 },
          7: { halign: "right", cellWidth: 19 },
          8: { halign: "right", cellWidth: 21 },
        },
      }
    : {
        head: ["Sl. No.", "Employee", "Designation", "Paid Days", "Gross", "Deductions", "Net"],
        row: (s, i) => [String(i + 1), s.snapshot.employeeId ? `${s.snapshot.name}\n${s.snapshot.employeeId}` : s.snapshot.name, s.snapshot.designation ?? "", paidDays(s), ...money(s)],
        span: 4,
        cols: {
          0: { halign: "center", cellWidth: 10 },
          2: { cellWidth: 36 },
          3: { halign: "center", cellWidth: 26 },
          4: { halign: "right", cellWidth: 23 },
          5: { halign: "right", cellWidth: 23 },
          6: { halign: "right", cellWidth: 24 },
        },
      };
  return (
    table(b, {
      startY: y,
      head: [layout.head],
      body: rows.map(layout.row),
      foot: [[{ content: "Total", colSpan: layout.span, styles: { halign: "right" } }, right(pdfAmount(t.gross)), right(pdfAmount(t.deductions)), right(pdfAmount(t.net))]],
      // These replace the helper's styles, so they repeat its colours (same values as the invoice line-items table).
      styles: { font: "helvetica", fontSize: density.fontSize, cellPadding: density.padding, valign: "top", textColor: PDF_COLORS.ink, lineColor: PDF_COLORS.line, lineWidth: 0.2 },
      headStyles: { fontSize: 7.2, valign: "middle", halign: "center", fillColor: PDF_COLORS.field, textColor: PDF_COLORS.muted, fontStyle: "bold", lineColor: PDF_COLORS.line },
      footStyles: { fontSize: density.fontSize, cellPadding: density.padding, fillColor: [255, 255, 255], textColor: PDF_COLORS.ink, fontStyle: "bold" },
      columnStyles: layout.cols,
      showFoot: "lastPage",
      // A row stays on one page, so its name and code lines can be told apart below.
      rowPageBreak: "avoid",
      willDrawCell: (data) => {
        const slip = !one && data.section === "body" && data.column.index === 1 ? rows[data.row.index] : undefined;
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
    }) + 5
  );
}

/** Draws the whole report at one table density. */
function drawReport(run: PayrollReportRun, payslips: PayrollReportPayslip[], settings: AppSettings, sign: SignImages, density: Density): jsPDF {
  const b = createDoc({
    title: "PAYROLL REPORT",
    company: settings.company,
    meta: [run.runNo, periodLabel(run.period), `${RUN_KIND_LABEL[run.kind] ?? run.kind} · ${RUN_STATUS_LABEL[run.status]}`],
  });
  const { doc } = b;
  const all = totalsOf(payslips);
  const groups = SECTIONS.map((s) => ({ ...s, slips: payslips.filter((p) => p.kind === s.kind) })).filter((g) => g.slips.length > 0);

  // --- summary: one strip, the net in words under it ---------------------------------------------------------
  let y = summaryStrip(b, b.y - 2, [
    ["Headcount", String(all.count)],
    ["Gross (Rs.)", pdfAmount(all.gross)],
    ["Deductions (Rs.)", pdfAmount(all.deductions)],
    ["Net payable (Rs.)", pdfAmount(all.net), true],
    // Runs with both kinds also show each kind's net.
    ...(groups.length > 1 ? groups.map((g): [string, string] => [`${g.kind === "salary" ? "Salaries" : "Stipends"} net (Rs.)`, pdfAmount(totalsOf(g.slips).net)]) : []),
  ]);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...PDF_COLORS.muted);
  const label = "Net payable in words: ";
  doc.text(label, b.margin, y + 5);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(...PDF_COLORS.ink);
  doc.text(pdfText(rupeesInWords(all.net)), b.margin + doc.getTextWidth(label) + 1.5, y + 5, { maxWidth: b.width - b.margin * 2 - doc.getTextWidth(label) - 2 });
  y += 12;

  // --- payslips, one section per kind ------------------------------------------------------------------------
  if (groups.length === 0) y = paragraph(b, "This run has no payslips.", y, { size: 8.5, color: PDF_COLORS.muted });
  for (const g of groups) y = kindSection(b, y, g.title, g.slips, density);

  // --- seal and signature from Configuration (not on runs that are not final) ------------------------------------
  signatureBlock(b, y - 2, settings.company.legalName || settings.company.name, sign);

  finalize(b, run.status === "draft" || run.status === "verified" ? "Draft - not final until approved" : "This is a computer-generated payroll report");
  return doc;
}

/**
 * The printable payroll report on one page where it fits: a summary strip with the net in words, one table of payslips per
 * kind present (salaries, then stipends) and the company seal and signature (not on drafts or cancelled runs). Does no
 * database access; the caller loads the run, its payslips and the settings and checks access.
 */
export async function payrollReportPdf(run: PayrollReportRun, payslips: PayrollReportPayslip[], settings: AppSettings): Promise<{ doc: jsPDF; filename: string }> {
  const unsigned = run.status === "draft" || run.status === "cancelled";
  const sign = unsigned ? {} : await loadSignImages(settings.company);
  let doc = drawReport(run, payslips, settings, sign, DENSITIES[0]);
  for (const density of DENSITIES.slice(1)) {
    if (doc.getNumberOfPages() === 1) break;
    doc = drawReport(run, payslips, settings, sign, density);
  }
  return { doc, filename: `${run.runNo}-${run.period}.pdf` };
}
