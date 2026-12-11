import "server-only";
import type { AppSettings } from "@/lib/config-defaults";
import type { DocBlock } from "@/lib/models/amc";
import { createDoc, finalize, pdfText, PDF_COLORS, table, type BrandedDoc } from "@/lib/pdf/base";
import { ensureSpace, signatureBlock, type SignImages } from "@/lib/pdf/boxes";
import { richParagraphs } from "@/lib/pdf/rich-text";

export interface ClientSignature {
  clientName: string;
  /** Set once the client accepted: printed in place of blank signature lines. */
  accepted?: { method: "online" | "signed_copy"; name: string; designation?: string; on: string };
}

export interface DocumentPdfInput {
  title: string;
  meta: string[];
  company: AppSettings["company"];
  blocks: DocBlock[];
  /** Two-party signature at the end; left out on drafts. */
  signature?: ClientSignature & { images: SignImages };
  draft?: boolean;
}

/** Client side of the signature: who accepted, or blank lines to sign by hand. */
function clientSide(b: BrandedDoc, y: number, s: ClientSignature): void {
  const { doc } = b;
  const x = b.margin;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...PDF_COLORS.ink);
  doc.text(pdfText(`For ${s.clientName}`), x, y + 4);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  if (s.accepted) {
    doc.setTextColor(...PDF_COLORS.ink);
    const how = s.accepted.method === "online" ? "Accepted online" : "Signed copy received";
    const lines = [`${how} by ${s.accepted.name}`, s.accepted.designation ?? "", `on ${s.accepted.on}`].filter(Boolean);
    doc.text(lines.map(pdfText), x, y + 11);
    return;
  }
  doc.setTextColor(...PDF_COLORS.muted);
  doc.setDrawColor(...PDF_COLORS.line);
  doc.setLineWidth(0.2);
  ["Name", "Designation", "Date"].forEach((label, i) => {
    const ly = y + 11 + i * 6;
    doc.text(label, x, ly);
    doc.line(x + 22, ly + 0.5, x + 75, ly + 0.5);
  });
  doc.text("Signature & seal", x, y + 28.5);
}

/** The last heading of an HTML block, when nothing but white space follows it. */
const HEADING_AT_END = /<h([1-3])\b[^>]*>(?:(?!<\/h\1>)[\s\S])*<\/h\1>\s*$/i;

/** A client document: letterhead, the rendered blocks, then both parties' signatures. */
export function documentPdf(input: DocumentPdfInput): BrandedDoc {
  const b = createDoc({ title: input.title, company: input.company, meta: input.meta, subtitle: input.draft ? "DRAFT" : undefined });
  let y = b.y;
  const signed = Boolean(input.signature && !input.draft);
  input.blocks.forEach((block, i) => {
    const next = input.blocks[i + 1];
    if (block.type === "html") {
      // A heading right before a table moves to the next page with it rather than being left at the foot of a page.
      const tail = next?.type === "table" ? HEADING_AT_END.exec(block.html) : null;
      const body = tail ? block.html.slice(0, tail.index) : block.html;
      // The closing words stay on the page with the signatures.
      if (signed && !next) y = ensureSpace(b, y, 50);
      if (body.trim()) y = richParagraphs(b, body, y) + 1;
      if (tail) y = richParagraphs(b, tail[0], ensureSpace(b, y, 40)) + 1;
      return;
    }
    y = ensureSpace(b, y, 18);
    // A table without a header is a label / value list: muted labels in a fixed-width first column.
    const labels = block.head.length === 0;
    y =
      table(b, {
        startY: y - 3,
        head: labels ? undefined : [block.head],
        body: block.rows,
        columnStyles: labels ? { 0: { cellWidth: 48, textColor: PDF_COLORS.muted } } : Object.fromEntries((block.align ?? []).map((a, i) => [i, { halign: a }])),
      }) + 8;
  });
  if (input.signature && signed) {
    y = ensureSpace(b, y + 4, 36);
    clientSide(b, y, input.signature);
    signatureBlock(b, y - 4, input.company.legalName || input.company.name, input.signature.images);
  }
  finalize(b, input.draft ? "Draft - for review only, not for signature" : `${input.title} - ${input.meta[0] ?? ""}`);
  return b;
}
