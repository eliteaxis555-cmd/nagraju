/**
 * Phase 8 report rules (UI-12, PIPE-15, OPS-03).
 *
 * Pure erasable TypeScript only: no Node/Deno imports, no environment reads,
 * no network calls, no logging and no table access. Used by the shared
 * report-handlers.ts module, the report store adapter and the six report Edge
 * entries so strict date-range validation, role access mapping, response
 * allowlisting and safe error mapping stay identical in tests and deployments.
 */

import type { DashboardRole } from './dashboard-auth.ts';
import { jsonResponse } from './dashboard-auth.ts';

export type ReportName =
  | 'report-volume'
  | 'report-intents'
  | 'report-products'
  | 'report-outcomes'
  | 'report-unanswered'
  | 'report-capacity';

export const REPORT_NAMES: ReportName[] = [
  'report-volume',
  'report-intents',
  'report-products',
  'report-outcomes',
  'report-unanswered',
  'report-capacity',
];

export const REPORT_RPC_NAMES: Record<ReportName, string> = {
  'report-volume': 'report_volume',
  'report-intents': 'report_intents',
  'report-products': 'report_products',
  'report-outcomes': 'report_outcomes',
  'report-unanswered': 'report_unanswered',
  'report-capacity': 'report_capacity',
};

export const REPORT_CAPACITY_THRESHOLD_PERCENT = 70;

export const REPORT_ALLOWED_ROLES: Record<ReportName, DashboardRole[]> = {
  'report-volume': ['admin', 'manager', 'agent', 'viewer'],
  'report-intents': ['admin', 'manager', 'agent', 'viewer'],
  'report-products': ['admin', 'manager', 'agent', 'viewer'],
  'report-outcomes': ['admin', 'manager', 'agent', 'viewer'],
  'report-unanswered': ['admin', 'manager', 'agent', 'viewer'],
  'report-capacity': ['admin', 'manager', 'viewer'],
};

export const REPORT_RESPONSE_KEYS: Record<ReportName, string[]> = {
  'report-volume': [
    'from',
    'to',
    'generated_at',
    'total_calls',
    'by_hour',
    'by_weekday',
    'busiest',
  ],
  'report-intents': ['from', 'to', 'generated_at', 'total_calls', 'intents'],
  'report-products': [
    'from',
    'to',
    'generated_at',
    'brands',
    'price',
    'mismatches',
    'estimates',
    'outside_estimates',
    'visits',
  ],
  'report-outcomes': [
    'from',
    'to',
    'generated_at',
    'outcomes',
    'outcome_groups_by_day',
    'aht',
    'sentiment',
    'repeat',
    'cost',
  ],
  'report-unanswered': ['from', 'to', 'generated_at', 'total', 'groups'],
  'report-capacity': [
    'from',
    'to',
    'generated_at',
    'peak',
    'limit',
    'threshold_percent',
    'threshold_value',
    'daily_peaks',
    'weeks',
  ],
};

export type ReportRangeResult =
  | { ok: true; value: { from: string; to: string } }
  | { ok: false; error: 'invalid_payload' | 'invalid_range' };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasOwn(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function daysInMonth(year: number, month: number): number {
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const lengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return lengths[month - 1] ?? 0;
}

function parseCalendarDate(value: unknown): { text: string; dayNumber: number } | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const match = DATE_RE.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;
  const dt = new Date(0);
  dt.setUTCHours(0, 0, 0, 0);
  dt.setUTCFullYear(year, month - 1, day);
  const ms = dt.getTime();
  if (!Number.isFinite(ms)) return null;
  return { text: trimmed, dayNumber: Math.floor(ms / 86400000) };
}

/**
 * Validate a strict report range body exactly `{ from, to }`:
 *   - other keys, missing keys, non-strings or impossible dates are
 *     invalid_payload;
 *   - `from` after `to` or a range covering more than 366 IST calendar days
 *     (including both endpoints) is invalid_range.
 */
