import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import {
  ALFT_TIER_WORDING_INTRO,
  ALFT_TIER_WORDING_TIPS,
  getAlftTierGuideRows,
} from '@/lib/alft-tier-wording-guide';

const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN = 48;
const CONTENT_W = PAGE_W - MARGIN * 2;

const TIER_COLORS: Record<string, [number, number, number]> = {
  '1': [0.09, 0.55, 0.36],
  '2': [0.15, 0.45, 0.75],
  '3': [0.85, 0.55, 0.08],
  '4': [0.8, 0.3, 0.12],
  '5': [0.6, 0.12, 0.2],
};

/** Standard PDF fonts only support WinAnsi — normalize everything else. */
function clean(text: string): string {
  return String(text ?? '')
    .replace(/[\u2192\u21D2]/g, '->')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[^\x20-\x7E\u00A0-\u00FF\n]/g, '');
}

function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of clean(text).split('\n')) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (!words.length) {
      lines.push('');
      continue;
    }
    let line = '';
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(test, size) <= maxWidth) {
        line = test;
      } else {
        if (line) lines.push(line);
        line = word;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

/** Builds a printable, easy-to-read Tier Level wording guide PDF in the browser. */
export async function buildAlftTierWordingGuidePdf(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const italic = await pdf.embedFont(StandardFonts.HelveticaOblique);
  const rows = getAlftTierGuideRows();

  let page: PDFPage = pdf.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - MARGIN;

  const ensure = (needed: number) => {
    if (y - needed < MARGIN + 18) {
      page = pdf.addPage([PAGE_W, PAGE_H]);
      y = PAGE_H - MARGIN;
    }
  };

  const text = (
    value: string,
    opts: { font?: PDFFont; size?: number; color?: [number, number, number]; indent?: number; gap?: number } = {}
  ) => {
    const font = opts.font || regular;
    const size = opts.size || 10;
    const indent = opts.indent || 0;
    const color = opts.color || [0.1, 0.12, 0.16];
    const lines = wrap(value, font, size, CONTENT_W - indent);
    const lineHeight = size * 1.35;
    for (const line of lines) {
      ensure(lineHeight);
      y -= lineHeight;
      if (line) {
        page.drawText(line, { x: MARGIN + indent, y, size, font, color: rgb(...color) });
      }
    }
    y -= opts.gap ?? 0;
  };

  const bullets = (items: string[], opts: { size?: number; color?: [number, number, number] } = {}) => {
    const size = opts.size || 10;
    const lineHeight = size * 1.35;
    for (const item of items) {
      const lines = wrap(item, regular, size, CONTENT_W - 16);
      lines.forEach((line, idx) => {
        ensure(lineHeight);
        y -= lineHeight;
        if (idx === 0) {
          page.drawText('-', {
            x: MARGIN + 4,
            y,
            size,
            font: bold,
            color: rgb(...(opts.color || [0.1, 0.12, 0.16])),
          });
        }
        page.drawText(line, {
          x: MARGIN + 16,
          y,
          size,
          font: regular,
          color: rgb(...(opts.color || [0.1, 0.12, 0.16])),
        });
      });
    }
    y -= 4;
  };

  // ---- Title ----
  text('Tier Level Descriptions - Wording Guide', { font: bold, size: 20, gap: 4 });
  text('Kaiser ALFT / Assisted Living | For Social Workers | Connections Care Home Consultants', {
    size: 9,
    color: [0.4, 0.43, 0.5],
    gap: 10,
  });
  text(ALFT_TIER_WORDING_INTRO, { size: 11, gap: 8 });

  // ---- Tips ----
  ensure(40);
  text('How to use this guide', { font: bold, size: 13, gap: 3 });
  bullets(ALFT_TIER_WORDING_TIPS, { size: 10 });
  y -= 6;

  // ---- Quick compare ----
  ensure(80);
  text('Quick compare', { font: bold, size: 13, gap: 4 });
  for (const row of rows) {
    const color = TIER_COLORS[row.tier] || [0.2, 0.2, 0.2];
    ensure(34);
    text(`Tier ${row.tier}: ${row.levelLabel}`, { font: bold, size: 10.5, color });
    text(row.guide.plainSummary, { size: 9.5, indent: 10, gap: 3 });
  }

  // ---- One section per tier ----
  for (const row of rows) {
    page = pdf.addPage([PAGE_W, PAGE_H]);
    y = PAGE_H - MARGIN;
    const color = TIER_COLORS[row.tier] || [0.2, 0.2, 0.2];

    page.drawRectangle({ x: MARGIN, y: y - 34, width: CONTENT_W, height: 34, color: rgb(...color) });
    page.drawText(clean(`Tier ${row.tier}: ${row.levelLabel}`), {
      x: MARGIN + 10,
      y: y - 22,
      size: 13,
      font: bold,
      color: rgb(1, 1, 1),
      maxWidth: CONTENT_W - 20,
    });
    y -= 48;

    text('In plain words', { font: bold, size: 11, color, gap: 1 });
    text(row.guide.plainSummary, { size: 10.5, gap: 8 });

    text('Words to use in the CS Summary', { font: bold, size: 11, color, gap: 1 });
    bullets(row.guide.useWords, { size: 10 });
    y -= 4;

    text('Example wording (adapt to what you observed)', { font: bold, size: 11, color, gap: 1 });
    text(row.guide.exampleWording, { font: italic, size: 10, gap: 8 });

    text('Words to avoid when requesting this tier', { font: bold, size: 11, color: [0.6, 0.15, 0.15], gap: 1 });
    bullets(row.guide.avoidWords, { size: 10 });
    y -= 4;

    text('Primary indicators', { font: bold, size: 11, color, gap: 1 });
    bullets(row.primaryIndicators, { size: 10 });
    y -= 4;

    text('Official definition', { font: bold, size: 11, color, gap: 1 });
    text(row.definition, { size: 9.5, color: [0.25, 0.28, 0.33], gap: 6 });

    text('Placement / review notes', { font: bold, size: 11, color, gap: 1 });
    text(row.placementReviewNotes, { size: 9.5, color: [0.25, 0.28, 0.33] });
  }

  // ---- Page numbers ----
  const pages = pdf.getPages();
  pages.forEach((p, idx) => {
    p.drawText(`Tier Level Descriptions - Page ${idx + 1} of ${pages.length}`, {
      x: MARGIN,
      y: 24,
      size: 8,
      font: regular,
      color: rgb(0.5, 0.52, 0.58),
    });
  });

  return pdf.save();
}

export async function downloadAlftTierWordingGuidePdf(fileName = 'Tier-Level-Descriptions-Wording-Guide.pdf') {
  const bytes = await buildAlftTierWordingGuidePdf();
  const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
