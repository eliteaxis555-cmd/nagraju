/**
 * Phase 7 automatic-callback decision engine (FOLLOW-04, FOLLOW-06,
 * FOLLOW-07, FOLLOW-08, T-7-07).
 *
 * Pure erasable TypeScript: interfaces, type aliases and functions only, no
 * enums, no namespaces, no imports, no environment reads, no network or table
 * access, no logging and no clock reads. Callers pass `nowMs` and
 * `callStartedAtMs` explicitly so every decision is deterministic and
 * reproducible in zero-dependency tests.
 *
 * The gate completeness and window semantics mirror migration 016
 * (`public.callback_auto_gate_open()` and `public.callback_open_at(...)`) and
 * never invent defaults: an absent callback field leaves automatic callbacks
 * off, vague or unparsable free text returns `unclear` instead of a time, and
 * outside-hours / lead / horizon adjustments fail closed to a manual
 * needs-a-time plan rather than dialling outside the configured policy.
 *
 * Asia/Kolkata is a fixed +05:30 offset with no daylight saving, so all IST
 * conversions use `IST_OFFSET_MS` arithmetic directly.
 */

export const CALLBACK_MIN_LEAD_MINUTES = 5;
export const CALLBACK_DUE_GRACE_SECONDS = 60;
export const CALLBACK_TIME_ZONE = 'Asia/Kolkata';
export const IST_OFFSET_MS = 330 * 60 * 1000;

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_SCAN_DAYS = 14;
const DEFAULT_RETRY_GAP_MINUTES = 15;

const WEEKDAY_NAMES: string[] = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

const WEEKDAY_LABELS: string[] = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

export interface CallbackWindow {
  startMinutes: number | null;
  endMinutes: number | null;
  days: number[] | null;
  maxAttempts: number | null;
  gapMinutes: number | null;
  maxDaysAhead: number | null;
}

export interface IstParts {
  date: string;
  dayOfWeek: number;
  minutes: number;
}

export interface ParsedCallbackTime {
  ok: boolean;
  dueAtMs: number | null;
  reason: 'parsed' | 'empty' | 'unclear';
}

export interface CallbackPlanInput {
  nowMs?: unknown;
  requestedAtMs?: unknown;
  requestedText?: unknown;
  callStartedAtMs?: unknown;
  window?: unknown;
}

export interface CallbackPlan {
  needsTime: boolean;
  dueAtMs: number | null;
  requestedAtMs: number | null;
  adjusted: boolean;
}

export interface AutoRetryPlan {
  dueAtMs: number;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isIntInRange(value: unknown, min: number, max: number): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
  );
}

function isMinuteOfDay(value: unknown): value is number {
  return isIntInRange(value, 0, 1439);
}

function isPositiveInt(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= Number.MAX_SAFE_INTEGER
  );
}

function emptyCallbackWindow(): CallbackWindow {
  return {
    startMinutes: null,
    endMinutes: null,
    days: null,
    maxAttempts: null,
    gapMinutes: null,
    maxDaysAhead: null,
  };
}

function floorToMinute(epochMs: number): number {
  return Math.floor(epochMs / MINUTE_MS) * MINUTE_MS;
}

function unclearResult(): ParsedCallbackTime {
  return { ok: false, dueAtMs: null, reason: 'unclear' };
}

/**
 * Parse an `HH:MM` or `HH:MM:SS` 24-hour time string to minutes since
 * midnight. Seconds are validated but window comparisons are minute based.
 */
function parseTimeOfDayToMinutes(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = /^([01][0-9]|2[0-3]):([0-5][0-9])(?::([0-5][0-9]))?$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = match[3] === undefined ? 0 : Number(match[3]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes) || !Number.isFinite(seconds)) {
    return null;
  }
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  if (seconds < 0 || seconds > 59) return null;
  return hours * 60 + minutes;
}

