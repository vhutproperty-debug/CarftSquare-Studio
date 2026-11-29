import { randomUUID } from 'node:crypto';
import type { Db } from 'mongodb';
import {
  IMPORT_FIELDS,
  IMPORT_ROW_LIMIT,
  normalizeImportRow,
  type ImportField,
} from '@/lib/ops/whatsapp-contacts/columns';
import { cleanProjectName, parseInboxPhone, projectKey, threadLookupKeys } from '@/lib/ops/whatsapp-contacts/phone';
import {
  WA_INBOX_CONTACTS_COLLECTION,
  WhatsAppContactImportError,
  type WhatsAppContactImportResult,
  type WhatsAppContactRole,
  type WhatsAppInboxContact,
} from '@/lib/ops/whatsapp-contacts/types';

const ensured = new WeakSet<object>();
const SKIP_LIMIT = 30;

function text(value: unknown, max = 200): string {
  return String(value ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
}

function roleOf(value: unknown): WhatsAppContactRole | '' {
  const raw = text(value, 40).toLowerCase();
  if (!raw) return '';
  if (raw === 'additional' || raw === 'secondary' || raw === 'add' || raw === 'a') return 'Additional';
  if (raw === 'primary' || raw === 'main' || raw === 'p') return 'Primary';
  return '';
}

export async function ensureWhatsAppInboxContactIndexes(db: Db): Promise<void> {
  if (ensured.has(db)) return;
  const col = db.collection(WA_INBOX_CONTACTS_COLLECTION);
  await col.createIndex({ id: 1 }, { unique: true });
  await col.createIndex({ normalizedPhone: 1, projectKey: 1 }, { unique: true });
  await col.createIndex({ normalizedPhone: 1 });
  await col.createIndex({ threadPhone: 1 });
  await col.createIndex({ projectKey: 1 });
  ensured.add(db);
}

export function asWhatsAppInboxContact(doc: Record<string, unknown>): WhatsAppInboxContact {
  const role = roleOf(doc.role) || 'Primary';
  return {
    id: text(doc.id, 80),
    name: text(doc.name, 120),
    normalizedPhone: text(doc.normalizedPhone, 10),
    threadPhone: text(doc.threadPhone, 20) || text(doc.normalizedPhone, 10),
    phoneE164: text(doc.phoneE164, 20),
    project: text(doc.project, 160),
    projectKey: text(doc.projectKey, 160) || projectKey(doc.project),
    unit: text(doc.unit, 80),
    source: text(doc.source, 160),
    campaign: text(doc.campaign, 160),
    role,
    notes: text(doc.notes, 2000),
    createdAt: text(doc.createdAt, 40),
    updatedAt: text(doc.updatedAt, 40),
    createdBy: text(doc.createdBy, 160),
    updatedBy: text(doc.updatedBy, 160),
  };
}

function groupKey(phone: string, project: string): string {
  return `${phone}\u0000${projectKey(project)}`;
}

/**
 * One query for every phone on the current page. Callers must not look up
 * contacts inside a per-thread loop.
 */
export async function findContactsByThreadPhones(db: Db, phones: string[]): Promise<WhatsAppInboxContact[]> {
  await ensureWhatsAppInboxContactIndexes(db);
  const keys = [...new Set(phones.flatMap((phone) => threadLookupKeys(phone)))];
  if (!keys.length) return [];
  const docs = await db.collection(WA_INBOX_CONTACTS_COLLECTION)
    .find(
      { $or: [{ normalizedPhone: { $in: keys } }, { threadPhone: { $in: keys } }] },
      { projection: { _id: 0 } },
    )
    .limit(5000)
    .toArray();
  return docs.map((doc) => asWhatsAppInboxContact(doc as Record<string, unknown>));
}

export async function listContactThreadPhones(db: Db): Promise<string[]> {
  await ensureWhatsAppInboxContactIndexes(db);
  const col = db.collection(WA_INBOX_CONTACTS_COLLECTION);
  const [normalized, thread] = await Promise.all([
    col.distinct('normalizedPhone'),
    col.distinct('threadPhone'),
  ]);
  return [...new Set([...normalized, ...thread].map((value) => String(value || '')).filter(Boolean))];
}

export async function listContactPhonesForProject(db: Db, project: string): Promise<string[]> {
  await ensureWhatsAppInboxContactIndexes(db);
  const key = projectKey(project);
  if (!key) return [];
  const docs = await db.collection(WA_INBOX_CONTACTS_COLLECTION)
    .find({ projectKey: key }, { projection: { _id: 0, normalizedPhone: 1, threadPhone: 1 } })
    .toArray();
  const phones = new Set<string>();
  for (const doc of docs) {
    const record = doc as { normalizedPhone?: string; threadPhone?: string };
    if (record.normalizedPhone) phones.add(String(record.normalizedPhone));
    if (record.threadPhone) phones.add(String(record.threadPhone));
  }
  return [...phones];
}

export async function listContactProjects(db: Db): Promise<string[]> {
  await ensureWhatsAppInboxContactIndexes(db);
  const values = await db.collection(WA_INBOX_CONTACTS_COLLECTION).distinct('project');
  return [...new Set(values.map((value) => cleanProjectName(value)).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b));
}

/** Phones whose contact name or internal unit matches the inbox search. One query. */
export async function listContactPhonesForName(db: Db, name: string): Promise<string[]> {
  await ensureWhatsAppInboxContactIndexes(db);
  const needle = name.trim();
  if (needle.length < 2) return [];
  const pattern = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const docs = await db.collection(WA_INBOX_CONTACTS_COLLECTION)
    .find(
      {
        $or: [
          { name: { $regex: pattern, $options: 'i' } },
          { unit: { $regex: pattern, $options: 'i' } },
        ],
      },
      { projection: { _id: 0, normalizedPhone: 1, threadPhone: 1 } },
    )
    .limit(100)
    .toArray();
  const phones = new Set<string>();
  for (const doc of docs) {
    const record = doc as { normalizedPhone?: string; threadPhone?: string };
    if (record.normalizedPhone) phones.add(String(record.normalizedPhone));
    if (record.threadPhone) phones.add(String(record.threadPhone));
  }
  return [...phones];
}

type PreparedRow = {
  row: number;
  name: string;
  phone: NonNullable<ReturnType<typeof parseInboxPhone>>;
  project: string;
  projectKey: string;
  unit: string;
  source: string;
  campaign: string;
  role: WhatsAppContactRole | '';
  notes: string;
};

function prepare(record: Record<ImportField, string>, row: number): { ok: true; value: PreparedRow } | { ok: false; reason: string } {
  const phone = parseInboxPhone(record.phone);
  if (!phone) return { ok: false, reason: 'Phone number is not valid.' };
  const project = cleanProjectName(record.project).slice(0, 160);
  if (!project) return { ok: false, reason: 'Project is required.' };
  return {
    ok: true,
    value: {
      row,
      name: text(record.name, 120),
      phone,
      project,
      projectKey: projectKey(project),
      unit: text(record.unit, 80),
      source: text(record.source, 160),
      campaign: text(record.campaign, 160),
      role: roleOf(record.role),
      notes: text(record.notes, 2000),
    },
  };
}

/**
 * Insert or update by phone + project. Blank incoming fields keep the stored
 * value. This function never deletes a contact or unsets a stored field.
 */
export async function importWhatsAppContacts(
  db: Db,
  rows: unknown[],
  actor: string,
): Promise<WhatsAppContactImportResult> {
  if (rows.length > IMPORT_ROW_LIMIT) {
    throw new WhatsAppContactImportError(`Import at most ${IMPORT_ROW_LIMIT} rows at a time.`);
  }
  await ensureWhatsAppInboxContactIndexes(db);
  const prepared: PreparedRow[] = [];
  const skips: WhatsAppContactImportResult['skips'] = [];
  let skipped = 0;
  rows.forEach((row, index) => {
    const record = normalizeImportRow(row);
    if (IMPORT_FIELDS.every((field) => !record[field])) return;
    const result = prepare(record, index + 1);
    if (result.ok === false) {
      skipped += 1;
      if (skips.length < SKIP_LIMIT) skips.push({ row: index + 1, reason: result.reason });
      return;
    }
    prepared.push(result.value);
  });

  const filters = [...new Map(prepared.map((row) => [groupKey(row.phone.normalizedPhone, row.project), {
    normalizedPhone: row.phone.normalizedPhone,
    projectKey: row.projectKey,
  }])).values()];
  const existingDocs = filters.length
    ? await db.collection(WA_INBOX_CONTACTS_COLLECTION)
      .find({ $or: filters }, { projection: { _id: 0 } })
      .toArray()
    : [];
  const existing = new Map<string, WhatsAppInboxContact>();
  for (const doc of existingDocs) {
    const contact = asWhatsAppInboxContact(doc as Record<string, unknown>);
    existing.set(groupKey(contact.normalizedPhone, contact.project), contact);
  }

  let imported = 0;
  let updated = 0;
  const now = new Date().toISOString();
  const col = db.collection(WA_INBOX_CONTACTS_COLLECTION);

  for (const row of prepared) {
    const key = groupKey(row.phone.normalizedPhone, row.project);
    const previous = existing.get(key);
    if (!previous) {
      if (!row.name) {
        skipped += 1;
        if (skips.length < SKIP_LIMIT) skips.push({ row: row.row, reason: 'Name is required for a new contact.' });
        continue;
      }
      const created: WhatsAppInboxContact = {
        id: randomUUID(),
        name: row.name,
        normalizedPhone: row.phone.normalizedPhone,
        threadPhone: row.phone.threadPhone,
        phoneE164: row.phone.phoneE164,
        project: row.project,
        projectKey: row.projectKey,
        unit: row.unit,
        source: row.source,
        campaign: row.campaign,
        role: row.role || 'Primary',
        notes: row.notes,
        createdAt: now,
        updatedAt: now,
        createdBy: actor,
        updatedBy: actor,
      };
      try {
        await col.insertOne(created);
        existing.set(key, created);
        imported += 1;
        continue;
      } catch (error) {
        const code = (error as { code?: number }).code;
        if (code !== 11000) throw error;
        const raced = await col.findOne({ normalizedPhone: row.phone.normalizedPhone, projectKey: row.projectKey });
        if (!raced) throw error;
        existing.set(key, asWhatsAppInboxContact(raced as Record<string, unknown>));
      }
    }
    const current = existing.get(key);
    if (!current) continue;

    const patch: Record<string, string> = {};
    if (row.name && row.name !== current.name) patch.name = row.name;
    if (row.unit && row.unit !== current.unit) patch.unit = row.unit;
    if (row.source && row.source !== current.source) patch.source = row.source;
    if (row.campaign && row.campaign !== current.campaign) patch.campaign = row.campaign;
    if (row.role && row.role !== current.role) patch.role = row.role;
    if (row.notes && row.notes !== current.notes) patch.notes = row.notes;
    if (row.phone.phoneE164 && row.phone.phoneE164 !== current.phoneE164) patch.phoneE164 = row.phone.phoneE164;
    if (row.phone.threadPhone && row.phone.threadPhone !== current.threadPhone) patch.threadPhone = row.phone.threadPhone;
    if (!Object.keys(patch).length) {
      skipped += 1;
      if (skips.length < SKIP_LIMIT) skips.push({ row: row.row, reason: 'Already imported with the same details.' });
      continue;
    }
    patch.updatedAt = now;
    patch.updatedBy = actor;
    await col.updateOne({ id: current.id }, { $set: patch });
    existing.set(key, { ...current, ...patch, role: (patch.role as WhatsAppContactRole) || current.role });
    updated += 1;
  }

  return { imported, updated, skipped, skips };
}
