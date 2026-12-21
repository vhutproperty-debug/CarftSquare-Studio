import type { Db } from 'mongodb';
import { maskPhoneForLog } from '@/lib/whatsapp-cloud/phone';
import type { WaCtwaReferral } from '@/lib/whatsapp-cloud/referral';

export const WA_CTWA_SLACK_COLLECTION = 'wa_ctwa_slack_dms';
export const DEFAULT_SLACK_AYUSH_CHANNEL_ID = 'D0CS7CH77BN';
const SLACK_POST_MESSAGE_URL = 'https://slack.com/api/chat.postMessage';
const SLACK_TIMEOUT_MS = 8000;

const BROKERAGE_PHRASE = /\b(?:no|zero)[\s-]*brokerage\b/gi;

export type CtwaSlackLead = {
  wamid: string;
  phone: string;
  profileName?: string | null;
  messageText?: string | null;
  messageType?: string | null;
  referral: WaCtwaReferral;
  timestamp: string;
};

export type SlackPoster = (input: {
  token: string;
  channel: string;
  text: string;
}) => Promise<{ ok: boolean; error?: string }>;

let indexesEnsured = false;

export function getSlackBotToken(): string {
  return String(process.env.SLACK_BOT_TOKEN || '').trim();
}

export function getSlackAyushChannelId(): string {
  return String(process.env.SLACK_AYUSH_CHANNEL_ID || '').trim() || DEFAULT_SLACK_AYUSH_CHANNEL_ID;
}

export function stripBrokerageWording(value: string): string {
  return value
    .replace(BROKERAGE_PHRASE, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .trim();
}

export function formatIstTimestamp(iso: string): string {
  const date = new Date(iso);
  const safe = Number.isNaN(date.getTime()) ? new Date() : date;
  const formatted = safe.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return `${formatted} IST`;
}

function displayPhone(phone: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return 'unknown';
  return `+${digits}`;
}

function displayMessage(lead: CtwaSlackLead): string {
  const text = stripBrokerageWording(String(lead.messageText || ''));
  if (text) return text;
  const type = String(lead.messageType || 'message').trim() || 'message';
  return `(${type})`;
}

function line(label: string, value: string | undefined): string | null {
  const cleaned = stripBrokerageWording(String(value || ''));
  if (!cleaned) return null;
  return `*${label}:* ${cleaned}`;
}

/** Concise Slack DM body for Ayush. First names only; no brokerage wording. */
export function formatCtwaSlackMessage(lead: CtwaSlackLead): string {
  const name = stripBrokerageWording(String(lead.profileName || ''));
  const rows = [
    '*New Click-to-WhatsApp lead*',
    line('Phone', displayPhone(lead.phone)),
    name ? line('Name', name) : null,
    line('Message', displayMessage(lead)),
    line('Ad', lead.referral.headline),
    line('Ad ID', lead.referral.source_id),
    line('Ad URL', lead.referral.source_url),
    line('Time', formatIstTimestamp(lead.timestamp)),
  ];
  return rows.filter(Boolean).join('\n');
}

async function ensureIndexes(db: Db): Promise<void> {
  if (indexesEnsured) return;
  await db.collection(WA_CTWA_SLACK_COLLECTION).createIndex({ wamid: 1 }, { unique: true });
  indexesEnsured = true;
}

async function claimWamid(db: Db, wamid: string): Promise<boolean> {
  await ensureIndexes(db);
  try {
    await db.collection(WA_CTWA_SLACK_COLLECTION).insertOne({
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
  await db.collection(WA_CTWA_SLACK_COLLECTION).deleteOne({ wamid, status: 'pending' });
}

async function markSent(db: Db, wamid: string): Promise<void> {
  await db.collection(WA_CTWA_SLACK_COLLECTION).updateOne(
    { wamid },
    { $set: { status: 'sent', sentAt: new Date().toISOString() } },
  );
}

export async function postSlackMessage(input: {
  token: string;
  channel: string;
  text: string;
}): Promise<{ ok: boolean; error?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SLACK_TIMEOUT_MS);
  try {
    const response = await fetch(SLACK_POST_MESSAGE_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${input.token}`,
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify({
        channel: input.channel,
        text: input.text,
        unfurl_links: false,
        unfurl_media: false,
      }),
      signal: controller.signal,
    });
    let payload: { ok?: boolean; error?: string } = {};
    try {
      payload = await response.json() as { ok?: boolean; error?: string };
    } catch {
      payload = {};
    }
    if (!response.ok || !payload.ok) {
      return { ok: false, error: payload.error || `http_${response.status}` };
    }
    return { ok: true };
  } catch (error) {
    const aborted = error instanceof Error && error.name === 'AbortError';
    return { ok: false, error: aborted ? 'timeout' : (error instanceof Error ? error.message : 'slack_request_failed') };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * DM Ayush about a Click-to-WhatsApp lead. Never throws.
 * Dedupes by WhatsApp message id so Meta retries cannot double-send.
 */
export async function notifyAyushOfCtwaLead(
  db: Db,
  lead: CtwaSlackLead,
  poster: SlackPoster = postSlackMessage,
): Promise<{ sent: boolean; skipped?: string }> {
  const wamid = String(lead.wamid || '').trim();
  if (!wamid) {
    console.warn('[whatsapp] ctwa_slack_skipped', JSON.stringify({ reason: 'missing_wamid' }));
    return { sent: false, skipped: 'missing_wamid' };
  }

  const token = getSlackBotToken();
  if (!token) {
    console.warn('[whatsapp] ctwa_slack_skipped', JSON.stringify({
      reason: 'missing_SLACK_BOT_TOKEN',
      wamid,
      phone: maskPhoneForLog(lead.phone),
    }));
    return { sent: false, skipped: 'missing_SLACK_BOT_TOKEN' };
  }

  let claimed = false;
  try {
    claimed = await claimWamid(db, wamid);
    if (!claimed) {
      console.info('[whatsapp] ctwa_slack_duplicate', JSON.stringify({ wamid }));
      return { sent: false, skipped: 'duplicate' };
    }

    const channel = getSlackAyushChannelId();
    const text = formatCtwaSlackMessage(lead);
    const result = await poster({ token, channel, text });
    if (!result.ok) {
      await releaseWamid(db, wamid);
      console.error('[whatsapp] ctwa_slack_failed', JSON.stringify({
        wamid,
        phone: maskPhoneForLog(lead.phone),
        error: result.error || 'unknown',
      }));
      return { sent: false, skipped: result.error || 'slack_failed' };
    }

    await markSent(db, wamid);
    console.info('[whatsapp] ctwa_slack_sent', JSON.stringify({
      wamid,
      phone: maskPhoneForLog(lead.phone),
    }));
    return { sent: true };
  } catch (error) {
    if (claimed) {
      try {
        await releaseWamid(db, wamid);
      } catch (releaseError) {
        console.error('[whatsapp] ctwa_slack_release_failed', releaseError instanceof Error ? releaseError.message : releaseError);
      }
    }
    console.error('[whatsapp] ctwa_slack_failed', JSON.stringify({
      wamid,
      phone: maskPhoneForLog(lead.phone),
      error: error instanceof Error ? error.message : 'notify_failed',
    }));
    return { sent: false, skipped: 'notify_failed' };
  }
}
