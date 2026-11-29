import type { Db } from 'mongodb';
import {
  WA_CONVERSATIONS_COLLECTION,
  getConversationById,
} from '@/lib/whatsapp-cloud/conversation-store';
import {
  projectForTemplate,
  templateNameFromOutbound,
  templateProjectMap,
  templateStoredAt,
  type OutboundTemplateSource,
} from '@/lib/whatsapp-cloud/project-map';
import type { WaMessage } from '@/lib/whatsapp-cloud/types';

const WA_MESSAGES = 'wa_messages';
const BATCH_CAP = 50;
const RUN_BATCH_CAP = 15;

type TagInput = {
  templateName: string;
  sentAt: string;
  repliedAfterTemplate?: boolean;
};

/**
 * Record the last outbound template on the conversation and the project it maps to.
 * An older template never overwrites a newer one. Only these optional fields are set.
 */
export async function applyConversationProjectTag(
  db: Db,
  conversationId: string,
  input: TagInput,
): Promise<void> {
  if (!conversationId || !input.templateName || !input.sentAt) return;
  const existing = await getConversationById(db, conversationId);
  if (!existing) return;
  if (existing.projectTemplateAt && input.sentAt < existing.projectTemplateAt) return;

  const project = projectForTemplate(input.templateName);
  const replied = input.repliedAfterTemplate
    ?? Boolean(existing.lastInboundAt && existing.lastInboundAt > input.sentAt);

  await db.collection(WA_CONVERSATIONS_COLLECTION).updateOne(
    { id: conversationId },
    {
      $set: {
        project,
        projectTemplate: input.templateName,
        projectTemplateAt: input.sentAt,
        projectInferredAt: new Date().toISOString(),
        repliedAfterTemplate: replied,
      },
    },
  );
}

export async function tagConversationFromOutboundMessage(
  db: Db,
  message: OutboundTemplateSource & { conversationId?: string | null },
): Promise<void> {
  const templateName = templateNameFromOutbound(message);
  const sentAt = templateStoredAt(message);
  if (!templateName || !sentAt || !message.conversationId) return;
  await applyConversationProjectTag(db, message.conversationId, { templateName, sentAt });
}

/** An inbound message after the tagged template marks the thread as replied. */
export async function noteInboundAfterTemplate(
  db: Db,
  conversationId: string,
  inboundAt: string,
): Promise<void> {
  if (!conversationId || !inboundAt) return;
  const existing = await getConversationById(db, conversationId);
  if (!existing?.projectTemplateAt) return;
  if (inboundAt <= existing.projectTemplateAt) return;
  if (existing.repliedAfterTemplate) return;
  await db.collection(WA_CONVERSATIONS_COLLECTION).updateOne(
    { id: conversationId },
    { $set: { repliedAfterTemplate: true } },
  );
}

type StoredMessage = WaMessage & { templateName?: string | null };

function latestTemplate(messages: StoredMessage[]): { name: string; sentAt: string } | null {
  let latest: { name: string; sentAt: string } | null = null;
  for (const message of messages) {
    const name = templateNameFromOutbound(message);
    const sentAt = templateStoredAt(message);
    if (!name || !sentAt) continue;
    if (!latest || sentAt > latest.sentAt) latest = { name, sentAt };
  }
  return latest;
}

function repliedAfter(messages: StoredMessage[], sentAt: string): boolean {
  return messages.some((message) => (
    message.direction === 'inbound' && Boolean(message.createdAt) && message.createdAt > sentAt
  ));
}

const MESSAGE_PROJECTION = {
  _id: 0,
  conversationId: 1,
  direction: 1,
  bodyText: 1,
  messageType: 1,
  templateName: 1,
  createdAt: 1,
  'rawMessage.message': 1,
  'rawMessage.raw_template': 1,
};

function clampBatch(limit: number | undefined, fallback: number): number {
  const requested = Number(limit);
  const size = Number.isFinite(requested) && requested > 0 ? requested : fallback;
  return Math.min(Math.floor(size), BATCH_CAP);
}

/**
 * Tag at most `limit` conversations that have not been inferred yet.
 * Reads projected message fields and writes only the optional project fields.
 * The inbox list does not call this.
 */
