/**
 * Shared Phase 6 editor, settings, knowledge-publish, release and user-profile
 * validation rules plus safe store-error-to-HTTP mapping (KNOW-01, KNOW-03,
 * KNOW-04, OPS-01, OPS-02, T-6-06, T-6-08).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports, no
 * environment reads, no I/O, no logging and no table or RPC access. Only the
 * pure `jsonResponse` helper from `./dashboard-auth.ts` is imported so all
 * Phase 6 handlers share one fixed JSON response shape.
 *
 * Every validator rejects unknown keys (including `__proto__`/`constructor`),
 * enforces strict types and bounds, normalises strings/arrays without mutating
 * the input and returns either `{ ok: true, value }` or a fixed error object
 * that never echoes request content.
 */

import { jsonResponse } from './dashboard-auth.ts';

export const CATALOG_CATEGORIES: string[] = [
  'wires',
  'switches',
  'lighting',
  'sanitary_plumbing',
  'fans_appliances',
  'jaguar',
  'other',
];

export const SETTINGS_ALLOWED_KEYS: string[] = [
  'languages',
  'callback_auto_enabled',
  'callback_start',
  'callback_end',
  'callback_days',
  'callback_max_attempts',
  'callback_gap_minutes',
  'callback_max_days_ahead',
  'callback_default_time',
  'sla_hours',
  'merge_tickets_hours',
  'missed_call_task',
  'scoring',
  'audio_mode',
  'audio_archive_cap_mb',
  'digest_enabled',
  'digest_time',
  'alert_email',
  'alert_whatsapp',
  'low_balance_amount',
  'negative_grace',
  'mask_pii',
];

/** Mirrors DEFAULT_SCORING.weights in ./scoring.ts (kept as literals here). */
export const SCORING_WEIGHT_KEYS: string[] = [
  'house_construction',
  'purchase_visit',
  'price_or_product_with_series',
  'price_or_product_without_series',
  'branch_info',
  'estimate_required',
  'visit_time_given',
  'quantity_given',
  'talk_time_ge_60s',
  'repeat_caller_7d',
];

/** Mirrors DEFAULT_SCORING.bands in ./scoring.ts. */
export const SCORING_BAND_KEYS: string[] = ['hot_min', 'warm_min', 'cold_min', 'closed'];

export const SLA_PRIORITY_KEYS: string[] = ['urgent', 'high', 'normal', 'low'];

export const START_HOOK_MODES: string[] = ['off', 'lite', 'full'];
export const TICKET_TOOL_MODES: string[] = ['on', 'lite'];
export const APPLY_METHODS: string[] = ['paste', 'mcp'];
export const RELEASE_ACTIONS: string[] = ['release', 'rollback'];
export const RELEASE_STRATEGIES: string[] = ['pause_resume', 'active_patch'];
export const DEPLOYMENT_STEP_ACTIONS: string[] = [
  'sync',
  'pause',
  'resume',
  'update_version',
  'release',
  'rollback',
  'active_patch',
];
export const USER_ROLES: string[] = ['admin', 'manager', 'agent', 'viewer'];

const CATALOG_ITEM_KEYS: string[] = [
  'category',
  'brand',
  'series',
  'price',
  'price_unit',
  'price_approx',
  'pack_sizes',
  'recommended',
  'on_request',
  'notes',
  'needs_confirmation',
  'active',
];

const BRANCH_KEYS: string[] = [
  'code',
  'name',
  'sells',
  'phone_e164',
  'address',
  'landmark',
  'hours',
  'is_head_office',
  'needs_confirmation',
  'active',
  'sort',
];

const HOURS_ROW_KEYS: string[] = ['day_of_week', 'open_time', 'close_time', 'closed'];
const HOLIDAY_ROW_KEYS: string[] = ['day', 'name'];
const STAFF_KEYS: string[] = [
  'name',
  'department',
  'phone_e164',
  'days',
  'from_time',
  'to_time',
  'rank',
  'active',
];
const KNOWLEDGE_ACTIONS: string[] = [
  'preview',
  'publish',
  'record_applied',
  'mark_staging_tested',
];
const AUDIO_MODES: string[] = ['on_demand', 'flagged_only', 'all'];
const RELEASE_KEYS: string[] = ['action', 'target_app_version', 'strategy', 'confirm'];
const USER_PROFILE_KEYS: string[] = ['full_name', 'role', 'active'];

