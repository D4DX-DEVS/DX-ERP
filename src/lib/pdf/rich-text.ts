import "server-only";
import { pdfFontOf, richBlocks, RICH_BASE_PX, type RichAlign, type RichBlock, type RichRunStyle } from "@/lib/rich-text";
import { PDF_COLORS, pdfText, type BrandedDoc } from "./base";

type RGB = [number, number, number];

/** mm per pt. */
const PT = 25.4 / 72;
const ASCENT = 0.8;
/** Line advance per pt of the line's largest text (matches `paragraph` in base.ts: 0.45 mm per pt). */
const LEADING = 0.45;
const HEADING_SCALE = { h1: 1.75, h2: 1.4, h3: 1.15 } as const;
const LIST_INDENT = 5;

const NAMED_COLORS: Record<string, RGB> = {
  black: [0, 0, 0],
  white: [255, 255, 255],
  red: [220, 38, 38],
  green: [22, 163, 74],
  blue: [37, 99, 235],
  yellow: [250, 204, 21],
  orange: [234, 88, 12],
  purple: [147, 51, 234],
  gray: [107, 114, 128],
  grey: [107, 114, 128],
};

function rgbOf(css: string | undefined): RGB | undefined {
  if (!css) return undefined;
  const c = css.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3,8})$/.exec(c)?.[1];
  if (hex) {
    const full = hex.length <= 4 ? [...hex.slice(0, 3)].map((h) => h + h).join("") : hex.slice(0, 6);
    if (full.length === 6) return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as RGB;
    return undefined;
  }
  const fn = /^rgba?\(([^)]*)\)$/.exec(c)?.[1];
  if (fn) {
    const parts = fn.split(/[\s,/]+/).filter(Boolean).slice(0, 3);
    if (parts.length < 3) return undefined;
    return parts.map((p) => Math.max(0, Math.min(255, p.endsWith("%") ? Math.round(parseFloat(p) * 2.55) : parseFloat(p) || 0))) as RGB;
  }
  return NAMED_COLORS[c];
}

/** Font size in pt: editor px sizes scale so that the on-screen base size prints at `basePt`. */
function sizeOf(css: string | undefined, blockPt: number, basePt: number): number {
  const m = css ? /^([\d.]+)(px|pt|em|rem|%)$/.exec(css) : null;
  if (!m) return blockPt;
  const n = parseFloat(m[1]);
  const pt = m[2] === "px" ? (n * basePt) / RICH_BASE_PX : m[2] === "pt" ? (n * 4 * basePt) / (3 * RICH_BASE_PX) : m[2] === "%" ? (blockPt * n) / 100 : blockPt * n;
  return Math.max(5, Math.min(40, pt));
}

interface Piece {
  text: string;
  width: number;
  pt: number;
  font: "helvetica" | "times" | "courier";
  fontStyle: "normal" | "bold" | "italic" | "bolditalic";
  style: RichRunStyle;
  color: RGB;
}

/** A word: pieces with no space between them, and the width of the space before it. */
interface Word {
  pieces: Piece[];
  width: number;
  space: number;
}

interface Line {
  words: Word[];
  width: number;
  /** Ends at a line break or the end of the block (not stretched when justified). */
  last: boolean;
}

/**
 * Rich text (see `lib/rich-text`) at y, which is the baseline of the first line like `paragraph`; returns the next y
 * (adds pages as needed). Fonts map to the PDF's built-in families; `size` and `color` are the body defaults.
 */
