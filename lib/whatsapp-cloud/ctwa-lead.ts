import type { Db } from 'mongodb';
import {
  extractCtwaReferral,
  fallbackCtwaReferral,
  type WaCtwaReferral,
} from '@/lib/whatsapp-cloud/referral';
import type { WaConversation } from '@/lib/whatsapp-cloud/types';

/**
 * Decide whether an inbound WhatsApp message should fire Meta lead alerts.
 * A real `referral` always qualifies. When Meta omits it, only a brand-new
 * conversation with no prior outbound history is treated as a Click-to-WhatsApp lead.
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