const DEFAULT_BAND_VALUES: Record<string, number> = {
  hot_min: 70,
  warm_min: 40,
  cold_min: 1,
  closed: 0,
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIME_PATTERN = /^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const E164_PATTERN = /^\+[1-9][0-9]{7,14}$/;
const BRANCH_CODE_PATTERN = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const NUMERIC_STRING_PATTERN = /^[+-]?\d+(?:\.\d+)?$/;

function fail(): { ok: false; error: string } {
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

export function isUuid(value: unknown): boolean {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

export function isValidEmail(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 320) return false;
  if (/\s/.test(trimmed)) return false;
  return EMAIL_PATTERN.test(trimmed);
}

export function isValidTime(value: unknown): boolean {
  return typeof value === 'string' && TIME_PATTERN.test(value);
}

/**
 * Normalise a string array: trims each entry, drops empty strings and removes
 * duplicates preserving first-seen order. Returns null for non-arrays or arrays
 * containing a non-string entry so callers can reject unsafe input.
 */
export function normaliseStringArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') return null;
    const trimmed = item.trim();
    if (trimmed.length === 0) continue;
    if (!out.includes(trimmed)) out.push(trimmed);
  }
  return out;
}

function hasUnknownKeys(obj: Record<string, unknown>, allowed: string[]): boolean {
  for (const key of Object.keys(obj)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') return true;
    if (!allowed.includes(key)) return true;
  }
  return false;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isIntInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

function isPositiveInt(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value > 0 &&
    value <= Number.MAX_SAFE_INTEGER
  );
}

function optionalText(
  value: unknown,
  maxLength: number,
): { ok: true; value: string | null } | { ok: false } {
  if (value === null || value === undefined) return { ok: true, value: null };
  if (typeof value !== 'string') return { ok: false };
  const trimmed = value.trim();
  if (trimmed.length > maxLength) return { ok: false };
  return { ok: true, value: trimmed.length === 0 ? null : trimmed };
}

function requiredText(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxLength) return null;
  return trimmed;
}

function optionalTime(
  value: unknown,
): { ok: true; value: string | null } | { ok: false } {
  if (value === null || value === undefined) return { ok: true, value: null };
  if (typeof value !== 'string' || !isValidTime(value)) return { ok: false };
  return { ok: true, value };
}

function optionalNote(
  value: unknown,
): { ok: true; value: string | null } | { ok: false } {
  if (value === null || value === undefined) return { ok: true, value: null };
  if (typeof value !== 'string') return { ok: false };
  const trimmed = value.trim();
  if (trimmed.length > 500) return { ok: false };
  return { ok: true, value: trimmed.length === 0 ? null : trimmed };
}

function isRealDateString(value: unknown): boolean {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= daysInMonth[month - 1];
}

function normalisePackSizes(value: unknown): { ok: true; value: string[] | null } | { ok: false } {
  if (value === null || value === undefined) return { ok: true, value: null };
  if (!Array.isArray(value)) return { ok: false };
  const normalised = normaliseStringArray(value);
  if (normalised === null) return { ok: false };
  if (normalised.length > 20) return { ok: false };
  for (const item of normalised) {
    if (item.length > 20) return { ok: false };
  }
  return { ok: true, value: normalised.length === 0 ? null : normalised };
}

function normaliseSells(value: unknown): { ok: true; value: string[] | null } | { ok: false } {
  if (value === null || value === undefined) return { ok: true, value: null };
  if (!Array.isArray(value)) return { ok: false };
  const normalised = normaliseStringArray(value);
  if (normalised === null) return { ok: false };
  if (normalised.length > 20) return { ok: false };
  for (const item of normalised) {
    if (item.length > 80) return { ok: false };
  }
  return { ok: true, value: normalised.length === 0 ? null : normalised };
}

function normaliseE164(value: unknown): { ok: true; value: string | null } | { ok: false } {
  if (value === null || value === undefined) return { ok: true, value: null };
  if (typeof value !== 'string') return { ok: false };
  const trimmed = value.trim();
  if (trimmed.length === 0) return { ok: true, value: null };
  if (!E164_PATTERN.test(trimmed)) return { ok: false };
  return { ok: true, value: trimmed };
}

export type EditorValidatorResult =
  | { ok: true; value: unknown }
  | { ok: false; error: string };

