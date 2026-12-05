import "server-only";
import ExcelJS from "exceljs";
import type { jsPDF } from "jspdf";
import type { CellDef, CellHookData, RowInput } from "jspdf-autotable";
import type { AppSettings } from "@/lib/config-defaults";
import { textOn, type CodeView } from "@/lib/domain/attendance-codes";
import { createDoc, finalize, pdfText, PDF_COLORS, table } from "@/lib/pdf/base";
import { fmtDate, fmtDateTime } from "@/lib/time";
import type { BalanceColumn, MusterRow } from "../_components/muster-grid";

/** Everything the muster roll download prints — the same grid as the page, for every filtered person. */
export interface MusterSheet {
  company: string;
  /** e.g. "November 2026". */
  month: string;
  /** e.g. "01 – 30 November 2026". */
  monthLabel: string;
  /** Filter summary, e.g. `search "ali"`. */
  subtitle?: string;
  days: { day: string; dow: string; off: boolean }[];
  balances: BalanceColumn[];
  rows: MusterRow[];
  codes: CodeView[];
}

type Rgb = [number, number, number];
const OFF: Rgb = [220, 38, 38];
const NOT_JOINED: Rgb = [236, 239, 245];
/** Notice period: an amber line along the top (first half) and bottom (second half) of the day's cells; codes keep their colours. */
const NOTICE: Rgb = [245, 158, 11];
const NOTICE_BORDER: Partial<ExcelJS.Border> = { style: "medium", color: { argb: "FFF59E0B" } };

const num = (n: number) => (Number.isInteger(n) ? n : Math.round(n * 10) / 10);

