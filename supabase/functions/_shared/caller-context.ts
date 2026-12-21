/**
 * Pure start-hook caller-context evaluator (Phase 4, LIVE-05, LIVE-06,
 * CALLER-04, OPS-05, FOLLOW-09, T-4-06/T-4-08).
 *
 * Reads the JSONB bundle returned by the migration 012 caller_context_bundle
 * RPC and produces EXACTLY the nine documented Sarvam hook variables:
 *   caller_name, caller_known, language, previous_summary, open_ticket,
 *   business_status, transfer_available, transfer_number, is_blocked
 *
 * Erasable TypeScript only (no tsc-only runtime constructs, no Node imports,
 * no environment reads, no I/O, no logging) so `node --test` runs it today
 * and Deno runs it in the Edge Function later.
 *
 * Conservative rules:
 *   - business_status is 'unknown' when business_hours is empty, today's
 *     IST day row is missing, or open/close times are missing; holiday dates
 *     (Asia/Kolkata fixed +05:30, no DST) win over an open day;
 *   - transfer_available is 'yes' with a normalised E.164 transfer_number
 *     ONLY when settings.transfer_enabled is true, business status is not
 *     closed/holiday, the caller is not blocked and an active rota row covers
 *     the current IST day/time window (from inclusive, to exclusive,
 *     overnight supported) - lowest rank wins with deterministic tie-breaks;
 *   - contact.is_vip is read from the bundle but never emitted as a variable
 *     (no extra keys are ever returned);
 *   - missing or malformed bundle fields fall back to safe defaults and
 *     inputs are never mutated.
 */

import { normalisePhoneE164 } from './phone.ts';
import { isWithinTransferWindow, transferGateOpen } from './transfer-gate.ts';

export const CALLER_CONTEXT_VARIABLE_NAMES = Object.freeze([
  'caller_name',
  'caller_known',
  'language',
  'previous_summary',
  'open_ticket',
  'business_status',
  'transfer_available',
  'transfer_number',
  'is_blocked',
]);

export interface CallerContextVariables {
  caller_name: string;
  caller_known: string;
  language: string;
  previous_summary: string;
  open_ticket: string;
  business_status: string;
  transfer_available: string;
  transfer_number: string;
  is_blocked: string;
}

export const EMPTY_CALLER_CONTEXT: Readonly<CallerContextVariables> = Object.freeze({
  caller_name: '',
  caller_known: 'no',
  language: '',
  previous_summary: '',
  open_ticket: '',
  business_status: 'unknown',
  transfer_available: 'no',
  transfer_number: '',
  is_blocked: 'no',
});

export interface CallerContextBundle {
  contact?: unknown;
  open_ticket?: unknown;
  business_hours?: unknown;
  holidays?: unknown;
  staff_directory?: unknown;
  settings?: unknown;
}

export type BusinessStatus = 'open' | 'closed' | 'holiday' | 'unknown';

export interface IstParts {
  date: string;
  dayOfWeek: number;
  minutes: number;
}

const IST_OFFSET_MS = 330 * 60 * 1000;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function objectRows(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  const rows: Record<string, unknown>[] = [];
  for (const item of value) {
    if (isPlainObject(item)) rows.push(item);
  }
  return rows;
}

function trimmedString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function parseInteger(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed)) return Math.trunc(parsed);
  }
  return null;
}

function parseRank(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return 1;
}

/** Parse 'HH:MM' or 'HH:MM:SS' (24h) to minutes since midnight, else null. */
function parseTimeToMinutes(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = match[3] === undefined ? 0 : Number(match[3]);
  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(minutes) ||
    !Number.isFinite(seconds) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59 ||
    seconds < 0 ||
    seconds > 59
  ) {
    return null;
  }
  return hours * 60 + minutes;
}

/**
 * Asia/Kolkata (IST, fixed UTC+05:30, no daylight saving) calendar parts for
 * a UTC epoch millisecond value. Day of week is 0 = Sunday .. 6 = Saturday.
 */
