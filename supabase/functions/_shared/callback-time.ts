/**
 * Callback time resolution (Phase 3, PIPE-01/PIPE-06, T-3-05).
 *
 * Accepts only a valid ISO 8601 datetime with a +05:30 offset and converts
 * it to UTC `due_at`. Free-text `callback_time_text` is preserved verbatim
 * (trimmed) as `requested_text`; a time is never invented from free text.
 *
 * Erasable TypeScript only (no Node imports, no env reads, no I/O).
 */

export interface CallbackTimeInput {
  callback_datetime?: unknown;
  callback_time_text?: unknown;
  call_started_at?: unknown;
}

export interface CallbackTimeResult {
  due_at: string | null;
  source: 'callback_datetime' | 'none';
  requested_text: string;
}

const IST_OFFSET_MS = 330 * 60 * 1000;
const CALLBACK_DATETIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?\+05:30$/;

/** Resolve a callback time from validated IST input, never from free text. */
export function resolveCallbackTime(input: CallbackTimeInput): CallbackTimeResult {
  const safe = input ?? ({} as CallbackTimeInput);
  const requestedText =
    typeof safe.callback_time_text === 'string' ? safe.callback_time_text.trim() : '';
  const none: CallbackTimeResult = {
    due_at: null,
    source: 'none',
    requested_text: requestedText,
  };

  const raw = safe.callback_datetime;
  if (typeof raw !== 'string') return none;
  const match = CALLBACK_DATETIME_RE.exec(raw);
  if (!match) return none;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] ? Number(match[6]) : 0;
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return none;
  }

  const parsed = new Date(raw);
  const ms = parsed.getTime();
  if (!Number.isFinite(ms)) return none;

  const ist = new Date(ms + IST_OFFSET_MS);
  if (
    ist.getUTCFullYear() !== year ||
    ist.getUTCMonth() !== month - 1 ||
    ist.getUTCDate() !== day ||
    ist.getUTCHours() !== hour ||
    ist.getUTCMinutes() !== minute ||
    ist.getUTCSeconds() !== second
  ) {
    return none;
  }

  return {
    due_at: parsed.toISOString(),
    source: 'callback_datetime',
    requested_text: requestedText,
  };
}
