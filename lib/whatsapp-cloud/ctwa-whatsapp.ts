import type { Db } from 'mongodb';
import { messageIdFromSend, sendTemplate, type TemplateComponent } from '@/lib/whatsapp-cloud/client';
import {
  getWhatsAppAccessToken,
  getWhatsAppPhoneNumberId,
  isWhatsAppEnabled,
} from '@/lib/whatsapp-cloud/config';
import { maskPhoneForLog, toWhatsAppRecipient } from '@/lib/whatsapp-cloud/phone';
import type { WaCtwaReferral } from '@/lib/whatsapp-cloud/referral';

export const WA_CTWA_ARUN_COLLECTION = 'wa_ctwa_arun_alerts';
export const DEFAULT_ARUN_ALERT_WHATSAPP_NUMBER = '919022404260';
export const DEFAULT_AYUSH_ALERT_WHATSAPP_NUMBER = '919820976076';
export const DEFAULT_ARUN_ALERT_WHATSAPP_NUMBERS = `${DEFAULT_ARUN_ALERT_WHATSAPP_NUMBER},${DEFAULT_AYUSH_ALERT_WHATSAPP_NUMBER}`;
export const DEFAULT_ARUN_ALERT_WHATSAPP_TEMPLATE = 'cs_meta_lead_alert_v1';
export const ARUN_ALERT_TEMPLATE_LANG = 'en';
const MESSAGE_PARAM_MAX = 300;

export type CtwaWhatsAppLead = {
  wamid: string;
  phone: string;
  profileName?: string | null;
  messageText?: string | null;
  messageType?: string | null;
  referral: WaCtwaReferral;
  timestamp: string;
};

export type CtwaWhatsAppTemplatePayload = {
  to: string;
  name: string;
  languageCode: string;
  components: TemplateComponent[];
};

export type WhatsAppTemplateSender = (
  payload: CtwaWhatsAppTemplatePayload,
) => Promise<{ ok: boolean; error?: string; messageId?: string }>;

export type CtwaWhatsAppRecipientResult = {
  recipient: string;
  sent: boolean;
  skipped?: string;
};

let indexesEnsured = false;

export function getArunAlertWhatsAppNumbers(): string[] {
  const raw = String(process.env.ARUN_ALERT_WHATSAPP_NUMBER || '').trim() || DEFAULT_ARUN_ALERT_WHATSAPP_NUMBERS;
  const seen = new Set<string>();
  const numbers: string[] = [];
  for (const part of raw.split(',')) {
    const normalized = toWhatsAppRecipient(part.trim());
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    numbers.push(normalized);
  }
  return numbers;
}

export function getArunAlertWhatsAppTemplate(): string {
  return String(process.env.ARUN_ALERT_WHATSAPP_TEMPLATE || '').trim() || DEFAULT_ARUN_ALERT_WHATSAPP_TEMPLATE;
}

/** Collapse newlines/tabs/runs of spaces so Meta accepts the template parameter. */
export function sanitizeTemplateParam(value: string | null | undefined, fallback: string): string {
  const cleaned = String(value || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || fallback;
}

export function formatLeadPhoneForAlert(phone: string): string {
  const digits = toWhatsAppRecipient(phone) || String(phone || '').replace(/\D/g, '');
  if (!digits) return 'Unknown';
  if (digits.length === 12 && digits.startsWith('91')) return `+91 ${digits.slice(2)}`;
  return `+${digits}`;
}

export function formatCtwaAlertIstTimestamp(iso: string): string {
  const date = new Date(iso);
  const safe = Number.isNaN(date.getTime()) ? new Date() : date;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(safe);
  const read = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value || '';
  const dayPeriod = read('dayPeriod').toUpperCase();
  return `${read('day')} ${read('month')} ${read('year')}, ${read('hour')}:${read('minute')} ${dayPeriod} IST`;
}

function adLabel(referral: WaCtwaReferral): string {
  return sanitizeTemplateParam(referral.headline || referral.source_id || '', 'Meta Ad');
}

function messageParam(lead: CtwaWhatsAppLead): string {
  const collapsed = sanitizeTemplateParam(lead.messageText, '');
  if (!collapsed) return '(No text)';
  if (collapsed.length <= MESSAGE_PARAM_MAX) return collapsed;
  return sanitizeTemplateParam(collapsed.slice(0, MESSAGE_PARAM_MAX), '(No text)');
}

/** Five positional body parameters for `cs_meta_lead_alert_v1`. */
export function buildCtwaWhatsAppTemplateParams(lead: CtwaWhatsAppLead): [string, string, string, string, string] {
  return [
    sanitizeTemplateParam(lead.profileName, 'Unknown'),
    sanitizeTemplateParam(formatLeadPhoneForAlert(lead.phone), 'Unknown'),
    adLabel(lead.referral),
    messageParam(lead),
    sanitizeTemplateParam(formatCtwaAlertIstTimestamp(lead.timestamp), 'Unknown'),
  ];
}

export function buildCtwaWhatsAppTemplatePayload(
  lead: CtwaWhatsAppLead,
  recipient = getArunAlertWhatsAppNumbers()[0] || DEFAULT_ARUN_ALERT_WHATSAPP_NUMBER,
): CtwaWhatsAppTemplatePayload {
  const params = buildCtwaWhatsAppTemplateParams(lead);
  return {
    to: recipient,
    name: getArunAlertWhatsAppTemplate(),
    languageCode: ARUN_ALERT_TEMPLATE_LANG,
    components: [{
      type: 'body',
      parameters: params.map((text) => ({ type: 'text' as const, text })),
    }],
  };
}

export async function sendCtwaWhatsAppTemplate(
  payload: CtwaWhatsAppTemplatePayload,
): Promise<{ ok: boolean; error?: string; messageId?: string }> {
  try {
    const raw = await sendTemplate(
      payload.to,
      payload.name,
      payload.languageCode,
      payload.components,
      { ignoreLocalPause: true },
    );
    const messageId = messageIdFromSend(raw);
    if (!messageId) return { ok: false, error: 'missing_message_id' };
    return { ok: true, messageId };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'whatsapp_send_failed' };
  }
}

