import type { Db } from 'mongodb';
import { formatPhoneDisplay } from '@/lib/ops/phone';
import { projectKey, threadLookupKeys } from '@/lib/ops/whatsapp-contacts/phone';
import { findContactsByThreadPhones } from '@/lib/ops/whatsapp-contacts/store';
import type { WhatsAppContactRole, WhatsAppInboxContact } from '@/lib/ops/whatsapp-contacts/types';
import type { InboxContactSummary, WaConversation } from '@/lib/whatsapp-cloud/types';

function crmRecordName(conversation: WaConversation): string {
  if (conversation.matchStatus !== 'matched' && conversation.matchStatus !== 'manually_linked') return '';
  const label = conversation.primaryLink?.label?.trim() || '';
  if (!label || label.startsWith('linked-via-supply:')) return '';
  if (/^[0-9a-f-]{16,}$/i.test(label)) return '';
  return label;
}

function pickContact(contacts: WhatsAppInboxContact[]): WhatsAppInboxContact | null {
  if (!contacts.length) return null;
  const primary = contacts.filter((contact) => contact.role === 'Primary');
  const pool = primary.length ? primary : contacts;
  return [...pool].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0))[0];
}

function addLabel(labels: string[], value: string | null | undefined) {
  const text = value?.trim();
  if (!text || labels.some((label) => label.toLowerCase() === text.toLowerCase())) return;
  labels.push(text);
}

export function summarizeInboxThread(
  conversation: WaConversation,
  contacts: WhatsAppInboxContact[],
  preferredProject?: string,
): InboxContactSummary {
  const picked = pickContact(contacts);
  const projects: string[] = [];
  if (preferredProject) {
    const preferred = contacts.find((contact) => (
      contact.projectKey === projectKey(preferredProject) || contact.project.toLowerCase() === preferredProject.trim().toLowerCase()
    ));
    addLabel(projects, preferred?.project);
  }
  addLabel(projects, picked?.project);
  for (const contact of contacts) addLabel(projects, contact.project);
  if (!projects.length) addLabel(projects, conversation.project);
  else addLabel(projects, conversation.project);

  const contactName = picked?.name?.trim() || '';
  const recordName = crmRecordName(conversation);
  const profileName = conversation.profileName?.trim() || '';
  const phoneLabel = formatPhoneDisplay(conversation.customerWaE164 || conversation.normalizedPhone);
  const displayName = contactName || recordName || profileName || phoneLabel;
  const nameSource = contactName ? 'contact' : recordName ? 'record' : profileName ? 'profile' : 'phone';

  const units: string[] = [];
  if (picked?.unit) addLabel(units, picked.unit);
  for (const contact of contacts) addLabel(units, contact.unit);

  return {
    displayName,
    displayProject: projects.join(' · '),
    phoneLabel,
    unit: units.join(' · '),
    role: (picked?.role || '') as WhatsAppContactRole | '',
    source: picked?.source || '',
    campaign: picked?.campaign || '',
    contactMatched: contacts.length > 0,
    nameSource,
  };
}

function contactsForConversation(
  conversation: WaConversation,
  byKey: Map<string, WhatsAppInboxContact[]>,
): WhatsAppInboxContact[] {
  const seen = new Set<string>();
  const matches: WhatsAppInboxContact[] = [];
  for (const key of threadLookupKeys(conversation.normalizedPhone)) {
    for (const contact of byKey.get(key) || []) {
      if (seen.has(contact.id)) continue;
      seen.add(contact.id);
      matches.push(contact);
    }
  }
  return matches;
}

/**
 * Attach contact name, project, and internal unit with one phone query.
 * Does not write conversations and does not scan message history.
 */
export async function attachInboxSummaries<T extends WaConversation>(
  db: Db,
  conversations: T[],
  preferredProject?: string,
): Promise<Array<T & { inbox: InboxContactSummary }>> {
  const phones = [...new Set(conversations.map((conversation) => conversation.normalizedPhone).filter(Boolean))];
  const contacts = await findContactsByThreadPhones(db, phones);
  const byKey = new Map<string, WhatsAppInboxContact[]>();
  const add = (key: string, contact: WhatsAppInboxContact) => {
    if (!key) return;
    const list = byKey.get(key) || [];
    list.push(contact);
    byKey.set(key, list);
  };
  for (const contact of contacts) {
    add(contact.normalizedPhone, contact);
    add(contact.threadPhone, contact);
  }
  return conversations.map((conversation) => ({
    ...conversation,
    inbox: summarizeInboxThread(
      conversation,
      contactsForConversation(conversation, byKey),
      preferredProject,
    ),
  }));
}
