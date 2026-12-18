/**
 * Shared safe-logging helper for Edge Functions (and plain Node smoke tests).
 *
 * PRIV-04: phone numbers and transcript text must never reach logs.
 * Every `safeLog` call routes its fields through `redactPii`, which:
 *   - masks phone-keyed values with `maskPhoneForLog` (last 4 digits only),
 *   - replaces transcript-keyed values with `[redacted]`,
 *   - scrubs phone-like digit runs embedded in any string,
 *   - redacts secret/header-shaped keys, matching secret key substrings
 *     (e.g. api_key, signing_secret, cron_secret, token, password).
 * Plain counts, ids and statuses are left intact.
 *
 * Erasable TypeScript only: no enums or namespaces, global console only.
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const PHONE_KEY_RE =
  /(phone|mobile|msisdn|whatsapp|caller_number|contact_number|callback_number|dialed_number|destination_number|user_number|from_number|to_number|number)/i;
const TRANSCRIPT_KEY_RE = /(transcript|en_text|indic_text|utterance|conversation)/i;
const SECRET_KEY_RE =
  /(secret|api[_-]?key|apikey|token|password|passwd|authorization|cookie|credential)/i;
const HEADERS_KEY_RE = /^headers?$/i;

/**
 * Mask a phone-like value so only the last 4 digits survive.
 * Non-phone-shaped input never leaks more than the final 4 characters.
 */
export function maskPhoneForLog(value: unknown): string {
  if (value === null || value === undefined) return '';
  const raw = String(value).trim();
  if (raw.length === 0) return '';
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 0) return '****';
  return `****${digits.slice(-4)}`;
}

/**
 * Replace phone-like digit runs embedded in free text with a masked value.
 * A run needs at least 9 digits so dates/counts/short ids pass through.
 */
function scrubString(input: string): string {
  return input.replace(/\+?\d[\d\s().-]{7,}\d/g, (match) => {
    const digits = match.replace(/\D/g, '');
    if (digits.length < 9) return match;
    return maskPhoneForLog(match);
  });
}

function redactKeyValue(key: string, raw: unknown): unknown {
  if (raw === null || raw === undefined) return raw;
  if (PHONE_KEY_RE.test(key)) {
    if (typeof raw === 'string' || typeof raw === 'number') return maskPhoneForLog(raw);
    return '[redacted]';
  }
  if (TRANSCRIPT_KEY_RE.test(key)) return '[redacted]';
  if (SECRET_KEY_RE.test(key) || HEADERS_KEY_RE.test(key)) return '[redacted]';
  return undefined;
}

/**
 * Deep-redact PII from an arbitrary value before logging.
 * Handles nested objects and arrays; cycles become `[Circular]`.
 */
export function redactPii(value: unknown, seen: WeakSet<object> = new WeakSet()): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return scrubString(value);
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return value;
  }
  if (typeof value !== 'object') return String(value);
  if (value instanceof Date) return value.toISOString();
  if (seen.has(value)) return '[Circular]';
  seen.add(value);

  if (Array.isArray(value)) {
    try {
      return value.map((item) => redactPii(item, seen));
    } finally {
      seen.delete(value);
    }
  }

  if (value instanceof Error) {
    seen.delete(value);
    return { name: value.name, message: scrubString(value.message) };
  }

  const out: Record<string, unknown> = {};
  try {
    for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
      const direct = redactKeyValue(key, raw);
      if (direct !== undefined) {
        out[key] = direct;
      } else {
        out[key] = redactPii(raw, seen);
      }
    }
    return out;
  } finally {
    seen.delete(value);
  }
}

/**
 * Write one structured JSON line via console with all fields redacted.
 * `fields` is passed through `redactPii` before serialisation.
 */
export function safeLog(level: LogLevel, message: string, fields: unknown = {}): void {
  const safeFields = redactPii(fields);
  let line: string;
  try {
    line = JSON.stringify({
      ts: new Date().toISOString(),
      level,
      msg: scrubString(String(message)),
      fields: safeFields,
    });
  } catch {
    line = JSON.stringify({
      ts: new Date().toISOString(),
      level,
      msg: 'log_serialization_failed',
      fields: {},
    });
  }

  switch (level) {
    case 'error':
      console.error(line);
      break;
    case 'warn':
      console.warn(line);
      break;
    case 'debug':
      console.log(line);
      break;
    case 'info':
    default:
      console.log(line);
      break;
  }
}
