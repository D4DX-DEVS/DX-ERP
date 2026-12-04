import "server-only";
import type { jsPDF } from "jspdf";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { Client, Contract, Project, type IInvoice } from "@/lib/models";
import { getSettings } from "@/lib/settings";
import { fmtDate } from "@/lib/time";
import { createDoc, finalize, heading, paragraph, pdfAmount, pdfMoney, PDF_COLORS, pdfText, table } from "@/lib/pdf/base";
import { addressLines, boxPair, ensureSpace, loadSignImages, signatureBlock, wordsAndTotals, type BoxRow } from "@/lib/pdf/boxes";
import { richParagraphs } from "@/lib/pdf/rich-text";
import { rupeesInWords } from "@/lib/payroll/words";
import { billingInfo } from "./billing-info";
import { computeTotals } from "./totals";

/**
 * The invoice PDF, shared by the download route, the public share link and the email to the client. Access is checked by
 * the caller; `showContract` prints the contract number (left out for viewers who may not see contracts).
 */
export async function invoicePdf(inv: IInvoice, { showContract }: { showContract: boolean }): Promise<{ doc: jsPDF; filename: string }> {
  const [settings, [client], [project], [contract]] = await Promise.all([
    getSettings(),
    // Drafts have no billing snapshot yet: they print the client's current details.
    inv.billingSnapshot
      ? []
      : db()
          .select({ name: Client.name, contactPerson: Client.contactPerson, address: Client.address, gstin: Client.gstin, email: Client.email, phone: Client.phone })
          .from(Client)
          .where(eq(Client._id, inv.client))
          .limit(1),
    inv.project ? db().select({ projectNo: Project.projectNo, title: Project.title, milestones: Project.milestones }).from(Project).where(eq(Project._id, inv.project)).limit(1) : [],
    inv.contract && showContract ? db().select({ contractNo: Contract.contractNo }).from(Contract).where(eq(Contract._id, inv.contract)).limit(1) : [],
  ]);

  const isDraft = inv.status === "draft";
  const label = inv.invoiceNo ?? inv.draftNo;
  const totals = computeTotals(inv.items, inv.discount);
  // GST and bank details are printed only when a line is taxed.
  const taxed = totals.items.some((i) => i.taxParts.length > 0);
  const info = billingInfo(settings);
  const b = createDoc({
    title: isDraft ? "DRAFT INVOICE" : taxed ? "TAX INVOICE" : "INVOICE",
    company: taxed ? settings.company : { ...settings.company, gstin: "" },
    meta: [label],
  });
  const { doc } = b;
  const rightX = b.width - b.margin;

  // --- invoice to / invoice details ---------------------------------------------------------------------
  // Once issued, only the snapshot is used: editing the client record does not change a printed invoice (editing the invoice refreshes it).
  const snap = inv.billingSnapshot;
  const billTo = snap
    ? { name: snap.name, contactPerson: snap.contactPerson, address: snap.address ? [snap.address] : [], phone: snap.phone, email: snap.email, gstin: snap.gstin }
    : {
        name: client?.name ?? "Client",
        contactPerson: client?.contactPerson ?? undefined,
        address: addressLines(client?.address ?? undefined),
        phone: client?.phone ?? undefined,
        email: client?.email ?? undefined,
        gstin: (inv.clientGstin ?? client?.gstin) || undefined,
      };
  const milestone = project?.milestones.find((m) => m._id === inv.milestone);
  const term = settings.paymentTerms.find((t) => t.days === inv.paymentTermDays)?.label ?? `${inv.paymentTermDays} days`;

  let y = boxPair(
    b,
    b.y,
    {
      title: "INVOICE TO",
      labelW: 14,
      rows: [
        { value: billTo.name, bold: true },
        { value: billTo.contactPerson ? `Attn: ${billTo.contactPerson}` : undefined },
        ...billTo.address.map((value) => ({ value })),
        { label: "Phone", value: billTo.phone },
        { label: "Email", value: billTo.email },
        { label: "GSTIN", value: billTo.gstin },
      ],
    },
    {
      title: "INVOICE DETAILS",
      labelW: 27,
      rows: [
        { label: "Invoice no.", value: label, bold: true },
        { label: "Invoice date", value: fmtDate(inv.issueDate) },
        { label: "Due date", value: fmtDate(inv.dueDate) },
        { label: "Payment term", value: term },
        { label: "Place of supply", value: inv.placeOfSupply ?? undefined },
        { label: "Project", value: project ? `${project.projectNo} - ${project.title}` : undefined },
        { label: "Contract", value: contract?.contractNo },
        { label: "Milestone", value: milestone?.title },
      ],
    },
  );

  // --- line items ------------------------------------------------------------------------------------
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...PDF_COLORS.muted);
  doc.text("All amounts in Indian Rupees (Rs.)", rightX, y - 1.5, { align: "right" });
  const stack = (values: string[]) => (values.length ? values.join("\n") : "-");
  const detailLines = new Map<number, { lines: string[]; offset: number }>();
  y =
    table(b, {
      startY: y,
      head: [["Sl. No.", "Description", "Unit Price", "Qty", "Net Amount", "Tax Rate", "Tax Type", "Tax Amount", "Total Amount"]],
      body: totals.items.map((i, idx) => [
        String(idx + 1),
        // The optional description goes on the lines under the item; it is drawn muted in `didDrawCell`.
        i.details ? `${i.description}\n${i.details}` : i.description,
        pdfAmount(i.rate),
        String(i.quantity),
        pdfAmount(i.amount),
        stack(i.taxParts.map((p) => `${p.rate}%`)),
        stack(i.taxParts.map((p) => p.name)),
        stack(i.taxParts.map((p) => pdfAmount(p.amount))),
        pdfAmount(i.amount + i.tax),
      ]),
      foot: [
        [
          { content: "Total", colSpan: 4, styles: { halign: "right" } },
          pdfAmount(totals.subtotal),
          "",
          "",
          pdfAmount(totals.taxTotal),
          pdfAmount(totals.subtotal + totals.taxTotal),
        ],
      ],
      // These replace the helper's styles, so they repeat its colours.
      styles: { font: "helvetica", fontSize: 8, cellPadding: 1.8, valign: "top", textColor: PDF_COLORS.ink, lineColor: PDF_COLORS.line, lineWidth: 0.2 },
      headStyles: { fontSize: 7.5, valign: "middle", halign: "center", fillColor: PDF_COLORS.field, textColor: PDF_COLORS.muted, fontStyle: "bold", lineColor: PDF_COLORS.line },
      columnStyles: {
        0: { halign: "center", cellWidth: 10 },
        2: { halign: "right", cellWidth: 21 },
        3: { halign: "right", cellWidth: 11 },
        4: { halign: "right", cellWidth: 22 },
        5: { halign: "right", cellWidth: 13 },
        6: { halign: "center", cellWidth: 14 },
        7: { halign: "right", cellWidth: 21 },
        8: { halign: "right", cellWidth: 24 },
      },
      showFoot: "lastPage",
      // A line with a description stays on one page, so its item and description lines can be told apart below.
      rowPageBreak: "avoid",
      willDrawCell: (data) => {
        const details = data.section === "body" && data.column.index === 1 ? totals.items[data.row.index]?.details : undefined;
        if (!details) return;
        // The same wrapping autotable used for the whole cell, applied to the item alone, gives the number of item lines.
        const k = doc.internal.scaleFactor;
        const itemLines = doc.splitTextToSize(pdfText(totals.items[data.row.index].description), data.cell.width - data.cell.padding("horizontal") + 1 / k, {
          fontSize: data.cell.styles.fontSize,
        }) as string[];
        detailLines.set(data.row.index, { lines: data.cell.text.slice(itemLines.length), offset: itemLines.length });
        data.cell.text = data.cell.text.slice(0, itemLines.length);
      },
      didDrawCell: (data) => {
        const d = data.section === "body" && data.column.index === 1 ? detailLines.get(data.row.index) : undefined;
        if (!d || d.lines.length === 0) return;
        // Mirrors autotable's own text placement (top-aligned, left), continuing below the item lines.
        const k = doc.internal.scaleFactor;
        const size = data.cell.styles.fontSize / k;
        const lineH = size * doc.getLineHeightFactor();
        const pos = data.cell.getTextPos();
        doc.setTextColor(...PDF_COLORS.muted);
        doc.text(d.lines, pos.x, pos.y + size * (2 - 1.15) + d.offset * lineH);
      },
    }) + 6;

  // --- amount in words / totals ------------------------------------------------------------------------
  const rows: [string, string, boolean?][] = [["Subtotal", pdfMoney(inv.subtotal)]];
  if (inv.discount > 0) rows.push(["Discount", `-${pdfMoney(inv.discount)}`]);
  for (const t of totals.taxLines) rows.push([t.label, pdfMoney(t.amount)]);
  rows.push(["Grand total", pdfMoney(inv.total), true]);
  if (!isDraft && inv.status !== "cancelled") {
    rows.push(["Received", pdfMoney(inv.amountPaid)]);
    if (inv.amountRefunded > 0) rows.push(["Refunded", `-${pdfMoney(inv.amountRefunded)}`]);
    if (inv.adjustments > 0) rows.push(["Adjustments", `-${pdfMoney(inv.adjustments)}`]);
    rows.push(["Balance due", pdfMoney(inv.balance), true]);
  }
  y = wordsAndTotals(b, y, rupeesInWords(inv.total), rows, inv.discount > 0 ? "Tax is charged on the line value after the discount." : undefined);

  // --- GST and bank details (tax invoices only) ---------------------------------------------------------
  if (taxed) {
    const bankRows: BoxRow[] = [...info.bank.map(([label, value]) => ({ label, value })), { value: info.note }];
    y = boxPair(
      b,
      y,
      info.gst.length ? { title: "GST DETAILS", labelW: 22, rows: info.gst.map(([label, value]) => ({ label, value })) } : null,
      info.bank.length || info.note ? { title: "BANK DETAILS", labelW: 24, rows: bankRows } : null,
    );
  }

  // --- notes, terms ---------------------------------------------------------------------------------------
  if (inv.notes) {
    y = heading(b, "Notes", ensureSpace(b, y, 12));
    y = richParagraphs(b, inv.notes, y, { size: 8.5, color: PDF_COLORS.muted });
  }
  if (inv.terms) {
    y = heading(b, "Terms & conditions", ensureSpace(b, y + 2, 12));
    y = paragraph(b, inv.terms, y, { size: 8.5, color: PDF_COLORS.muted });
  }

  // --- signature from Configuration (not on drafts, which are not valid invoices); the seal goes on receipts only ------
  signatureBlock(b, y, settings.company.legalName || settings.company.name, isDraft ? {} : await loadSignImages(settings.company, ["signature"]));

  finalize(b, isDraft ? "Draft - not a valid tax invoice until issued" : "This is a computer-generated invoice");
  return { doc, filename: `${label}.pdf` };
}
