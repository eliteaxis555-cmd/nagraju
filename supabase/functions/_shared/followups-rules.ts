/**
 * Shared Phase 7 follow-up, callback-result and transfer-settings validation
 * rules plus safe store-error-to-HTTP mapping (FOLLOW-01, FOLLOW-02,
 * FOLLOW-04..FOLLOW-09, UI-06, T-7-06, T-7-08).
 *
 * Pure erasable TypeScript only: no language enums, no namespaces,
 * no Node/Deno imports, no environment reads, no network or table access, no
 * logging and no secret literals. Only the pure `jsonResponse` helper from
 * `./dashboard-auth.ts` and the Phase 2 `OUTPUT_VARIABLE_ENUMS.call_outcome`
 * allowlist from `./agent-variables.ts` are imported.
 *
 * Every validator rejects unknown keys (including `__proto__`, `constructor`
 * and `prototype`), enforces strict types and bounds, normalises strings and
 * arrays without mutating the input and returns either `{ ok: true, value }`
 * or a fixed `{ ok: false, error }` object that never echoes request content.
 */

import { jsonResponse } from './dashboard-auth.ts';
import { OUTPUT_VARIABLE_ENUMS } from './agent-variables.ts';

export const FOLLOWUP_KINDS: string[] = ['callback', 'message', 'missed_call', 'manual'];

export const FOLLOWUP_STATUSES: string[] = [
  'scheduled',
  'dialing',
  'done',
  'missed',
  'needs_review',
  'superseded',
  'cancelled',
];

export const FOLLOWUP_OPEN_STATUSES: string[] = [
  'scheduled',
  'dialing',
  'needs_review',
  'missed',
];

export const FOLLOWUP_ACTIONS: string[] = ['snooze', 'set_time', 'reassign', 'close'];

export const FOLLOWUP_CALL_ACTIONS: string[] = ['call_now', 'record_result'];

export const TRANSFER_SETTINGS_KEYS: string[] = [
  'transfer_enabled',
  'transfer_number',
  'transfer_start',
  'transfer_end',
  'transfer_days',
  'large_order_rule_confirmed',
];

export const FOLLOWUP_CREATE_KEYS: string[] = [
  'kind',
  'contact_id',
  'ticket_id',
  'phone_e164',
  'requested_text',
  'due_at',
  'assigned_to',
  'note',
];

export const FOLLOWUP_RESULT_KEYS: string[] = [
  'followup_id',
  'action',
  'connected',
  'call_id',
  'outcome',
  'note',
  'retry_due_at',
];

export const FOLLOWUP_CALL_OUTCOMES: string[] = OUTPUT_VARIABLE_ENUMS.call_outcome;

export const UUID_RE =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

const E164_PATTERN = /^\+[1-9][0-9]{7,14}$/;
const TIME_PATTERN = /^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$/;
const ISO_TS_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?(Z|[+-]\d{2}:\d{2})$/;

const UPDATE_BODY_KEYS: string[] = ['followup_id', 'action', 'patch'];
const CALL_NOW_KEYS: string[] = ['followup_id', 'action'];
const SYNC_KEYS: string[] = ['days'];

export type FollowupValidatorResult<T = Record<string, unknown>> =
  | { ok: true; value: T }
  | { ok: false; error: string };

export type IsoTimestampResult =
  | { ok: true; iso: string }
  | { ok: false; error: string };

export type FollowupIdResult =
  | { ok: true; value: string }
  | { ok: false; error: string };

function invalid(): { ok: false; error: string } {
  return { ok: false, error: 'invalid_payload' };
}

function hasOwn(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasUnknownKeys(obj: Record<string, unknown>, allowed: string[]): boolean {
  for (const key of Object.keys(obj)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') return true;
    if (!allowed.includes(key)) return true;
  }
  return false;
}

function isIntInRange(value: unknown, min: number, max: number): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
  );
}

