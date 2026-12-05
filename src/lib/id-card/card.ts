import "server-only";
import { jsPDF } from "jspdf";
import QRCode from "qrcode";
import type { AppSettings } from "@/lib/config-defaults";
import { env } from "@/lib/env";
import type { IdCardPhoto, IdCardPhotoFit } from "@/lib/models";
import { pdfText } from "@/lib/pdf/base";
import { getObjectBuffer } from "@/lib/storage";
import { BACK, CARD_H_MM, CARD_W_MM, FRONT, layoutCard, MM_PER_PX, photoRect, qrRuns, CARD_COLORS, type CardLayout, type CardText } from "./layout";
import { BACK_JPEG, FRONT_JPEG } from "./templates";

/** Card tokens (the card's PDF link): 12 random bytes, base64url (16 characters). */
export const ID_CARD_TOKEN = /^[A-Za-z0-9_-]{16}$/;

export function newCardToken(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(12))).toString("base64url");
}

/** The public-bucket key behind one of our photo URLs (avatars), else undefined (e.g. a Google profile picture). */
export function publicPhoto(url: string | null | undefined): IdCardPhoto | undefined {
  if (!url) return undefined;
  const local = "/api/public-files/";
  const base = env.storage.publicUrl;
  const key = url.startsWith(local) ? url.slice(local.length) : base && url.startsWith(`${base}/`) ? url.slice(base.length + 1) : "";
  return key ? { url, key: decodeURIComponent(key) } : undefined;
}

/** Footer band text: Settings → ID card overrides, else the company address on one line and the website without "https://". */
export function cardFooter(settings: AppSettings): { address: string; website: string } {
  return {
    address: settings.idCard.address.trim() || settings.company.address.replace(/\s*\n+\s*/g, ", ").trim(),
    website: settings.idCard.website.trim() || settings.company.website.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, ""),
  };
}

/** What the QR code on the back opens: the website printed on the front, as a link (blank = no QR code). */
export function cardQrUrl(settings: AppSettings): string {
  const site = cardFooter(settings).website;
  return !site || /^https?:\/\//i.test(site) ? site : `https://${site}`;
}

export interface CardSource {
  name: string;
  designation?: string | null;
  /** The person's current employee code (from the user record, so a new code shows without reissuing the card). */
  employeeId?: string | null;
  email?: string | null;
  phone?: string | null;
  location?: string | null;
  bloodGroup?: string | null;
  /** The card's own photo, else the profile photo (only one we store: the PDF reads it from the bucket). */
  photo?: IdCardPhoto | null;
  photoFit?: IdCardPhotoFit | null;
}

export interface CardView {
  layout: CardLayout;
  /** Null when there's no website to link to. */
  qr: { size: number; runs: [number, number, number][] } | null;
  photoUrl?: string;
  photoFit?: IdCardPhotoFit;
}

// Text is measured with jsPDF's Helvetica metrics, the font the PDF uses (the preview sets Helvetica / Arial too).
let measurer: jsPDF | undefined;
function measure(text: string, size: number, bold: boolean): number {
  measurer ??= new jsPDF({ unit: "pt" });
  measurer.setFont("helvetica", bold ? "bold" : "normal");
  return measurer.getStringUnitWidth(text) * size;
}

export function cardView(source: CardSource, settings: AppSettings): CardView {
  const footer = cardFooter(settings);
  const clean = (v: string | null | undefined) => pdfText(v ?? "").replace(/\s+/g, " ").trim();
  const layout = layoutCard(
    {
      name: clean(source.name),
      designation: clean(source.designation),
      code: clean(source.employeeId),
      email: clean(source.email),
      phone: clean(source.phone),
      location: clean(source.location),
      bloodGroup: clean(source.bloodGroup),
      address: clean(footer.address),
      website: clean(footer.website),
      companyEmail: clean(settings.idCard.email),
      companyPhone: clean(settings.idCard.phone),
    },
    measure,
  );
  const url = cardQrUrl(settings);
  const qr = url ? QRCode.create(url, { errorCorrectionLevel: "M" }).modules : null;
  return { layout, qr: qr ? { size: qr.size, runs: qrRuns(qr.size, qr.data) } : null, photoUrl: source.photo?.url, photoFit: source.photoFit ?? undefined };
}

