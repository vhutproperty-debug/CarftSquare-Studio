/** WhatsApp Cloud profile name from a messages webhook value. Empty when absent. */
export function whatsAppProfileName(payload: unknown): string {
  const value = payload && typeof payload === 'object'
    ? (payload as { value?: { contacts?: unknown }; contacts?: unknown }).value
      || payload
    : null;
  const contacts = value && typeof value === 'object'
    ? (value as { contacts?: unknown }).contacts
    : null;
  if (!Array.isArray(contacts)) return '';
  for (const contact of contacts) {
    const name = contact && typeof contact === 'object'
      ? (contact as { profile?: { name?: unknown } }).profile?.name
      : null;
    if (typeof name === 'string' && name.trim()) return name.trim().replace(/\s+/g, ' ').slice(0, 120);
  }
  return '';
}