function isUuidString(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

function daysInMonth(year: number, month: number): number {
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const lengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return lengths[month - 1] ?? 0;
}

function isAbsent(value: unknown): boolean {
  return value === null || value === undefined;
}

/**
 * Validate a non-empty ISO 8601 date-time string (at most 40 characters) with
 * an explicit `Z` or `+HH:MM`/`-HH:MM` offset and a finite parsed instant.
 * Returns the normalised UTC ISO string.
 */
export function validateIsoTimestamp(value: unknown): IsoTimestampResult {
  try {
    if (typeof value !== 'string') return invalid();
    const trimmed = value.trim();
    if (trimmed.length === 0 || trimmed.length > 40) return invalid();
    const match = ISO_TS_PATTERN.exec(trimmed);
    if (!match) return invalid();

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    const second = match[6] === undefined ? 0 : Number(match[6]);
    if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) {
      return invalid();
    }
    if (month < 1 || month > 12) return invalid();
    if (day < 1 || day > daysInMonth(year, month)) return invalid();
    if (!Number.isFinite(hour) || hour < 0 || hour > 23) return invalid();
    if (!Number.isFinite(minute) || minute < 0 || minute > 59) return invalid();
    if (!Number.isFinite(second) || second < 0 || second > 59) return invalid();

    const offset = match[8];
    if (offset !== 'Z') {
      const offsetHours = Number(offset.slice(1, 3));
      const offsetMinutes = Number(offset.slice(4, 6));
      if (!Number.isFinite(offsetHours) || offsetHours > 23) return invalid();
      if (!Number.isFinite(offsetMinutes) || offsetMinutes > 59) return invalid();
    }

    const parsedMs = Date.parse(trimmed);
    if (!Number.isFinite(parsedMs)) return invalid();
    const iso = new Date(parsedMs).toISOString();
    if (typeof iso !== 'string' || !Number.isFinite(Date.parse(iso))) return invalid();
    return { ok: true, iso };
  } catch {
    return invalid();
  }
}

/** Validate a follow-up UUID identifier string. */
export function validateFollowupId(value: unknown): FollowupIdResult {
  try {
    if (!isUuidString(value)) return invalid();
    return { ok: true, value };
  } catch {
    return invalid();
  }
}

/** Create-followup body validator (migration 016 create_followup contract). */
export function validateFollowupCreateInput(body: unknown): FollowupValidatorResult {
  try {
    if (!isPlainObject(body)) return invalid();
    if (hasUnknownKeys(body, FOLLOWUP_CREATE_KEYS)) return invalid();

    if (!hasOwn(body, 'kind') || typeof body.kind !== 'string') return invalid();
    const kind = body.kind.trim().toLowerCase();
    if (!FOLLOWUP_KINDS.includes(kind)) return invalid();

    if (!hasOwn(body, 'contact_id') || !isUuidString(body.contact_id)) return invalid();
    const contact_id = body.contact_id;

    let ticket_id: string | null = null;
    if (hasOwn(body, 'ticket_id') && !isAbsent(body.ticket_id)) {
      if (!isUuidString(body.ticket_id)) return invalid();
      ticket_id = body.ticket_id;
    }

    let phone_e164: string | null = null;
    if (hasOwn(body, 'phone_e164') && !isAbsent(body.phone_e164)) {
      if (typeof body.phone_e164 !== 'string') return invalid();
      const trimmed = body.phone_e164.trim();
      if (!E164_PATTERN.test(trimmed)) return invalid();
      phone_e164 = trimmed;
    }

    let requested_text: string | null = null;
    if (hasOwn(body, 'requested_text') && !isAbsent(body.requested_text)) {
      if (typeof body.requested_text !== 'string') return invalid();
      const trimmed = body.requested_text.trim();
      if (trimmed.length > 500) return invalid();
      requested_text = trimmed.length === 0 ? null : trimmed;
    }

    let due_at: string | null = null;
    if (hasOwn(body, 'due_at') && !isAbsent(body.due_at)) {
      const checked = validateIsoTimestamp(body.due_at);
      if (!checked.ok) return invalid();
      due_at = checked.iso;
    }

    let assigned_to: string | null = null;
    if (hasOwn(body, 'assigned_to') && !isAbsent(body.assigned_to)) {
      if (!isUuidString(body.assigned_to)) return invalid();
      assigned_to = body.assigned_to;
    }

    let note: string | null = null;
    if (hasOwn(body, 'note') && !isAbsent(body.note)) {
      if (typeof body.note !== 'string') return invalid();
      const trimmed = body.note.trim();
      if (trimmed.length > 1000) return invalid();
      note = trimmed.length === 0 ? null : trimmed;
    }

    return {
      ok: true,
      value: {
        kind,
        contact_id,
        ticket_id,
        phone_e164,
        requested_text,
        due_at,
        assigned_to,
        note,
      },
    };
  } catch {
    return invalid();
  }
}