function normaliseWindow(window: unknown): CallbackWindow {
  if (!isPlainObject(window)) return emptyCallbackWindow();
  const startRaw = window.startMinutes;
  const endRaw = window.endMinutes;
  const startMinutes = isMinuteOfDay(startRaw) ? startRaw : null;
  const endMinutes = isMinuteOfDay(endRaw) ? endRaw : null;

  let days: number[] | null = null;
  const rawDays = window.days;
  if (Array.isArray(rawDays)) {
    const collected: number[] = [];
    let malformed = false;
    for (const item of rawDays as unknown[]) {
      if (
        typeof item !== 'number' ||
        !Number.isInteger(item) ||
        item < 0 ||
        item > 6
      ) {
        malformed = true;
        break;
      }
      if (!collected.includes(item)) collected.push(item);
    }
    days = malformed ? null : collected;
  }

  const maxAttemptsRaw = window.maxAttempts;
  const gapRaw = window.gapMinutes;
  const maxDaysRaw = window.maxDaysAhead;
  return {
    startMinutes,
    endMinutes,
    days,
    maxAttempts: isPositiveInt(maxAttemptsRaw) ? maxAttemptsRaw : null,
    gapMinutes: isPositiveInt(gapRaw) ? gapRaw : null,
    maxDaysAhead: isPositiveInt(maxDaysRaw) ? maxDaysRaw : null,
  };
}

/**
 * Parse callback policy settings (migration 016 `settings` callback columns)
 * into a normalised window. Missing or malformed fields become null; nothing
 * is defaulted or invented.
 */
export function callbackWindowFromSettings(settings: unknown): CallbackWindow {
  try {
    if (!isPlainObject(settings)) return emptyCallbackWindow();
    const startMinutes = parseTimeOfDayToMinutes(settings.callback_start);
    const endMinutes = parseTimeOfDayToMinutes(settings.callback_end);

    let days: number[] | null = null;
    const rawDays = settings.callback_days;
    if (Array.isArray(rawDays)) {
      const collected: number[] = [];
      let malformed = false;
      for (const item of rawDays as unknown[]) {
        if (
          typeof item !== 'number' ||
          !Number.isInteger(item) ||
          item < 0 ||
          item > 6
        ) {
          malformed = true;
          break;
        }
        if (!collected.includes(item)) collected.push(item);
      }
      days = malformed ? null : collected;
    }

    const maxAttemptsRaw = settings.callback_max_attempts;
    const gapRaw = settings.callback_gap_minutes;
    const maxDaysRaw = settings.callback_max_days_ahead;
    return {
      startMinutes,
      endMinutes,
      days,
      maxAttempts: isPositiveInt(maxAttemptsRaw) ? maxAttemptsRaw : null,
      gapMinutes: isPositiveInt(gapRaw) ? gapRaw : null,
      maxDaysAhead: isPositiveInt(maxDaysRaw) ? maxDaysRaw : null,
    };
  } catch {
    return emptyCallbackWindow();
  }
}

/**
 * True only when `callback_auto_enabled === true` AND every callback policy
 * field is present and valid, mirroring SQL `callback_auto_gate_open()`
 * completeness (never invents defaults).
 */
export function callbackAutoGateOpen(settings: unknown): boolean {
  try {
    if (!isPlainObject(settings)) return false;
    if (settings.callback_auto_enabled !== true) return false;
    const window = callbackWindowFromSettings(settings);
    return (
      window.startMinutes !== null &&
      window.endMinutes !== null &&
      Array.isArray(window.days) &&
      window.days.length > 0 &&
      isIntInRange(window.maxAttempts, 1, 10) &&
      isIntInRange(window.gapMinutes, 1, 1440) &&
      isIntInRange(window.maxDaysAhead, 1, 60)
    );
  } catch {
    return false;
  }
}

/**
 * Asia/Kolkata (IST, fixed UTC+05:30) calendar parts for a UTC epoch
 * millisecond value. Day of week is 0 = Sunday .. 6 = Saturday.
 */
