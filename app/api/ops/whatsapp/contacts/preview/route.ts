import { NextResponse } from 'next/server';
import { suggestColumnMapping } from '@/lib/ops/whatsapp-contacts/columns';
import { tableFromContactUpload } from '@/lib/ops/whatsapp-contacts/parse';
import { WhatsAppContactImportError } from '@/lib/ops/whatsapp-contacts/types';
import { authorizeWhatsAppContactUpload } from '@/lib/ops/whatsapp/contact-import-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const auth = await authorizeWhatsAppContactUpload(request);
  if (!auth.ok) return auth.response;

  try {
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Choose a .csv or .xlsx file.' }, { status: 400 });
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    const table = tableFromContactUpload(file.name || 'contacts.csv', bytes);
    return NextResponse.json({
      headers: table.headers,
      sample: table.rows.slice(0, 8),
      totalRows: table.rows.length,
      suggested: suggestColumnMapping(table.headers),
    });
  } catch (error) {
    if (error instanceof WhatsAppContactImportError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('[ops-whatsapp] contact_preview_failed', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Unable to read that file.' }, { status: 400 });
  }
}
