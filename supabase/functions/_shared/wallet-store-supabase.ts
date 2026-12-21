/**
 * Injected-client wallet store adapter (WALLET-01, WALLET-03, WALLET-04,
 * SEC-03, T-8-01, T-8-02, T-8-03).
 *
 * Server-side Edge callers ONLY (service-role client supplied by the entry;
 * never imported by browser pages). Pure injected-client wrapper: no
 * environment reads, no direct network calls, no logging, no Node imports and
 * no direct table reads or writes live here. All ledger access goes through
 * the migration 017 service-role-only SECURITY DEFINER RPCs wallet_summary
 * and wallet_topup exactly once per handler call, with safe error codes only
 * (raw database text is never echoed).
 */

import { normaliseWalletErrorCode } from './wallet-rules.ts';

interface SupabaseErrorLike {
  code?: string;
  message?: string;
}

interface SupabaseRpcResponseLike {
  data?: unknown;
  error?: SupabaseErrorLike | null;
}

interface SupabaseWalletClientLike {
  rpc(
    name: string,
    params?: Record<string, unknown>,
  ): Promise<SupabaseRpcResponseLike> | SupabaseRpcResponseLike;
}

export type WalletStoreResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function mapRpcResponse(res: unknown): WalletStoreResult {
  if (!isPlainObject(res)) return { ok: false, error: 'invalid_rpc_response' };
  const err = res.error;
  if (err !== null && err !== undefined && err !== false) {
    return { ok: false, error: normaliseWalletErrorCode(err) };
  }
  const data = res.data;
  if (!isPlainObject(data)) return { ok: false, error: 'invalid_rpc_response' };
  if (data.ok !== true) {
    return {
      ok: false,
      error: normaliseWalletErrorCode(typeof data.error === 'string' ? data.error : ''),
    };
  }
  return { ok: true, data };
}

export function createSupabaseWalletStore(client: SupabaseWalletClientLike) {
  return {
    async getWalletSummary(nowIso: string): Promise<WalletStoreResult> {
      if (typeof nowIso !== 'string' || nowIso.trim().length === 0) {
        return { ok: false, error: 'invalid_payload' };
      }
      if (!client || typeof client.rpc !== 'function') {
        return { ok: false, error: 'store_error' };
      }
      try {
        const res = await client.rpc('wallet_summary', { p_now: nowIso });
        return mapRpcResponse(res);
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },

    async recordTopup(actor: string, payload: Record<string, unknown>): Promise<WalletStoreResult> {
      if (typeof actor !== 'string' || actor.trim().length === 0 || !isPlainObject(payload)) {
        return { ok: false, error: 'invalid_payload' };
      }
      if (!client || typeof client.rpc !== 'function') {
        return { ok: false, error: 'store_error' };
      }
      try {
        const res = await client.rpc('wallet_topup', { p_actor: actor, p_payload: payload });
        return mapRpcResponse(res);
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },
  };
}
