/**
 * Phase 7 pure transfer gate, IST transfer window, hours formatter and
 * TransferConfig builder (FOLLOW-01, FOLLOW-09, KNOW-02, T-7-11).
 *
 * Erasable TypeScript only: no imports, no enums, no namespaces, no Node/Deno
 * environment reads, no network calls, no logging and no table access.
 *
 * Rules:
 *   - `transferGateOpen` is true only when `transfer_enabled === true` and the
 *     destination number is a trimmed non-empty string, start/end parse as
 *     HH:MM or HH:MM:SS, and transfer_days is a non-empty unique array of
 *     integers 0..6. A valid start equal to end is accepted by completeness but
 *     `isWithinTransferWindow` always returns false so it is never an open slot;
 *   - `isWithinTransferWindow` mirrors SQL callback_open_at for Asia/Kolkata
 *     (fixed +05:30): same-day windows cover [start, end), overnight windows
 *     cover the start day from start to midnight and the previous day's
 *     continuation before end, and always require the day check;
 *   - `formatTransferHours` is deterministic and returns '' unless the gate
 *     fields are complete: all seven days -> 'Every day', Monday-Saturday ->
 *     'Monday to Saturday', contiguous runs of three or more days ->
 *     '{First} to {Last}', otherwise comma-separated short day labels in
 *     Sunday..Saturday order, always suffixed with ' HH:MM to HH:MM IST';
 *   - `buildTransferConfig` fails closed: `{enabled:false, number:'', hours:''}`
 *     unless `transferGateOpen(settings)` is true;
 *   - `transferGateMissingFields` lists missing names among transfer_number,
 *     transfer_start, transfer_end, transfer_days regardless of the
 *     transfer_enabled flag;
 *   - never-transfer reasons stay in transfer-rules.ts (unchanged); this module
 *     never overrides `decideTransfer`.
 */

export const TRANSFER_SETTINGS_KEYS = Object.freeze([
  'transfer_enabled',
  'transfer_number',
  'transfer_start',
  'transfer_end',
  'transfer_days',
  'large_order_rule_confirmed',
]);

export const TRANSFER_TIME_ZONE = 'Asia/Kolkata';

export const E164_RE = /^\+[1-9][0-9]{7,14}$/;

const IST_OFFSET_MS = 330 * 60 * 1000;

const FULL_DAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

const SHORT_DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export interface TransferIstParts {
  date: string;
  dayOfWeek: number;
  minutes: number;
}