/** Validate one catalog item payload (save create/update, stricter on create). */
export function validateCatalogItemInput(
  item: unknown,
  opts?: unknown,
): EditorValidatorResult {
  try {
    if (!isPlainObject(item)) return fail();
    const isCreate = isPlainObject(opts) && opts.isCreate === true;
    if (hasUnknownKeys(item, CATALOG_ITEM_KEYS)) return fail();
    const keys = Object.keys(item);
    if (keys.length === 0) return fail();

    const value: Record<string, unknown> = {};
    for (const key of keys) {
      const raw = item[key];
      if (key === 'category') {
        if (typeof raw !== 'string' || !CATALOG_CATEGORIES.includes(raw)) return fail();
        value.category = raw;
      } else if (key === 'brand') {
        const brand = requiredText(raw, 200);
        if (brand === null) return fail();
        value.brand = brand;
      } else if (key === 'series') {
        const text = optionalText(raw, 200);
        if (!text.ok) return fail();
        value.series = text.value;
      } else if (key === 'price') {
        if (raw === null || raw === undefined) {
          value.price = null;
        } else if (isFiniteNumber(raw) && raw >= 0 && raw <= 9999999) {
          value.price = raw;
        } else {
          return fail();
        }
      } else if (key === 'price_unit') {
        const text = optionalText(raw, 40);
        if (!text.ok) return fail();
        value.price_unit = text.value;
      } else if (
        key === 'price_approx' ||
        key === 'recommended' ||
        key === 'on_request' ||
        key === 'needs_confirmation' ||
        key === 'active'
      ) {
        if (typeof raw !== 'boolean') return fail();
        value[key] = raw;
      } else if (key === 'pack_sizes') {
        const pack = normalisePackSizes(raw);
        if (!pack.ok) return fail();
        value.pack_sizes = pack.value;
      } else if (key === 'notes') {
        const text = optionalText(raw, 1000);
        if (!text.ok) return fail();
        value.notes = text.value;
      } else {
        return fail();
      }
    }

    if (isCreate) {
      if (typeof value.category !== 'string' || typeof value.brand !== 'string') return fail();
    }
    return { ok: true, value };
  } catch {
    return fail();
  }
}

/** Validate and normalise catalog bulk-import rows (1..500 rows). */
export function validateCatalogImportRows(
  rows: unknown,
):
  | { ok: true; value: Record<string, unknown>[]; rows: Record<string, unknown>[] }
  | { ok: false; error: string; errors: { row: number; error: string }[] } {
  try {
    if (!Array.isArray(rows)) {
      return {
        ok: false,
        error: 'invalid_import',
        errors: [{ row: 0, error: 'rows_required' }],
      };
    }
    if (rows.length === 0) {
      return {
        ok: false,
        error: 'invalid_import',
        errors: [{ row: 0, error: 'rows_required' }],
      };
    }
    if (rows.length > 500) {
      return {
        ok: false,
        error: 'invalid_import',
        errors: [{ row: 0, error: 'too_many_rows' }],
      };
    }

    const errors: { row: number; error: string }[] = [];
    const normalised: Record<string, unknown>[] = [];
    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index];
      if (!isPlainObject(row)) {
        errors.push({ row: index + 1, error: 'invalid_payload' });
        continue;
      }
      const result = validateCatalogItemInput(row, { isCreate: true });
      if (!result.ok) {
        errors.push({ row: index + 1, error: 'invalid_payload' });
        continue;
      }
      const clean = result.value as Record<string, unknown>;
      const item: Record<string, unknown> = { ...clean };
      if (!hasOwn(clean, 'needs_confirmation')) item.needs_confirmation = true;
      if (!hasOwn(clean, 'active')) item.active = true;
      if (!hasOwn(clean, 'price_approx')) item.price_approx = false;
      if (!hasOwn(clean, 'recommended')) item.recommended = false;
      if (!hasOwn(clean, 'on_request')) item.on_request = false;
      normalised.push(item);
    }

    if (errors.length > 0) {
      return { ok: false, error: 'invalid_import', errors };
    }
    return { ok: true, value: normalised, rows: normalised };
  } catch {
    return {
      ok: false,
      error: 'invalid_import',
      errors: [{ row: 0, error: 'invalid_payload' }],
    };
  }
}

