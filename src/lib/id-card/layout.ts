/**
 * Staff ID card geometry, shared by the on-screen preview (SVG) and the PDF so the two always match. Everything is in
 * pixels of the artwork (public/brand/id-front.jpeg, id-back.jpeg: 650 × 1004 px = 55 × 85 mm at 300 dpi); the PDF
 * scales by MM_PER_PX. Positions were measured on the approved sample cards.
 */
import type { IdCardPhotoFit } from "@/lib/models";

export const CARD_W = 650;
export const CARD_H = 1004;
export const CARD_W_MM = 55;
export const MM_PER_PX = CARD_W_MM / CARD_W;
export const CARD_H_MM = CARD_H * MM_PER_PX;

export const CARD_COLORS = { name: "#2848D0", designation: "#282828", code: "#5A5A5A", band: "#2648C3", white: "#FFFFFF", qr: "#000000" };

/** Front: the photo sits bottom-centred in `photo` (over the big logo mark); the address band is drawn over it. */
export const FRONT = {
  photo: { x: 0, y: 436, w: 650, h: 568 },
  band: { x: 0, y: 902, w: 650, h: 28 },
};

/** Back: the white rounded panel of the artwork is repainted (it carries a sample code) and the QR code drawn in it. */
export const BACK = {
  panel: { x: 155, y: 151, size: 342, radius: 78 },
  qr: { cx: 326, cy: 322, size: 268 },
};

/** How far HR can zoom (× the fitted size) and move (card px) the photo. */
export const PHOTO_ZOOM = { min: 0.5, max: 2.5 };
export const PHOTO_SHIFT = 650;

/** The fitted photo stands on the bottom-centre of its area, and zooms around that point. */
const PHOTO_ANCHOR = { x: FRONT.photo.x + FRONT.photo.w / 2, y: FRONT.photo.y + FRONT.photo.h };

/** Where an iw × ih photo lands on the front: fitted into the photo area, bottom-centred, then zoomed and moved. */
export function photoRect(iw: number, ih: number, fit?: IdCardPhotoFit | null): { x: number; y: number; w: number; h: number } {
  const scale = Math.min(FRONT.photo.w / iw, FRONT.photo.h / ih) * (fit?.zoom ?? 1);
  const [w, h] = [iw * scale, ih * scale];
  return { x: PHOTO_ANCHOR.x - w / 2 + (fit?.x ?? 0), y: PHOTO_ANCHOR.y - h + (fit?.y ?? 0), w, h };
}

/** The same framing for the preview: an SVG transform for an image fitted into FRONT.photo with "xMidYMax meet". */
export function photoTransform(fit?: IdCardPhotoFit | null): string | undefined {
  if (!fit) return undefined;
  const { x, y } = PHOTO_ANCHOR;
  return `translate(${x + fit.x} ${y + fit.y}) scale(${fit.zoom}) translate(${-x} ${-y})`;
}

const NAME = { baseline: 340, max: 58, twoLineMax: 48, oneLineMin: 40, width: 590 };
const DESIGNATION = { baseline: 384, max: 30, width: 590 };
/** Employee code, between the designation and the logo mark behind the photo. */
const CODE = { baseline: 424, max: 22, width: 420 };
const FOOTER = { baseline: 920, size: 12.5, left: 25, right: 626, websiteWidth: 220, globeGap: 19, globeR: 6, globeCy: 916 };
/** Company email and phone, one line centred under the QR code. */
const COMPANY = { baseline: 598, max: 28, width: 540 };
/** Email, WhatsApp, location, blood group — next to the icons printed on the artwork. */
const CONTACTS = { x: 171, baselines: [757, 807, 853, 903], max: 32, width: 454 };

export interface CardText {
  text: string;
  x: number;
  /** Baseline. */
  y: number;
  size: number;
  /** Width the text was laid out to (the SVG stretches to it, so a fallback font can't overflow). */
  width: number;
  anchor: "start" | "middle" | "end";
  bold: boolean;
  color: string;
}

export interface CardFields {
  name: string;
  designation: string;
  /** Employee code (D4DX-EMP-2025-0001). */
  code: string;
  email: string;
  phone: string;
  location: string;
  bloodGroup: string;
  /** Footer band: one-line company address and website. */
  address: string;
  website: string;
  /** Under the QR code on the back. */
  companyEmail: string;
  companyPhone: string;
}

export interface CardLayout {
  front: CardText[];
  /** Globe icon before the website, when there is one. */
  globe: { cx: number; cy: number; r: number } | null;
  back: CardText[];
}

