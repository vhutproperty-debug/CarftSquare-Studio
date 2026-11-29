import { parseCsv } from '@/lib/ops/csv';
import {
  IMPORT_ROW_LIMIT,
  WHATSAPP_CONTACT_CSV_HELP,
  normalizeImportRow,
  recordsFromMapping,
  suggestColumnMapping,
  type ImportField,
} from '@/lib/ops/whatsapp-contacts/columns';
import { readXlsxSheets } from '@/lib/ops/projects/xlsx';
import { WhatsAppContactImportError } from '@/lib/ops/whatsapp-contacts/types';

const MAX_UPLOAD_BYTES = 4_000_000;

export function assertContactUploadSize(size: number): void {
  if (size > MAX_UPLOAD_BYTES) {
    throw new WhatsAppContactImportError('This file is over 4MB. Save it as CSV and split it into smaller files.');
  }
}

export function tableFromContactUpload(filename: string, bytes: Buffer): { headers: string[]; rows: string[][] } {
  assertContactUploadSize(bytes.length);
  const lower = filename.toLowerCase();
  if (lower.endsWith('.xlsx')) {
    let sheets: ReturnType<typeof readXlsxSheets>;
    try {
      sheets = readXlsxSheets(bytes);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The spreadsheet could not be read.';
      throw new WhatsAppContactImportError(message);
    }
    const sheet = sheets[0];
    if (!sheet?.rows?.length) throw new WhatsAppContactImportError('The spreadsheet has no rows.');
    const [headers, ...rows] = sheet.rows;
    return {
      headers: headers.map((cell) => cell.trim()),
      rows: rows.filter((row) => row.some((cell) => cell.trim())),
    };
  }
  if (!lower.endsWith('.csv') && !lower.endsWith('.txt')) {
    throw new WhatsAppContactImportError('Upload a .csv or .xlsx file.');
  }
  const parsed = parseCsv(bytes.toString('utf8'));
  if (!parsed.length) throw new WhatsAppContactImportError('The CSV file has no rows.');
  const [headers, ...rows] = parsed;
  return { headers, rows };
}

export function rowsFromCsv(text: string): Array<Record<ImportField, string>> {
  const table = parseCsv(text);
  if (table.length < 2) {
    throw new WhatsAppContactImportError(`The CSV needs a header and at least one contact. Columns: ${WHATSAPP_CONTACT_CSV_HELP}`);
  }
  const [headers, ...rows] = table;
  const mapping = suggestColumnMapping(headers);
  if (!mapping.name || !mapping.phone || !mapping.project) {
    throw new WhatsAppContactImportError(`CSV needs Name, Phone, and Project columns. ${WHATSAPP_CONTACT_CSV_HELP}`);
  }
  const records = recordsFromMapping(headers, rows, mapping);
  if (!records.length) throw new WhatsAppContactImportError('The CSV has no contact rows.');
  if (records.length > IMPORT_ROW_LIMIT) {
    throw new WhatsAppContactImportError(`Import at most ${IMPORT_ROW_LIMIT} rows at a time.`);
  }
  return records;
}

export function rowsFromUpload(
  filename: string,
  bytes: Buffer,
  mapping: Partial<Record<ImportField, string>>,
): Array<Record<ImportField, string>> {
  const table = tableFromContactUpload(filename, bytes);
  if (!mapping.phone || !mapping.project || !mapping.name) {
    throw new WhatsAppContactImportError(`Map the Name, Phone, and Project columns. ${WHATSAPP_CONTACT_CSV_HELP}`);
  }
  const records = recordsFromMapping(table.headers, table.rows, mapping);
  if (!records.length) throw new WhatsAppContactImportError('The file has no contact rows.');
  if (records.length > IMPORT_ROW_LIMIT) {
    throw new WhatsAppContactImportError(`Import at most ${IMPORT_ROW_LIMIT} rows at a time.`);
  }
  return records;
}

export async function rowsFromImportRequest(request: Request): Promise<Array<Record<ImportField, string>>> {
  const contentType = request.headers.get('content-type') || '';
  if (contentType.includes('text/csv') || contentType.includes('text/plain')) {
    return rowsFromCsv(await request.text());
  }
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    throw new WhatsAppContactImportError(`Send JSON { rows: [...] } or a CSV body. Columns: ${WHATSAPP_CONTACT_CSV_HELP}`);
  }
  if (typeof (body as { csv?: unknown }).csv === 'string') {
    return rowsFromCsv((body as { csv: string }).csv);
  }
  const rows = Array.isArray(body)
    ? body
    : Array.isArray((body as { rows?: unknown }).rows)
      ? (body as { rows: unknown[] }).rows
      : Array.isArray((body as { contacts?: unknown }).contacts)
        ? (body as { contacts: unknown[] }).contacts
        : null;
  if (!rows) {
    throw new WhatsAppContactImportError(`Send JSON { rows: [...] } or { csv: "..." }. Columns: ${WHATSAPP_CONTACT_CSV_HELP}`);
  }
  if (!rows.length) throw new WhatsAppContactImportError('Send at least one contact row.');
  if (rows.length > IMPORT_ROW_LIMIT) {
    throw new WhatsAppContactImportError(`Import at most ${IMPORT_ROW_LIMIT} rows at a time.`);
  }
  return rows.map((row) => normalizeImportRow(row));
}
