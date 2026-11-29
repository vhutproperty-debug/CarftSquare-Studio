export const WA_INBOX_CONTACTS_COLLECTION = 'wa_inbox_contacts';

export const WHATSAPP_CONTACT_ROLES = ['Primary', 'Additional'] as const;
export type WhatsAppContactRole = (typeof WHATSAPP_CONTACT_ROLES)[number];

/**
 * Outreach contacts for the ops WhatsApp inbox.
 * Upsert key is normalized phone + project. Rows are never deleted.
 * `unit` is internal and must not be copied into an outbound WhatsApp message.
 */
export type WhatsAppInboxContact = {
  id: string;
  name: string;
  /** Last 10 digits of the phone. Indexed for the inbox lookup. */
  normalizedPhone: string;
  /** Value stored on wa_conversations.normalizedPhone (10-digit Indian, or +E.164). */
  threadPhone: string;
  phoneE164: string;
  project: string;
  projectKey: string;
  unit: string;
  source: string;
  campaign: string;
  role: WhatsAppContactRole;
  notes: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
};

export type WhatsAppContactImportResult = {
  imported: number;
  updated: number;
  skipped: number;
  skips: Array<{ row: number; reason: string }>;
};

export class WhatsAppContactImportError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = 'WhatsAppContactImportError';
    this.status = status;
  }
}
