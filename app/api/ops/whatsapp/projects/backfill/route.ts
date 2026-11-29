import { NextResponse } from 'next/server';
import { authorizeCron } from '@/lib/ops/cron-auth';
import { runConversationProjectBackfill } from '@/lib/whatsapp-cloud/project-tag';
import { getWaDatabase } from '@/lib/whatsapp-cloud/webhook-store';

export const runtime = 'nodejs';
export const maxDuration = 60;
export const dynamic = 'force-dynamic';

/**
 * Daily catch-up for WhatsApp project tags. The inbox list does not run this.
 * Each invocation tags a bounded number of conversations and returns.
 */
export async function GET(request: Request) {
  const denied = await authorizeCron(request);
  if (denied) return denied;

  const { searchParams } = new URL(request.url);
  try {
    const db = await getWaDatabase();
    const result = await runConversationProjectBackfill(db, {
      batchSize: Number(searchParams.get('batchSize') || 50),
      maxBatches: Number(searchParams.get('maxBatches') || 15),
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error('[ops-whatsapp] project_backfill_failed', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Unable to backfill WhatsApp projects.' }, { status: 500 });
  }
}
