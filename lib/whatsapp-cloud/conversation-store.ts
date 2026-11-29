import { v4 as uuidv4 } from 'uuid';
import type { Db } from 'mongodb';
import type {
  WaConversation,
  WaLinkCandidate,
  WaMatchStatus,
} from '@/lib/whatsapp-cloud/types';

export const WA_CONVERSATIONS_COLLECTION = 'wa_conversations';

let indexesEnsured = false;

export async function ensureWaConversationIndexes(db: Db): Promise<void> {
  if (indexesEnsured) return;
  const col = db.collection(WA_CONVERSATIONS_COLLECTION);
  await col.createIndex({ id: 1 }, { unique: true });
  await col.createIndex(
    { businessWaNumber: 1, normalizedPhone: 1 },
    { unique: true },
  );
  await col.createIndex(
    { businessWaNumber: 1, providerCustomerId: 1 },
    { unique: true, sparse: true },
  );
  await col.createIndex({ normalizedPhone: 1 });
  await col.createIndex({ matchStatus: 1 });
  await col.createIndex({ unreadCount: 1, lastInboundAt: -1 });
  await col.createIndex({ lastMessageAt: -1 });
  indexesEnsured = true;
}

export async function findConversationByPhone(
  db: Db,
  businessWaNumber: string,
  normalizedPhone: string,
): Promise<WaConversation | null> {
  await ensureWaConversationIndexes(db);
  return db.collection(WA_CONVERSATIONS_COLLECTION).findOne(
    { businessWaNumber, normalizedPhone },
    { projection: { _id: 0 } },
  ) as unknown as Promise<WaConversation | null>;
}

export async function getConversationById(
  db: Db,
  id: string,
): Promise<WaConversation | null> {
  await ensureWaConversationIndexes(db);
  return db.collection(WA_CONVERSATIONS_COLLECTION).findOne(
    { id },
    { projection: { _id: 0 } },
  ) as unknown as Promise<WaConversation | null>;
}

