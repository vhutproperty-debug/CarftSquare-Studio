import { NextResponse } from 'next/server';
import { logOpsActivity } from '@/lib/ops/activity/store';
import { IMPORT_FIELDS, type ImportField } from '@/lib/ops/whatsapp-contacts/columns';
import { rowsFromUpload } from '@/lib/ops/whatsapp-contacts/parse';
import { importWhatsAppContacts } from '@/lib/ops/whatsapp-contacts/store';
import { WhatsAppContactImportError } from '@/lib/ops/whatsapp-contacts/types';
import { authorizeWhatsAppContactUpload } from '@/lib/ops/whatsapp/contact-import-auth';
import { getWaDatabase } from '@/lib/whatsapp-cloud/webhook-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function mappingFromJson(raw: string): Partial<Record<ImportField, string>> {
  const parsed = JSON.parse(raw) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const mapping: Partial<Record<ImportField, string>> = {};
  for (const field of IMPORT_FIELDS) {
    const value = (parsed as Record<string, unknown>)[field];
    if (typeof value === 'string' && value.trim()) mapping[field] = value.trim();
  }
  return mapping;
}

export async function POST(request: Request) {
  const auth = await authorizeWhatsAppContactUpload(request);
  if (!auth.ok) return auth.response;

  try {
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Choose a .csv or .xlsx file.' }, { status: 400 });
    }
    const mapping = mappingFromJson(String(form.get('mapping') || '{}'));
    const bytes = Buffer.from(await file.arrayBuffer());
    const rows = rowsFromUpload(file.name || 'contacts.csv', bytes, mapping);
    const result = await importWhatsAppContacts(await getWaDatabase(), rows, auth.actorEmail);
    await logOpsActivity({
      action: 'import_whatsapp_contacts',
      actorId: auth.actorId,
      actorEmail: auth.actorEmail,
      resource: 'wa_inbox_contacts',
      details: { imported: result.imported, updated: result.updated, skipped: result.skipped, filename: file.name },
      request,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof WhatsAppContactImportError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof SyntaxError) {
      return NextResponse.json({ error: 'Column mapping was not valid JSON.' }, { status: 400 });
    }
    console.error('[ops-whatsapp] contact_upload_failed', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Unable to import WhatsApp contacts.' }, { status: 500 });
  }
}