/** Validate a branch payload (create requires code/name; code immutable on update). */
export function validateBranchInput(
  branch: unknown,
  opts?: unknown,
): EditorValidatorResult {
  try {
    if (!isPlainObject(branch)) return fail();
    const isCreate = isPlainObject(opts) && opts.isCreate === true;
    if (hasUnknownKeys(branch, BRANCH_KEYS)) return fail();
    if (!isCreate && hasOwn(branch, 'code')) return fail();
    const keys = Object.keys(branch);
    if (keys.length === 0) return fail();

    const value: Record<string, unknown> = {};
    for (const key of keys) {
      const raw = branch[key];
      if (key === 'code') {
        if (typeof raw !== 'string' || !BRANCH_CODE_PATTERN.test(raw)) return fail();
        value.code = raw;
      } else if (key === 'name') {
        const name = requiredText(raw, 120);
        if (name === null) return fail();
        value.name = name;
      } else if (key === 'sells') {
        const sells = normaliseSells(raw);
        if (!sells.ok) return fail();
        value.sells = sells.value;
      } else if (key === 'phone_e164') {
        const phone = normaliseE164(raw);
        if (!phone.ok) return fail();
        value.phone_e164 = phone.value;
      } else if (key === 'address' || key === 'landmark') {
        const text = optionalText(raw, 300);
        if (!text.ok) return fail();
        value[key] = text.value;
      } else if (key === 'hours') {
        if (raw === null || raw === undefined) {
          value.hours = null;
        } else if (typeof raw !== 'string') {
          return fail();
        } else {
          const trimmed = raw.trim();
          if (trimmed.length > 500) return fail();
          value.hours = trimmed.length === 0 ? null : trimmed;
        }
      } else if (
        key === 'is_head_office' ||
        key === 'needs_confirmation' ||
        key === 'active'
      ) {
        if (typeof raw !== 'boolean') return fail();
        value[key] = raw;
      } else if (key === 'sort') {
        if (!isIntInRange(raw, -1000, 1000)) return fail();
        value.sort = raw;
      } else {
        return fail();
      }
    }

    if (isCreate) {
      if (typeof value.code !== 'string' || typeof value.name !== 'string') return fail();
    }
    return { ok: true, value };
  } catch {
    return fail();
  }
}

/** Validate business-hours rows (0..7 unique day rows; open hours need both times). */
export function validateBusinessHoursInput(rows: unknown): EditorValidatorResult {
  try {
    if (!Array.isArray(rows)) return fail();
    if (rows.length > 7) return fail();
    const seen = new Set<number>();
    const value: Record<string, unknown>[] = [];
    for (const row of rows) {
      if (!isPlainObject(row)) return fail();
      if (hasUnknownKeys(row, HOURS_ROW_KEYS)) return fail();
      if (!hasOwn(row, 'day_of_week')) return fail();
      const day = row.day_of_week;
      if (!isIntInRange(day, 0, 6)) return fail();
      if (seen.has(day)) return fail();
      seen.add(day);
      let closed = false;
      if (hasOwn(row, 'closed')) {
        if (typeof row.closed !== 'boolean') return fail();
        closed = row.closed;
      }
      const openTime = optionalTime(row.open_time);
      if (!openTime.ok) return fail();
      const closeTime = optionalTime(row.close_time);
      if (!closeTime.ok) return fail();
      if (!closed && (openTime.value === null || closeTime.value === null)) return fail();
      value.push({
        day_of_week: day,
        closed,
        open_time: openTime.value,
        close_time: closeTime.value,
      });
    }
    return { ok: true, value };
  } catch {
    return fail();
  }
}

/** Validate holiday rows (0..200 unique real calendar dates). */
export function validateHolidaysInput(rows: unknown): EditorValidatorResult {
  try {
    if (!Array.isArray(rows)) return fail();
    if (rows.length > 200) return fail();
    const seen = new Set<string>();
    const value: Record<string, unknown>[] = [];
    for (const row of rows) {
      if (!isPlainObject(row)) return fail();
      if (hasUnknownKeys(row, HOLIDAY_ROW_KEYS)) return fail();
      if (!hasOwn(row, 'day')) return fail();
      const day = row.day;
      if (!isRealDateString(day)) return fail();
      if (seen.has(day as string)) return fail();
      seen.add(day as string);
      let name: string | null = null;
      if (hasOwn(row, 'name')) {
        const parsed = optionalText(row.name, 120);
        if (!parsed.ok) return fail();
        name = parsed.value;
      }
      value.push({ day, name });
    }
    return { ok: true, value };
  } catch {
    return fail();
  }
}