export function validateReportRangeInput(input: unknown): ReportRangeResult {
  try {
    if (!isPlainObject(input)) return { ok: false, error: 'invalid_payload' };
    const keys = Object.keys(input);
    if (keys.length !== 2) return { ok: false, error: 'invalid_payload' };
    for (const key of keys) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        return { ok: false, error: 'invalid_payload' };
      }
      if (key !== 'from' && key !== 'to') return { ok: false, error: 'invalid_payload' };
    }
    if (!hasOwn(input, 'from') || !hasOwn(input, 'to')) {
      return { ok: false, error: 'invalid_payload' };
    }
    const from = parseCalendarDate(input.from);
    const to = parseCalendarDate(input.to);
    if (from === null || to === null) return { ok: false, error: 'invalid_payload' };
    const span = to.dayNumber - from.dayNumber;
    if (span < 0 || span > 365) return { ok: false, error: 'invalid_range' };
    return { ok: true, value: { from: from.text, to: to.text } };
  } catch {
    return { ok: false, error: 'invalid_payload' };
  }
}

/** Map an unknown SQL/store error to a safe code (never raw database text). */
export function normaliseReportErrorCode(error: unknown): string {
  let message = '';
  try {
    if (typeof error === 'string') {
      message = error;
    } else if (error !== null && typeof error === 'object') {
      const raw = (error as { message?: unknown }).message;
      if (typeof raw === 'string') message = raw;
    }
  } catch {
    message = '';
  }
  if (message.includes('forbidden_actor') || message.includes('forbidden')) return 'forbidden';
  if (message.includes('invalid_range')) return 'invalid_range';
  if (message.includes('invalid_payload')) return 'invalid_payload';
  return 'store_error';
}

/**
 * Map a store/provider error to a fixed safe JSON response. Known codes map to
 * fixed 400/403 responses; every unknown value, raw database text or thrown
 * getter becomes a 500 internal_error without echoing any raw text or PII.
 */
export function mapReportError(error: unknown): Response {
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

  if (code === 'forbidden' || code === 'forbidden_actor' || code.includes('forbidden_actor')) {
    return jsonResponse(403, { ok: false, error: 'forbidden' });
  }
  if (code === 'invalid_range' || code.includes('invalid_range')) {
    return jsonResponse(400, { ok: false, error: 'invalid_range' });
  }
  if (code === 'invalid_payload' || code.includes('invalid_payload')) {
    return jsonResponse(400, { ok: false, error: 'invalid_payload' });
  }
  return jsonResponse(500, { ok: false, error: 'internal_error' });
}

export function isReportAllowedRole(report: string, role: string): boolean {
  const roles = (REPORT_ALLOWED_ROLES as Record<string, DashboardRole[] | undefined>)[report];
  return Array.isArray(roles) && roles.includes(role as DashboardRole);
}

/**
 * Allowlist the response keys for a report and strip role-restricted fields:
 *   - report-outcomes omits `cost` entirely for agent (never null/zeroed);
 *   - report-products omits `outside_estimates` for viewer;
 *   - report-capacity is denied (returns null) for agent.
 */
export function stripReportForRole(
  report: string,
  role: string,
  data: unknown,
): Record<string, unknown> | null {
  const name = typeof report === 'string' ? report : '';
  const keys = (REPORT_RESPONSE_KEYS as Record<string, string[] | undefined>)[name];
  if (!Array.isArray(keys)) return null;
  if (name === 'report-capacity' && role === 'agent') return null;
  if (!isPlainObject(data)) return null;

  const out: Record<string, unknown> = {};
  for (const key of keys) {
    if (name === 'report-outcomes' && role === 'agent' && key === 'cost') continue;
    if (name === 'report-products' && role === 'viewer' && key === 'outside_estimates') continue;
    if (hasOwn(data, key)) out[key] = data[key];
  }
  return out;
}
