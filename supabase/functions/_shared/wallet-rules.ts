/**
 * Phase 8 wallet rules (WALLET-01, WALLET-03, WALLET-04, UI-11).
 *
 * Pure erasable TypeScript only: no Node/Deno imports, no environment reads,
 * no network calls, no logging and no table access. Used by the shared
 * wallet-handlers.ts module and the Supabase store adapter so browser-facing
 * validation, allowlisting and safe error mapping stay identical in tests
 * and Edge deployments.
 */

import type { DashboardRole } from './dashboard-auth.ts';

export const WALLET_SUMMARY_ROLES: DashboardRole[] = ['admin', 'manager', 'agent', 'viewer'];
export const WALLET_TOPUP_ROLES: DashboardRole[] = ['admin'];

export const WALLET_TOPUP_KEYS: string[] = [
  'amount',
  'gst_amount',
  'reference',
  'note',
  'idempotency_key',
];

export const WALLET_MAX_AMOUNT = 9999999;
export const WALLET_MAX_REFERENCE_CHARS = 120;
export const WALLET_MAX_NOTE_CHARS = 500;
export const WALLET_IDEMPOTENCY_MIN_CHARS = 8;
export const WALLET_IDEMPOTENCY_MAX_CHARS = 100;
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._:-]+$/;
const ALERT_LEVELS = ['ok', 'low', 'one_day', 'zero', 'grace', 'unset'];

export type WalletFailureCode = 'forbidden' | 'invalid_amount' | 'invalid_reference' | 'invalid_payload';

export interface WalletTopupPayload {
  amount: number;
  gst_amount: number;
  reference: string;
  note: string | null;
  idempotency_key: string;
}

export interface WalletRateInForce {
  client_rate_per_min: number;
  increment_sec: number;
  effective_from: string;
}

export interface WalletAverageUsage {
  amount: number;
  window_days: number;
}

export interface WalletAlertState {
  level: string;
  low_credit_level: number | null;
  negative_grace: number | null;
  reached_grace_limit: boolean;
}

export interface WalletSummary {
  ok: true;
  balance: number;
  currency: 'INR';
  rate_in_force: WalletRateInForce | null;
  days_of_credit_left: number | null;
  average_daily_usage: WalletAverageUsage | null;
  alert_state: WalletAlertState;
}

export interface WalletTopupResult {
  ok: true;
  entry_id: number | string;
  recorded_at: string;
  balance_after?: number;
}

export type WalletSummaryBodyResult =
  | { ok: true }
  | { ok: false; error: 'invalid_payload' };

export type WalletSummaryBody = Record<string, never>;

export type WalletTopupBodyResult =
  | { ok: true; payload: WalletTopupPayload }
  | { ok: false; error: WalletFailureCode };

export type WalletShapeResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: 'invalid_response' };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasOwn(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function hasAtMostTwoDecimals(value: number): boolean {
  if (!Number.isFinite(value)) return false;
  const scaled = value * 100;
  return Math.abs(scaled - Math.round(scaled)) < 1e-6;
}

function isNullableFiniteNumber(value: unknown): value is number | null {
  return value === null || isFiniteNumber(value);
}

export function validateWalletSummaryBody(body: unknown): WalletSummaryBodyResult {
  if (!isPlainObject(body)) return { ok: false, error: 'invalid_payload' };
  if (Object.keys(body).length !== 0) return { ok: false, error: 'invalid_payload' };
  return { ok: true };
}

export function validateWalletTopupBody(body: unknown): WalletTopupBodyResult {
  if (!isPlainObject(body)) return { ok: false, error: 'invalid_payload' };

  for (const key of Object.keys(body)) {
    if (!WALLET_TOPUP_KEYS.includes(key)) return { ok: false, error: 'invalid_payload' };
  }

  for (const required of ['amount', 'gst_amount', 'reference', 'idempotency_key']) {
    if (!hasOwn(body, required)) return { ok: false, error: 'invalid_payload' };
  }

  const amount = body.amount;
  const gst = body.gst_amount;
  if (!isFiniteNumber(amount) || !isFiniteNumber(gst)) {
    return { ok: false, error: 'invalid_amount' };
  }
  if (
    amount <= 0 ||
    amount > WALLET_MAX_AMOUNT ||
    !hasAtMostTwoDecimals(amount) ||
    gst < 0 ||
    gst > amount ||
    !hasAtMostTwoDecimals(gst)
  ) {
    return { ok: false, error: 'invalid_amount' };
  }

  if (typeof body.reference !== 'string') return { ok: false, error: 'invalid_reference' };
  const reference = body.reference.trim();
  if (reference.length < 1 || reference.length > WALLET_MAX_REFERENCE_CHARS) {
    return { ok: false, error: 'invalid_reference' };
  }

  let note: string | null = null;
  if (hasOwn(body, 'note') && body.note !== null) {
    if (typeof body.note !== 'string') return { ok: false, error: 'invalid_payload' };
    const trimmedNote = body.note.trim();
    if (trimmedNote.length > WALLET_MAX_NOTE_CHARS) {
      return { ok: false, error: 'invalid_payload' };
    }
    note = trimmedNote.length === 0 ? null : trimmedNote;
  }

  if (typeof body.idempotency_key !== 'string') {
    return { ok: false, error: 'invalid_payload' };
  }
  const idempotencyKey = body.idempotency_key.trim();
  if (
    idempotencyKey.length < WALLET_IDEMPOTENCY_MIN_CHARS ||
    idempotencyKey.length > WALLET_IDEMPOTENCY_MAX_CHARS ||
    !IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey)
  ) {
    return { ok: false, error: 'invalid_payload' };
  }

  return {
    ok: true,
    payload: {
      amount,
      gst_amount: gst,
      reference,
      note,
      idempotency_key: idempotencyKey,
    },
  };
}

