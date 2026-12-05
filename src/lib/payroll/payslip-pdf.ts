import "server-only";
import { jsPDF } from "jspdf";
import type { AppSettings } from "@/lib/config-defaults";
import type { IPayslip } from "@/lib/models";
import { fmtDate } from "@/lib/time";
import { statusLabel, statusTone } from "@/lib/status";
import { pdfAmount, pdfMoney, pdfText, type BrandedDoc } from "@/lib/pdf/base";
import { signatureBlock, type SignImages } from "@/lib/pdf/boxes";
import { LOGO_JPEG, LOGO_SIZE } from "@/lib/pdf/logo";
import { maskTail } from "./calc";
import { periodLabel } from "./constants";
import { rupeesInWords } from "./words";

type RGB = [number, number, number];

/** The payslip page's colours (globals.css), so the PDF reads like the page. */
const C = {
  ink: [16, 24, 58] as RGB,
  ink2: [61, 69, 102] as RGB,
  muted: [94, 101, 131] as RGB,
  line: [226, 230, 240] as RGB,
  lineSoft: [238, 241, 247] as RGB,
  field: [247, 248, 252] as RGB,
  brand: [31, 60, 179] as RGB,
  navy: [10, 20, 80] as RGB,
  navySoft: [169, 179, 221] as RGB,
  navyText: [195, 202, 232] as RGB,
  warning: [154, 88, 0] as RGB,
  warningBg: [255, 241, 217] as RGB,
};

const TONES: Record<string, { fg: RGB; bg: RGB }> = {
  green: { fg: [14, 107, 75], bg: [226, 245, 236] },
  purple: { fg: [109, 40, 217], bg: [241, 234, 254] },
  amber: { fg: [138, 79, 0], bg: [255, 241, 217] },
  gray: { fg: [74, 82, 112], bg: [237, 240, 246] },
};

/** Helvetica has "·" (WinAnsi), which `pdfText` swaps for "-": join sanitised parts with it instead. */
const dot = (...parts: (string | false | null | undefined)[]) =>
  parts
    .filter(Boolean)
    .map((p) => pdfText(p))
    .join(" · ");

/**
 * Payslip / stipend statement PDF laid out like the payslip page (company header, status, employee panel, earnings and
 * deductions side by side, net pay band, attendance and payment lines). A paid payslip carries the company seal and the
 * authorised signature from Configuration.
 */
