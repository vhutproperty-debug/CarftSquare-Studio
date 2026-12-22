/** Used when Meta omits `referral` on a brand-new Click-to-WhatsApp inbound. */
export const CTWA_FALLBACK_AD_LABEL = 'Direct / Meta Ad (ad details not attached)';

/** Meta Click-to-WhatsApp referral attached to an inbound Cloud API message. */
export type WaCtwaReferral = {
  source_url?: string;
  source_id?: string;
  source_type?: string;
  headline?: string;
  body?: string;
  media_type?: string;
  image_url?: string;
  video_url?: string;
  thumbnail_url?: string;
  ctwa_clid?: string;
};

const REFERRAL_KEYS: Array<keyof WaCtwaReferral> = [
  'source_url',
  'source_id',
  'source_type',
  'headline',
  'body',
  'media_type',
  'image_url',
  'video_url',
  'thumbnail_url',
  'ctwa_clid',
];

function clean(value: unknown): string | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined;
  const trimmed = String(value).trim();
  return trimmed ? trimmed : undefined;
}

/** Normalize a Meta `referral` object. Returns null when nothing usable is present. */
export function normalizeCtwaReferral(raw: unknown): WaCtwaReferral | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const source = raw as Record<string, unknown>;
  const referral: WaCtwaReferral = {};
  for (const key of REFERRAL_KEYS) {
    const value = clean(source[key]);
    if (value) referral[key] = value;
  }
  return Object.keys(referral).length ? referral : null;
}

/** Read `referral` from an inbound WhatsApp Cloud message. */
export function extractCtwaReferral(message: unknown): WaCtwaReferral | null {
  if (!message || typeof message !== 'object') return null;
  return normalizeCtwaReferral((message as { referral?: unknown }).referral);
}

/** Synthetic referral so Slack and the 5-parameter Utility template stay non-empty. */
export function fallbackCtwaReferral(): WaCtwaReferral {
  return {
    headline: CTWA_FALLBACK_AD_LABEL,
    source_type: 'ad',
  };
}