/** Width in px of `text` set at `size` px. */
export type Measure = (text: string, size: number, bold: boolean) => number;

/** "B+" → "B+ve"; anything else as typed. */
export function bloodLabel(value: string): string {
  const m = /^(A|B|AB|O)\s*([+-])$/i.exec(value.trim());
  return m ? `${m[1].toUpperCase()}${m[2]}ve` : value.trim();
}

export function layoutCard(f: CardFields, measure: Measure): CardLayout {
  // Largest size up to `max` at which every line fits `width`.
  const fit = (lines: string[], bold: boolean, max: number, width: number) =>
    Math.min(max, ...lines.map((l) => (l ? width / Math.max(measure(l, 1, bold), 0.001) : max)));
  const line = (text: string, x: number, y: number, size: number, bold: boolean, anchor: CardText["anchor"], color: string): CardText => ({
    text,
    x,
    y,
    size,
    width: measure(text, size, bold),
    anchor,
    bold,
    color,
  });

  const front: CardText[] = [];
  const name = f.name.trim().replace(/\s+/g, " ").toUpperCase();
  let nameLines = [name];
  let nameSize = fit(nameLines, true, NAME.max, NAME.width);
  const words = name.split(" ");
  if (nameSize < NAME.oneLineMin && words.length > 1) {
    // Two lines, split where the longer line is shortest.
    let best = { lines: nameLines, size: nameSize };
    for (let i = 1; i < words.length; i++) {
      const lines = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
      const size = fit(lines, true, NAME.twoLineMax, NAME.width);
      if (size > best.size) best = { lines, size };
    }
    nameLines = best.lines;
    nameSize = best.size;
  }
  nameLines.forEach((text, i) => {
    const y = NAME.baseline - (nameLines.length - 1 - i) * nameSize * 1.08;
    front.push(line(text, CARD_W / 2, y, nameSize, true, "middle", CARD_COLORS.name));
  });

  const designation = f.designation.trim().toUpperCase();
  if (designation) {
    front.push(line(designation, CARD_W / 2, DESIGNATION.baseline, fit([designation], false, DESIGNATION.max, DESIGNATION.width), false, "middle", CARD_COLORS.designation));
  }

  const code = f.code.trim().toUpperCase();
  if (code) front.push(line(code, CARD_W / 2, CODE.baseline, fit([code], true, CODE.max, CODE.width), true, "middle", CARD_COLORS.code));

  let globe: CardLayout["globe"] = null;
  let addressRight = FOOTER.right;
  const website = f.website.trim();
  if (website) {
    const w = line(website, FOOTER.right, FOOTER.baseline, fit([website], false, FOOTER.size, FOOTER.websiteWidth), false, "end", CARD_COLORS.white);
    front.push(w);
    globe = { cx: FOOTER.right - w.width - FOOTER.globeGap, cy: FOOTER.globeCy, r: FOOTER.globeR };
    addressRight = globe.cx - globe.r - 20;
  }
  const address = f.address.trim();
  if (address) {
    front.push(line(address, FOOTER.left, FOOTER.baseline, fit([address], false, FOOTER.size, addressRight - FOOTER.left), false, "start", CARD_COLORS.white));
  }

  const back = [f.email, f.phone, f.location, bloodLabel(f.bloodGroup)]
    .map((value, i) => ({ value: value.trim(), y: CONTACTS.baselines[i] }))
    .filter((r) => r.value)
    .map((r) => line(r.value, CONTACTS.x, r.y, fit([r.value], false, CONTACTS.max, CONTACTS.width), false, "start", CARD_COLORS.white));
  const company = [f.companyEmail.trim(), f.companyPhone.trim()].filter(Boolean).join("   |   ");
  if (company) back.push(line(company, CARD_W / 2, COMPANY.baseline, fit([company], false, COMPANY.max, COMPANY.width), false, "middle", CARD_COLORS.white));

  return { front, globe, back };
}

/** Dark QR modules as horizontal runs [row, column, length] (fewer shapes than one per module). */
export function qrRuns(size: number, data: ArrayLike<number>): [number, number, number][] {
  const runs: [number, number, number][] = [];
  for (let r = 0; r < size; r++) {
    let start = -1;
    for (let c = 0; c <= size; c++) {
      const dark = c < size && data[r * size + c] === 1;
      if (dark && start < 0) start = c;
      if (!dark && start >= 0) {
        runs.push([r, start, c - start]);
        start = -1;
      }
    }
  }
  return runs;
}
