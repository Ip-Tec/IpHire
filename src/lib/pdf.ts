// Turns a CV written in plain text or simple Markdown into a PDF, with no
// extra packages. It uses the PDF standard fonts Helvetica and Helvetica-Bold,
// so the file is small and opens everywhere, and job sites accept it.

const PAGE_WIDTH = 595; // A4, in points
const PAGE_HEIGHT = 842;
const MARGIN = 56;

// Helvetica character widths (per 1000 units) for characters 32 to 126
const WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

// Characters outside Latin-1 that the standard fonts can still show
const WIN_ANSI: Record<string, number> = {
  '€': 0x80, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '™': 0x99,
};

function toWinAnsi(text: string): number[] {
  const codes: number[] = [];
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 63;
    if (WIN_ANSI[ch] !== undefined) codes.push(WIN_ANSI[ch]);
    else if (code === 9) codes.push(32);
    else if ((code >= 32 && code < 127) || (code >= 160 && code <= 255)) codes.push(code);
    else codes.push(63); // "?"
  }
  return codes;
}

function textWidth(codes: number[], size: number, bold: boolean): number {
  const units = codes.reduce((sum, c) => sum + (c >= 32 && c <= 126 ? WIDTHS[c - 32] : 556), 0);
  return (units * size * (bold ? 1.05 : 1)) / 1000;
}

function pdfString(codes: number[]): string {
  return codes
    .map((c) => {
      if (c === 40 || c === 41 || c === 92) return `\\${String.fromCharCode(c)}`;
      if (c < 32 || c > 126) return `\\${c.toString(8).padStart(3, '0')}`;
      return String.fromCharCode(c);
    })
    .join('');
}

interface Line {
  text: string;
  size: number;
  bold: boolean;
  gapBefore: number;
  indent: number;
}

/** Simple Markdown to styled lines: headings, bullets, bold markers and links. */
function toLines(source: string): Line[] {
  const lines: Line[] = [];
  let gap = 0;
  for (const raw of source.replace(/\r\n?/g, '\n').split('\n')) {
    let text = raw.trimEnd();
    if (!text.trim()) {
      gap = Math.max(gap, 6);
      continue;
    }
    text = text
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '$1 ($2)')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/__([^_]+)__/g, '$1')
      .replace(/`([^`]+)`/g, '$1');

    let size = 10.5;
    let bold = false;
    let indent = 0;
    let before = gap;
    const heading = text.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      text = heading[2];
      bold = true;
      size = level === 1 ? 18 : level === 2 ? 13 : 11.5;
      before = Math.max(before, level === 1 ? 0 : 10);
    } else if (/^\s*[-*+]\s+/.test(text)) {
      text = `• ${text.replace(/^\s*[-*+]\s+/, '')}`;
      indent = 10;
    } else if (/^\s*(---+|\*\*\*+)\s*$/.test(text)) {
      gap = Math.max(gap, 6);
      continue;
    }
    lines.push({ text: text.trim(), size, bold, gapBefore: before, indent });
    gap = 0;
  }
  return lines;
}

function wrap(line: Line, maxWidth: number): number[][] {
  const words = line.text.split(/\s+/);
  const out: number[][] = [];
  let current: string[] = [];
  const fits = (parts: string[]) => textWidth(toWinAnsi(parts.join(' ')), line.size, line.bold) <= maxWidth;
  for (const word of words) {
    if (current.length === 0 || fits([...current, word])) current.push(word);
    else {
      out.push(toWinAnsi(current.join(' ')));
      current = [word];
    }
  }
  if (current.length) out.push(toWinAnsi(current.join(' ')));
  return out;
}

/** A PDF file (bytes) for the given CV text. */
export function textToPdf(source: string, title = 'CV'): Buffer {
  const pages: string[] = [];
  let ops: string[] = [];
  let y = PAGE_HEIGHT - MARGIN;
  const newPage = () => {
    pages.push(ops.join('\n'));
    ops = [];
    y = PAGE_HEIGHT - MARGIN;
  };

  for (const line of toLines(source)) {
    const leading = line.size * 1.35;
    const parts = wrap(line, PAGE_WIDTH - 2 * MARGIN - line.indent);
    y -= line.gapBefore;
    parts.forEach((codes, i) => {
      if (y - line.size < MARGIN) newPage();
      y -= leading;
      const x = MARGIN + line.indent + (i > 0 && line.indent ? 9 : 0);
      ops.push(`BT /${line.bold ? 'F2' : 'F1'} ${line.size} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td (${pdfString(codes)}) Tj ET`);
    });
  }
  if (ops.length || pages.length === 0) pages.push(ops.join('\n'));

  // Objects: 1 catalog, 2 pages, 3 and 4 fonts, 5 info, then a page and its content for each page
  const objects: string[] = [];
  const pageIds = pages.map((_, i) => 6 + i * 2);
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`;
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  objects[5] = `<< /Title (${pdfString(toWinAnsi(title))}) /Producer (IpHire) >>`;
  pages.forEach((content, i) => {
    const pageId = pageIds[i];
    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] ` +
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageId + 1} 0 R >>`;
    objects[pageId + 1] = `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`;
  });

  let out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = Buffer.byteLength(out, 'latin1');
    out += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id++) out += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
