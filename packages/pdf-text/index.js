import opentype from 'opentype.js';
import fontData from './font-data.js';
import fallbackFontData from './fallback-font-data.js';

function lazyFont(data) {
  let font;
  return () => {
    if (!font) {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      font = opentype.parse(bytes.buffer);
    }
    return font;
  };
}
const unicodeFont = lazyFont(fontData);
const symbolFont = lazyFont(fallbackFontData);
const number = (n) => Number(n.toFixed(3)).toString();
const hexByte = (n) => n.toString(16).padStart(2, '0');
const utf16 = (text) =>
  Array.from({ length: text.length }, (_, i) =>
    text.charCodeAt(i).toString(16).padStart(4, '0'),
  ).join('');
export const normalizePdfText = (text) =>
  text
    .normalize('NFC')
    // Copy/paste and localized formatting introduce nonprinting characters.
    // They must not be sent to a glyph font as if they were visible letters.
    .replace(/[\p{Cf}\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/gu, '')
    .replace(/\s/gu, ' ')
    .replace(/\p{Cc}/gu, '')
    .replace(/[’‘]/g, "'")
    .replace(/[–—]/g, '-');

export class PdfTextError extends Error {
  code = 'PDF_UNSUPPORTED_CHARACTER';
  constructor(character) {
    super(
      `Le caractère « ${character} » (U+${character.codePointAt(0).toString(16).toUpperCase()}) n’est pas disponible dans la police PDF.`,
    );
    this.name = 'PdfTextError';
  }
}
const units = (text) => [...text].reduce((n, c) => n + (c.codePointAt(0) > 255 ? 2 : 1), 0);

/** Retain Unicode, wrap CJK at glyph boundaries, and never split a surrogate pair. */
export function wrapPdfText(text, max = 92) {
  const lines = [];
  let line = '';
  for (let word of normalizePdfText(text).split(/\s+/)) {
    if (line && units(line) + units(word) + 1 > max) {
      lines.push(line);
      line = '';
    }
    while (units(word) > max) {
      let count = 0,
        end = 0;
      const chars = [...word];
      while (end < chars.length && count + units(chars[end]) <= max) count += units(chars[end++]);
      if (!end) throw new Error('PDF_TEXT_COLUMN_TOO_NARROW');
      lines.push(chars.slice(0, end).join(''));
      word = chars.slice(end).join('');
    }
    line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}

function glyphProgram(glyph, bold, unitsPerEm) {
  const scale = 1000 / unitsPerEm;
  const bbox = glyph.getBoundingBox();
  const width = glyph.advanceWidth * scale;
  const bounds = [bbox.x1, bbox.y1, bbox.x2, bbox.y2].map((n) => number(n * scale));
  const ops = [`${number(width)} 0 ${bounds.join(' ')} d1`];
  let x = 0,
    y = 0;
  for (const command of glyph.path.commands) {
    const p = command;
    const xy = (...values) => values.map((v) => number(v * scale)).join(' ');
    if (p.type === 'M') ops.push(`${xy(p.x, p.y)} m`);
    else if (p.type === 'L') ops.push(`${xy(p.x, p.y)} l`);
    else if (p.type === 'C') ops.push(`${xy(p.x1, p.y1, p.x2, p.y2, p.x, p.y)} c`);
    else if (p.type === 'Q')
      ops.push(
        `${xy(x + ((p.x1 - x) * 2) / 3, y + ((p.y1 - y) * 2) / 3, p.x + ((p.x1 - p.x) * 2) / 3, p.y + ((p.y1 - p.y) * 2) / 3, p.x, p.y)} c`,
      );
    else if (p.type === 'Z') ops.push('h');
    if (p.x !== undefined) {
      x = p.x;
      y = p.y;
    }
  }
  // The paths are embedded, so no font installation/download is needed by a PDF viewer.
  ops.push(bold ? '12 w B' : 'f');
  return { stream: ops.join('\n'), width };
}

/** Per-document subset of embedded Unicode glyph outlines with a searchable ToUnicode map.
 * Latin stays on the existing Helvetica fonts, preserving the original receipt layout.
 */
export class PdfUnicodeText {
  resources = '__PDF_UNICODE_FONTS__';
  glyphs = new Map();
  groups = [];

  glyph(character, bold) {
    const key = `${character}:${bold}`;
    if (this.glyphs.has(key)) return this.glyphs.get(key);
    let sourceFont = unicodeFont();
    let source = sourceFont.charToGlyph(character);
    if (!source.index) {
      sourceFont = symbolFont();
      source = sourceFont.charToGlyph(character);
    }
    if (!source.index) throw new PdfTextError(character);
    let group = this.groups.at(-1);
    if (!group || group.length === 255) {
      group = [];
      this.groups.push(group);
    }
    const glyph = {
      character,
      bold,
      source,
      unitsPerEm: sourceFont.unitsPerEm,
      code: group.length + 1,
      font: `U${this.groups.length}`,
    };
    group.push(glyph);
    this.glyphs.set(key, glyph);
    return glyph;
  }

  draw(text, x, y, size, bold = false) {
    const runs = [];
    for (const character of normalizePdfText(text)) {
      const cp = character.codePointAt(0);
      let name, code;
      if ((cp >= 32 && cp <= 126) || (cp >= 160 && cp <= 255) || character === '€') {
        name = bold ? 'F2' : 'F1';
        code = character === '€' ? 128 : cp;
      } else {
        const glyph = this.glyph(character, bold);
        name = glyph.font;
        code = glyph.code;
      }
      let run = runs.at(-1);
      if (!run || run.name !== name) {
        run = { name, hex: '' };
        runs.push(run);
      }
      run.hex += hexByte(code);
    }
    if (!runs.length) runs.push({ name: bold ? 'F2' : 'F1', hex: '' });
    return `BT /${runs[0].name} ${size} Tf ${x} ${y} Td <${runs[0].hex}> Tj${runs
      .slice(1)
      .map((run) => ` /${run.name} ${size} Tf <${run.hex}> Tj`)
      .join('')} ET`;
  }

  finish(objects) {
    const refs = [];
    const add = (object) => {
      objects.push(object);
      return objects.length;
    };
    const stream = (text) => `<< /Length ${text.length} >>\nstream\n${text}\nendstream`;
    for (const [index, group] of this.groups.entries()) {
      const programs = group.map((g) => glyphProgram(g.source, g.bold, g.unitsPerEm));
      const charProcs = programs.map((p, i) => `/g${i + 1} ${add(stream(p.stream))} 0 R`).join(' ');
      const mapping = group.map((g) => `<${hexByte(g.code)}> <${utf16(g.character)}>`);
      const chunks = [];
      for (let i = 0; i < mapping.length; i += 100) {
        const rows = mapping.slice(i, i + 100);
        chunks.push(`${rows.length} beginbfchar\n${rows.join('\n')}\nendbfchar`);
      }
      const cmap = add(
        stream(
          `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Unicode def\n/CMapType 2 def\n1 begincodespacerange\n<00> <ff>\nendcodespacerange\n${chunks.join('\n')}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`,
        ),
      );
      const id = add(
        `<< /Type /Font /Subtype /Type3 /Name /U${index + 1} /FontBBox [-1100 -1100 2100 2100] /FontMatrix [0.001 0 0 0.001 0 0] /CharProcs << ${charProcs} >> /Encoding << /Type /Encoding /Differences [1 ${group.map((g) => `/g${g.code}`).join(' ')}] >> /FirstChar 1 /LastChar ${group.length} /Widths [${programs.map((p) => number(p.width)).join(' ')}] /Resources << >> /ToUnicode ${cmap} 0 R >>`,
      );
      refs.push(`/U${index + 1} ${id} 0 R`);
    }
    for (let i = 0; i < objects.length; i++)
      objects[i] = objects[i].replaceAll(this.resources, refs.join(' '));
  }
}
