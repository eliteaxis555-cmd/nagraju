/**
 * Injected-client automatic-callback dispatch store adapter (FOLLOW-04,
 * FOLLOW-06, FOLLOW-07, FOLLOW-08, T-7-17..T-7-21).
 *
 * Pure injected-client wrapper: the caller supplies a supabase-js client
 * (service-role in the Edge entry, a fake client in local tests). No
 * environment reads, no direct network calls, no logging, no Node imports and
 * no direct table writes live here. Reads select only the allowlisted callback
 * policy settings columns; all state changes go through the migration 016
 * service-role RPCs exactly once. Unknown or raw RPC error text never leaks:
 * failures map to fixed allowlisted codes.
 */

import { createSupabaseOutboundConfigStore } from './outbound-store-supabase.ts';

interface SupabaseErrorLike {
  code?: string;
  message?: string;
}

interface SupabaseRpcResponseLike {
  data?: unknown;
  error?: SupabaseErrorLike | null;
}

interface SupabaseQueryResult {
  data?: unknown;
  error?: unknown;
}

interface SupabaseQuery extends PromiseLike<SupabaseQueryResult> {
  select(columns: string, options?: Record<string, unknown>): SupabaseQuery;
  eq(column: string, value: unknown): SupabaseQuery;
  order(column: string, options?: Record<string, unknown>): SupabaseQuery;
  limit(count: number): SupabaseQuery;
  maybeSingle(): Promise<SupabaseQueryResult>;
}

interface SupabaseDispatchClientLike {
  rpc(
    name: string,
    params?: Record<string, unknown>,
  ): Promise<SupabaseRpcResponseLike> | SupabaseRpcResponseLike;
  from(table: string): SupabaseQuery;
}

const SETTINGS_COLUMNS =
  'callback_auto_enabled,callback_start,callback_end,callback_days,callback_max_attempts,callback_gap_minutes,callback_max_days_ahead,max_parallel_instant';

const KNOWN_ERROR_CODES: string[] = [
  'forbidden_actor',
  'followup_not_found',
  'call_not_found',
  'invalid_payload',
  'invalid_followup_state',
  'store_error',
];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isReadError(res: unknown): boolean {
  if (res === null || typeof res !== 'object') return true;
  const error = (res as { error?: unknown }).error;
  return error !== null && error !== undefined && error !== false;
}

function readData(res: SupabaseQueryResult): unknown {
  if (res === null || typeof res !== 'object') return undefined;
  return res.data;
}

function mapErrorCode(error: unknown): string {
  let message = '';
  if (typeof error === 'string') {
    message = error;
  } else if (error !== null && typeof error === 'object') {
    const raw = (error as { message?: unknown }).message;
    if (typeof raw === 'string') message = raw;
  }
  for (const code of KNOWN_ERROR_CODES) {
    if (message === code || message.startsWith(code) || message.includes(code)) {
      return code;
    }
  }
  return 'rpc_error';
}

function toCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : 0;
}

async function callRpc(
  client: SupabaseDispatchClientLike,
  name: string,
  params: Record<string, unknown>,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }> {
  try {
    const res = await client.rpc(name, params);
    if (res === null || typeof res !== 'object') {
      return { ok: false, error: 'invalid_rpc_response' };
    }
    const err = (res as SupabaseRpcResponseLike).error;
    if (err !== null && err !== undefined && err !== false) {
      return { ok: false, error: mapErrorCode(err) };
    }
    const data = (res as SupabaseRpcResponseLike).data;
    if (!isPlainObject(data)) {
      return { ok: false, error: 'invalid_rpc_response' };
    }
    if (data.ok !== true) {
      if (data.error !== undefined && data.error !== null) {
        return { ok: false, error: mapErrorCode(data.error) };
      }
      return { ok: false, error: 'invalid_rpc_response' };
    }
    return { ok: true, data };
  } catch {
    return { ok: false, error: 'store_error' };
  }
}