export interface TransferConfigResult {
  enabled: boolean;
  number: string;
  hours: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Parse 'HH:MM' or 'HH:MM:SS' (24-hour clock, trimmed, strict two-digit hour)
 * to minutes since midnight (0..1439), or null for anything invalid/non-string.
 */
export function parseTimeToMinutes(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = /^([01][0-9]|2[0-3]):([0-5][0-9])(?::[0-5][0-9])?$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
  return hours * 60 + minutes;
}

/**
 * Parse a transfer_days value into a sorted unique array of integers 0..6.
 * Anything other than a non-empty array containing only integer numbers 0..6
 * (including empty arrays, duplicates of invalid entries, strings, NaN) is
 * rejected with null.
 */
export function parseDays(value: unknown): number[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const seen = new Set<number>();
  for (const item of value) {
    if (
      typeof item !== 'number' ||
      !Number.isFinite(item) ||
      !Number.isInteger(item) ||
      item < 0 ||
      item > 6
    ) {
      return null;
    }
    seen.add(item);
  }
  return Array.from(seen).sort((a, b) => a - b);
}

/**
 * Transfer gate completeness: enabled true + trimmed non-empty number + valid
 * start/end times + non-empty valid days. Start equal to end is accepted here
 * by completeness (the window check still treats it as never open).
 */
export function transferGateOpen(settings: unknown): boolean {
  if (!isPlainObject(settings)) return false;
  if (settings.transfer_enabled !== true) return false;
  if (
    typeof settings.transfer_number !== 'string' ||
    settings.transfer_number.trim().length === 0
  ) {
    return false;
  }
  if (parseTimeToMinutes(settings.transfer_start) === null) return false;
  if (parseTimeToMinutes(settings.transfer_end) === null) return false;
  if (parseDays(settings.transfer_days) === null) return false;
  return true;
}

/**
 * Asia/Kolkata (IST, fixed UTC+05:30, no daylight saving) calendar parts for a
 * UTC epoch millisecond value. Day of week is 0 = Sunday .. 6 = Saturday.
 */
export function istPartsFromEpochMs(nowMs: number): TransferIstParts {
  const ms = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : 0;
  const ist = new Date(ms + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const month = ist.getUTCMonth() + 1;
  const day = ist.getUTCDate();
  const date =
    String(year).padStart(4, '0') +
    '-' +
    String(month).padStart(2, '0') +
    '-' +
    String(day).padStart(2, '0');
  return {
    date,
    dayOfWeek: ist.getUTCDay(),
    minutes: ist.getUTCHours() * 60 + ist.getUTCMinutes(),
  };
}

/**
 * Whether an instant is inside the configured IST transfer window, mirroring
 * SQL callback_open_at: same-day [start, end), overnight start-day evening plus
 * previous-day continuation before end, start === end always false, day check
 * against transfer_days. Only the window fields are inspected; transfer_enabled
 * is enforced by `transferGateOpen`.
 */
export function isWithinTransferWindow(settings: unknown, nowMs: unknown): boolean {
  if (!isPlainObject(settings)) return false;
  if (typeof nowMs !== 'number' || !Number.isFinite(nowMs)) return false;

  const start = parseTimeToMinutes(settings.transfer_start);
  const end = parseTimeToMinutes(settings.transfer_end);
  const days = parseDays(settings.transfer_days);
  if (start === null || end === null || days === null) return false;
  if (start === end) return false;

  const parts = istPartsFromEpochMs(nowMs);
  if (start < end) {
    return (
      days.includes(parts.dayOfWeek) &&
      parts.minutes >= start &&
      parts.minutes < end
    );
  }

  const previousDayOfWeek = (parts.dayOfWeek + 6) % 7;
  return (
    (days.includes(parts.dayOfWeek) && parts.minutes >= start) ||
    (days.includes(previousDayOfWeek) && parts.minutes < end)
  );
}

function formatMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return String(hours).padStart(2, '0') + ':' + String(mins).padStart(2, '0');
}

function formatDaySelection(days: number[]): string {
  if (days.length === 7) return 'Every day';
  if (
    days.length === 6 &&
    days[0] === 1 &&
    days[1] === 2 &&
    days[2] === 3 &&
    days[3] === 4 &&
    days[4] === 5 &&
    days[5] === 6
  ) {
    return 'Monday to Saturday';
  }

  const runs: Array<{ start: number; end: number }> = [];
  let runStart = days[0];
  let runEnd = days[0];
  for (let i = 1; i < days.length; i += 1) {
    const day = days[i];
    if (day === runEnd + 1) {
      runEnd = day;
    } else {
      runs.push({ start: runStart, end: runEnd });
      runStart = day;
      runEnd = day;
    }
  }
  runs.push({ start: runStart, end: runEnd });

  const segments: string[] = [];
  for (const run of runs) {
    if (run.end - run.start + 1 >= 3) {
      segments.push(FULL_DAY_NAMES[run.start] + ' to ' + FULL_DAY_NAMES[run.end]);
    } else {
      for (let day = run.start; day <= run.end; day += 1) {
        segments.push(SHORT_DAY_NAMES[day]);
      }
    }
  }
  return segments.join(', ');
}

/**
 * Deterministic human-readable IST transfer hours string for the knowledge
 * block. Validates the gate fields first and returns '' when incomplete (or
 * when transfers are not enabled). Day formatting: all seven days -> 'Every
 * day'; Monday-Saturday -> 'Monday to Saturday'; contiguous runs of 3+ days ->
 * '{First} to {Last}'; remaining days as short labels in Sunday..Saturday
 * order. Always suffixed ' HH:MM to HH:MM IST'.
 */
export function formatTransferHours(settings: unknown): string {
  if (!transferGateOpen(settings)) return '';
  const safe = settings as Record<string, unknown>;
  const days = parseDays(safe.transfer_days);
  const start = parseTimeToMinutes(safe.transfer_start);
  const end = parseTimeToMinutes(safe.transfer_end);
  if (days === null || start === null || end === null) return '';
  return (
    formatDaySelection(days) +
    ' ' +
    formatMinutes(start) +
    ' to ' +
    formatMinutes(end) +
    ' IST'
  );
}

/**
 * Build the knowledge-block TransferConfig. Enabled is true only when
 * `transferGateOpen(settings)` is true (which requires transfer_enabled true
 * and complete destination/hours/days); otherwise fails closed with
 * `{enabled:false, number:'', hours:''}` so TRANSFER_OFF renders.
 */
export function buildTransferConfig(settings: unknown): TransferConfigResult {
  if (!transferGateOpen(settings)) {
    return { enabled: false, number: '', hours: '' };
  }
  const safe = settings as Record<string, unknown>;
  const number = typeof safe.transfer_number === 'string' ? safe.transfer_number.trim() : '';
  return {
    enabled: true,
    number,
    hours: formatTransferHours(settings),
  };
}

/**
 * Missing gate field names among transfer_number, transfer_start,
 * transfer_end and transfer_days, regardless of the transfer_enabled flag.
 * Used for honest UI/server labels; values are never returned.
 */
export function transferGateMissingFields(settings: unknown): string[] {
  const safe: Record<string, unknown> = isPlainObject(settings) ? settings : {};
  const missing: string[] = [];
  if (
    typeof safe.transfer_number !== 'string' ||
    safe.transfer_number.trim().length === 0
  ) {
    missing.push('transfer_number');
  }
  if (parseTimeToMinutes(safe.transfer_start) === null) missing.push('transfer_start');
  if (parseTimeToMinutes(safe.transfer_end) === null) missing.push('transfer_end');
  if (parseDays(safe.transfer_days) === null) missing.push('transfer_days');
  return missing;
}
