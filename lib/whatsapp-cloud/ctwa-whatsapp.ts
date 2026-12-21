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

let indexesEnsured = false;

export function getArunAlertWhatsAppNumber(): string {
  return String(process.env.ARUN_ALERT_WHATSAPP_NUMBER || '').trim() || DEFAULT_ARUN_ALERT_WHATSAPP_NUMBER;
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

export function buildCtwaWhatsAppTemplatePayload(lead: CtwaWhatsAppLead): CtwaWhatsAppTemplatePayload {
  const params = buildCtwaWhatsAppTemplateParams(lead);
  return {
    to: getArunAlertWhatsAppNumber(),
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
    const raw = await sendTemplate(payload.to, payload.name, payload.languageCode, payload.components);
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
  if (!toWhatsAppRecipient(getArunAlertWhatsAppNumber())) return 'missing_ARUN_ALERT_WHATSAPP_NUMBER';
  return null;
}

async function ensureIndexes(db: Db): Promise<void> {
  if (indexesEnsured) return;
  await db.collection(WA_CTWA_ARUN_COLLECTION).createIndex({ wamid: 1 }, { unique: true });
  indexesEnsured = true;
}

async function claimWamid(db: Db, wamid: string): Promise<boolean> {
  await ensureIndexes(db);
  try {
    await db.collection(WA_CTWA_ARUN_COLLECTION).insertOne({
      wamid,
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

async function releaseWamid(db: Db, wamid: string): Promise<void> {
  await db.collection(WA_CTWA_ARUN_COLLECTION).deleteOne({ wamid, status: 'pending' });
}

async function markSent(db: Db, wamid: string, messageId?: string): Promise<void> {
  await db.collection(WA_CTWA_ARUN_COLLECTION).updateOne(
    { wamid },
    { $set: { status: 'sent', sentAt: new Date().toISOString(), ...(messageId ? { messageId } : {}) } },
  );
}

/**
 * WhatsApp Utility template alert to Arun for a Click-to-WhatsApp lead. Never throws.
 * Dedupes by WhatsApp message id independently of the Slack DM collection.
 */
export async function notifyArunOfCtwaLead(
  db: Db,
  lead: CtwaWhatsAppLead,
  sender: WhatsAppTemplateSender = sendCtwaWhatsAppTemplate,
): Promise<{ sent: boolean; skipped?: string }> {
  const wamid = String(lead.wamid || '').trim();
  if (!wamid) {
    console.error('[whatsapp] ctwa_arun_alert_skipped', JSON.stringify({ reason: 'missing_wamid' }));
    return { sent: false, skipped: 'missing_wamid' };
  }

  const missing = missingWhatsAppConfigReason();
  if (missing) {
    console.error('[whatsapp] ctwa_arun_alert_skipped', JSON.stringify({
      reason: missing,
      wamid,
      phone: maskPhoneForLog(lead.phone),
    }));
    return { sent: false, skipped: missing };
  }

  let claimed = false;
  try {
    claimed = await claimWamid(db, wamid);
    if (!claimed) {
      console.info('[whatsapp] ctwa_arun_alert_duplicate', JSON.stringify({ wamid }));
      return { sent: false, skipped: 'duplicate' };
    }

    const payload = buildCtwaWhatsAppTemplatePayload(lead);
    const result = await sender(payload);
    if (!result.ok) {
      await releaseWamid(db, wamid);
      console.error('[whatsapp] ctwa_arun_alert_failed', JSON.stringify({
        wamid,
        phone: maskPhoneForLog(lead.phone),
        error: result.error || 'unknown',
      }));
      return { sent: false, skipped: result.error || 'whatsapp_failed' };
    }

    await markSent(db, wamid, result.messageId);
    console.info('[whatsapp] ctwa_arun_alert_sent', JSON.stringify({
      wamid,
      phone: maskPhoneForLog(lead.phone),
    }));
    return { sent: true };
  } catch (error) {
    if (claimed) {
      try {
        await releaseWamid(db, wamid);
      } catch (releaseError) {
        console.error('[whatsapp] ctwa_arun_alert_release_failed', releaseError instanceof Error ? releaseError.message : releaseError);
      }
    }
    console.error('[whatsapp] ctwa_arun_alert_failed', JSON.stringify({
      wamid,
      phone: maskPhoneForLog(lead.phone),
      error: error instanceof Error ? error.message : 'notify_failed',
    }));
    return { sent: false, skipped: 'notify_failed' };
  }
}