async function loadPhoto(photo: IdCardPhoto | null | undefined): Promise<{ data: Uint8Array; format: "PNG" | "JPEG" } | undefined> {
  if (!photo) return undefined;
  try {
    const data = await getObjectBuffer(photo.key, true);
    if (data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) return { data, format: "PNG" };
    if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return { data, format: "JPEG" };
    console.error(`ID card: photo ${photo.key} is not a PNG or JPEG`);
  } catch (error) {
    console.error(`ID card: could not read photo ${photo.key}`, error);
  }
  return undefined;
}

/** Two pages at the card's print size (55 × 85 mm): the front, then the back. */
export async function idCardPdf(source: CardSource, settings: AppSettings): Promise<jsPDF> {
  const view = cardView(source, settings);
  const photo = await loadPhoto(source.photo);
  const k = MM_PER_PX;
  const doc = new jsPDF({ unit: "mm", format: [CARD_W_MM, CARD_H_MM], orientation: "portrait", compress: true });
  doc.setProperties({ title: `ID card - ${pdfText(source.name)}`, creator: "D4DX ERP", author: pdfText(settings.company.name) });

  const drawText = (t: CardText) => {
    doc.setFont("helvetica", t.bold ? "bold" : "normal");
    doc.setFontSize((t.size * k * 72) / 25.4);
    doc.setTextColor(t.color);
    doc.text(t.text, t.x * k, t.y * k, { align: t.anchor === "middle" ? "center" : t.anchor === "end" ? "right" : "left" });
  };

  // Front: artwork, photo, address band over the photo, then the text.
  doc.addImage(FRONT_JPEG, "JPEG", 0, 0, CARD_W_MM, CARD_H_MM);
  if (photo) {
    try {
      const props = doc.getImageProperties(photo.data);
      const { x, y, w, h } = photoRect(props.width, props.height, source.photoFit);
      // jsPDF stores PNG pixels uncompressed unless told otherwise. Whatever falls outside the page is cut off.
      doc.addImage(photo.data, photo.format, x * k, y * k, w * k, h * k, undefined, "MEDIUM");
    } catch (error) {
      console.error("ID card: could not draw the photo", error);
    }
  }
  const band = FRONT.band;
  doc.setFillColor(CARD_COLORS.band);
  doc.rect(band.x * k, band.y * k, band.w * k, band.h * k, "F");
  if (view.layout.globe) {
    const { cx, cy, r } = view.layout.globe;
    doc.setDrawColor(CARD_COLORS.white);
    doc.setLineWidth(1.2 * k);
    doc.circle(cx * k, cy * k, r * k, "S");
    doc.ellipse(cx * k, cy * k, r * 0.45 * k, r * k, "S");
    doc.line((cx - r) * k, cy * k, (cx + r) * k, cy * k);
  }
  view.layout.front.forEach(drawText);

  // Back: artwork, the white panel repainted, the QR code (the company website), then the contact details.
  doc.addPage([CARD_W_MM, CARD_H_MM], "portrait");
  doc.addImage(BACK_JPEG, "JPEG", 0, 0, CARD_W_MM, CARD_H_MM);
  const panel = BACK.panel;
  doc.setFillColor(CARD_COLORS.white);
  doc.roundedRect(panel.x * k, panel.y * k, panel.size * k, panel.size * k, panel.radius * k, panel.radius * k, "F");
  if (view.qr) {
    const m = (BACK.qr.size / view.qr.size) * k;
    const x0 = (BACK.qr.cx - BACK.qr.size / 2) * k;
    const y0 = (BACK.qr.cy - BACK.qr.size / 2) * k;
    // One path, filled once: separate rectangles leave hairline seams between rows in most viewers.
    doc.setFillColor(CARD_COLORS.qr);
    for (const [r, c, len] of view.qr.runs) {
      const [x, y] = [x0 + c * m, y0 + r * m];
      doc.moveTo(x, y).lineTo(x + len * m, y).lineTo(x + len * m, y + m).lineTo(x, y + m).close();
    }
    doc.fill();
  }
  view.layout.back.forEach(drawText);
  return doc;
}
