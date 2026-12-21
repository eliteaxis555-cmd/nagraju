/**
 * Injected-client report store adapter (UI-12, PIPE-15, OPS-03, T-8-14).
 *
 * Server-side Edge callers ONLY (service-role client supplied by the entry;
 * never imported by browser pages). Pure injected-client wrapper: no
 * environment reads, no direct network calls, no logging, no Node imports and
 * no direct table reads or writes live here. All report access goes through
 * the migration 019 service-role-only SECURITY DEFINER report aggregation
 * functions exactly once per handler call, with safe error codes only (raw
 * database text is never echoed).
 */

import type { ReportName } from './report-rules.ts';
import { REPORT_RPC_NAMES, normaliseReportErrorCode } from './report-rules.ts';

interface SupabaseRpcResponseLike {
  data?: unknown;
  error?: unknown;
}

interface SupabaseReportClientLike {
  rpc(
    name: string,
    params?: Record<string, unknown>,
  ): Promise<SupabaseRpcResponseLike> | SupabaseRpcResponseLike;
}

export type ReportStoreResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function createSupabaseReportStore(client: SupabaseReportClientLike) {
  return {
    async getReport(
      report: string,
      from: string,
      to: string,
    ): Promise<ReportStoreResult> {
      try {
        if (typeof report !== 'string') return { ok: false, error: 'invalid_payload' };
        const rpcName = (REPORT_RPC_NAMES as Record<string, string | undefined>)[report];
        if (typeof rpcName !== 'string') return { ok: false, error: 'invalid_payload' };
        if (
          typeof from !== 'string' ||
          from.trim().length === 0 ||
          typeof to !== 'string' ||
          to.trim().length === 0
        ) {
          return { ok: false, error: 'invalid_payload' };
        }
        if (!client || typeof client.rpc !== 'function') {
          return { ok: false, error: 'store_error' };
        }

        const res = await client.rpc(rpcName, {
          p_from: from.trim(),
          p_to: to.trim(),
        });
        if (res === null || typeof res !== 'object') {
          return { ok: false, error: 'store_error' };
        }
        const err = (res as SupabaseRpcResponseLike).error;
        if (err !== null && err !== undefined && err !== false) {
          return { ok: false, error: normaliseReportErrorCode(err) };
        }
        const data = (res as SupabaseRpcResponseLike).data;
        if (!isPlainObject(data)) {
          return { ok: false, error: 'store_error' };
        }
        return { ok: true, data };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },
  };
}