export function istPartsFromEpochMs(nowMs: number): IstParts {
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

function isHolidayDate(holidays: unknown, istDate: string): boolean {
  for (const row of objectRows(holidays)) {
    const rawDay = trimmedString(row.day);
    if (rawDay.length === 0) continue;
    const dayText = rawDay.length >= 10 ? rawDay.slice(0, 10) : rawDay;
    if (dayText === istDate) return true;
  }
  return false;
}

/**
 * Match the same-day portion of a window: normal windows (from < to) cover
 * [from, to), while an overnight window (from > to) covers only its
 * pre-midnight portion [from, 24:00) on its start day. The post-midnight
 * portion belongs to the previous day's row (see isOvernightContinuation).
 */
function isOpenOnStartDay(
  minutes: number,
  fromMinutes: number,
  toMinutes: number,
): boolean {
  if (fromMinutes === toMinutes) return false;
  if (fromMinutes < toMinutes) {
    return minutes >= fromMinutes && minutes < toMinutes;
  }
  return minutes >= fromMinutes;
}

/**
 * Match the post-midnight continuation [00:00, to) of an overnight window
 * (from > to) whose start day was the previous IST calendar day.
 */
function isOvernightContinuation(
  minutes: number,
  fromMinutes: number,
  toMinutes: number,
): boolean {
  return fromMinutes > toMinutes && minutes < toMinutes;
}

/**
 * Compute business_status from business_hours and holidays at an instant.
 * Hours not entered (empty/missing rows) is always 'unknown', even when a
 * holiday row exists for the day.
 */
export function computeBusinessStatus(
  hours: unknown,
  holidays: unknown,
  nowMs: number,
): BusinessStatus {
  const hourRows = objectRows(hours);
  if (hourRows.length === 0) return 'unknown';
  if (typeof nowMs !== 'number' || !Number.isFinite(nowMs)) return 'unknown';

  const parts = istPartsFromEpochMs(nowMs);
  if (isHolidayDate(holidays, parts.date)) return 'holiday';

  let today: Record<string, unknown> | null = null;
  let previous: Record<string, unknown> | null = null;
  const previousDayOfWeek = (parts.dayOfWeek + 6) % 7;
  for (const row of hourRows) {
    const day = parseInteger(row.day_of_week);
    if (day === parts.dayOfWeek && today === null) today = row;
    if (day === previousDayOfWeek && previous === null) previous = row;
  }

  // An overnight window belongs to its start day: its post-midnight portion
  // is evaluated from yesterday's row before today's row is considered.
  if (previous !== null && previous.closed !== true) {
    const prevOpen = parseTimeToMinutes(previous.open_time);
    const prevClose = parseTimeToMinutes(previous.close_time);
    if (
      prevOpen !== null &&
      prevClose !== null &&
      isOvernightContinuation(parts.minutes, prevOpen, prevClose)
    ) {
      return 'open';
    }
  }

  if (today === null) return 'unknown';
  if (today.closed === true) return 'closed';

  const openMinutes = parseTimeToMinutes(today.open_time);
  const closeMinutes = parseTimeToMinutes(today.close_time);
  if (openMinutes === null || closeMinutes === null) return 'unknown';
  if (openMinutes === closeMinutes) return 'closed';
  return isOpenOnStartDay(parts.minutes, openMinutes, closeMinutes)
    ? 'open'
    : 'closed';
}

/**
 * Pick the rota transfer target for an instant, if transfers are enabled,
 * the business is not closed/holiday, the caller is not blocked and an active
 * staff_directory row covers the IST day/time window. Lowest rank wins; ties
 * break deterministically by name then phone. When the migration 016
 * `transfer_gate` marker is present on settings, transfers additionally
 * require a complete destination/hours gate and an open IST transfer window;
 * legacy bundles without the marker keep the Phase 4 behaviour.
 */
export function selectRotaTransfer(
  bundle: unknown,
  nowMs: number,
  businessStatus: BusinessStatus,
): { available: 'yes' | 'no'; number: string } {
  const none = { available: 'no' as const, number: '' };
  const safeBundle = isPlainObject(bundle) ? bundle : {};

  const settings = isPlainObject(safeBundle.settings) ? safeBundle.settings : {};
  if (settings.transfer_enabled !== true) return none;
  if (settings.transfer_gate === true) {
    if (!transferGateOpen(settings) || !isWithinTransferWindow(settings, nowMs)) {
      return none;
    }
  }
  if (businessStatus === 'closed' || businessStatus === 'holiday') return none;

  const contact = isPlainObject(safeBundle.contact) ? safeBundle.contact : null;
  if (contact !== null && contact.blocked === true) return none;

  if (typeof nowMs !== 'number' || !Number.isFinite(nowMs)) return none;
  const parts = istPartsFromEpochMs(nowMs);

  let best: { rank: number; name: string; phone: string } | null = null;
  const previousDayOfWeek = (parts.dayOfWeek + 6) % 7;
  for (const row of objectRows(safeBundle.staff_directory)) {
    if (row.active === false) continue;
    if (!Array.isArray(row.days)) continue;
    const parsedDays: number[] = [];
    for (const day of row.days) {
      const value = parseInteger(day);
      if (value !== null) parsedDays.push(value);
    }

    const fromMinutes = parseTimeToMinutes(row.from_time);
    const toMinutes = parseTimeToMinutes(row.to_time);
    if (fromMinutes === null || toMinutes === null || fromMinutes === toMinutes) continue;

    // Shift `days` are start days. A normal window matches its start day;
    // an overnight window matches its start day before midnight and the day
    // after its start day after midnight.
    let covers = false;
    if (fromMinutes < toMinutes) {
      covers =
        parsedDays.includes(parts.dayOfWeek) &&
        isOpenOnStartDay(parts.minutes, fromMinutes, toMinutes);
    } else {
      covers =
        (parsedDays.includes(parts.dayOfWeek) &&
          isOpenOnStartDay(parts.minutes, fromMinutes, toMinutes)) ||
        (parsedDays.includes(previousDayOfWeek) &&
          isOvernightContinuation(parts.minutes, fromMinutes, toMinutes));
    }
    if (!covers) continue;

    const phone = normalisePhoneE164(row.phone_e164);
    if (phone === null) continue;

    const candidate = {
      rank: parseRank(row.rank),
      name: trimmedString(row.name),
      phone,
    };
    if (
      best === null ||
      candidate.rank < best.rank ||
      (candidate.rank === best.rank &&
        (candidate.name < best.name ||
          (candidate.name === best.name && candidate.phone < best.phone)))
    ) {
      best = candidate;
    }
  }

  if (best === null) return none;
  return { available: 'yes', number: best.phone };
}

function formatTicketNumber(value: unknown): string {
  if (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isInteger(value)
  ) {
    return 'T-' + String(value).padStart(4, '0');
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) return 'T-' + trimmed.padStart(4, '0');
    const prefixed = /^T-(\d+)$/i.exec(trimmed);
    if (prefixed) return 'T-' + prefixed[1].padStart(4, '0');
  }
  return '';
}

