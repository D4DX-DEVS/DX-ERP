import "server-only";
import type { jsPDF } from "jspdf";
import type { AppSettings } from "@/lib/config-defaults";
import type { BillAllocation, BillCurrency } from "@/lib/models";
import { boxPair, ensureSpace, signatureBlock, wordsAndTotals } from "@/lib/pdf/boxes";
import { createDoc, finalize, heading, paragraph, pdfAmount, pdfMoney, PDF_COLORS, table } from "@/lib/pdf/base";
import { integerInWords, rupeesInWords } from "@/lib/payroll/words";
import { addMonths, fmtDate, fmtDateTime, monthRange } from "@/lib/time";
import { billValue, splitBill } from "./money";

/** Tighter rows than the default table, so a typical month (with the signature) fits on one page. */
const COMPACT = { font: "helvetica", fontSize: 8.5, cellPadding: { top: 1.5, bottom: 1.5, left: 2.2, right: 2.2 }, textColor: PDF_COLORS.ink, lineColor: PDF_COLORS.line, lineWidth: 0.2 } as const;

const usdFmt = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export interface BillRow {
  date: string;
  name: string;
  category: string;
  currency: BillCurrency;
  amount: number;
  rate: number | null;
  amountInr: number;
  notes: string | null;
  attachments: unknown[];
  allocations: BillAllocation[];
}

function dollarsInWords(amount: number): string {
  const cents = Math.round((amount - Math.floor(amount)) * 100);
  return `US dollars ${integerInWords(amount)}${cents ? ` and ${integerInWords(cents)} cents` : ""} only`;
}

/**
 * The monthly company-bills report in rupees or dollars: details and summary boxes, itemised list (with each bill's
 * other-currency figure), category summary, total in words and a signature block. `usdRate` converts rupee bills for a
 * dollar report; dollar bills always keep their own rate.
 */