export async function upsertConversationIdentity(
  db: Db,
  input: {
    businessWaNumber: string;
    normalizedPhone: string;
    customerWaE164: string;
    providerCustomerId: string | null;
  },
): Promise<WaConversation> {
  await ensureWaConversationIndexes(db);
  const now = new Date().toISOString();
  const existing = await findConversationByPhone(
    db,
    input.businessWaNumber,
    input.normalizedPhone,
  );

  if (existing) {
    const patch: Partial<WaConversation> = {
      updatedAt: now,
      customerWaE164: input.customerWaE164 || existing.customerWaE164,
    };
    if (input.providerCustomerId && !existing.providerCustomerId) {
      patch.providerCustomerId = input.providerCustomerId;
    }
    await db.collection(WA_CONVERSATIONS_COLLECTION).updateOne(
      { id: existing.id },
      { $set: patch },
    );
    return { ...existing, ...patch };
  }

  const conversation: WaConversation = {
    id: uuidv4(),
    provider: 'whatsapp_cloud',
    providerCustomerId: input.providerCustomerId,
    customerWaE164: input.customerWaE164,
    normalizedPhone: input.normalizedPhone,
    businessWaNumber: input.businessWaNumber,
    matchStatus: 'unmatched',
    primaryLink: null,
    candidateLinks: [],
    lastMessageAt: null,
    lastInboundAt: null,
    lastOutboundAt: null,
    unreadCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  try {
    await db.collection(WA_CONVERSATIONS_COLLECTION).insertOne(conversation);
    return conversation;
  } catch (error) {
    const code = (error as { code?: number })?.code;
    if (code === 11000) {
      const raced = await findConversationByPhone(
        db,
        input.businessWaNumber,
        input.normalizedPhone,
      );
      if (raced) return raced;
    }
    throw error;
  }
}

export async function updateConversationMatch(
  db: Db,
  conversationId: string,
  match: {
    matchStatus: WaMatchStatus;
    primaryLink: WaLinkCandidate | null;
    candidateLinks: WaLinkCandidate[];
  },
): Promise<void> {
  await ensureWaConversationIndexes(db);
  await db.collection(WA_CONVERSATIONS_COLLECTION).updateOne(
    { id: conversationId },
    {
      $set: {
        matchStatus: match.matchStatus,
        primaryLink: match.primaryLink,
        candidateLinks: match.candidateLinks,
        updatedAt: new Date().toISOString(),
      },
    },
  );
}

export async function clearConversationUnread(
  db: Db,
  conversationId: string,
): Promise<void> {
  await ensureWaConversationIndexes(db);
  await db.collection(WA_CONVERSATIONS_COLLECTION).updateOne(
    { id: conversationId },
    {
      $set: {
        unreadCount: 0,
        updatedAt: new Date().toISOString(),
      },
    },
  );
}

export async function setConversationManualLink(
  db: Db,
  conversationId: string,
  primaryLink: WaLinkCandidate,
  candidateLinks?: WaLinkCandidate[],
): Promise<WaConversation | null> {
  await ensureWaConversationIndexes(db);
  const existing = await getConversationById(db, conversationId);
  if (!existing) return null;

  const now = new Date().toISOString();
  const candidates = candidateLinks && candidateLinks.length
    ? candidateLinks
    : existing.candidateLinks.some((c) => c.entityId === primaryLink.entityId && c.entityType === primaryLink.entityType)
      ? existing.candidateLinks
      : [...existing.candidateLinks, primaryLink];

  await db.collection(WA_CONVERSATIONS_COLLECTION).updateOne(
    { id: conversationId },
    {
      $set: {
        matchStatus: 'manually_linked',
        primaryLink,
        candidateLinks: candidates,
        updatedAt: now,
      },
    },
  );

  return getConversationById(db, conversationId);
}

/** Store a WhatsApp profile name. Blank names are ignored and existing names are not cleared. */
export async function rememberConversationProfileName(
  db: Db,
  conversationId: string,
  profileName: string,
): Promise<void> {
  const name = profileName.trim().replace(/\s+/g, ' ').slice(0, 120);
  if (!conversationId || !name) return;
  await ensureWaConversationIndexes(db);
  await db.collection(WA_CONVERSATIONS_COLLECTION).updateOne(
    { id: conversationId, profileName: { $ne: name } },
    { $set: { profileName: name } },
  );
}

export async function touchConversationMessageMeta(
  db: Db,
  conversationId: string,
  input: {
    at: string;
    direction: 'inbound' | 'outbound';
    incrementUnread?: boolean;
  },
): Promise<void> {
  await ensureWaConversationIndexes(db);
  const set: Record<string, unknown> = {
    lastMessageAt: input.at,
    updatedAt: new Date().toISOString(),
  };
  if (input.direction === 'inbound') {
    set.lastInboundAt = input.at;
  } else {
    set.lastOutboundAt = input.at;
  }

  const update: Record<string, unknown> = { $set: set };
  if (input.incrementUnread) {
    update.$inc = { unreadCount: 1 };
  }

  await db.collection(WA_CONVERSATIONS_COLLECTION).updateOne(
    { id: conversationId },
    update,
  );
}

export async function findLatestConversationByPhone(
  db: Db,
  normalizedPhone: string,
): Promise<WaConversation | null> {
  await ensureWaConversationIndexes(db);
  const rows = await db.collection(WA_CONVERSATIONS_COLLECTION)
    .find({ normalizedPhone }, { projection: { _id: 0 } })
    .sort({ updatedAt: -1 })
    .limit(1)
    .toArray();
  return (rows[0] as unknown as WaConversation | undefined) || null;
}

export async function hideUnmatchedConversations(db: Db): Promise<number> {
  await ensureWaConversationIndexes(db);
  const now = new Date().toISOString();
  const result = await db.collection(WA_CONVERSATIONS_COLLECTION).updateMany(
    { matchStatus: 'unmatched', hidden: { $ne: true } },
    { $set: { hidden: true, hiddenReason: 'unmatched_test_thread', updatedAt: now } },
  );
  return result.modifiedCount || 0;
}

export async function deleteUnmatchedConversation(db: Db, id: string): Promise<boolean> {
  await ensureWaConversationIndexes(db);
  const existing = await getConversationById(db, id);
  if (!existing || existing.matchStatus !== 'unmatched') return false;
  await db.collection(WA_CONVERSATIONS_COLLECTION).deleteOne({ id });
  await db.collection('wa_messages').deleteMany({ conversationId: id });
  return true;
}