function rgb(hex: string): Rgb {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  const n = m ? parseInt(m[1], 16) : 0x9ca3af;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const argb = (hex: string) => `FF${(/^#?([0-9a-f]{6})$/i.exec(hex)?.[1] ?? "9CA3AF").toUpperCase()}`;

/** The code of one half of a day (the second half falls back to the whole-day code), or null before joining. */
function halfOf(row: MusterRow, i: number, half: 0 | 1, byKey: Map<string, CodeView>) {
  const cell = row.days[i];
  if (!cell) return null;
  const key = half === 0 ? cell.code : (cell.code2 ?? cell.code);
  return { view: key ? byKey.get(key) : undefined, cell };
}

/** Codes for the legend: the active ones, plus retired ones still used this month. */
function legendCodes(m: MusterSheet): CodeView[] {
  const used = new Set(m.rows.flatMap((r) => r.days.flatMap((d) => (d ? [d.code, d.code2] : []))));
  return m.codes.filter((c) => c.active || used.has(c.key));
}

// --- Excel ------------------------------------------------------------------------------------------------------

export async function musterXlsx(m: MusterSheet): Promise<ArrayBuffer> {
  const byKey = new Map(m.codes.map((c) => [c.key, c]));
  const wb = new ExcelJS.Workbook();
  wb.creator = "D4DX ERP";
  wb.created = new Date();
  const ws = wb.addWorksheet(`Muster ${m.month}`.slice(0, 31), {
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "4:6", margins: { left: 0.25, right: 0.25, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 } },
  });

  const nb = m.balances.length;
  const nameCol = 2 + nb;
  const firstDay = nameCol + 1;
  const lastDay = nameCol + m.days.length;
  const totalCol = lastDay + 1;
  const lastCol = totalCol + 2;

  const border: Partial<ExcelJS.Borders> = Object.fromEntries(
    (["top", "left", "bottom", "right"] as const).map((s) => [s, { style: "thin", color: { argb: "FFD5DAE6" } }]),
  );
  const fill = (hex: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb: argb(hex) } });
  const center: Partial<ExcelJS.Alignment> = { horizontal: "center", vertical: "middle" };

  ws.getCell(1, 1).value = `Muster roll · ${m.month}`;
  ws.getCell(1, 1).font = { bold: true, size: 14, color: { argb: "FF10183A" } };
  ws.getCell(2, 1).value = [m.subtitle, `${m.rows.length} people`, `Generated ${fmtDateTime(new Date())}`].filter(Boolean).join(" · ");
  ws.getCell(2, 1).font = { size: 9, color: { argb: "FF5E6583" } };

  // Banner: company · month · MONTH (row 4); weekday row (5) and date row (6) as on the paper register.
  ws.mergeCells(4, 1, 4, nameCol);
  ws.mergeCells(4, firstDay, 4, lastDay);
  ws.mergeCells(4, totalCol, 4, lastCol);
  const banner = [
    [1, m.company.toUpperCase(), "FFFFFFFF", "FF1F3CB3", "left"],
    [firstDay, m.monthLabel, "FF1F3CB3", "FFFFFFFF", "center"],
    [totalCol, "MONTH", "FF1F3CB3", "FFFFFFFF", "center"],
  ] as const;
  for (const [col, value, bg, fg, h] of banner) {
    const c = ws.getCell(4, col);
    c.value = value;
    c.font = { bold: true, size: 11, color: { argb: fg } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: bg } };
    c.alignment = { horizontal: h, vertical: "middle" };
  }
  ws.getRow(4).height = 20;

  const headCell = (row: number, col: number, value: string, color?: string, off = false) => {
    const c = ws.getCell(row, col);
    c.value = value;
    c.font = { bold: true, size: 8, color: { argb: off ? "FFFFFFFF" : color ? argb(color) : "FF3D4566" } };
    c.fill = off ? fill("#DC2626") : fill("#F4F6FB");
    c.alignment = center;
    c.border = border;
  };
  const tall: [number, string, string?][] = [[1, "NO"], ...m.balances.map((b, i): [number, string, string] => [2 + i, b.label, b.color]), [nameCol, "NAME"], [totalCol, "PRES"], [totalCol + 1, "LEAVE"], [totalCol + 2, "LOP"]];
  for (const [col, label, color] of tall) {
    ws.mergeCells(5, col, 6, col);
    headCell(5, col, label, color);
  }
  ws.getCell(5, nameCol).alignment = { horizontal: "left", vertical: "middle", indent: 1 };
  m.days.forEach((d, i) => {
    headCell(5, firstDay + i, d.dow, undefined, d.off);
    headCell(6, firstDay + i, d.day, undefined, d.off);
  });

  let r = 7;
  m.rows.forEach((row, n) => {
    for (const col of [1, ...m.balances.map((_, i) => 2 + i), nameCol, totalCol, totalCol + 1, totalCol + 2]) ws.mergeCells(r, col, r + 1, col);
    const set = (col: number, value: ExcelJS.CellValue, font: Partial<ExcelJS.Font> = {}, align = center) => {
      const c = ws.getCell(r, col);
      c.value = value;
      c.font = { size: 9, ...font };
      c.alignment = align;
      c.border = border;
    };
    set(1, n + 1, { bold: true, color: { argb: "FF3D4566" } });
    m.balances.forEach((b, i) => set(2 + i, row.balances[b.key] === undefined ? "—" : num(row.balances[b.key]), { bold: true }));
    set(
      nameCol,
      {
        richText: [
          { text: row.name.toUpperCase(), font: { bold: true, size: 9, color: { argb: "FF1E3A8A" } } },
          ...(row.designation ? [{ text: `\n${row.designation.toUpperCase()}`, font: { size: 7, color: { argb: "FF3D4566" } } }] : []),
          ...(row.lastWorkingDay ? [{ text: `\nLAST WORKING DAY ${fmtDate(row.lastWorkingDay).toUpperCase()}`, font: { bold: true, size: 7, color: { argb: "FFDC2626" } } }] : []),
          ...(row.special ? [{ text: "\nSPECIAL POLICY", font: { bold: true, size: 7, color: { argb: "FF7C3AED" } } }] : []),
        ],
      },
      {},
      { horizontal: "left", vertical: "middle", wrapText: true, indent: 1 },
    );
    set(totalCol, num(row.totals.present), { bold: true });
    set(totalCol + 1, num(row.totals.leave));
    set(totalCol + 2, num(row.totals.lop), row.totals.lop ? { bold: true, color: { argb: "FFDC2626" } } : { color: { argb: "FF5E6583" } });

    for (const half of [0, 1] as const) {
      m.days.forEach((_, i) => {
        const c = ws.getCell(r + half, firstDay + i);
        const h = halfOf(row, i, half, byKey);
        c.border = h?.cell.notice ? (half === 0 ? { ...border, top: NOTICE_BORDER } : { ...border, bottom: NOTICE_BORDER }) : border;
        c.alignment = center;
        if (!h) {
          c.fill = { type: "pattern", pattern: "lightUp", fgColor: { argb: "FFD5DAE6" }, bgColor: { argb: "FFFFFFFF" } };
          return;
        }
        if (!h.view) return;
        c.value = h.view.code;
        c.fill = fill(h.view.color);
        c.font = { bold: true, size: h.view.code.length > 3 ? 7 : 8, color: { argb: argb(textOn(h.view.color)) } };
        // Admin marks carry who marked the day (and their note) as a cell comment, like the tooltip on the page.
        if (h.cell.marked && half === 0) c.note = [`Marked${h.cell.byName ? ` by ${h.cell.byName}` : ""}`, h.cell.note].filter(Boolean).join("\n");
      });
    }
    ws.getRow(r).height = 15;
    ws.getRow(r + 1).height = 15;
    r += 2;
  });

  // Legend under the grid: a coloured code cell followed by its label over the next four columns.
  r += 1;
  const legend = legendCodes(m);
  ws.getCell(r, nameCol).value = "CODES";
  ws.getCell(r, nameCol).font = { bold: true, size: 9, color: { argb: "FF3D4566" } };
  const perRow = Math.max(1, Math.floor(m.days.length / 5));
  const entries = [...legend, null];
  entries.forEach((code, i) => {
    const lr = r + Math.floor(i / perRow);
    const col = firstDay + (i % perRow) * 5;
    const c = ws.getCell(lr, col);
    c.alignment = center;
    if (code) {
      c.value = code.code;
      c.fill = fill(code.color);
      c.font = { bold: true, size: 8, color: { argb: argb(textOn(code.color)) } };
    } else {
      // Notice period: white cell between amber lines, like the band on the grid.
      c.value = "NP";
      c.border = { top: NOTICE_BORDER, bottom: NOTICE_BORDER };
      c.font = { bold: true, size: 8, color: { argb: "FF9A5800" } };
    }
    ws.mergeCells(lr, col + 1, lr, col + 4);
    ws.getCell(lr, col + 1).value = code ? code.label : "Notice period";
    ws.getCell(lr, col + 1).font = { size: 8, color: { argb: "FF10183A" } };
  });
  const noteRow = r + Math.ceil(entries.length / perRow) + 1;
  ws.getCell(noteRow, nameCol).value =
    "Two rows per person: first half and second half of the day. Red columns are weekly offs and holidays; hatched cells are before joining or after the last working day (LWD). Cells with a comment were marked by an admin; others are automatic. Amber lines mark the notice period (NP): from the resignation date up to the day before the last working day; the codes are unchanged.";
  ws.getCell(noteRow, nameCol).font = { italic: true, size: 8, color: { argb: "FF5E6583" } };

  ws.getColumn(1).width = 5;
  m.balances.forEach((_, i) => (ws.getColumn(2 + i).width = 5.5));
  ws.getColumn(nameCol).width = 28;
  for (let col = firstDay; col <= lastDay; col++) ws.getColumn(col).width = 5.4;
  for (let col = totalCol; col <= lastCol; col++) ws.getColumn(col).width = 7;
  ws.views = [{ state: "frozen", xSplit: nameCol, ySplit: 6 }];

  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