function missingWhatsAppConfigReason(): string | null {
  if (!getWhatsAppPhoneNumberId()) return 'missing_WHATSAPP_PHONE_NUMBER_ID';
  if (!getWhatsAppAccessToken()) return 'missing_WHATSAPP_ACCESS_TOKEN';
  if (!isWhatsAppEnabled()) return 'whatsapp_disabled';
  if (!getArunAlertWhatsAppNumbers().length) return 'missing_ARUN_ALERT_WHATSAPP_NUMBER';
  return null;
}

async function ensureIndexes(db: Db): Promise<void> {
  if (indexesEnsured) return;
  const collection = db.collection(WA_CTWA_ARUN_COLLECTION);
  await collection.createIndex({ wamid: 1, recipient: 1 }, { unique: true });
  try {
    await collection.dropIndex('wamid_1');
  } catch {
    // Older deploys uniquely indexed wamid alone; ignore if that index is already gone.
  }
  indexesEnsured = true;
}

async function hasLegacySentAlert(db: Db, wamid: string): Promise<boolean> {
  const legacy = await db.collection(WA_CTWA_ARUN_COLLECTION).findOne({
    wamid,
    recipient: { $exists: false },
    status: 'sent',
  });
  return Boolean(legacy);
}

async function claimRecipient(db: Db, wamid: string, recipient: string): Promise<boolean> {
  await ensureIndexes(db);
  if (await hasLegacySentAlert(db, wamid)) return false;
  const existing = await db.collection(WA_CTWA_ARUN_COLLECTION).findOne({ wamid, recipient });
  if (existing) {
    const status = String((existing as { status?: string }).status || '');
    if (status === 'sent' || status === 'pending') return false;
    if (status === 'failed' || status === 'skipped') {
      const claimed = await db.collection(WA_CTWA_ARUN_COLLECTION).updateOne(
        { wamid, recipient, status: { $in: ['failed', 'skipped'] } },
        {
          $set: {
            status: 'pending',
            retriedAt: new Date().toISOString(),
          },
          $unset: { error: '', failedAt: '', skipped: '' },
        },
      );
      return claimed.modifiedCount > 0;
    }
    return false;
  }
  try {
    await db.collection(WA_CTWA_ARUN_COLLECTION).insertOne({
      wamid,
      recipient,
      status: 'pending',
      createdAt: new Date().toISOString(),
    });
    return true;
  } catch (error) {
    const code = (error as { code?: number })?.code;
    if (code === 11000) return false;
    throw error;
  }
}

async function markRecipientFailed(
  db: Db,
  wamid: string,
  recipient: string,
  error: string,
  status: 'failed' | 'skipped' = 'failed',
): Promise<void> {
  const now = new Date().toISOString();
  await db.collection(WA_CTWA_ARUN_COLLECTION).updateOne(
    { wamid, recipient },
    {
      $set: {
        wamid,
        recipient,
        status,
        error: error.slice(0, 500),
        failedAt: now,
      },
      $setOnInsert: { createdAt: now },
    },
    { upsert: true },
  );
}

async function markRecipientSent(db: Db, wamid: string, recipient: string, messageId?: string): Promise<void> {
  await db.collection(WA_CTWA_ARUN_COLLECTION).updateOne(
    { wamid, recipient },
    {
      $set: { status: 'sent', sentAt: new Date().toISOString(), ...(messageId ? { messageId } : {}) },
      $unset: { error: '', failedAt: '', skipped: '' },
    },
  );
}