/** Update-followup body validator by action with exact patch allowlists. */
export function validateFollowupUpdateInput(body: unknown): FollowupValidatorResult {
  try {
    if (!isPlainObject(body)) return invalid();
    if (hasUnknownKeys(body, UPDATE_BODY_KEYS)) return invalid();
    if (!hasOwn(body, 'followup_id') || !isUuidString(body.followup_id)) return invalid();
    const followup_id = body.followup_id;

    if (!hasOwn(body, 'action') || typeof body.action !== 'string') return invalid();
    const action = body.action.trim().toLowerCase();
    if (!FOLLOWUP_ACTIONS.includes(action)) {
      return { ok: false, error: 'invalid_action' };
    }

    if (!hasOwn(body, 'patch') || !isPlainObject(body.patch)) return invalid();
    const rawPatch = body.patch;
    let patch: Record<string, unknown>;

    if (action === 'snooze') {
      if (hasUnknownKeys(rawPatch, ['minutes'])) return invalid();
      if (!hasOwn(rawPatch, 'minutes') || !isIntInRange(rawPatch.minutes, 1, 1440)) {
        return invalid();
      }
      patch = { minutes: rawPatch.minutes };
    } else if (action === 'set_time') {
      if (hasUnknownKeys(rawPatch, ['due_at'])) return invalid();
      if (!hasOwn(rawPatch, 'due_at')) return invalid();
      const checked = validateIsoTimestamp(rawPatch.due_at);
      if (!checked.ok) return invalid();
      patch = { due_at: checked.iso };
    } else if (action === 'reassign') {
      if (hasUnknownKeys(rawPatch, ['assigned_to'])) return invalid();
      if (!hasOwn(rawPatch, 'assigned_to')) return invalid();
      const rawAssigned = rawPatch.assigned_to;
      if (rawAssigned === null) {
        patch = { assigned_to: null };
      } else if (isUuidString(rawAssigned)) {
        patch = { assigned_to: rawAssigned };
      } else {
        return invalid();
      }
    } else {
      // close: optional note only; empty patch is allowed.
      if (hasUnknownKeys(rawPatch, ['note'])) return invalid();
      let note: string | null = null;
      if (hasOwn(rawPatch, 'note') && !isAbsent(rawPatch.note)) {
        if (typeof rawPatch.note !== 'string') return invalid();
        const trimmed = rawPatch.note.trim();
        if (trimmed.length > 500) return invalid();
        note = trimmed.length === 0 ? null : trimmed;
      }
      patch = { note };
    }

    return { ok: true, value: { followup_id, action, patch } };
  } catch {
    return invalid();
  }
}

/** Followups-call body validator: call_now exact keys, record_result contract. */
export function validateFollowupsCallInput(body: unknown): FollowupValidatorResult {
  try {
    if (!isPlainObject(body)) return invalid();
    if (!hasOwn(body, 'followup_id') || !isUuidString(body.followup_id)) return invalid();
    const followup_id = body.followup_id;

    if (!hasOwn(body, 'action') || typeof body.action !== 'string') return invalid();
    const action = body.action.trim().toLowerCase();
    if (!FOLLOWUP_CALL_ACTIONS.includes(action)) {
      return { ok: false, error: 'invalid_action' };
    }

    if (action === 'call_now') {
      if (hasUnknownKeys(body, CALL_NOW_KEYS)) return invalid();
      return { ok: true, value: { followup_id, action: 'call_now' } };
    }

    if (hasUnknownKeys(body, FOLLOWUP_RESULT_KEYS)) return invalid();
    if (!hasOwn(body, 'connected') || typeof body.connected !== 'boolean') return invalid();
    const connected = body.connected;

    let call_id: string | null = null;
    if (hasOwn(body, 'call_id') && !isAbsent(body.call_id)) {
      if (!isUuidString(body.call_id)) return invalid();
      call_id = body.call_id;
    }

    let outcome: string | null = null;
    if (hasOwn(body, 'outcome') && !isAbsent(body.outcome)) {
      if (typeof body.outcome !== 'string') return invalid();
      const cleaned = body.outcome.trim().toLowerCase();
      if (!FOLLOWUP_CALL_OUTCOMES.includes(cleaned)) return invalid();
      outcome = cleaned;
    }
    if (connected === false && outcome !== null) return invalid();

    let note: string | null = null;
    if (hasOwn(body, 'note') && !isAbsent(body.note)) {
      if (typeof body.note !== 'string') return invalid();
      const trimmed = body.note.trim();
      if (trimmed.length > 500) return invalid();
      note = trimmed.length === 0 ? null : trimmed;
    }

    let retry_due_at: string | null = null;
    if (hasOwn(body, 'retry_due_at') && !isAbsent(body.retry_due_at)) {
      const checked = validateIsoTimestamp(body.retry_due_at);
      if (!checked.ok) return invalid();
      retry_due_at = checked.iso;
    }

    return {
      ok: true,
      value: {
        followup_id,
        action: 'record_result',
        connected,
        call_id,
        outcome,
        note,
        retry_due_at,
      },
    };
  } catch {
    return invalid();
  }
}

