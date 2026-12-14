export type ExportResource =
  | 'exchanges'
  | 'purchases'
  | 'sales'
  | 'stock'
  | 'stockLots'
  | 'consignments'
  | 'payments'
  | 'contacts';
type Row = Record<string, unknown>;
function flatten(row: Row, prefix = ''): Row {
  const result: Row = {};
  for (const [key, value] of Object.entries(row)) {
    const name = prefix ? `${prefix}.${key}` : key;
    if (value !== null && typeof value === 'object' && !Array.isArray(value))
      Object.assign(result, flatten(value as Row, name));
    else result[name] = Array.isArray(value) ? JSON.stringify(value) : value;
  }
  return result;
}
/** Text is quoted and spreadsheet formulas are escaped, including after leading whitespace. */
export function csvCell(value: unknown) {
  let text = value == null ? '' : String(value);
  if (typeof value !== 'number' && /^\s*[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}
export function exportCsv(input: Row[]) {
  const rows = input.flatMap<Row>((row) =>
    Array.isArray(row.items)
      ? row.items.map((item) => flatten({ ...row, items: undefined, item }))
      : [flatten(row)],
  );
  const columns = [
    ...new Set(rows.flatMap((row) => Object.keys(row).filter((key) => row[key] !== undefined))),
  ];
  return (
    '\uFEFF' +
    [
      columns.map(csvCell).join(';'),
      ...rows.map((row) => columns.map((key) => csvCell(row[key])).join(';')),
    ].join('\r\n')
  );
}
export async function collectExport(
  request: <T>(path: string) => Promise<T>,
  resource: ExportResource,
  assertActive: () => void,
) {
  const rows: Row[] = [],
    seen = new Set<string>();
  let cursor: string | null = null;
  for (;;) {
    assertActive();
    const params = new URLSearchParams({ size: '25' });
    if (cursor) params.set('cursor', cursor);
    const page = await request<{ items: Row[]; nextCursor: string | null; isDone: boolean }>(
      `/exports/${resource}?${params}`,
    );
    assertActive();
    if (!page || !Array.isArray(page.items) || typeof page.isDone !== 'boolean')
      throw new Error('Réponse d’export invalide. Aucun fichier incomplet ne sera partagé.');
    rows.push(...page.items);
    if (page.isDone) return rows;
    if (!page.nextCursor || seen.has(page.nextCursor))
      throw new Error('Export incomplet. Réessayez le chargement.');
    seen.add(page.nextCursor);
    cursor = page.nextCursor;
  }
}