export function createSupabaseCallbackDispatchStore(client: SupabaseDispatchClientLike) {
  const outboundConfigStore = createSupabaseOutboundConfigStore(client);

  return {
    async getDispatchSettings(): Promise<
      | { ok: true; settings: Record<string, unknown> }
      | { ok: false; error: 'store_error' }
    > {
      try {
        const res = await client
          .from('settings')
          .select(SETTINGS_COLUMNS)
          .eq('id', 1)
          .maybeSingle();
        if (isReadError(res)) return { ok: false, error: 'store_error' };
        const row = readData(res);
        if (!isPlainObject(row)) return { ok: false, error: 'store_error' };
        return {
          ok: true,
          settings: {
            callback_auto_enabled: row.callback_auto_enabled ?? null,
            callback_start: row.callback_start ?? null,
            callback_end: row.callback_end ?? null,
            callback_days: row.callback_days ?? null,
            callback_max_attempts: row.callback_max_attempts ?? null,
            callback_gap_minutes: row.callback_gap_minutes ?? null,
            callback_max_days_ahead: row.callback_max_days_ahead ?? null,
            max_parallel_instant: row.max_parallel_instant ?? null,
          },
        };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },

    async getOutboundConfig() {
      return outboundConfigStore.getOutboundConfig();
    },

    async listUnpreparedAutoCallbacks(limit: number): Promise<
      | { ok: true; rows: Record<string, unknown>[] }
      | { ok: false; error: string }
    > {
      const result = await callRpc(client, 'list_unprepared_auto_callbacks', {
        p_limit: limit,
      });
      if (!result.ok) return result;
      const rawRows = Array.isArray(result.data.rows) ? result.data.rows : [];
      const rows: Record<string, unknown>[] = [];
      for (const row of rawRows) {
        if (!isPlainObject(row)) continue;
        rows.push({
          id: row.id ?? null,
          requested_text: row.requested_text ?? null,
          requested_due_at: row.requested_due_at ?? null,
          due_at: row.due_at ?? null,
          source_started_at: row.source_started_at ?? null,
        });
      }
      return { ok: true, rows };
    },

    async commitCallbackPlan(
      followupId: string,
      plan: {
        due_at: string | null;
        requested_due_at: string | null;
        adjusted: boolean;
        needs_time: boolean;
      },
    ): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }> {
      const safePlan = isPlainObject(plan) ? plan : {};
      return callRpc(client, 'commit_callback_plan', {
        p_followup_id: followupId,
        p_due_at: safePlan.due_at ?? null,
        p_requested_due_at: safePlan.requested_due_at ?? null,
        p_adjusted: safePlan.adjusted === true,
        p_needs_time: safePlan.needs_time === true,
      });
    },

    async claimDueCallbacks(
      nowIso: string,
      limit: unknown,
    ): Promise<
      | {
          ok: true;
          data: { claimed: Record<string, unknown>[]; skipped: Record<string, unknown> };
        }
      | { ok: false; error: string }
    > {
      const result = await callRpc(client, 'claim_due_callbacks', {
        p_now: nowIso,
        p_limit: limit,
      });
      if (!result.ok) return result;
      const data = result.data;
      const claimed = Array.isArray(data.claimed)
        ? data.claimed.filter((row): row is Record<string, unknown> => isPlainObject(row))
        : [];
      const rawSkipped = isPlainObject(data.skipped) ? data.skipped : {};
      const skipped = {
        dnc: toCount(data.skipped_dnc ?? rawSkipped.dnc ?? rawSkipped.skipped_dnc),
        phone: toCount(data.skipped_phone ?? rawSkipped.phone ?? rawSkipped.skipped_phone),
        open_call: toCount(
          data.skipped_open_call ?? rawSkipped.open_call ?? rawSkipped.skipped_open_call,
        ),
      };
      return { ok: true, data: { claimed, skipped } };
    },

    async recordCallbackDispatch(
      followupId: string,
      attemptId: string | null,
      ok: boolean,
      errorCode: string | null,
      retryDueAt: string | null,
    ): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }> {
      return callRpc(client, 'record_callback_dispatch', {
        p_followup_id: followupId,
        p_attempt_id: attemptId,
        p_ok: ok,
        p_error_code: errorCode,
        p_retry_due_at: retryDueAt,
      });
    },
  };
}
