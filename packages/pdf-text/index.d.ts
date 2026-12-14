export function normalizePdfText(text: string): string;
export function wrapPdfText(text: string, max?: number): string[];
export class PdfUnicodeText {
  readonly resources: string;
  draw(text: string, x: number, y: number, size: number, bold?: boolean): string;
  finish(objects: string[]): void;
}

export class PdfTextError extends Error {
  readonly code: 'PDF_UNSUPPORTED_CHARACTER';
  constructor(character: string);
}