export function payslipPdf(slip: IPayslip, opts: { company: AppSettings["company"]; footer: string; runNo?: string; sign: SignImages }): jsPDF {
  const { company } = opts;
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 16;
  const right = pageW - margin;
  const width = right - margin;
  const stipend = slip.kind === "stipend";
  const paid = slip.status === "paid";
  const title = stipend ? "STIPEND STATEMENT" : "PAYSLIP";
  doc.setProperties({ title: `${title} ${pdfText(periodLabel(slip.period))} - ${pdfText(slip.snapshot.name)}`, creator: "D4DX ERP", author: pdfText(company.name) });

  const font = (size: number, color: RGB, style: "normal" | "bold" = "normal") => {
    doc.setFont("helvetica", style);
    doc.setFontSize(size);
    doc.setTextColor(...color);
  };

  // --- header: logo, company name and address | title, month, status -----------------------------------------
  let y = 16;
  const logoH = 13;
  const logoW = (LOGO_SIZE.width / LOGO_SIZE.height) * logoH;
  doc.addImage(LOGO_JPEG, "JPEG", margin, y, logoW, logoH);
  const textX = margin + logoW + 4.5;
  font(10.5, C.ink, "bold");
  doc.text(pdfText(company.legalName || company.name), textX, y + 4);
  font(8, C.ink2);
  const address = (company.address ?? "")
    .split("\n")
    .flatMap((l) => doc.splitTextToSize(pdfText(l), 92) as string[])
    .filter((l) => l.trim());
  address.forEach((l, i) => doc.text(l, textX, y + 8.5 + i * 3.8));
  const leftBottom = Math.max(y + logoH, y + 8.5 + (address.length - 1) * 3.8 + 1.5);

  font(15, C.brand, "bold");
  const space = 0.7;
  doc.text(title, right - doc.getTextWidth(title) - space * title.length, y + 5, { charSpace: space });
  font(8.5, C.ink2);
  doc.text(dot(periodLabel(slip.period), paid && slip.payment?.date && `paid ${fmtDate(slip.payment.date)}`), right, y + 10, { align: "right" });
  // Status pill (as on the page).
  const tone = TONES[statusTone("payslip", slip.status)] ?? TONES.gray;
  const label = statusLabel("payslip", slip.status);
  font(7.5, tone.fg, "bold");
  const pillW = doc.getTextWidth(label) + 7.5;
  const pillY = y + 12.5;
  doc.setFillColor(...tone.bg);
  doc.roundedRect(right - pillW, pillY, pillW, 5, 2.5, 2.5, "F");
  doc.setFillColor(...tone.fg);
  doc.circle(right - pillW + 2.6, pillY + 2.5, 0.65, "F");
  doc.text(label, right - pillW + 4.3, pillY + 3.5);
  y = Math.max(leftBottom, pillY + 5) + 7;

  // --- employee panel ----------------------------------------------------------------------------------------
  const employee: [string, string][] = [
    ["Employee", slip.snapshot.name],
    ["Employee ID", slip.snapshot.employeeId],
    ["Designation", slip.snapshot.designation || "-"],
    ["Department", slip.snapshot.department || "-"],
    ["Paid days", `${slip.payableDays} of ${slip.workingDays}`],
    ["Unpaid leave", String(slip.lopDays)],
    ["PAN", maskTail(slip.snapshot.pan, 5)],
    ["Bank", slip.snapshot.bankAccount ? `${slip.snapshot.bankName ?? "Account"} ${maskTail(slip.snapshot.bankAccount)}` : "-"],
  ];
  const pad = 5;
  const colW = (width - pad * 2) / 4;
  doc.setFillColor(...C.field);
  doc.roundedRect(margin, y, width, 25, 3, 3, "F");
  employee.forEach(([k, v], i) => {
    const x = margin + pad + (i % 4) * colW;
    const rowY = y + 6.5 + Math.floor(i / 4) * 10.5;
    font(7.5, C.muted);
    doc.text(k, x, rowY);
    font(9, C.ink, "bold");
    // Masked PAN / account digits keep their "•" (WinAnsi has it; `pdfText` would drop it).
    const [first, ...rest] = doc.splitTextToSize((v || "-").split("•").map(pdfText).join("•"), colW - 3) as string[];
    doc.text(rest.length ? `${first.replace(/\s*\S{0,3}$/, "")}...` : first, x, rowY + 4.5);
  });
  y += 25 + 9;

  // --- earnings | deductions -----------------------------------------------------------------------------------
  const gap = 8;
  const half = (width - gap) / 2;
  const column = (x: number, heading: string, lines: IPayslip["earnings"], empty: string, totalLabel: string, total: number): number => {
    let cy = y;
    font(7.5, C.muted, "bold");
    doc.text(heading, x, cy, { charSpace: 0.45 });
    doc.text("Rs.", x + half, cy, { align: "right" });
    cy += 2.6;
    doc.setDrawColor(...C.line);
    doc.setLineWidth(0.3);
    doc.line(x, cy, x + half, cy);
    const row = (name: string, amount: string | null, color: RGB) => {
      font(9, color);
      const nameLines = doc.splitTextToSize(pdfText(name), half - 30) as string[];
      doc.text(nameLines, x, cy + 5);
      if (amount) doc.text(amount, x + half, cy + 5, { align: "right" });
      cy += 3.2 + nameLines.length * 4;
      doc.setDrawColor(...C.lineSoft);
      doc.line(x, cy, x + half, cy);
    };
    for (const l of lines) row(l.name, pdfAmount(l.amount), C.ink);
    if (lines.length === 0) row(empty, null, C.muted);
    font(9.5, C.ink, "bold");
    doc.text(totalLabel, x, cy + 5.6);
    doc.text(pdfAmount(total), x + half, cy + 5.6, { align: "right" });
    return cy + 8;
  };
  y = Math.max(
    column(margin, "EARNINGS", slip.earnings, "No earnings in this period.", "Gross earnings", slip.gross),
    column(margin + half + gap, "DEDUCTIONS", slip.deductions, "No deductions.", "Total deductions", slip.totalDeductions),
  );

  // --- net pay ---------------------------------------------------------------------------------------------------
  y = roomFor(doc, y + 5, 20);
  doc.setFillColor(...C.navy);
  doc.roundedRect(margin, y, width, 19, 3, 3, "F");
  font(7.5, C.navySoft);
  doc.text("Net pay", margin + 6, y + 7.2);
  font(7.5, C.navyText);
  doc.text(pdfText(rupeesInWords(slip.net)), margin + 6, y + 11.6, { maxWidth: 110 });
  font(17, [255, 255, 255], "bold");
  doc.text(pdfMoney(slip.net), right - 6, y + 12, { align: "right" });
  y += 19 + 6;

  if (slip.totalDeductions > slip.gross) {
    doc.setFillColor(...C.warningBg);
    doc.roundedRect(margin, y, width, 9, 2, 2, "F");
    font(8.5, C.warning);
    doc.text("Deductions are higher than earnings for this period, so net pay is held at zero.", margin + 4, y + 5.8);
    y += 9 + 5;
  }

  // --- attendance | payment ----------------------------------------------------------------------------------------
  y = roomFor(doc, y, 14);
  const labelled = (x: number, labelText: string, text: string): number => {
    font(8.5, C.muted);
    doc.text(labelText, x, y + 3.5);
    const offset = doc.getTextWidth(`${labelText} `);
    font(8.5, C.ink2);
    const lines = doc.splitTextToSize(text, half - offset) as string[];
    lines.forEach((l, i) => doc.text(l, x + (i === 0 ? offset : 0), y + 3.5 + i * 4.2));
    return y + 3.5 + lines.length * 4.2;
  };
  const attendance = dot(`${slip.payableDays} payable of ${slip.workingDays} days`, `${slip.lopDays} loss of pay`, `${slip.presentDays} present`, `${slip.leaveDays} on leave`);
  const payment =
    paid && slip.payment?.date ? dot(fmtDate(slip.payment.date), slip.payment.method ?? "-", slip.payment.reference && `ref ${slip.payment.reference}`) : "Not paid yet";
  y = Math.max(labelled(margin, "Attendance:", attendance), labelled(margin + half + gap, "Payment:", payment)) + 3;

  if (opts.footer) {
    font(7.5, C.muted);
    const lines = doc.splitTextToSize(pdfText(opts.footer), width) as string[];
    doc.text(lines, margin, y + 3);
    y += 3 + lines.length * 3.5;
  }

  // --- seal and authorised signature (paid payslips only: a draft or approved slip is not final) -------------------
  if (paid) {
    const b: BrandedDoc = { doc, y, margin, width: pageW };
    signatureBlock(b, y + 4, company.legalName || company.name, opts.sign);
  }

  if (opts.runNo) {
    const pages = doc.getNumberOfPages();
    const h = doc.internal.pageSize.getHeight();
    for (let i = 1; i <= pages; i++) {
      doc.setPage(i);
      font(7, C.muted);
      doc.text(dot(opts.runNo, `Page ${i} of ${pages}`), right, h - 9, { align: "right" });
    }
  }
  return doc;
}

/** Starts a new page when `height` mm do not fit above the bottom margin; returns the y to draw at. */
function roomFor(doc: jsPDF, y: number, height: number): number {
  if (y + height <= doc.internal.pageSize.getHeight() - 18) return y;
  doc.addPage();
  return 18;
}