export function richParagraphs(b: BrandedDoc, value: string, y: number, opts: { size?: number; color?: RGB } = {}): number {
  const { doc } = b;
  const basePt = opts.size ?? 9.5;
  const baseColor = opts.color ?? PDF_COLORS.ink;
  const pageH = doc.internal.pageSize.getHeight();
  const left = b.margin;
  const fullWidth = b.width - b.margin * 2;
  // Top of the current line box.
  let top = y - basePt * PT * ASCENT;
  let first = true;

  const setFont = (p: Pick<Piece, "font" | "fontStyle" | "pt">) => {
    doc.setFont(p.font, p.fontStyle);
    doc.setFontSize(p.pt);
  };

  /** Starts a line box of the given height, moving to a new page when the line would cross the footer. */
  const lineBox = (pt: number): number => {
    let baseline = top + pt * PT * ASCENT;
    if (baseline > pageH - 20) {
      doc.addPage();
      top = 20 - pt * PT * ASCENT;
      baseline = 20;
    }
    top += pt * LEADING;
    return baseline;
  };

  const blockPtOf = (block: RichBlock) => (block.kind === "h1" || block.kind === "h2" || block.kind === "h3" ? basePt * HEADING_SCALE[block.kind] : basePt);

  for (const block of richBlocks(value)) {
    if (block.kind === "hr") {
      const baseline = lineBox(basePt);
      doc.setDrawColor(...PDF_COLORS.line);
      doc.setLineWidth(0.3);
      doc.line(left, baseline - basePt * PT * 0.3, left + fullWidth, baseline - basePt * PT * 0.3);
      first = false;
      continue;
    }
    const heading = block.kind !== "p";
    const blockPt = blockPtOf(block);
    if (heading && !first) top += blockPt * PT * 0.5;
    first = false;

    const indent = block.list ? block.list.depth * LIST_INDENT : 0;
    const width = fullWidth - indent;

    // --- runs → words → lines ---
    const lines: Line[] = [];
    let line: Line = { words: [], width: 0, last: false };
    let word: Word | null = null;
    let pendingSpace = 0;
    const pushWord = () => {
      if (!word) return;
      const w: Word = word;
      word = null;
      if (line.words.length && line.width + w.space + w.width > width) {
        lines.push(line);
        line = { words: [], width: 0, last: false };
      }
      if (!line.words.length) w.space = 0;
      // A word longer than the line is cut where it no longer fits.
      while (!line.words.length && w.width > width && w.pieces.length) {
        const cut: Piece[] = [];
        let used = 0;
        for (const p of w.pieces) {
          setFont(p);
          let n = p.text.length;
          while (n > 1 && used + doc.getTextWidth(p.text.slice(0, n)) > width) n--;
          const text = p.text.slice(0, n);
          const pw = doc.getTextWidth(text);
          if (used + pw > width && cut.length) break;
          cut.push({ ...p, text, width: pw });
          used += pw;
          if (n < p.text.length) break;
        }
        const taken = cut.reduce((s, p) => s + p.text.length, 0);
        let skip = taken;
        const rest: Piece[] = [];
        for (const p of w.pieces) {
          if (skip >= p.text.length) {
            skip -= p.text.length;
            continue;
          }
          const text = p.text.slice(skip);
          skip = 0;
          setFont(p);
          rest.push({ ...p, text, width: doc.getTextWidth(text) });
        }
        lines.push({ words: [{ pieces: cut, width: used, space: 0 }], width: used, last: false });
        w.pieces = rest;
        w.width = rest.reduce((s, p) => s + p.width, 0);
      }
      if (!w.pieces.length) return;
      line.words.push(w);
      line.width += w.space + w.width;
    };

    for (const run of block.runs) {
      if (run.text === "\n") {
        pushWord();
        line.last = true;
        lines.push(line);
        line = { words: [], width: 0, last: false };
        pendingSpace = 0;
        continue;
      }
      const st = run.style;
      const pt = sizeOf(st.size, blockPt, basePt);
      const bold = st.bold || heading;
      const fontStyle = bold && st.italic ? "bolditalic" : bold ? "bold" : st.italic ? "italic" : "normal";
      const font = pdfFontOf(st.font);
      const color = rgbOf(st.color) ?? (st.href ? PDF_COLORS.brand : heading ? PDF_COLORS.ink : baseColor);
      setFont({ font, fontStyle, pt });
      const spaceW = doc.getTextWidth(" ");
      for (const token of pdfText(run.text.replace(/ /g, " ")).split(/( +)/)) {
        if (!token) continue;
        if (token.startsWith(" ")) {
          pushWord();
          pendingSpace = spaceW;
          continue;
        }
        if (!word) {
          word = { pieces: [], width: 0, space: pendingSpace };
          pendingSpace = 0;
        }
        const piece: Piece = { text: token, width: doc.getTextWidth(token), pt, font, fontStyle, style: st, color };
        word.pieces.push(piece);
        word.width += piece.width;
      }
    }
    pushWord();
    line.last = true;
    lines.push(line);

    // --- draw ---
    let markerDone = false;
    for (const l of lines) {
      const maxPt = Math.max(blockPt * (l.words.length ? 0 : 1), ...l.words.flatMap((w) => w.pieces.map((p) => p.pt)));
      const baseline = lineBox(maxPt);
      const x0 = left + indent;
      if (block.list?.marker && !markerDone) {
        markerDone = true;
        const marker = block.list.marker;
        doc.setTextColor(...baseColor);
        doc.setFillColor(...baseColor);
        doc.setDrawColor(...baseColor);
        if (marker.ordered) {
          doc.setFont("helvetica", "normal");
          doc.setFontSize(blockPt);
          doc.text(`${marker.number}.`, x0 - 1.5, baseline, { align: "right" });
        } else {
          const r = blockPt * PT * 0.17;
          const cx = x0 - 2.8;
          const cy = baseline - blockPt * PT * 0.3;
          const depth = block.list.depth;
          doc.setLineWidth(0.2);
          if (depth === 2) doc.circle(cx, cy, r, "S");
          else if (depth >= 3) doc.rect(cx - r, cy - r, r * 2, r * 2, "F");
          else doc.circle(cx, cy, r, "F");
        }
      }
      const free = width - l.width;
      const align: RichAlign = block.align;
      let x = align === "center" ? x0 + free / 2 : align === "right" ? x0 + free : x0;
      const gaps = l.words.length - 1;
      const stretch = align === "justify" && !l.last && gaps > 0 ? free / gaps : 0;
      l.words.forEach((w, wi) => {
        if (wi > 0) {
          // Underline, strike-through and highlight run on across the space between two words that both have them.
          const prev = l.words[wi - 1].pieces.at(-1)!;
          const next = w.pieces[0];
          const gap = w.space + stretch;
          const bg = prev.style.background && prev.style.background === next.style.background ? rgbOf(prev.style.background) : undefined;
          if (bg) {
            doc.setFillColor(...bg);
            doc.rect(x, baseline - prev.pt * PT * ASCENT, gap, prev.pt * PT, "F");
          }
          doc.setDrawColor(...prev.color);
          doc.setLineWidth(Math.max(0.1, prev.pt * 0.018));
          if ((prev.style.underline || prev.style.href) && (next.style.underline || next.style.href)) doc.line(x, baseline + prev.pt * PT * 0.12, x + gap, baseline + prev.pt * PT * 0.12);
          if (prev.style.strike && next.style.strike) doc.line(x, baseline - prev.pt * PT * 0.28, x + gap, baseline - prev.pt * PT * 0.28);
          x += gap;
        }
        for (const p of w.pieces) {
          setFont(p);
          const ascent = p.pt * PT * ASCENT;
          const bg = rgbOf(p.style.background);
          if (bg) {
            doc.setFillColor(...bg);
            doc.rect(x, baseline - ascent, p.width, p.pt * PT, "F");
          }
          doc.setTextColor(...p.color);
          doc.text(p.text, x, baseline);
          const lw = Math.max(0.1, p.pt * 0.018);
          if (p.style.underline || p.style.href) {
            doc.setDrawColor(...p.color);
            doc.setLineWidth(lw);
            doc.line(x, baseline + p.pt * PT * 0.12, x + p.width, baseline + p.pt * PT * 0.12);
          }
          if (p.style.strike) {
            doc.setDrawColor(...p.color);
            doc.setLineWidth(lw);
            doc.line(x, baseline - p.pt * PT * 0.28, x + p.width, baseline - p.pt * PT * 0.28);
          }
          if (p.style.href) doc.link(x, baseline - ascent, p.width, p.pt * PT, { url: p.style.href });
          x += p.width;
        }
      });
    }
    if (heading) top += blockPt * PT * 0.2;
  }
  return top + basePt * PT * ASCENT + 2;
}
