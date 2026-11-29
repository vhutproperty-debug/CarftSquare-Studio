import { normalizeOutreachPhone } from '@/lib/ops/outreach-phone';

export type InboxPhone = {
  /** Last 10 digits. */
  normalizedPhone: string;
  /** Phone key stored on WhatsApp conversations. */
  threadPhone: string;
  phoneE164: string;
};

export function projectKey(value: unknown): string {
  return String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function cleanProjectName(value: unknown): string {
  return String(value ?? '').trim().replace(/\s+/g, ' ');
}

/**
 * Last 10 digits, plus an E.164 form.
 * Indian mobiles keep the national 10 digits so they match wa_conversations.normalizedPhone.
 */
export function parseInboxPhone(value: unknown): InboxPhone | null {
  let raw = typeof value === 'number' && Number.isFinite(value)
    ? String(Math.trunc(Math.abs(value)))
    : String(value ?? '').trim();
  if (/^\d+\.0+$/.test(raw)) raw = raw.replace(/\.0+$/, '');
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) return null;
  const normalizedPhone = digits.slice(-10);
  const outreach = normalizeOutreachPhone(raw.startsWith('+') || digits.length > 10 ? `+${digits}` : raw);
  if (outreach?.kind === 'indian') {
    return {
      normalizedPhone: outreach.phone,
      threadPhone: outreach.phone,
      phoneE164: `+91${outreach.phone}`,
    };
  }
  if (outreach) {
    return {
      normalizedPhone,
      threadPhone: outreach.phone,
      phoneE164: outreach.phone.startsWith('+') ? outreach.phone : `+${outreach.waDigits}`,
    };
  }
  if (normalizedPhone.length === 10 && /^[6-9]/.test(normalizedPhone) && (digits.length === 10 || digits.endsWith(normalizedPhone))) {
    return {
      normalizedPhone,
      threadPhone: normalizedPhone,
      phoneE164: `+91${normalizedPhone}`,
    };
  }
  return {
    normalizedPhone,
    threadPhone: `+${digits}`,
    phoneE164: `+${digits}`,
  };
}

export function threadLookupKeys(phone: string | null | undefined): string[] {
  const keys = new Set<string>();
  const raw = String(phone || '').trim();
  if (!raw) return [];
  keys.add(raw);
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 10) keys.add(digits.slice(-10));
  if (digits.length >= 10 && digits.length <= 15) keys.add(`+${digits}`);
  return [...keys];
}