/** Validate a staff rota member (create requires core fields; update is partial). */
export function validateStaffInput(member: unknown, opts?: unknown): EditorValidatorResult {
  try {
    if (!isPlainObject(member)) return fail();
    const isCreate = isPlainObject(opts) && opts.isCreate === true;
    if (hasUnknownKeys(member, STAFF_KEYS)) return fail();
    const keys = Object.keys(member);
    if (keys.length === 0) return fail();

    const value: Record<string, unknown> = {};
    for (const key of keys) {
      const raw = member[key];
      if (key === 'name') {
        const name = requiredText(raw, 120);
        if (name === null) return fail();
        value.name = name;
      } else if (key === 'department') {
        const text = optionalText(raw, 80);
        if (!text.ok) return fail();
        value.department = text.value;
      } else if (key === 'phone_e164') {
        if (typeof raw !== 'string') return fail();
        const trimmed = raw.trim();
        if (!E164_PATTERN.test(trimmed)) return fail();
        value.phone_e164 = trimmed;
      } else if (key === 'days') {
        if (!Array.isArray(raw) || raw.length === 0) return fail();
        const seen = new Set<number>();
        const days: number[] = [];
        for (const item of raw) {
          if (!isIntInRange(item, 0, 6) || seen.has(item)) return fail();
          seen.add(item);
          days.push(item);
        }
        value.days = days;
      } else if (key === 'from_time' || key === 'to_time') {
        if (!isValidTime(raw)) return fail();
        value[key] = raw;
      } else if (key === 'rank') {
        if (!isIntInRange(raw, 1, 99)) return fail();
        value.rank = raw;
      } else if (key === 'active') {
        if (typeof raw !== 'boolean') return fail();
        value.active = raw;
      } else {
        return fail();
      }
    }

    if (isCreate) {
      for (const required of ['name', 'phone_e164', 'days', 'from_time', 'to_time']) {
        if (!hasOwn(value, required)) return fail();
      }
    }
    if (hasOwn(value, 'from_time') && hasOwn(value, 'to_time')) {
      if (value.from_time === value.to_time) return fail();
    }
    return { ok: true, value };
  } catch {
    return fail();
  }
}

