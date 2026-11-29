import type { Db, Filter } from 'mongodb';
import {
  listContactPhonesForName,
  listContactPhonesForProject,
  listContactThreadPhones,
} from '@/lib/ops/whatsapp-contacts/store';
import { attachInboxSummaries } from '@/lib/whatsapp-cloud/inbox-summary';
import {
  WA_CONVERSATIONS_COLLECTION,
  ensureWaConversationIndexes,
} from '@/lib/whatsapp-cloud/conversation-store';
import type { WaConversation, WaInboxConversation, WaMatchStatus } from '@/lib/whatsapp-cloud/types';

export type ConversationListFilters = {
  matchStatus?: WaMatchStatus;
  unreadOnly?: boolean;
  repliedOnly?: boolean;
  project?: string;
  search?: string;
  limit?: number;
  businessWaNumber?: string;
};

function andQuery(clauses: Array<Filter<WaConversation>>): Filter<WaConversation> {
  if (clauses.length === 1) return clauses[0];
  return { $and: clauses };
}

export async function listWaConversations(
  db: Db,
  filters: ConversationListFilters = {},
): Promise<WaInboxConversation[]> {
  await ensureWaConversationIndexes(db);
  const clauses: Array<Filter<WaConversation>> = [{ hidden: { $ne: true } }];

  if (filters.businessWaNumber) {
    clauses.push({ businessWaNumber: filters.businessWaNumber });
  }
  if (filters.matchStatus === 'matched') {
    const phones = await listContactThreadPhones(db);
    const matched: Array<Filter<WaConversation>> = [
      { matchStatus: { $in: ['matched', 'manually_linked'] } },
    ];
    if (phones.length) matched.push({ normalizedPhone: { $in: phones } });
    clauses.push({ $or: matched });
  } else if (filters.matchStatus) {
    clauses.push({ matchStatus: filters.matchStatus });
  }
  if (filters.unreadOnly) {
    clauses.push({ unreadCount: { $gt: 0 } });
  }
  if (filters.repliedOnly) {
    clauses.push({ repliedAfterTemplate: true });
  }
  if (filters.project) {
    const phones = await listContactPhonesForProject(db, filters.project);
    const projectMatch: Array<Filter<WaConversation>> = [{ project: filters.project }];
    if (phones.length) projectMatch.push({ normalizedPhone: { $in: phones } });
    clauses.push({ $or: projectMatch });
  }

  const search = filters.search?.trim();
  if (search) {
    const digits = search.replace(/\D/g, '');
    const needle = digits || search;
    const ors: Array<Filter<WaConversation>> = [
      { normalizedPhone: { $regex: needle, $options: 'i' } },
      { customerWaE164: { $regex: needle, $options: 'i' } },
      { 'primaryLink.label': { $regex: search, $options: 'i' } },
      { profileName: { $regex: search, $options: 'i' } },
    ];
    if (/[a-z]/i.test(search)) {
      const phones = await listContactPhonesForName(db, search);
      if (phones.length) ors.push({ normalizedPhone: { $in: phones } });
    }
    clauses.push({ $or: ors });
  }

  const rows = await db
    .collection(WA_CONVERSATIONS_COLLECTION)
    .find(andQuery(clauses), { projection: { _id: 0 } })
    .sort({ lastMessageAt: -1, updatedAt: -1 })
    .limit(filters.limit || 200)
    .toArray() as unknown as WaConversation[];

  return attachInboxSummaries(db, rows, filters.project);
}

export async function getWaConversationMetrics(db: Db, businessWaNumber?: string) {
  await ensureWaConversationIndexes(db);
  const match: Filter<WaConversation> = { hidden: { $ne: true } };
  if (businessWaNumber) match.businessWaNumber = businessWaNumber;

  const contactPhones = await listContactThreadPhones(db);
  const matchedFilter: Filter<WaConversation> = contactPhones.length
    ? {
      $or: [
        { matchStatus: { $in: ['matched', 'manually_linked'] } },
        { normalizedPhone: { $in: contactPhones } },
      ],
    }
    : { matchStatus: { $in: ['matched', 'manually_linked'] } };
  const [total, unread, unmatched, ambiguous, matched, replied] = await Promise.all([
    db.collection(WA_CONVERSATIONS_COLLECTION).countDocuments(match),
    db.collection(WA_CONVERSATIONS_COLLECTION).countDocuments({ ...match, unreadCount: { $gt: 0 } }),
    db.collection(WA_CONVERSATIONS_COLLECTION).countDocuments({ ...match, matchStatus: 'unmatched' }),
    db.collection(WA_CONVERSATIONS_COLLECTION).countDocuments({ ...match, matchStatus: 'ambiguous' }),
    db.collection(WA_CONVERSATIONS_COLLECTION).countDocuments(andQuery([match, matchedFilter])),
    db.collection(WA_CONVERSATIONS_COLLECTION).countDocuments({ ...match, repliedAfterTemplate: true }),
  ]);

  return { total, unread, unmatched, ambiguous, matched, replied };
}

/** Template projects plus projects already stored on outreach contacts. */
export function mergeInboxProjects(templateProjects: string[], contactProjects: string[]): string[] {
  return [...new Set(
    [...templateProjects, ...contactProjects].map((name) => name.trim()).filter(Boolean),
  )].sort((a, b) => a.localeCompare(b));
}