export function istPartsFromEpochMs(nowMs: unknown): IstParts {
  try {
    let ms = isFiniteNumber(nowMs) ? nowMs : 0;
    let ist = new Date(ms + IST_OFFSET_MS);
    if (!Number.isFinite(ist.getTime())) {
      ms = 0;
      ist = new Date(IST_OFFSET_MS);
    }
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
  } catch {
    return { date: '1970-01-01', dayOfWeek: 4, minutes: 330 };
  }
}

/**
 * IST callback-window check mirroring SQL `callback_open_at(...)`:
 * same-day windows are [start, end); overnight windows (start > end) cover the
 * start day from start to 24:00 and the previous day's continuation before
 * end; start === end is always false. Days are IST day-of-week values
 * (0 Sunday .. 6 Saturday).
 */
export function isWithinCallbackWindow(nowMs: unknown, window: unknown): boolean {
  try {
    if (!isFiniteNumber(nowMs)) return false;
    const w = normaliseWindow(window);
    if (w.startMinutes === null || w.endMinutes === null) return false;
    if (w.days === null || w.days.length === 0) return false;
    if (w.startMinutes === w.endMinutes) return false;

    const parts = istPartsFromEpochMs(nowMs);
    const minutes = parts.minutes;
    const day = parts.dayOfWeek;
    const previousDay = (day + 6) % 7;

    if (w.startMinutes < w.endMinutes) {
      return (
        w.days.includes(day) &&
        minutes >= w.startMinutes &&
        minutes < w.endMinutes
      );
    }
    return (
      (w.days.includes(day) && minutes >= w.startMinutes) ||
      (w.days.includes(previousDay) && minutes < w.endMinutes)
    );
  } catch {
    return false;
  }
}

/**
 * Earliest epoch millisecond greater than or equal to `startMs` inside an
 * open callback day/time, scanning up to 14 days and always returning an exact
 * minute boundary (seconds and milliseconds zeroed). Returns null when the
 * window is invalid or has no open slot.
 */