// --- PDF --------------------------------------------------------------------------------------------------------

export function musterPdf(m: MusterSheet, company: AppSettings["company"]): jsPDF {
  const byKey = new Map(m.codes.map((c) => [c.key, c]));
  const b = createDoc({
    title: "MUSTER ROLL",
    company,
    orientation: "landscape",
    meta: [m.month, `${m.rows.length} people`],
    subtitle: m.subtitle,
  });
  const { doc } = b;
  const nb = m.balances.length;
  const nameCol = 1 + nb;
  const firstDay = nameCol + 1;

  // Fixed side columns; the days share what is left of the page width.
  const widths = { no: 6, balance: 7, name: 36, total: 9 };
  const dayW = (b.width - b.margin * 2 - widths.no - widths.balance * nb - widths.name - widths.total * 3) / m.days.length;

  const head = (content: string, extra: CellDef["styles"] = {}): CellDef => ({ content: pdfText(content), styles: { halign: "center", valign: "middle", ...extra } });
  const offStyle = (off: boolean): CellDef["styles"] => (off ? { fillColor: OFF, textColor: [255, 255, 255] } : {});

  const headRows: RowInput[] = [
    [
      { content: pdfText(m.company.toUpperCase()), colSpan: firstDay, styles: { halign: "left", fillColor: [255, 255, 255], textColor: PDF_COLORS.brand, fontSize: 7.5 } },
      { content: pdfText(m.monthLabel), colSpan: m.days.length, styles: { halign: "center", fillColor: PDF_COLORS.brand, textColor: [255, 255, 255], fontSize: 7.5 } },
      { content: "MONTH", colSpan: 3, styles: { halign: "center", fillColor: PDF_COLORS.brand, textColor: [255, 255, 255] } },
    ],
    [
      { ...head("NO"), rowSpan: 2 },
      ...m.balances.map((bal) => ({ ...head(bal.label, { textColor: rgb(bal.color) }), rowSpan: 2 })),
      { content: "NAME", rowSpan: 2, styles: { halign: "left", valign: "middle" } },
      ...m.days.map((d) => head(d.dow, offStyle(d.off))),
      { ...head("PRES"), rowSpan: 2 },
      { ...head("LEAVE"), rowSpan: 2 },
      { ...head("LOP"), rowSpan: 2 },
    ],
    m.days.map((d) => head(d.day, offStyle(d.off))),
  ];

  const body: RowInput[] = [];
  m.rows.forEach((row, n) => {
    const span = (content: string | number, styles: CellDef["styles"] = {}): CellDef => ({ content: String(content), rowSpan: 2, styles: { halign: "center", valign: "middle", ...styles } });
    const day = (i: number, half: 0 | 1): CellDef => {
      const h = halfOf(row, i, half, byKey);
      if (!h) return { content: "", styles: { fillColor: NOT_JOINED } };
      if (!h.view) return { content: "", styles: { fillColor: [255, 255, 255] } };
      return {
        content: pdfText(h.view.code),
        styles: { fillColor: rgb(h.view.color), textColor: rgb(textOn(h.view.color)), fontStyle: "bold", halign: "center", fontSize: h.view.code.length > 3 ? 4.2 : 5 },
      };
    };
    body.push([
      span(n + 1, { fontStyle: "bold" }),
      ...m.balances.map((bal) => span(row.balances[bal.key] === undefined ? "-" : num(row.balances[bal.key]), { fontStyle: "bold" })),
      {
        content: pdfText(
          [row.name.toUpperCase(), row.designation?.toUpperCase(), row.lastWorkingDay ? `LWD ${fmtDate(row.lastWorkingDay).toUpperCase()}` : "", row.special ? "SPECIAL POLICY" : ""].filter(Boolean).join("\n"),
        ),
        rowSpan: 2,
        styles: { halign: "left", valign: "middle", fontStyle: "bold", textColor: PDF_COLORS.brand, fontSize: 6 },
      },
      ...m.days.map((_, i) => day(i, 0)),
      span(num(row.totals.present), { fontStyle: "bold" }),
      span(num(row.totals.leave)),
      span(num(row.totals.lop), row.totals.lop ? { fontStyle: "bold", textColor: OFF } : { textColor: PDF_COLORS.muted }),
    ]);
    body.push(m.days.map((_, i) => day(i, 1)));
  });

  // Marked halves get the corner notch the page shows.
  const marked = new Set<string>();
  m.rows.forEach((row, n) =>
    row.days.forEach((d, i) => {
      if (d?.marked) for (const half of [0, 1]) marked.add(`${n * 2 + half}:${i}`);
    }),
  );

  let y = table(b, {
    startY: b.y,
    head: headRows,
    body,
    // Clear of the page footer that finalize() draws.
    margin: { left: b.margin, right: b.margin, top: 14, bottom: 18 },
    showHead: "everyPage",
    rowPageBreak: "avoid",
    styles: { font: "helvetica", fontSize: 5.5, cellPadding: { top: 0.9, bottom: 0.9, left: 0.4, right: 0.4 }, textColor: PDF_COLORS.ink, lineColor: PDF_COLORS.line, lineWidth: 0.15, overflow: "ellipsize", minCellHeight: 3.6 },
    headStyles: { fillColor: PDF_COLORS.field, textColor: PDF_COLORS.muted, fontStyle: "bold", lineColor: PDF_COLORS.line, fontSize: 5 },
    alternateRowStyles: {},
    columnStyles: Object.fromEntries([
      [0, { cellWidth: widths.no }],
      ...m.balances.map((_, i) => [1 + i, { cellWidth: widths.balance }]),
      [nameCol, { cellWidth: widths.name, cellPadding: { left: 1.2, right: 0.6, top: 0.6, bottom: 0.6 } }],
      ...m.days.map((_, i) => [firstDay + i, { cellWidth: dayW }]),
      ...[0, 1, 2].map((k) => [firstDay + m.days.length + k, { cellWidth: widths.total }]),
    ]),
    didDrawCell: (data: CellHookData) => {
      if (data.section !== "body") return;
      const dayIndex = data.column.index - firstDay;
      if (dayIndex < 0 || dayIndex >= m.days.length) return;
      const { x, y: top, width, height } = data.cell;
      // Notice-period days get an amber line along the top (first half) or bottom (second half) of the cell.
      if (m.rows[Math.floor(data.row.index / 2)]?.days[dayIndex]?.notice) {
        const edge = data.row.index % 2 === 0 ? top + 0.25 : top + height - 0.25;
        doc.setDrawColor(...NOTICE);
        doc.setLineWidth(0.5);
        doc.line(x, edge, x + width, edge);
      }
      if (!marked.has(`${data.row.index}:${dayIndex}`)) return;
      doc.setFillColor(255, 255, 255);
      doc.triangle(x + width - 1.4, top, x + width, top, x + width, top + 1.4, "F");
    },
  });

  // Legend: code chips with their labels, wrapped across the page width.
  const legend = legendCodes(m);
  const pageH = doc.internal.pageSize.getHeight();
  if (y + 22 > pageH - 16) {
    doc.addPage();
    y = 16;
  }
  y += 5;
  let x = b.margin;
  doc.setFontSize(6.5);
  for (const c of [...legend, null]) {
    const code = c ? c.code : "NP";
    const label = c ? c.label : "Notice period";
    const codeW = Math.max(7, doc.getTextWidth(pdfText(code)) + 2.5);
    const labelW = doc.getTextWidth(pdfText(label));
    if (x + codeW + labelW + 6 > b.width - b.margin) {
      x = b.margin;
      y += 5.5;
    }
    if (c) {
      doc.setFillColor(...rgb(c.color));
      doc.roundedRect(x, y - 3, codeW, 4, 0.6, 0.6, "F");
    } else {
      // Notice period: white chip between amber lines, like the band on the grid.
      doc.setDrawColor(...NOTICE);
      doc.setLineWidth(0.5);
      doc.line(x, y - 2.75, x + codeW, y - 2.75);
      doc.line(x, y + 0.75, x + codeW, y + 0.75);
    }
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...(c ? rgb(textOn(c.color)) : ([154, 88, 0] as Rgb)));
    doc.text(pdfText(code), x + codeW / 2, y - 0.1, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setTextColor(...PDF_COLORS.ink);
    doc.text(pdfText(label), x + codeW + 1.5, y - 0.1);
    x += codeW + labelW + 6;
  }
  y += 6;
  doc.setFontSize(6.5);
  doc.setTextColor(...PDF_COLORS.muted);
  doc.text(
    doc.splitTextToSize(
      "Two rows per person: first half and second half of the day. Red columns are weekly offs and holidays; grey cells are before joining or after the last working day (LWD). A notch in the corner means an admin marked the day; others are automatic. Amber lines mark the notice period (NP): from the resignation date up to the day before the last working day; the codes are unchanged.",
      b.width - b.margin * 2,
    ) as string[],
    b.margin,
    y,
  );

  finalize(b);
  return doc;
}
