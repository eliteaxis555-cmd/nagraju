/**
 * PRIV-01 transcript masking (Phase 3, PRIV-01, T-3-03).
 *
 * With `mask_pii` on, card-like digit runs (13-19 digits, optionally
 * separated by common space, dot or hyphen grouping of up to 3 separator
 * chars between digits) and any 4+ digit numbers following OTP/PIN/password-
 * like words are masked with `*` before storage. Word boundaries, separators
 * and normal text are preserved. Masking is case-agnostic over nested
 * transcript JSON and passes input through unchanged when disabled.
 *
 * Erasable TypeScript only (no Node imports, no env reads, no I/O).
 */

const CARD_RUN_RE = /\d(?:[ .-]{0,3}\d)*/g;

/** Mask card-like digit runs of 13-19 total digits, keeping separators. */
export function maskCardLikeDigits(text: string): string {
  if (typeof text !== 'string' || text.length === 0) return text;
  return text.replace(CARD_RUN_RE, (match) => {
    const digitCount = match.replace(/[^0-9]/g, '').length;
    if (digitCount < 13 || digitCount > 19) return match;
    return match.replace(/\d/g, '*');
  });
}

const OTP_LIKE_RE =
  /\b(otp|o\s*t\s*p|pin|password|passcode|cvv|cvc|upi\s+pin)\b(?:\s*(?:is|number|no)\b)?\s*[:/\-=]?\s*(?<!\d)(?<digits>\d(?:[ .-]{0,3}\d)*)/gi;

/** Mask any 4+ digit run that directly follows OTP/PIN-like words. */
export function maskOtpLikeNumbers(text: string): string {
  if (typeof text !== 'string' || text.length === 0) return text;
  return text.replace(OTP_LIKE_RE, (match, ...args) => {
    const groups = args[args.length - 1] as { digits?: string } | undefined;
    const digits = groups && typeof groups.digits === 'string' ? groups.digits : '';
    if (digits.replace(/[^0-9]/g, '').length < 4) return match;
    const prefix = match.slice(0, match.length - digits.length);
    return prefix + digits.replace(/\d/g, '*');
  });
}

/** Apply both masking rules to one transcript text string. */
export function maskTranscriptText(text: string): string {
  return maskOtpLikeNumbers(maskCardLikeDigits(text));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function maskValue(value: unknown): unknown {
  if (typeof value === 'string') return maskTranscriptText(value);
  if (Array.isArray(value)) return value.map((item) => maskValue(item));
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value)) {
      out[key] = maskValue(value[key]);
    }
    return out;
  }
  return value;
}

/**
 * Mask a transcript JSON value when enabled. Disabled or non-container
 * top-level values are returned unchanged; nested strings are masked while
 * keys, numbers, booleans and null are preserved.
 */
export function maskTranscript(transcript: unknown, enabled: boolean): unknown {
  if (enabled !== true) return transcript;
  if (Array.isArray(transcript)) return maskValue(transcript);
  if (isPlainObject(transcript)) return maskValue(transcript);
  return transcript;
}
