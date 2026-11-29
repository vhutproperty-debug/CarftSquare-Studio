export const WHATSAPP_CONTACT_CSV_COLUMNS = [
  'Name',
  'Phone',
  'Project',
  'Unit',
  'Source',
  'Campaign',
  'Role',
  'Notes',
] as const;

export const WHATSAPP_CONTACT_CSV_HELP = 'Name, Phone, Project, Unit, Source, Campaign, Role, Notes. Name, Phone, and Project are required on each new row. Unit is stored for ops only and is never included in a WhatsApp message. Role is Primary or Additional.';

export const IMPORT_ROW_LIMIT = 5000;

export const IMPORT_FIELDS = [
  'name',
  'phone',
  'project',
  'unit',
  'source',
  'campaign',
  'role',
  'notes',
] as const;

export type ImportField = (typeof IMPORT_FIELDS)[number];

export const IMPORT_FIELD_LABELS: Record<ImportField, string> = {
  name: 'Name',
  phone: 'Phone',
  project: 'Project',
  unit: 'Unit',
  source: 'Source',
  campaign: 'Campaign',
  role: 'Role',
  notes: 'Notes',
};

const ALIASES: Record<string, ImportField> = {
  name: 'name',
  'owner name': 'name',
  'contact name': 'name',
  'full name': 'name',
  owner: 'name',
  contact: 'name',
  phone: 'phone',
  mobile: 'phone',
  'mobile number': 'phone',
  'phone number': 'phone',
  whatsapp: 'phone',
  wa: 'phone',
  project: 'project',
  'project name': 'project',
  society: 'project',
  complex: 'project',
  building: 'project',
  unit: 'unit',
  flat: 'unit',
  'flat no': 'unit',
  'flat number': 'unit',
  'unit number': 'unit',
  apartment: 'unit',
  apt: 'unit',
  source: 'source',
  campaign: 'campaign',
  'source campaign': 'campaign',
  role: 'role',
  notes: 'notes',
  note: 'notes',
  remarks: 'notes',
  remark: 'notes',
};

export function headerKey(value: string): string {
  return value.trim().toLowerCase().replace(/[_./]+/g, ' ').replace(/\s+/g, ' ');
}

export function cleanCell(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Number.isInteger(value) ? String(value) : String(value).replace(/\.0+$/, '');
  }
  let text = value == null ? '' : String(value).trim();
  if (/^\d+\.0+$/.test(text)) text = text.replace(/\.0+$/, '');
  return text.replace(/\s+/g, ' ').trim();
}

export function blankImportRecord(): Record<ImportField, string> {
  return {
    name: '',
    phone: '',
    project: '',
    unit: '',
    source: '',
    campaign: '',
    role: '',
    notes: '',
  };
}

export function suggestColumnMapping(headers: string[]): Partial<Record<ImportField, string>> {
  const mapping: Partial<Record<ImportField, string>> = {};
  for (const header of headers) {
    const field = ALIASES[headerKey(header)];
    if (field && !mapping[field]) mapping[field] = header;
  }
  return mapping;
}

export function recordsFromMapping(
  headers: string[],
  rows: string[][],
  mapping: Partial<Record<ImportField, string>>,
): Array<Record<ImportField, string>> {
  const index = new Map(headers.map((header, position) => [header, position]));
  const records: Array<Record<ImportField, string>> = [];
  for (const row of rows) {
    const record = blankImportRecord();
    for (const field of IMPORT_FIELDS) {
      const header = mapping[field];
      if (!header) continue;
      const position = index.get(header);
      if (position == null) continue;
      record[field] = cleanCell(row[position] || '');
    }
    if (IMPORT_FIELDS.some((field) => record[field])) records.push(record);
  }
  return records;
}

/** Canonical fields, with header aliases such as Mobile, Flat, and Owner Name. */
export function normalizeImportRow(row: unknown): Record<ImportField, string> {
  const record = blankImportRecord();
  if (!row || typeof row !== 'object' || Array.isArray(row)) return record;
  const source = row as Record<string, unknown>;
  for (const field of IMPORT_FIELDS) {
    if (source[field] != null) record[field] = cleanCell(source[field]);
  }
  for (const [key, value] of Object.entries(source)) {
    const field = ALIASES[headerKey(key)];
    if (!field || record[field]) continue;
    record[field] = cleanCell(value);
  }
  return record;
}
