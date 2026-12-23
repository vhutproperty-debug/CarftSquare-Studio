import type { Db } from 'mongodb';
import { extractInboundMessageContent } from '@/lib/whatsapp-cloud/inbound-content';
import {
  extractCtwaReferral,
  fallbackCtwaReferral,
  type WaCtwaReferral,
} from '@/lib/whatsapp-cloud/referral';
import type { WaConversation } from '@/lib/whatsapp-cloud/types';

/** Meta Click-to-WhatsApp ads commonly pre-fill this greeting. */
export const CTWA_PREFILL_GREETING = 'Hello! Can I get more info on this?';

function normalizeGreetingText(value: unknown): string {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** True when inbound text matches Meta's CTWA pre-filled greeting, ignoring case and extra whitespace. */
export function isCtwaPrefillGreeting(value: unknown): boolean {
  const normalized = normalizeGreetingText(value);
  return Boolean(normalized) && normalized === normalizeGreetingText(CTWA_PREFILL_GREETING);
}

function inboundMessageText(message: unknown): string | null {
  if (!message || typeof message !== 'object') return null;
  return extractInboundMessageContent(message as Record<string, unknown>).text;
}

/**
 * Decide whether an inbound WhatsApp message should fire Meta lead alerts.
 * A real `referral` always qualifies. When Meta omits it, the CTWA pre-filled
 * greeting still qualifies even if the conversation has prior outbound campaign
 * history or older inbound replies. Otherwise only a brand-new conversation
 * with no prior outbound history is treated as a Click-to-WhatsApp lead.
 */
export async function resolveCtwaAlertReferral(
  db: Db,
  input: {
    message: unknown;
    conversation: Pick<WaConversation, 'id' | 'lastOutboundAt'>;
    wamid: string;
  },
): Promise<WaCtwaReferral | null> {
  const referral = extractCtwaReferral(input.message);
  if (referral) return referral;
  if (isCtwaPrefillGreeting(inboundMessageText(input.message))) return fallbackCtwaReferral();
  if (await conversationHasOutboundHistory(db, input.conversation)) return null;
  if (!(await isFirstInboundOnConversation(db, input.conversation.id, input.wamid))) return null;
  return fallbackCtwaReferral();
}

export async function conversationHasOutboundHistory(
  db: Db,
  conversation: Pick<WaConversation, 'id' | 'lastOutboundAt'>,
): Promise<boolean> {
  if (conversation.lastOutboundAt) return true;
  const outbound = await db.collection('wa_messages').findOne({
    conversationId: conversation.id,
    direction: 'outbound',
  });
  return Boolean(outbound);
}

export async function isFirstInboundOnConversation(
  db: Db,
  conversationId: string,
  wamid: string,
): Promise<boolean> {
  const priorInbound = await db.collection('wa_messages').countDocuments({
    conversationId,
    direction: 'inbound',
    providerMessageId: { $ne: wamid },
  });
  return priorInbound === 0;
}