/** Validate a settings patch with strict allowlist and safe bounds. */
export function validateSettingsPatch(patch: unknown): EditorValidatorResult {
  try {
    if (!isPlainObject(patch)) return fail();
    if (hasUnknownKeys(patch, SETTINGS_ALLOWED_KEYS)) return fail();
    const keys = Object.keys(patch);
    if (keys.length === 0) return fail();

    const value: Record<string, unknown> = {};
    for (const key of keys) {
      const raw = patch[key];
      if (key === 'languages') {
        if (raw === null || raw === undefined) {
          value.languages = null;
        } else {
          const normalised = normaliseStringArray(raw);
          if (normalised === null || normalised.length > 20) return fail();
          for (const item of normalised) {
            if (item.length > 40) return fail();
          }
          value.languages = normalised.length === 0 ? null : normalised;
        }
      } else if (
        key === 'callback_auto_enabled' ||
        key === 'digest_enabled' ||
        key === 'missed_call_task' ||
        key === 'mask_pii'
      ) {
        if (typeof raw !== 'boolean') return fail();
        value[key] = raw;
      } else if (
        key === 'callback_start' ||
        key === 'callback_end' ||
        key === 'callback_default_time' ||
        key === 'digest_time'
      ) {
        const time = optionalTime(raw);
        if (!time.ok) return fail();
        value[key] = time.value;
      } else if (key === 'callback_days') {
        if (raw === null || raw === undefined) {
          value.callback_days = null;
        } else {
          if (!Array.isArray(raw) || raw.length > 7) return fail();
          const seen = new Set<number>();
          const days: number[] = [];
          for (const item of raw) {
            if (!isIntInRange(item, 0, 6) || seen.has(item)) return fail();
            seen.add(item);
            days.push(item);
          }
          value.callback_days = days.length === 0 ? null : days;
        }
      } else if (key === 'callback_max_attempts') {
        if (!isIntInRange(raw, 1, 10)) return fail();
        value.callback_max_attempts = raw;
      } else if (key === 'callback_gap_minutes') {
        if (!isIntInRange(raw, 1, 1440)) return fail();
        value.callback_gap_minutes = raw;
      } else if (key === 'callback_max_days_ahead') {
        if (!isIntInRange(raw, 1, 60)) return fail();
        value.callback_max_days_ahead = raw;
      } else if (key === 'sla_hours') {
        if (raw === null || raw === undefined) {
          value.sla_hours = null;
        } else {
          if (!isPlainObject(raw)) return fail();
          const sla: Record<string, number | null> = {};
          for (const priority of Object.keys(raw)) {
            if (!SLA_PRIORITY_KEYS.includes(priority)) return fail();
            const hours = raw[priority];
            if (hours === null || hours === undefined) {
              sla[priority] = null;
              continue;
            }
            if (!isFiniteNumber(hours) || hours <= 0 || hours > 720) return fail();
            sla[priority] = hours;
          }
          value.sla_hours = Object.keys(sla).length === 0 ? null : sla;
        }
      } else if (key === 'merge_tickets_hours') {
        if (raw === null || raw === undefined) {
          value.merge_tickets_hours = null;
        } else {
          if (!isIntInRange(raw, 1, 720)) return fail();
          value.merge_tickets_hours = raw;
        }
      } else if (key === 'scoring') {
        if (!isPlainObject(raw)) return fail();
        if (hasUnknownKeys(raw, ['weights', 'bands'])) return fail();
        const scoringKeys = Object.keys(raw);
        if (scoringKeys.length === 0) return fail();
        const scoring: Record<string, unknown> = {};
        if (hasOwn(raw, 'weights')) {
          const weights = raw.weights;
          if (!isPlainObject(weights)) return fail();
          const weightKeys = Object.keys(weights);
          if (weightKeys.length === 0) return fail();
          const cleanWeights: Record<string, number> = {};
          for (const weightKey of weightKeys) {
            if (!SCORING_WEIGHT_KEYS.includes(weightKey)) return fail();
            const weight = weights[weightKey];
            if (!isFiniteNumber(weight) || weight < 0 || weight > 100) return fail();
            cleanWeights[weightKey] = weight;
          }
          scoring.weights = cleanWeights;
        }
        if (hasOwn(raw, 'bands')) {
          const bands = raw.bands;
          if (!isPlainObject(bands)) return fail();
          const bandKeys = Object.keys(bands);
          if (bandKeys.length === 0) return fail();
          const cleanBands: Record<string, number> = {};
          for (const bandKey of bandKeys) {
            if (!SCORING_BAND_KEYS.includes(bandKey)) return fail();
            const band = bands[bandKey];
            if (!isFiniteNumber(band) || band < 0 || band > 100) return fail();
            cleanBands[bandKey] = band;
          }
          const merged: Record<string, number> = {
            hot_min: DEFAULT_BAND_VALUES.hot_min,
            warm_min: DEFAULT_BAND_VALUES.warm_min,
            cold_min: DEFAULT_BAND_VALUES.cold_min,
            closed: DEFAULT_BAND_VALUES.closed,
          };
          for (const bandKey of Object.keys(cleanBands)) {
            merged[bandKey] = cleanBands[bandKey];
          }
          if (
            !(
              merged.closed <= merged.cold_min &&
              merged.cold_min <= merged.warm_min &&
              merged.warm_min <= merged.hot_min &&
              merged.hot_min <= 100
            )
          ) {
            return fail();
          }
          scoring.bands = cleanBands;
        }
        if (Object.keys(scoring).length === 0) return fail();
        value.scoring = scoring;
      } else if (key === 'audio_mode') {
        if (typeof raw !== 'string' || !AUDIO_MODES.includes(raw)) return fail();
        value.audio_mode = raw;
      } else if (key === 'audio_archive_cap_mb') {
        if (!isIntInRange(raw, 50, 1024)) return fail();
        value.audio_archive_cap_mb = raw;
      } else if (key === 'alert_email') {
        if (raw === null || raw === undefined) {
          value.alert_email = null;
        } else {
          if (typeof raw !== 'string') return fail();
          const trimmed = raw.trim();
          if (trimmed.length === 0) {
            value.alert_email = null;
          } else {
            if (trimmed.length > 320 || !isValidEmail(trimmed)) return fail();
            value.alert_email = trimmed;
          }
        }
      } else if (key === 'alert_whatsapp') {
        if (raw === null || raw === undefined) {
          value.alert_whatsapp = null;
        } else {
          if (typeof raw !== 'string') return fail();
          const trimmed = raw.trim();
          if (trimmed.length > 40) return fail();
          value.alert_whatsapp = trimmed.length === 0 ? null : trimmed;
        }
      } else if (key === 'low_balance_amount' || key === 'negative_grace') {
        if (raw === null || raw === undefined) {
          value[key] = null;
        } else {
          if (!isFiniteNumber(raw) || raw < 0 || raw > 9999999) return fail();
          value[key] = raw;
        }
      } else {
        return fail();
      }
    }

    if (value.callback_auto_enabled === true) {
      if (!hasOwn(patch, 'callback_start') || value.callback_start === null) return fail();
      if (!hasOwn(patch, 'callback_end') || value.callback_end === null) return fail();
      if (
        !hasOwn(patch, 'callback_days') ||
        !Array.isArray(value.callback_days) ||
        value.callback_days.length === 0
      ) {
        return fail();
      }
      if (!hasOwn(patch, 'callback_max_attempts')) return fail();
      if (!hasOwn(patch, 'callback_gap_minutes')) return fail();
      if (!hasOwn(patch, 'callback_max_days_ahead')) return fail();
    }

    return { ok: true, value };
  } catch {
    return fail();
  }
}

