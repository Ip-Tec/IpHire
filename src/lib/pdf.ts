// Turns a CV written in plain text or simple Markdown into a PDF, with no
// extra packages. The layout is made for applicant tracking systems (ATS):
// one column, real selectable text in the standard Helvetica fonts, standard
// section headings (Summary, Experience, Skills, Education...), and no
// tables, images or text boxes. Section headings get a thin rule under them.

const PAGE_WIDTH = 595; // A4, in points
const PAGE_HEIGHT = 842;
const MARGIN = 54; // 0.75 inch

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

type Kind = 'name' | 'contact' | 'section' | 'role' | 'bullet' | 'body';

interface Line {
  text: string;
  size: number;
  bold: boolean;
  gapBefore: number;
  indent: number;
  kind: Kind;
}

// Headings that ATS software looks for, and the common ways people write them
const SECTIONS: [RegExp, string][] = [
  [/^(professional |career |executive |personal )?(summary|profile|objective|about( me)?)$/i, 'Summary'],
  [/^((work|professional|employment|relevant|career) )?(experience|history|employment)( history)?$/i, 'Experience'],
  [/^((technical|core|key|professional) )?(skills|competencies|expertise|technologies|tech stack)( and tools)?$/i, 'Skills'],
  [/^(education|academic background|education and training|qualifications)$/i, 'Education'],
  [/^((personal|selected|key|notable) )?projects$/i, 'Projects'],
  [/^(certifications?|licen[cs]es( and certifications)?|certificates|courses)$/i, 'Certifications'],
  [/^languages$/i, 'Languages'],
  [/^(awards|achievements|honou?rs|awards and achievements)$/i, 'Awards'],
  [/^(volunteer(ing)?|volunteer experience)$/i, 'Volunteering'],
  [/^references$/i, 'References'],
];

function standardSection(text: string): string | null {
  const clean = text.replace(/[:\s]+$/, '').trim();
  for (const [pattern, name] of SECTIONS) if (pattern.test(clean)) return name;
  return null;
}

/** Simple Markdown or plain text to CV lines: name, contact line, sections, roles, bullets. */
function toLines(source: string): Line[] {
  const lines: Line[] = [];
  let gap = 0;
  for (const raw of source.replace(/\r\n?/g, '\n').split('\n')) {
    let text = raw.trimEnd();
    if (!text.trim()) {
      gap = Math.max(gap, 4);
      continue;
    }
    if (/^\s*(---+|\*\*\*+|___+)\s*$/.test(text)) {
      gap = Math.max(gap, 4);
      continue;
    }
    text = text
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '$1 ($2)')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/__([^_]+)__/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .trim();

    const heading = text.match(/^(#{1,6})\s+(.*)$/);
    const level = heading ? heading[1].length : 0;
    const body = heading ? heading[2].trim() : text;
    const isFirst = lines.length === 0;
    const plainSection = !heading && body.length <= 40 && !/^[-*+•]\s/.test(body) && standardSection(body);

    if ((level === 1 && isFirst) || (isFirst && !heading && body.length <= 60)) {
      lines.push({ text: body, size: 20, bold: true, gapBefore: 0, indent: 0, kind: 'name' });
    } else if (lines.length === 1 && lines[0].kind === 'name' && !heading && !plainSection) {
      lines.push({ text: body, size: 9.5, bold: false, gapBefore: 2, indent: 0, kind: 'contact' });
    } else if (level === 1 || level === 2 || plainSection) {
      const name = standardSection(body) || body;
      lines.push({ text: name.toUpperCase(), size: 11, bold: true, gapBefore: 14, indent: 0, kind: 'section' });
    } else if (level >= 3) {
      lines.push({ text: body, size: 10.5, bold: true, gapBefore: Math.max(gap, 6), indent: 0, kind: 'role' });
    } else if (/^[-*+•]\s+/.test(body) || /^\s+[-*+•]\s+/.test(raw)) {
      lines.push({ text: `• ${body.replace(/^[-*+•]\s+/, '')}`, size: 10, bold: false, gapBefore: gap ? 2 : 0, indent: 12, kind: 'bullet' });
    } else {
      lines.push({ text: body, size: 10, bold: false, gapBefore: gap, indent: 0, kind: 'body' });
    }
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
export function textToPdf(source: string, title = 'CV', author = ''): Buffer {
  const pages: string[] = [];
  let ops: string[] = [];
  let y = PAGE_HEIGHT - MARGIN;
  const newPage = () => {
    pages.push(ops.join('\n'));
    ops = [];
    y = PAGE_HEIGHT - MARGIN;
  };

  const all = toLines(source);
  all.forEach((line, index) => {
    const leading = line.size * (line.kind === 'name' ? 1.2 : 1.38);
    const parts = wrap(line, PAGE_WIDTH - 2 * MARGIN - line.indent);
    // Keep a heading on the same page as the first lines under it
    const keepWith = line.kind === 'section' || line.kind === 'role' ? 3 * (all[index + 1]?.size ?? 10) * 1.4 : 0;
    if (y - line.gapBefore - leading * parts.length - keepWith < MARGIN && ops.length) newPage();
    else y -= line.gapBefore;

    parts.forEach((codes, i) => {
      if (y - leading < MARGIN) newPage();
      y -= leading;
      // Bullet text wraps with a hanging indent, under the first word
      const x = MARGIN + line.indent + (i > 0 && line.kind === 'bullet' ? 8 : 0);
      const gray = line.kind === 'contact' ? '0.25 g ' : '';
      ops.push(`${gray}BT /${line.bold ? 'F2' : 'F1'} ${line.size} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td (${pdfString(codes)}) Tj ET${gray ? ' 0 g' : ''}`);
    });
    if (line.kind === 'section') {
      const ruleY = (y - 3.5).toFixed(1);
      ops.push(`0.6 G 0.6 w ${MARGIN} ${ruleY} m ${PAGE_WIDTH - MARGIN} ${ruleY} l S 0 G`);
      y -= 4;
    }
  });
  if (ops.length || pages.length === 0) pages.push(ops.join('\n'));

  // Objects: 1 catalog, 2 pages, 3 and 4 fonts, 5 info, then a page and its content for each page
  const objects: string[] = [];
  const pageIds = pages.map((_, i) => 6 + i * 2);
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`;
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  objects[5] = `<< /Title (${pdfString(toWinAnsi(title))})${author ? ` /Author (${pdfString(toWinAnsi(author))})` : ''} /Producer (IpHire) >>`;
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