/**
 * Transfer settings patch validator: non-empty subset of the six allowlisted
 * keys, strict booleans, E.164 destination, HH:MM(:SS) times and unique day
 * integers 0..6 (empty array normalises to null). Enable-completeness is
 * enforced by the server SQL RPC and UI form, not here.
 */
export function validateTransferSettingsPatch(patch: unknown): FollowupValidatorResult {
  try {
    if (!isPlainObject(patch)) return invalid();
    if (hasUnknownKeys(patch, TRANSFER_SETTINGS_KEYS)) return invalid();
    const keys = Object.keys(patch);
    if (keys.length === 0) return invalid();

    const value: Record<string, unknown> = {};
    for (const key of keys) {
      const raw = patch[key];
      if (key === 'transfer_enabled' || key === 'large_order_rule_confirmed') {
        if (typeof raw !== 'boolean') return invalid();
        value[key] = raw;
      } else if (key === 'transfer_number') {
        if (raw === null) {
          value[key] = null;
          continue;
        }
        if (typeof raw !== 'string') return invalid();
        const trimmed = raw.trim();
        if (!E164_PATTERN.test(trimmed)) return invalid();
        value[key] = trimmed;
      } else if (key === 'transfer_start' || key === 'transfer_end') {
        if (raw === null) {
          value[key] = null;
          continue;
        }
        if (typeof raw !== 'string') return invalid();
        const trimmed = raw.trim();
        if (!TIME_PATTERN.test(trimmed)) return invalid();
        value[key] = trimmed;
      } else if (key === 'transfer_days') {
        if (raw === null) {
          value[key] = null;
          continue;
        }
        if (!Array.isArray(raw)) return invalid();
        const days: number[] = [];
        for (const item of raw as unknown[]) {
          if (
            typeof item !== 'number' ||
            !Number.isInteger(item) ||
            item < 0 ||
            item > 6
          ) {
            return invalid();
          }
          if (days.includes(item)) return invalid();
          days.push(item);
        }
        value[key] = days.length === 0 ? null : days;
      } else {
        return invalid();
      }
    }

    return { ok: true, value };
  } catch {
    return invalid();
  }
}

/** Transfer-sync body validator: only optional integer `days` 1..7 (default 1). */
export function validateTransferSyncInput(body: unknown): FollowupValidatorResult {
  try {
    if (!isPlainObject(body)) return invalid();
    if (hasUnknownKeys(body, SYNC_KEYS)) return invalid();
    let days = 1;
    if (hasOwn(body, 'days')) {
      if (!isIntInRange(body.days, 1, 7)) return invalid();
      days = body.days;
    }
    return { ok: true, value: { days } };
  } catch {
    return invalid();
  }
}

/** Validate a callback-result retry due timestamp (same contract as ISO). */
export function validateResultRetryDue(value: unknown): IsoTimestampResult {
  return validateIsoTimestamp(value);
}

const FOLLOWUP_ERROR_STATUS: Record<string, number> = {
  'followup_not_found': 404,
  'contact_not_found': 404,
  'ticket_not_found': 404,
  'call_not_found': 404,
  'assignee_not_found': 404,
  'invalid_followup_state': 409,
  'followup_dialing': 409,
  'contact_not_callable': 409,
  'contact_do_not_call': 409,
  'provider_not_configured': 409,
  'invalid_payload': 400,
  'invalid_action': 400,
  'invalid_request': 400,
  'phone_required': 400,
  'call_not_transferred': 400,
};

/**
 * Map a store or SQL error code to a fixed safe JSON response using
 * `jsonResponse`. Only exact allowlisted code strings are recognised;
 * `forbidden_actor` becomes 403 forbidden, not-found codes 404, state
 * conflicts 409 and validation codes 400. Unknown values, extra text and
 * thrown getters become 500 internal_error without echoing raw text or PII.
 */
export function mapFollowupFailure(error: unknown): Response {
  let code = '';
  try {
    if (typeof error === 'string') {
      code = error.trim();
    } else if (error !== null && typeof error === 'object') {
      const message = (error as { message?: unknown }).message;
      if (typeof message === 'string') code = message.trim();
    }
  } catch {
    code = '';
  }

  if (code === 'forbidden_actor') {
    return jsonResponse(403, { ok: false, error: 'forbidden' });
  }
  if (hasOwn(FOLLOWUP_ERROR_STATUS as unknown as Record<string, unknown>, code)) {
    return jsonResponse(FOLLOWUP_ERROR_STATUS[code], { ok: false, error: code });
  }
  return jsonResponse(500, { ok: false, error: 'internal_error' });
}
