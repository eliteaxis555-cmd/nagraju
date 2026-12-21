/**
 * Supabase service-role store adapter for the Phase 8 guard jobs:
 * wallet-guard, ticket-sla and capacity-watch (JOB-04, JOB-05, JOB-06,
 * WALLET-03, TICKET-04, OPS-03, T-8-25, T-8-26, T-8-29).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports,
 * no environment reads, no network calls and no logging. The injected
 * service-role client is created by the thin Edge entries.
 *
 * Wraps ONLY the three migration 021 RPCs with a single p_now parameter:
 *   - phase8_wallet_guard_cycle(p_now)
 *   - phase8_ticket_sla_cycle(p_now)
 *   - phase8_capacity_watch_cycle(p_now)
 * Reads no tables directly and performs no direct table writes. Missing or
 * malformed responses and RPC errors map to fixed safe codes
 * ({ok:false, error:'invalid_payload'|'store_error'}); raw database error text
 * is never returned or logged.
 */

interface SupabaseErrorLike {
  code?: unknown;
  message?: unknown;
}

interface SupabaseRpcResponseLike {
  data?: unknown;
  error?: SupabaseErrorLike | null;
}

export interface SupabaseGuardClientLike {
  rpc(
    name: string,
    params?: Record<string, unknown>,
  ): Promise<SupabaseRpcResponseLike> | SupabaseRpcResponseLike;
}

export type GuardStoreErrorCode = 'invalid_payload' | 'store_error';

export type GuardStoreResult =
  | { ok: false; error: GuardStoreErrorCode }
  | { ok: true; [key: string]: unknown };

const WALLET_LEVELS = ['ok', 'unset', 'low', 'one_day', 'zero', 'grace'];
const CAPACITY_STATUSES = ['unconfigured', 'within', 'near', 'at_limit'];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasError(value: unknown): boolean {
  return value !== null && value !== undefined && value !== false;
}

function safeCount(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.trunc(value);
  }
  return 0;
}

async function callCycle(
  client: SupabaseGuardClientLike,
  rpcName: string,
  nowIso: string,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: GuardStoreErrorCode }> {
  if (typeof nowIso !== 'string' || nowIso.trim().length === 0) {
    return { ok: false, error: 'invalid_payload' };
  }
  if (!client || typeof client.rpc !== 'function') {
    return { ok: false, error: 'store_error' };
  }
  try {
    const res = await client.rpc(rpcName, { p_now: nowIso.trim() });
    if (!isPlainObject(res)) return { ok: false, error: 'store_error' };
    if (hasError(res.error)) return { ok: false, error: 'store_error' };
    if (!isPlainObject(res.data) || res.data.ok !== true) {
      return { ok: false, error: 'store_error' };
    }
    return { ok: true, data: res.data };
  } catch {
    return { ok: false, error: 'store_error' };
  }
}

export function createSupabaseGuardStore(client: SupabaseGuardClientLike) {
  return {
    async walletGuardCycle(nowIso: string): Promise<GuardStoreResult> {
      const res = await callCycle(client, 'phase8_wallet_guard_cycle', nowIso);
      if (!res.ok) return res;
      const level = res.data.level;
      if (typeof level !== 'string' || !WALLET_LEVELS.includes(level)) {
        return { ok: false, error: 'store_error' };
      }
      return {
        ok: true,
        level,
        alerts_created: safeCount(res.data.alerts_created),
      };
    },

    async ticketSlaCycle(nowIso: string): Promise<GuardStoreResult> {
      const res = await callCycle(client, 'phase8_ticket_sla_cycle', nowIso);
      if (!res.ok) return res;
      if (typeof res.data.gate_open !== 'boolean') {
        return { ok: false, error: 'store_error' };
      }
      return {
        ok: true,
        gate_open: res.data.gate_open,
        near: safeCount(res.data.near),
        past: safeCount(res.data.past),
        alerts_created: safeCount(res.data.alerts_created),
        escalated: safeCount(res.data.escalated),
      };
    },

    async capacityWatchCycle(nowIso: string): Promise<GuardStoreResult> {
      const res = await callCycle(client, 'phase8_capacity_watch_cycle', nowIso);
      if (!res.ok) return res;
      const status = res.data.status;
      if (
        typeof res.data.configured !== 'boolean' ||
        typeof status !== 'string' ||
        !CAPACITY_STATUSES.includes(status)
      ) {
        return { ok: false, error: 'store_error' };
      }
      let limit: number | null = null;
      if (res.data.limit !== null && res.data.limit !== undefined) {
        if (
          typeof res.data.limit !== 'number' ||
          !Number.isFinite(res.data.limit) ||
          res.data.limit < 0
        ) {
          return { ok: false, error: 'store_error' };
        }
        limit = Math.trunc(res.data.limit);
      }
      return {
        ok: true,
        configured: res.data.configured,
        peak: safeCount(res.data.peak),
        limit,
        status,
        alerts_created: safeCount(res.data.alerts_created),
      };
    },
  };
}
