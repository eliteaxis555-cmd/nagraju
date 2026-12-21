/**
 * Injected-client transfer settings store adapter (FOLLOW-01, FOLLOW-02,
 * FOLLOW-09, KNOW-02, T-7-11, T-7-12).
 *
 * Server-side Edge callers ONLY (service-role client supplied by the entry;
 * never imported by browser pages). Browser admin/manager transfer reads go
 * through the migration 016 owner-gated view `v_transfer_settings_admin`.
 *
 * Pure injected-client wrapper: no environment reads, no direct network calls,
 * no logging, no Node imports and no direct table writes live here. Reads
 * select only the six allowlisted base settings columns. Updates call the
 * migration 016 `update_transfer_settings` RPC exactly once and map known error
 * codes to fixed allowlisted strings without echoing raw database text.
 */

import {
  buildTransferConfig,
  transferGateMissingFields,
  transferGateOpen,
} from './transfer-gate.ts';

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
  maybeSingle(): Promise<SupabaseQueryResult>;
}

interface SupabaseTransferClientLike {
  rpc(
    name: string,
    params?: Record<string, unknown>,
  ): Promise<SupabaseRpcResponseLike> | SupabaseRpcResponseLike;
  from(table: string): SupabaseQuery;
}

export interface TransferConfigSettingsSummary {
  transfer_enabled: boolean;
  transfer_configured: boolean;
  missing: string[];
  large_order_rule_confirmed: boolean;
}

export type TransferConfigReadResult =
  | {
      ok: true;
      transfer: { enabled: boolean; number: string; hours: string };
      settings: TransferConfigSettingsSummary;
    }
  | { ok: false; error: 'store_error' };

export type TransferStoreResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string };

const TRANSFER_COLUMNS =
  'transfer_enabled,transfer_number,transfer_start,transfer_end,transfer_days,large_order_rule_confirmed';

const KNOWN_ERROR_CODES: string[] = ['forbidden_actor', 'invalid_payload', 'store_error'];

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

async function runUpdateRpc(
  client: SupabaseTransferClientLike,
  actor: unknown,
  patch: unknown,
): Promise<TransferStoreResult> {
  try {
    const res = await client.rpc('update_transfer_settings', {
      p_actor: actor,
      p_patch: patch,
    });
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

export function createSupabaseTransferStore(client: SupabaseTransferClientLike) {
  return {
    async getTransferConfig(): Promise<TransferConfigReadResult> {
      try {
        const res = await client
          .from('settings')
          .select(TRANSFER_COLUMNS)
          .eq('id', 1)
          .maybeSingle();
        if (isReadError(res)) return { ok: false, error: 'store_error' };
        const row = readData(res);
        if (!isPlainObject(row)) return { ok: false, error: 'store_error' };

        const transfer = buildTransferConfig(row);
        return {
          ok: true,
          transfer,
          settings: {
            transfer_enabled: row.transfer_enabled === true,
            transfer_configured: transferGateOpen(row),
            missing: transferGateMissingFields(row),
            large_order_rule_confirmed: row.large_order_rule_confirmed === true,
          },
        };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },

    async updateTransferSettings(actor: string, patch: Record<string, unknown>): Promise<TransferStoreResult> {
      return runUpdateRpc(client, actor, patch);
    },
  };
}