/**
 * Format the latest open ticket as a short variable string:
 * `Open ticket T-0007 (complaint, open)` plus `: <summary>` (whitespace
 * collapsed, truncated to 120 chars) when a summary exists. Returns '' when
 * the ticket is absent/malformed or has no usable number.
 */
export function formatOpenTicket(ticket: unknown): string {
  if (!isPlainObject(ticket)) return '';
  const numberText = formatTicketNumber(ticket.number);
  if (numberText.length === 0) return '';
  const typeText = trimmedString(ticket.type) || 'other';
  const statusText = trimmedString(ticket.status) || 'open';
  const base = 'Open ticket ' + numberText + ' (' + typeText + ', ' + statusText + ')';
  const rawSummary = typeof ticket.summary === 'string' ? ticket.summary : '';
  if (rawSummary.trim().length === 0) return base;
  const collapsed = rawSummary.replace(/\s+/g, ' ').trim().slice(0, 120);
  if (collapsed.length === 0) return base;
  return base + ': ' + collapsed;
}

/**
 * Build EXACTLY the nine documented caller-context variables in fixed order
 * from a caller_context_bundle result. Never emits is_vip; never mutates the
 * bundle; missing/malformed fields fall back to safe defaults.
 */
export function buildCallerContextVariables(
  bundle: unknown,
  nowMs: number,
): Record<string, string> {
  const safeBundle: Record<string, unknown> = isPlainObject(bundle) ? bundle : {};
  const contact = isPlainObject(safeBundle.contact) ? safeBundle.contact : null;

  const callerName = contact === null ? '' : trimmedString(contact.name);
  const language = contact === null ? '' : trimmedString(contact.language);
  const previousSummary =
    contact === null ? '' : trimmedString(contact.last_summary);
  const isBlocked = contact !== null && contact.blocked === true ? 'yes' : 'no';

  const openTicket = formatOpenTicket(safeBundle.open_ticket);
  const businessStatus = computeBusinessStatus(
    safeBundle.business_hours,
    safeBundle.holidays,
    nowMs,
  );
  const transfer = selectRotaTransfer(safeBundle, nowMs, businessStatus);

  const variables: Record<string, string> = {
    caller_name: callerName,
    caller_known: contact !== null ? 'yes' : 'no',
    language,
    previous_summary: previousSummary,
    open_ticket: openTicket,
    business_status: businessStatus,
    transfer_available: transfer.available,
    transfer_number: transfer.number,
    is_blocked: isBlocked,
  };
  return variables;
}