/** Validate both agent mode enums (start hook + ticket tool). */
export function validateAgentModesInput(input: unknown): EditorValidatorResult {
  try {
    if (!isPlainObject(input)) return fail();
    if (hasUnknownKeys(input, ['start_hook_mode', 'ticket_tool_mode'])) return fail();
    if (
      typeof input.start_hook_mode !== 'string' ||
      !START_HOOK_MODES.includes(input.start_hook_mode)
    ) {
      return fail();
    }
    if (
      typeof input.ticket_tool_mode !== 'string' ||
      !TICKET_TOOL_MODES.includes(input.ticket_tool_mode)
    ) {
      return fail();
    }
    return {
      ok: true,
      value: {
        start_hook_mode: input.start_hook_mode,
        ticket_tool_mode: input.ticket_tool_mode,
      },
    };
  } catch {
    return fail();
  }
}

/** Validate a knowledge-publish request body by action with exact allowed keys. */
export function validateKnowledgePublishRequest(body: unknown): EditorValidatorResult {
  try {
    if (!isPlainObject(body)) return fail();
    if (
      !hasOwn(body, 'action') ||
      typeof body.action !== 'string' ||
      !KNOWLEDGE_ACTIONS.includes(body.action)
    ) {
      return fail();
    }
    const action = body.action;

    if (action === 'preview') {
      if (hasUnknownKeys(body, ['action'])) return fail();
      return { ok: true, value: { action: 'preview' } };
    }

    if (action === 'publish') {
      if (hasUnknownKeys(body, ['action', 'catalog_version', 'note'])) return fail();
      if (!isPositiveInt(body.catalog_version)) return fail();
      const note = optionalNote(body.note);
      if (!note.ok) return fail();
      return {
        ok: true,
        value: {
          action: 'publish',
          catalog_version: body.catalog_version,
          note: note.value,
        },
      };
    }

    if (action === 'record_applied') {
      if (
        hasUnknownKeys(body, [
          'action',
          'publication_id',
          'app_id',
          'agent_version',
          'apply_method',
          'note',
        ])
      ) {
        return fail();
      }
      if (!isPositiveInt(body.publication_id)) return fail();
      if (!isPositiveInt(body.agent_version)) return fail();
      if (
        typeof body.apply_method !== 'string' ||
        !APPLY_METHODS.includes(body.apply_method)
      ) {
        return fail();
      }
      let appId: string | null = null;
      if (hasOwn(body, 'app_id') && body.app_id !== null && body.app_id !== undefined) {
        if (typeof body.app_id !== 'string') return fail();
        const trimmed = body.app_id.trim();
        if (trimmed.length > 200) return fail();
        appId = trimmed.length === 0 ? null : trimmed;
      }
      const note = optionalNote(body.note);
      if (!note.ok) return fail();
      return {
        ok: true,
        value: {
          action: 'record_applied',
          publication_id: body.publication_id,
          app_id: appId,
          agent_version: body.agent_version,
          apply_method: body.apply_method,
          note: note.value,
        },
      };
    }

    if (hasUnknownKeys(body, ['action', 'publication_id', 'note'])) return fail();
    if (!isPositiveInt(body.publication_id)) return fail();
    const note = optionalNote(body.note);
    if (!note.ok) return fail();
    return {
      ok: true,
      value: {
        action: 'mark_staging_tested',
        publication_id: body.publication_id,
        note: note.value,
      },
    };
  } catch {
    return fail();
  }
}