export function normaliseWalletErrorCode(error: unknown): string {
  let message = '';
  if (typeof error === 'string') {
    message = error;
  } else if (error !== null && typeof error === 'object') {
    const raw = (error as { message?: unknown }).message;
    if (typeof raw === 'string') message = raw;
  }
  if (message.includes('forbidden_actor') || message.includes('forbidden')) return 'forbidden';
  if (message.includes('invalid_amount')) return 'invalid_amount';
  if (message.includes('invalid_reference')) return 'invalid_reference';
  if (message.includes('invalid_payload')) return 'invalid_payload';
  return 'store_error';
}

export function mapWalletFailure(error: unknown): { status: number; code: string } {
  const code = typeof error === 'string' ? error.trim() : '';
  if (code === 'forbidden' || code === 'forbidden_actor') {
    return { status: 403, code: 'forbidden' };
  }
  if (code === 'invalid_amount' || code === 'invalid_reference' || code === 'invalid_payload') {
    return { status: 400, code };
  }
  return { status: 500, code: 'internal_error' };
}

function shapeRate(value: unknown): WalletRateInForce | null | undefined {
  if (value === null) return null;
  if (!isPlainObject(value)) return undefined;
  if (
    !isFiniteNumber(value.client_rate_per_min) ||
    !isFiniteNumber(value.increment_sec) ||
    typeof value.effective_from !== 'string' ||
    value.effective_from.trim().length === 0
  ) {
    return undefined;
  }
  return {
    client_rate_per_min: value.client_rate_per_min,
    increment_sec: value.increment_sec,
    effective_from: value.effective_from,
  };
}

function shapeAverage(value: unknown): WalletAverageUsage | null | undefined {
  if (value === null) return null;
  if (!isPlainObject(value)) return undefined;
  if (!isFiniteNumber(value.amount) || !isFiniteNumber(value.window_days)) return undefined;
  return { amount: value.amount, window_days: value.window_days };
}

function shapeAlert(value: unknown): WalletAlertState | undefined {
  if (!isPlainObject(value)) return undefined;
  if (typeof value.level !== 'string' || !ALERT_LEVELS.includes(value.level)) return undefined;
  if (!isNullableFiniteNumber(value.low_credit_level)) return undefined;
  if (!isNullableFiniteNumber(value.negative_grace)) return undefined;
  if (typeof value.reached_grace_limit !== 'boolean') return undefined;
  return {
    level: value.level,
    low_credit_level: value.low_credit_level,
    negative_grace: value.negative_grace,
    reached_grace_limit: value.reached_grace_limit,
  };
}

/**
 * Allowlist exactly the UI-SPEC summary response fields. Any extra store
 * fields (provider data, PII, raw database text) are dropped.
 */
export function shapeWalletSummaryResult(data: unknown): WalletShapeResult<WalletSummary> {
  if (!isPlainObject(data) || data.ok !== true) {
    return { ok: false, error: 'invalid_response' };
  }
  if (!isFiniteNumber(data.balance)) return { ok: false, error: 'invalid_response' };
  if (data.currency !== 'INR') return { ok: false, error: 'invalid_response' };
  if (!isNullableFiniteNumber(data.days_of_credit_left)) {
    return { ok: false, error: 'invalid_response' };
  }
  const rate = shapeRate(data.rate_in_force);
  if (rate === undefined) return { ok: false, error: 'invalid_response' };
  const average = shapeAverage(data.average_daily_usage);
  if (average === undefined) return { ok: false, error: 'invalid_response' };
  const alert = shapeAlert(data.alert_state);
  if (alert === undefined) return { ok: false, error: 'invalid_response' };

  return {
    ok: true,
    data: {
      ok: true,
      balance: data.balance,
      currency: 'INR',
      rate_in_force: rate,
      days_of_credit_left: data.days_of_credit_left,
      average_daily_usage: average,
      alert_state: alert,
    },
  };
}

/**
 * Allowlist the top-up RPC response fields: entry_id (number or non-empty
 * string), recorded_at (non-empty string) and optional finite balance_after.
 */
export function shapeWalletTopupResult(data: unknown): WalletShapeResult<WalletTopupResult> {
  if (!isPlainObject(data) || data.ok !== true) {
    return { ok: false, error: 'invalid_response' };
  }
  const entryId = data.entry_id;
  const validEntryId =
    (typeof entryId === 'string' && entryId.trim().length > 0) ||
    (typeof entryId === 'number' && Number.isFinite(entryId));
  if (!validEntryId) return { ok: false, error: 'invalid_response' };
  if (typeof data.recorded_at !== 'string' || data.recorded_at.trim().length === 0) {
    return { ok: false, error: 'invalid_response' };
  }
  if (hasOwn(data, 'balance_after') && data.balance_after !== undefined && !isFiniteNumber(data.balance_after)) {
    return { ok: false, error: 'invalid_response' };
  }

  const result: WalletTopupResult = {
    ok: true,
    entry_id: entryId as number | string,
    recorded_at: data.recorded_at,
  };
  if (isFiniteNumber(data.balance_after)) {
    result.balance_after = data.balance_after;
  }
  return { ok: true, data: result };
}
