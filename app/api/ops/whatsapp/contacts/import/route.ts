import { NextResponse } from 'next/server';
import { WHATSAPP_CONTACT_CSV_COLUMNS } from '@/lib/ops/whatsapp-contacts/columns';
import { rowsFromImportRequest } from '@/lib/ops/whatsapp-contacts/parse';
import { importWhatsAppContacts } from '@/lib/ops/whatsapp-contacts/store';
import { WhatsAppContactImportError } from '@/lib/ops/whatsapp-contacts/types';
import { logOpsActivity } from '@/lib/ops/activity/store';
import { authorizeWhatsAppReplies } from '@/lib/ops/whatsapp/replies-auth';
import { getWaDatabase } from '@/lib/whatsapp-cloud/webhook-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request: Request) {
  const denied = authorizeWhatsAppReplies(request);
  if (denied) return denied;

  try {
    const rows = await rowsFromImportRequest(request);
    const db = await getWaDatabase();
    const result = await importWhatsAppContacts(db, rows, 'ops-api-token');
    await logOpsActivity({
      action: 'import_whatsapp_contacts',
      actorId: 'ops-api-token',
      actorEmail: 'ops-api-token',
      resource: 'wa_inbox_contacts',
      details: { imported: result.imported, updated: result.updated, skipped: result.skipped },
      request,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof WhatsAppContactImportError) {
      return NextResponse.json({
        error: error.message,
        columns: WHATSAPP_CONTACT_CSV_COLUMNS,
      }, { status: error.status });
    }
    console.error('[ops-whatsapp] contact_import_failed', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Unable to import WhatsApp contacts.' }, { status: 500 });
  }
}