/** Validate guarded release / rollback input with exact keys and safe defaults. */
export function validateReleaseInput(body: unknown): EditorValidatorResult {
  try {
    if (!isPlainObject(body)) return fail();
    if (hasUnknownKeys(body, RELEASE_KEYS)) return fail();
    if (typeof body.action !== 'string' || !RELEASE_ACTIONS.includes(body.action)) {
      return fail();
    }
    if (!isPositiveInt(body.target_app_version)) return fail();
    let strategy = 'pause_resume';
    if (hasOwn(body, 'strategy')) {
      if (typeof body.strategy !== 'string' || !RELEASE_STRATEGIES.includes(body.strategy)) {
        return fail();
      }
      strategy = body.strategy;
    }
    if (typeof body.confirm !== 'boolean') return fail();
    return {
      ok: true,
      value: {
        action: body.action,
        target_app_version: body.target_app_version,
        strategy,
        confirm: body.confirm,
      },
    };
  } catch {
    return fail();
  }
}

/** Validate an admin user-profile patch (full_name/role/active, at least one key). */
export function validateUserProfilePatch(patch: unknown): EditorValidatorResult {
  try {
    if (!isPlainObject(patch)) return fail();
    if (hasUnknownKeys(patch, USER_PROFILE_KEYS)) return fail();
    const keys = Object.keys(patch);
    if (keys.length === 0) return fail();

    const value: Record<string, unknown> = {};
    for (const key of keys) {
      const raw = patch[key];
      if (key === 'full_name') {
        if (raw === null) {
          value.full_name = null;
        } else if (typeof raw !== 'string') {
          return fail();
        } else {
          const trimmed = raw.trim();
          if (trimmed.length > 200) return fail();
          value.full_name = trimmed.length === 0 ? null : trimmed;
        }
      } else if (key === 'role') {
        if (typeof raw !== 'string' || !USER_ROLES.includes(raw)) return fail();
        value.role = raw;
      } else if (key === 'active') {
        if (typeof raw !== 'boolean') return fail();
        value.active = raw;
      } else {
        return fail();
      }
    }
    return { ok: true, value };
  } catch {
    return fail();
  }
}

const STORE_ERROR_STATUS: Record<string, number> = {
  'forbidden_actor': 403,
  'item_not_found': 404,
  'branch_not_found': 404,
  'staff_not_found': 404,
  'publication_not_found': 404,
  'user_not_found': 404,
  'invalid_payload': 400,
  'invalid_action': 400,
  'invalid_reason': 400,
  'invalid_import': 400,
  'confirmation_required': 400,
  'stale_catalog_version': 409,
  'last_admin_required': 409,
  'self_change_forbidden': 409,
  'target_version_not_recorded': 409,
  'staging_test_required': 409,
  'deployment_not_configured': 409,
  'active_patch_not_verified': 409,
  'already_on_version': 409,
  'provider_error': 502,
};

/**
 * Map a store/SQL error code to a fixed safe JSON response. Only exact
 * allowlisted code strings are recognised; unknown values and error objects
 * with unrecognised messages become 500 internal_error without echoing text.
 */
export function mapAdminStoreFailure(error: unknown): Response {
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
  if (hasOwn(STORE_ERROR_STATUS as Record<string, unknown>, code)) {
    return jsonResponse(STORE_ERROR_STATUS[code], { ok: false, error: code });
  }
  return jsonResponse(500, { ok: false, error: 'internal_error' });
}

function parseVersionNumber(value: unknown): number | null {
  try {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed.length === 0) return null;
      if (!NUMERIC_STRING_PATTERN.test(trimmed)) return null;
      const parsed = Number(trimmed);
      return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Fail-safe out-of-date check matching the client banner: true when published
 * or catalog cannot be parsed (null/undefined/blank/non-numeric/non-finite),
 * or when catalog > published; false when equal or catalog < published.
 * Never throws.
 */
export function isOutOfDate(catalogVersion: unknown, publishedCatalogVersion: unknown): boolean {
  try {
    const catalog = parseVersionNumber(catalogVersion);
    const published = parseVersionNumber(publishedCatalogVersion);
    if (published === null) return true;
    if (catalog === null) return true;
    return catalog > published;
  } catch {
    return true;
  }
}