export async function backfillConversationProjectsBatch(
  db: Db,
  limit = 40,
): Promise<{ updated: number; done: boolean }> {
  const size = clampBatch(limit, 40);
  const pending = await db.collection(WA_CONVERSATIONS_COLLECTION)
    .find(
      { projectInferredAt: { $exists: false } },
      { projection: { _id: 0, id: 1 } },
    )
    .limit(size)
    .toArray() as unknown as Array<{ id?: string }>;
  if (!pending.length) return { updated: 0, done: true };

  const ids = pending.map((row) => String(row.id || '')).filter(Boolean);
  const messages = ids.length
    ? await db.collection(WA_MESSAGES).find(
      { conversationId: { $in: ids } },
      { projection: MESSAGE_PROJECTION },
    ).toArray() as unknown as StoredMessage[]
    : [];
  const byConversation = new Map<string, StoredMessage[]>();
  for (const message of messages) {
    if (!message.conversationId) continue;
    const list = byConversation.get(message.conversationId) || [];
    list.push(message);
    byConversation.set(message.conversationId, list);
  }

  const now = new Date().toISOString();
  let updated = 0;
  for (const id of ids) {
    const rows = byConversation.get(id) || [];
    const latest = latestTemplate(rows);
    if (!latest) {
      await db.collection(WA_CONVERSATIONS_COLLECTION).updateOne(
        { id },
        { $set: { projectInferredAt: now } },
      );
    } else {
      const project = projectForTemplate(latest.name);
      await db.collection(WA_CONVERSATIONS_COLLECTION).updateOne(
        { id },
        {
          $set: {
            project,
            projectTemplate: latest.name,
            projectTemplateAt: latest.sentAt,
            projectInferredAt: now,
            repliedAfterTemplate: repliedAfter(rows, latest.sentAt),
          },
        },
      );
    }
    updated += 1;
  }
  return { updated, done: pending.length < size };
}

/**
 * Apply a newly added template mapping to a limited set of conversations
 * whose stored template did not map to a project yet.
 */
export async function remapStoredProjectsBatch(
  db: Db,
  limit = 40,
): Promise<number> {
  const names = Object.keys(templateProjectMap());
  if (!names.length) return 0;
  const size = clampBatch(limit, 40);
  const rows = await db.collection(WA_CONVERSATIONS_COLLECTION)
    .find(
      { project: null, projectTemplate: { $in: names } },
      { projection: { _id: 0, id: 1, projectTemplate: 1 } },
    )
    .limit(size)
    .toArray() as unknown as Array<{ id?: string; projectTemplate?: string | null }>;
  let updated = 0;
  for (const row of rows) {
    const templateName = row.projectTemplate?.trim();
    if (!row.id || !templateName) continue;
    const project = projectForTemplate(templateName);
    if (!project) continue;
    await db.collection(WA_CONVERSATIONS_COLLECTION).updateOne(
      { id: row.id },
      { $set: { project } },
    );
    updated += 1;
  }
  return updated;
}

/**
 * Cron-sized catch-up. Caps both the page size and the number of pages so one
 * invocation cannot scan the whole message store.
 */
export async function runConversationProjectBackfill(
  db: Db,
  options: { batchSize?: number; maxBatches?: number; budgetMs?: number } = {},
): Promise<{ updated: number; remapped: number; batches: number; done: boolean }> {
  const batchSize = clampBatch(options.batchSize, 40);
  const maxBatches = Math.min(Math.max(Math.floor(Number(options.maxBatches) || 8), 1), RUN_BATCH_CAP);
  const budgetMs = Math.min(Math.max(Number(options.budgetMs) || 20_000, 1_000), 45_000);
  const started = Date.now();
  let updated = 0;
  let batches = 0;
  let done = false;
  for (; batches < maxBatches; batches += 1) {
    if (batches > 0 && Date.now() - started > budgetMs) break;
    const result = await backfillConversationProjectsBatch(db, batchSize);
    updated += result.updated;
    if (result.done) {
      done = true;
      batches += 1;
      break;
    }
  }
  const remapped = await remapStoredProjectsBatch(db, batchSize);
  return { updated, remapped, batches, done };
}