export function billsReportPdf({
  company,
  month,
  rows,
  prevTotal,
  preparedBy,
  view,
  usdRate,
  projectLabels,
}: {
  company: AppSettings["company"];
  month: string;
  rows: BillRow[];
  /** Previous month's total, in `view`. */
  prevTotal: number;
  preparedBy: string;
  view: BillCurrency;
  usdRate: number | null;
  /** Project id → "PRJ-0001 · Title", for the split. */
  projectLabels: Map<string, string>;
}): jsPDF {
  const range = monthRange(month);
  const prev = monthRange(addMonths(month, -1));
  const monthLabel = fmtDate(range.from, "MMMM yyyy");
  const value = (r: BillRow) => billValue(r, view, usdRate);
  const amount = (n: number) => (view === "USD" ? usdFmt.format(n) : pdfAmount(n));
  const money = (n: number) => (view === "USD" ? `USD ${usdFmt.format(n)}` : pdfMoney(n));
  const unit = view === "USD" ? "USD" : "Rs.";
  const total = Math.round(rows.reduce((s, r) => s + value(r), 0) * 100) / 100;
  const change = total - prevTotal;
  const usdCount = rows.filter((r) => r.currency === "USD").length;
  const byCategory = [...rows.reduce((m, r) => {
    const c = m.get(r.category) ?? { count: 0, amount: 0 };
    return m.set(r.category, { count: c.count + 1, amount: c.amount + value(r) });
  }, new Map<string, { count: number; amount: number }>())].sort((a, b) => b[1].amount - a[1].amount);

  // What each project carries of the month's bills (shares in proportion to each bill's value in the report currency).
  const byProject = [...rows.reduce((m, r) => {
    const { shares } = splitBill(r.amount, r.allocations);
    for (const x of shares) {
      const c = m.get(x.project) ?? { count: 0, amount: 0 };
      m.set(x.project, { count: c.count + 1, amount: c.amount + (r.amount ? (x.amount / r.amount) * value(r) : 0) });
    }
    return m;
  }, new Map<string, { count: number; amount: number }>())].sort((a, b) => b[1].amount - a[1].amount);
  const notSplit = Math.round((total - byProject.reduce((t, [, c]) => t + c.amount, 0)) * 100) / 100;

  // The other currency under each bill, so both figures are on record.
  const other = (r: BillRow): string | null => {
    if (r.currency === "USD") return view === "INR" ? `USD ${usdFmt.format(r.amount)} x ${r.rate}` : `${pdfMoney(r.amountInr)} at ${r.rate}`;
    return view === "USD" ? `Paid ${pdfMoney(r.amountInr)}` : null;
  };

  const b = createDoc({ title: "EXPENSE REPORT", company, meta: [monthLabel, `${rows.length} ${rows.length === 1 ? "entry" : "entries"} - in ${view === "USD" ? "US dollars" : "Indian rupees"}`] });

  let y = boxPair(
    b,
    b.y,
    {
      title: "REPORT DETAILS",
      labelW: 26,
      rows: [
        { label: "Period", value: `${fmtDate(range.from, "dd MMM yyyy")} - ${fmtDate(range.to, "dd MMM yyyy")}`, bold: true },
        { label: "Currency", value: view === "USD" ? "US dollars (USD)" : "Indian rupees (INR)" },
        {
          label: "Exchange rate",
          value:
            view === "USD"
              ? `USD 1 = ${pdfMoney(usdRate ?? 0)} for rupee bills`
              : usdCount
                ? "Rate of each bill's date"
                : undefined,
        },
        { label: "Prepared by", value: preparedBy },
        { label: "Generated", value: fmtDateTime(new Date()) },
      ],
    },
    {
      title: "SUMMARY",
      labelW: 34,
      rows: [
        { label: "Total this month", value: money(total), bold: true },
        { label: fmtDate(prev.from, "MMMM yyyy"), value: money(prevTotal) },
        { label: "Change", value: `${change >= 0 ? "+" : "-"}${money(Math.abs(change))}${prevTotal > 0 ? ` (${change >= 0 ? "+" : "-"}${Math.abs(Math.round((change / prevTotal) * 100))}%)` : ""}` },
        { label: "Largest category", value: byCategory[0] ? `${byCategory[0][0]} (${money(byCategory[0][1].amount)})` : undefined },
        { label: "Paid in dollars", value: usdCount ? `${usdCount} of ${rows.length} bills` : undefined },
        { label: "Invoices attached", value: rows.length ? `${rows.filter((r) => r.attachments.length > 0).length} of ${rows.length} bills` : undefined },
      ],
    },
  );

  y = heading(b, "Expense details", y);
  if (rows.length === 0) {
    y = paragraph(b, `No bills were recorded for ${monthLabel}.`, y + 1, { color: PDF_COLORS.muted });
  } else {
    y = table(b, {
      startY: y,
      head: [["#", "Date", "Expense", "Category", `Amount (${unit})`]],
      body: rows.map((r, i) => [String(i + 1), fmtDate(r.date, "dd MMM yyyy"), [r.name, [other(r), r.notes].filter(Boolean).join(" - ")].filter(Boolean).join("\n"), r.category, amount(value(r))]),
      foot: [[{ content: "Total", colSpan: 4, styles: { halign: "right" } }, { content: amount(total), styles: { halign: "right" } }]],
      showFoot: "lastPage",
      styles: { ...COMPACT },
      columnStyles: { 0: { cellWidth: 9, halign: "center" }, 1: { cellWidth: 26 }, 3: { cellWidth: 42 }, 4: { cellWidth: 32, halign: "right" } },
      didParseCell: (data) => {
        if (data.section === "head") data.cell.styles.halign = data.column.index === 0 ? "center" : data.column.index === 4 ? "right" : "left";
      },
    });
    y += 5;

    y = heading(b, "Summary by category", y);
    y = table(b, {
      startY: y,
      head: [["Category", "Entries", "Share", `Amount (${unit})`]],
      body: byCategory.map(([name, c]) => [name, String(c.count), `${total > 0 ? Math.round((c.amount / total) * 1000) / 10 : 0}%`, amount(c.amount)]),
      foot: [["Total", String(rows.length), "100%", amount(total)]],
      showFoot: "lastPage",
      styles: { ...COMPACT },
      columnStyles: { 1: { cellWidth: 22, halign: "center" }, 2: { cellWidth: 22, halign: "center" }, 3: { cellWidth: 32, halign: "right" } },
      didParseCell: (data) => {
        if (data.section !== "body" && data.column.index > 0) data.cell.styles.halign = data.column.index === 3 ? "right" : "center";
      },
    });
    y += 5;

    if (byProject.length) {
      y = heading(b, "Split by project", y);
      y = table(b, {
        startY: y,
        head: [["Project", "Bills", "Share", `Amount (${unit})`]],
        body: [
          ...byProject.map(([id, c]) => [projectLabels.get(id) ?? "Removed project", String(c.count), `${total > 0 ? Math.round((c.amount / total) * 1000) / 10 : 0}%`, amount(c.amount)]),
          ...(notSplit > 0.004 ? [["Not split to projects (company-wide)", "", `${total > 0 ? Math.round((notSplit / total) * 1000) / 10 : 0}%`, amount(notSplit)]] : []),
        ],
        foot: [["Total", "", "100%", amount(total)]],
        showFoot: "lastPage",
        styles: { ...COMPACT },
        columnStyles: { 1: { cellWidth: 22, halign: "center" }, 2: { cellWidth: 22, halign: "center" }, 3: { cellWidth: 32, halign: "right" } },
        didParseCell: (data) => {
          if (data.section !== "body" && data.column.index > 0) data.cell.styles.halign = data.column.index === 3 ? "right" : "center";
        },
      });
      y += 5;
    }
  }

  // Amount in words on the left, the signatory on the right of the same band (the total is in the tables and summary).
  y = ensureSpace(b, y, 36);
  wordsAndTotals(b, y, view === "USD" ? dollarsInWords(total) : rupeesInWords(total), []);
  signatureBlock(b, y - 4, company.legalName || company.name);
  finalize(b);
  return b.doc;
}
