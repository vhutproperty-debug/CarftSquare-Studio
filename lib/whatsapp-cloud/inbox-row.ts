/** Ops list subtitle. Unit is included here and must not be copied into an outbound message. */
export function inboxRowSubtitle(parts: {
  project?: string | null;
  unit?: string | null;
  phone?: string | null;
}): string {
  return [parts.project, parts.unit, parts.phone]
    .map((value) => value?.trim() || '')
    .filter(Boolean)
    .join(' · ');
}
