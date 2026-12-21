/**
 * Injected-client follow-up RPC and settings read adapter (FOLLOW-04,
 * FOLLOW-05, FOLLOW-07, FOLLOW-08, T-7-13..T-7-15).
 *
 * Pure injected-client wrapper: the caller supplies a supabase-js client
 * (service-role in the Edge entry, a fake client in local tests). No
 * environment reads, no direct network calls, no logging, no Node imports and
 * no table writes live here. Every RPC wrapper calls only its named migration
 * 016 RPC exactly once and maps known error codes to fixed allowlisted strings
 * without echoing raw database text.
 *
 * Reads select allowlisted columns only: callback settings reads the seven
 * callback_* settings columns; outbound config delegates to the shared
 * outbound config store so there is no duplicate select logic.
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

interface SupabaseFollowupsClientLike {
  rpc(
    name: string,
    params?: Record<string, unknown>,
  ): Promise<SupabaseRpcResponseLike> | SupabaseRpcResponseLike;
  from(table: string): SupabaseQuery;
}

export type FollowupsStoreResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string };

export interface CallbackResultInput {
  followup_id: string;
  connected: boolean;
  call_id?: string | null;
  outcome?: string | null;
  note?: string | null;
  retry_due_at?: string | null;
}

export type CallbackSettingsResult =
  | { ok: true; settings: Record<string, unknown> }
  | { ok: false; error: string };

const CALLBACK_SETTINGS_COLUMNS =
  'callback_auto_enabled,callback_start,callback_end,callback_days,callback_max_attempts,callback_gap_minutes,callback_max_days_ahead';

const KNOWN_ERROR_CODES: string[] = [
  'forbidden_actor',
  'followup_not_found',
  'contact_not_found',
  'ticket_not_found',
  'call_not_found',
  'assignee_not_found',
  'invalid_payload',
  'invalid_action',
  'invalid_followup_state',
  'followup_dialing',
  'contact_not_callable',
  'contact_do_not_call',
  'phone_required',
  'call_not_transferred',
  'provider_not_configured',
  'store_error',
  'rpc_error',
  'invalid_rpc_response',
];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function errorText(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error !== null && typeof error === 'object') {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string') return message;
  }
  return '';
}

function mapErrorCode(error: unknown): string {
  const text = errorText(error).trim();
  if (text.length === 0) return 'rpc_error';
  for (const code of KNOWN_ERROR_CODES) {
    if (text === code || text.startsWith(code) || text.includes(code)) {
      return code;
    }
  }
  return 'rpc_error';
}

async function runRpc(
  client: SupabaseFollowupsClientLike,
  name: string,
  params: Record<string, unknown>,
): Promise<FollowupsStoreResult> {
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
      return { ok: false, error: mapErrorCode(data.error) };
    }
    return { ok: true, data };
  } catch {
    return { ok: false, error: 'store_error' };
  }
}

export function createSupabaseFollowupsStore(client: SupabaseFollowupsClientLike) {
  const outboundConfigStore = createSupabaseOutboundConfigStore(client);

  return {
    createFollowup(actor: string, input: Record<string, unknown>): Promise<FollowupsStoreResult> {
      return runRpc(client, 'create_followup', {
        p_actor: actor,
        p_followup: input,
      });
    },

    updateFollowup(
      actor: string,
      followupId: string,
      action: string,
      patch: Record<string, unknown>,
    ): Promise<FollowupsStoreResult> {
      return runRpc(client, 'update_followup', {
        p_actor: actor,
        p_followup_id: followupId,
        p_action: action,
        p_patch: patch,
      });
    },

    claimCallNow(actor: string, followupId: string): Promise<FollowupsStoreResult> {
      return runRpc(client, 'claim_followup_call_now', {
        p_actor: actor,
        p_followup_id: followupId,
      });
    },

    recordCallbackDispatch(
      followupId: string,
      attemptId: string | null,
      ok: boolean,
      errorCode: string | null,
      retryDueAt: string | null,
    ): Promise<FollowupsStoreResult> {
      return runRpc(client, 'record_callback_dispatch', {
        p_followup_id: followupId,
        p_attempt_id: attemptId,
        p_ok: ok,
        p_error_code: errorCode,
        p_retry_due_at: retryDueAt,
      });
    },

    recordCallbackResult(actor: string, input: CallbackResultInput): Promise<FollowupsStoreResult> {
      const safe = isPlainObject(input) ? input : {};
      return runRpc(client, 'record_callback_result', {
        p_actor: actor,
        p_followup_id: safe.followup_id,
        p_connected: safe.connected,
        p_call_id: safe.call_id ?? null,
        p_outcome: safe.outcome ?? null,
        p_note: safe.note ?? null,
        p_retry_due_at: safe.retry_due_at ?? null,
      });
    },

    async getCallbackSettings(): Promise<CallbackSettingsResult> {
      try {
        const res = await client
          .from('settings')
          .select(CALLBACK_SETTINGS_COLUMNS)
          .eq('id', 1)
          .maybeSingle();
        if (res === null || typeof res !== 'object') {
          return { ok: false, error: 'store_error' };
        }
        const err = res.error;
        if (err !== null && err !== undefined && err !== false) {
          return { ok: false, error: 'store_error' };
        }
        if (!isPlainObject(res.data)) {
          return { ok: false, error: 'store_error' };
        }
        return { ok: true, settings: res.data };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },

    getOutboundConfig() {
      return outboundConfigStore.getOutboundConfig();
    },
  };
}