export function nextOpenSlotMs(startMs: unknown, window: unknown): number | null {
  try {
    if (!isFiniteNumber(startMs)) return null;
    const w = normaliseWindow(window);
    if (w.startMinutes === null || w.endMinutes === null) return null;
    if (w.days === null || w.days.length === 0) return null;
    if (w.startMinutes === w.endMinutes) return null;

    const base = Math.ceil(startMs / MINUTE_MS) * MINUTE_MS;
    if (!Number.isFinite(base)) return null;

    const parts = istPartsFromEpochMs(startMs);
    const dateBits = parts.date.split('-');
    const year = Number(dateBits[0]);
    const month = Number(dateBits[1]);
    const day = Number(dateBits[2]);
    if (
      !Number.isFinite(year) ||
      !Number.isFinite(month) ||
      !Number.isFinite(day)
    ) {
      return null;
    }

    for (let offset = 0; offset < MAX_SCAN_DAYS; offset += 1) {
      const localMidnightAsUtc = Date.UTC(year, month - 1, day + offset, 0, 0, 0);
      if (!Number.isFinite(localMidnightAsUtc)) return null;
      const dayOfWeek = new Date(localMidnightAsUtc).getUTCDay();
      const previousDayOfWeek = (dayOfWeek + 6) % 7;
      const dayStart = localMidnightAsUtc - IST_OFFSET_MS;

      if (w.startMinutes < w.endMinutes) {
        if (!w.days.includes(dayOfWeek)) continue;
        const intervalStart = dayStart + w.startMinutes * MINUTE_MS;
        const intervalEnd = dayStart + w.endMinutes * MINUTE_MS;
        if (intervalEnd <= base) continue;
        const candidate = Math.max(base, intervalStart);
        if (candidate < intervalEnd) return candidate;
      } else {
        if (w.days.includes(previousDayOfWeek)) {
          const continuationEnd = dayStart + w.endMinutes * MINUTE_MS;
          if (continuationEnd > base) {
            const candidate = Math.max(base, dayStart);
            if (candidate < continuationEnd) return candidate;
          }
        }
        if (w.days.includes(dayOfWeek)) {
          const intervalStart = dayStart + w.startMinutes * MINUTE_MS;
          const intervalEnd = dayStart + DAY_MS;
          if (intervalEnd > base) {
            const candidate = Math.max(base, intervalStart);
            if (candidate < intervalEnd) return candidate;
          }
        }
      }
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Parse one English clock expression to minutes since midnight:
 * `HH:MM` (24-hour, two-digit hour) or `H(:MM)? am/pm` (12-hour).
 */
function parseClockToMinutes(text: string): number | null {
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  const twelve = /^(\d{1,2})(?::([0-5]\d))?\s*(am|pm)$/.exec(trimmed);
  if (twelve) {
    const hour = Number(twelve[1]);
    const minute = twelve[2] === undefined ? 0 : Number(twelve[2]);
    if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
    if (hour < 1 || hour > 12) return null;
    const base = hour % 12;
    const pmOffset = twelve[3] === 'pm' ? 12 : 0;
    return (base + pmOffset) * 60 + minute;
  }
  const twentyFour = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(trimmed);
  if (twentyFour) {
    const hour = Number(twentyFour[1]);
    const minute = Number(twentyFour[2]);
    if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
    return hour * 60 + minute;
  }
  return null;
}

function istDateAtMinutesToEpochMs(
  dateText: string,
  offsetDays: number,
  clockMinutes: number,
): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateText);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (
    !Number.isFinite(year) ||
    !Number.isFinite(month) ||
    !Number.isFinite(day)
  ) {
    return null;
  }
  const localMidnightAsUtc = Date.UTC(year, month - 1, day + offsetDays, 0, 0, 0);
  if (!Number.isFinite(localMidnightAsUtc)) return null;
  const epochMs = localMidnightAsUtc + clockMinutes * MINUTE_MS - IST_OFFSET_MS;
  return Number.isFinite(epochMs) ? epochMs : null;
}

/**
 * Deterministic English callback-time parser relative to the call start in
 * IST. Accepts optional leading `please call` / `call`, then:
 *   - relative `in N minutes` / `in N hours` (N integer 1..1440);
 *   - `today` / `tomorrow` / weekday name with an explicit clock, where a day
 *     name means the next occurrence on or after the call IST date;
 *   - a bare clock, using the call IST date when the clock is strictly after
 *     the call start's IST minute else the next IST day.
 * Vague words (morning, afternoon, evening, tonight) and unparsable text
 * return `unclear` and never invent a time. The caller supplies the call
 * start; this function never reads a clock.
 */
export function parseCallbackTimeText(
  rawText: unknown,
  callStartedAtMs: unknown,
): ParsedCallbackTime {
  try {
    if (typeof rawText !== 'string') {
      return { ok: false, dueAtMs: null, reason: 'empty' };
    }
    const collapsed = rawText.replace(/\s+/g, ' ').trim();
    if (collapsed.length === 0) {
      return { ok: false, dueAtMs: null, reason: 'empty' };
    }
    if (!isFiniteNumber(callStartedAtMs)) return unclearResult();

    let text = collapsed.toLowerCase();
    if (text.startsWith('please call ')) {
      text = text.slice('please call '.length).trim();
    } else if (text.startsWith('call ')) {
      text = text.slice('call '.length).trim();
    }
    if (text.length === 0) return unclearResult();

    const relative = /^in\s+(\d+)\s+(minutes?|hours?)$/.exec(text);
    if (relative) {
      const amount = Number(relative[1]);
      if (!Number.isSafeInteger(amount) || amount < 1 || amount > 1440) {
        return unclearResult();
      }
      const unitMs = relative[2].startsWith('hour') ? 60 * MINUTE_MS : MINUTE_MS;
      const dueAtMs = callStartedAtMs + amount * unitMs;
      if (!Number.isFinite(dueAtMs)) return unclearResult();
      return { ok: true, dueAtMs, reason: 'parsed' };
    }

    const callParts = istPartsFromEpochMs(callStartedAtMs);

    const dateWord = /^(today|tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|saturday)(?:\s+(.*))?$/.exec(
      text,
    );
    if (dateWord) {
      const word = dateWord[1];
      let rest = (dateWord[2] ?? '').trim();
      if (rest.startsWith('at ')) rest = rest.slice(3).trim();
      if (rest.length === 0) return unclearResult();
      const clockMinutes = parseClockToMinutes(rest);
      if (clockMinutes === null) return unclearResult();

      let offsetDays = 0;
      if (word === 'tomorrow') {
        offsetDays = 1;
      } else if (word !== 'today') {
        const targetDay = WEEKDAY_NAMES.indexOf(word);
        if (targetDay < 0) return unclearResult();
        offsetDays = (targetDay - callParts.dayOfWeek + 7) % 7;
      }
      const dueAtMs = istDateAtMinutesToEpochMs(
        callParts.date,
        offsetDays,
        clockMinutes,
      );
      if (dueAtMs === null) return unclearResult();
      return { ok: true, dueAtMs, reason: 'parsed' };
    }

    let bare = text;
    if (bare.startsWith('at ')) bare = bare.slice(3).trim();
    const clockMinutes = parseClockToMinutes(bare);
    if (clockMinutes !== null) {
      const offsetDays = clockMinutes > callParts.minutes ? 0 : 1;
      const dueAtMs = istDateAtMinutesToEpochMs(
        callParts.date,
        offsetDays,
        clockMinutes,
      );
      if (dueAtMs === null) return unclearResult();
      return { ok: true, dueAtMs, reason: 'parsed' };
    }

    return unclearResult();
  } catch {
    return unclearResult();
  }
}

/**
 * Plan one automatic callback.
 *
 * Requested time resolution order: finite `requestedAtMs` (validated
 * callback datetime), else `parseCallbackTimeText(requestedText,
 * callStartedAtMs)` when text is non-empty and the call start is valid, else
 * manual needs-a-time. The requested time is at least 5 minutes ahead and at
 * most `maxDaysAhead` days ahead; outside-hours / below-lead / beyond-horizon
 * requests move to the earliest valid open slot and are marked adjusted while
 * `requestedAtMs` keeps the original request for `requested_due_at`. No open
 * slot inside the horizon becomes manual needs-a-time; nothing is ever dialled
 * beyond the horizon or outside the configured window.
 */
export function planAutoCallback(
  input: CallbackPlanInput | null | undefined,
): CallbackPlan {
  try {
    const safe: Record<string, unknown> = isPlainObject(input) ? input : {};
    const rawRequestedAtMs = safe.requestedAtMs;
    const requestedText = safe.requestedText;
    const callStartedAtMs = safe.callStartedAtMs;
    const nowMs = safe.nowMs;

    let requestedAt: number | null = null;
    if (isFiniteNumber(rawRequestedAtMs)) {
      requestedAt = rawRequestedAtMs;
    } else if (
      typeof requestedText === 'string' &&
      requestedText.trim().length > 0 &&
      isFiniteNumber(callStartedAtMs)
    ) {
      const parsed = parseCallbackTimeText(requestedText, callStartedAtMs);
      if (parsed.ok && isFiniteNumber(parsed.dueAtMs)) {
        requestedAt = parsed.dueAtMs;
      }
    }

    if (requestedAt === null) {
      return { needsTime: true, dueAtMs: null, requestedAtMs: null, adjusted: false };
    }
    if (!isFiniteNumber(nowMs)) {
      return {
        needsTime: true,
        dueAtMs: null,
        requestedAtMs: requestedAt,
        adjusted: false,
      };
    }

    const rawWindow = safe.window;
    const window = normaliseWindow(rawWindow);
    if (window.maxDaysAhead === null) {
      return {
        needsTime: true,
        dueAtMs: null,
        requestedAtMs: requestedAt,
        adjusted: false,
      };
    }

    const horizonMs = nowMs + window.maxDaysAhead * DAY_MS;
    const leadMs = nowMs + CALLBACK_MIN_LEAD_MINUTES * MINUTE_MS;
    if (!Number.isFinite(horizonMs) || !Number.isFinite(leadMs)) {
      return {
        needsTime: true,
        dueAtMs: null,
        requestedAtMs: requestedAt,
        adjusted: false,
      };
    }

    let slotMs: number | null = null;
    let adjusted = false;

    if (requestedAt >= leadMs && requestedAt <= horizonMs) {
      if (isWithinCallbackWindow(requestedAt, rawWindow)) {
        slotMs = floorToMinute(requestedAt);
        adjusted = slotMs !== requestedAt;
      } else {
        slotMs = nextOpenSlotMs(requestedAt, rawWindow);
        adjusted = slotMs !== null && slotMs !== requestedAt;
      }
    } else {
      adjusted = true;
      slotMs = nextOpenSlotMs(leadMs, rawWindow);
    }

    if (slotMs === null || !Number.isFinite(slotMs) || slotMs > horizonMs) {
      return {
        needsTime: true,
        dueAtMs: null,
        requestedAtMs: requestedAt,
        adjusted: false,
      };
    }

    adjusted = adjusted || slotMs !== requestedAt;
    return {
      needsTime: false,
      dueAtMs: slotMs,
      requestedAtMs: requestedAt,
      adjusted,
    };
  } catch {
    return { needsTime: true, dueAtMs: null, requestedAtMs: null, adjusted: false };
  }
}

/**
 * Plan an automatic retry due time: now + gap moved to the next open slot
 * when the window is valid, else the minute-rounded now + gap fallback.
 * Never returns null; callers pass the result to the SQL coalesce path.
 */
export function planAutoRetry(input: unknown): AutoRetryPlan {
  try {
    const safe: Record<string, unknown> = isPlainObject(input) ? input : {};
    const rawNow = safe.nowMs;
    if (!isFiniteNumber(rawNow)) return { dueAtMs: 0 };
    const rawGap = safe.gapMinutes;
    const gapMinutes = isIntInRange(rawGap, 1, 1440)
      ? rawGap
      : DEFAULT_RETRY_GAP_MINUTES;
    const base = rawNow + gapMinutes * MINUTE_MS;
    if (!Number.isFinite(base)) return { dueAtMs: 0 };
    const slot = nextOpenSlotMs(base, safe.window);
    if (slot !== null && Number.isFinite(slot)) return { dueAtMs: slot };
    return { dueAtMs: floorToMinute(base) };
  } catch {
    return { dueAtMs: 0 };
  }
}

function formatMinuteOfDay(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return String(hours).padStart(2, '0') + ':' + String(mins).padStart(2, '0');
}

/**
 * Deterministic human-readable summary of the callback window for UI and
 * tests, labelled with IST, or `not set` when the window has no valid times.
 */
export function formatCallbackWindowSummary(window: unknown): string {
  try {
    const w = normaliseWindow(window);
    if (w.startMinutes === null || w.endMinutes === null) return 'not set';
    const startText = formatMinuteOfDay(w.startMinutes);
    const endText = formatMinuteOfDay(w.endMinutes);
    let daysText = 'not set';
    if (w.days !== null && w.days.length > 0) {
      const sortedDays = w.days.slice().sort((a, b) => a - b);
      daysText = sortedDays.map((day) => WEEKDAY_LABELS[day]).join(', ');
    }
    const attemptsText = w.maxAttempts === null ? 'not set' : String(w.maxAttempts);
    const gapText = w.gapMinutes === null ? 'not set' : String(w.gapMinutes);
    const aheadText = w.maxDaysAhead === null ? 'not set' : String(w.maxDaysAhead);
    return (
      startText +
      '-' +
      endText +
      ' IST; days: ' +
      daysText +
      '; max attempts: ' +
      attemptsText +
      '; gap: ' +
      gapText +
      ' min; max ahead: ' +
      aheadText +
      ' days'
    );
  } catch {
    return 'not set';
  }
}
