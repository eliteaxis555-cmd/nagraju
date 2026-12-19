/**
 * Single caller-phone normaliser and withheld-number classifier
 * (Phase 3, CALLER-01/PIPE-02, T-3-04).
 *
 * Caller identity comes only from the call-context phone number. Indian
 * forms map to `+91` E.164; anything withheld, blank, non-string or
 * unparseable becomes withheld with no number so the SQL layer creates one
 * anonymous contact per call instead of a shared "unknown" contact.
 *
 * Erasable TypeScript only (no Node imports, no env reads, no I/O).
 */

const WITHHELD_MARKERS: string[] = [
  'withheld',
  'private',
  'anonymous',
  'unknown',
  'restricted',
  'blocked',
  'unavailable',
  'invalid',
  'hidden',
  'null',
  'none',
];

/** True for absent/blank/non-string values and known withheld markers. */
export function isWithheldNumber(raw: unknown): boolean {
  if (typeof raw !== 'string') return true;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return true;
  return WITHHELD_MARKERS.includes(trimmed.toLowerCase());
}

/**
 * Normalise a caller phone number to E.164, or null when it cannot be
 * parsed / is withheld. Indian 10-digit forms (with optional +91, 91 or 0
 * prefix) require a 6-9 leading digit; other `+` numbers of 10-15 digits
 * are kept as-is.
 */
export function normalisePhoneE164(raw: unknown): string | null {
  if (isWithheldNumber(raw)) return null;
  const rawTrimmed = (raw as string).trim();
  const stripped = rawTrimmed.replace(/[\s\-.()]/g, '');
  if (stripped.length === 0) return null;
  if (/^\+91[6-9]\d{9}$/.test(stripped)) return stripped;
  if (/^91[6-9]\d{9}$/.test(stripped)) return `+${stripped}`;
  if (/^0[6-9]\d{9}$/.test(stripped)) return `+91${stripped.slice(1)}`;
  if (/^[6-9]\d{9}$/.test(stripped)) return `+91${stripped}`;
  // A number already carrying +91 must satisfy the Indian mobile shape above.
  if (stripped.startsWith('+91')) return null;
  if (/^\+\d{10,15}$/.test(stripped)) return stripped;
  return null;
}

/** Classify a call-context number: parseable E.164 or withheld. */
export function callerIdentity(raw: unknown): {
  phone_e164: string | null;
  withheld: boolean;
} {
  const phone = normalisePhoneE164(raw);
  if (phone === null) {
    return { phone_e164: null, withheld: true };
  }
  return { phone_e164: phone, withheld: false };
}