async function notifyRecipient(
  db: Db,
  lead: CtwaWhatsAppLead,
  wamid: string,
  recipient: string,
  sender: WhatsAppTemplateSender,
): Promise<CtwaWhatsAppRecipientResult> {
  let claimed = false;
  try {
    claimed = await claimRecipient(db, wamid, recipient);
    if (!claimed) {
      console.info('[whatsapp] ctwa_arun_alert_duplicate', JSON.stringify({
        wamid,
        recipient: maskPhoneForLog(recipient),
      }));
      return { recipient, sent: false, skipped: 'duplicate' };
    }

    const payload = buildCtwaWhatsAppTemplatePayload(lead, recipient);
    const result = await sender(payload);
    if (!result.ok) {
      const error = result.error || 'whatsapp_failed';
      await markRecipientFailed(db, wamid, recipient, error);
      console.error('[whatsapp] ctwa_arun_alert_failed', JSON.stringify({
        wamid,
        recipient: maskPhoneForLog(recipient),
        phone: maskPhoneForLog(lead.phone),
        error,
      }));
      return { recipient, sent: false, skipped: error };
    }

    await markRecipientSent(db, wamid, recipient, result.messageId);
    console.info('[whatsapp] ctwa_arun_alert_sent', JSON.stringify({
      wamid,
      recipient: maskPhoneForLog(recipient),
      phone: maskPhoneForLog(lead.phone),
    }));
    return { recipient, sent: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'notify_failed';
    if (claimed) {
      try {
        await markRecipientFailed(db, wamid, recipient, message);
      } catch (recordError) {
        console.error('[whatsapp] ctwa_arun_alert_record_failed', recordError instanceof Error ? recordError.message : recordError);
      }
    }
    console.error('[whatsapp] ctwa_arun_alert_failed', JSON.stringify({
      wamid,
      recipient: maskPhoneForLog(recipient),
      phone: maskPhoneForLog(lead.phone),
      error: message,
    }));
    return { recipient, sent: false, skipped: 'notify_failed' };
  }
}

/**
 * WhatsApp Utility template alert for a Click-to-WhatsApp lead. Never throws.
 * Sends to every configured recipient in parallel and dedupes by wamid + recipient.
 */
export async function notifyArunOfCtwaLead(
  db: Db,
  lead: CtwaWhatsAppLead,
  sender: WhatsAppTemplateSender = sendCtwaWhatsAppTemplate,
): Promise<{ sent: boolean; skipped?: string; results: CtwaWhatsAppRecipientResult[] }> {
  const wamid = String(lead.wamid || '').trim();
  if (!wamid) {
    console.error('[whatsapp] ctwa_arun_alert_skipped', JSON.stringify({ reason: 'missing_wamid' }));
    return { sent: false, skipped: 'missing_wamid', results: [] };
  }

  const missing = missingWhatsAppConfigReason();
  if (missing) {
    console.error('[whatsapp] ctwa_arun_alert_skipped', JSON.stringify({
      reason: missing,
      wamid,
      phone: maskPhoneForLog(lead.phone),
    }));
    const recipients = getArunAlertWhatsAppNumbers();
    const results: CtwaWhatsAppRecipientResult[] = [];
    for (const recipient of recipients) {
      try {
        await markRecipientFailed(db, wamid, recipient, missing, 'skipped');
      } catch (error) {
        console.error('[whatsapp] ctwa_arun_alert_record_failed', error instanceof Error ? error.message : error);
      }
      results.push({ recipient, sent: false, skipped: missing });
    }
    return { sent: false, skipped: missing, results };
  }

  const recipients = getArunAlertWhatsAppNumbers();
  const settled = await Promise.allSettled(
    recipients.map((recipient) => notifyRecipient(db, lead, wamid, recipient, sender)),
  );
  const results: CtwaWhatsAppRecipientResult[] = settled.map((row, index) => {
    if (row.status === 'fulfilled') return row.value;
    console.error('[whatsapp] ctwa_arun_alert_failed', JSON.stringify({
      wamid,
      recipient: maskPhoneForLog(recipients[index]),
      error: row.reason instanceof Error ? row.reason.message : 'notify_failed',
    }));
    return { recipient: recipients[index], sent: false, skipped: 'notify_failed' };
  });

  if (results.some((row) => row.sent)) return { sent: true, results };
  if (results.length && results.every((row) => row.skipped === 'duplicate')) {
    return { sent: false, skipped: 'duplicate', results };
  }
  return { sent: false, skipped: results[0]?.skipped || 'whatsapp_failed', results };
}
