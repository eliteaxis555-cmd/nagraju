/**
 * Supabase service-role store adapter for the Phase 8 lost-call jobs
 * (PIPE-14, PRIV-04, T-8-20, T-8-21).
 *
 * Pure injected-client wrapper: no environment reads, no network calls, no
 * logging, no Node imports and no direct table writes. Wraps one allowlisted
 * settings read (`business_number`) and the migration 020
 * `phase8_lost_call_ingest(p_source, p_rows)` RPC. Raw database error text is
 * never returned or logged; count data is shaped to safe non-negative
 * integers only.
 */

import { shapeLostCallCounts } from './lost-call-rules.ts';
import type { LostCallCounts } from './lost-call-rules.ts';

interface SupabaseErrorLike {
  code?: unknown;
  message?: unknown;
}

interface SupabaseRpcResponseLike {
  data?: unknown;
  error?: SupabaseErrorLike | null;
}

interface SupabaseQueryResult {
  data?: unknown;
  error?: unknown;
}

interface SupabaseLostCallClientLike {
  rpc(
    name: string,
    params?: Record<string, unknown>,
  ): Promise<SupabaseRpcResponseLike> | SupabaseRpcResponseLike;
  from(table: string): {
    select(columns: string): {
      eq(column: string, value: unknown): {
        maybeSingle(): Promise<SupabaseQueryResult>;
      };
    };
  };
}

export type LostCallIngestResult =
  | { ok: true; counts: LostCallCounts }
  | { ok: false; error: 'store_error' | 'invalid_payload' };

export type BusinessNumberResult =
  | { ok: true; businessNumber: string | null }
  | { ok: false; error: 'store_error' };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasError(value: unknown): boolean {
  return value !== null && value !== undefined && value !== false;
}

function errorCode(error: unknown): 'store_error' | 'invalid_payload' {
  let message = '';
  if (typeof error === 'string') {
    message = error;
  } else if (isPlainObject(error) && typeof error.message === 'string') {
    message = error.message;
  }
  if (message === 'invalid_payload' || message.includes('invalid_payload')) {
    return 'invalid_payload';
  }
  return 'store_error';
}

export function createSupabaseLostCallStore(client: SupabaseLostCallClientLike) {
  return {
    async getBusinessNumber(): Promise<BusinessNumberResult> {
      try {
        const res = await client
          .from('settings')
          .select('business_number')
          .eq('id', 1)
          .maybeSingle();
        if (!isPlainObject(res) || hasError(res.error)) {
          return { ok: false, error: 'store_error' };
        }
        const data = res.data;
        if (!isPlainObject(data)) return { ok: true, businessNumber: null };
        const raw = data.business_number;
        if (typeof raw !== 'string') return { ok: true, businessNumber: null };
        const trimmed = raw.trim();
        return { ok: true, businessNumber: trimmed.length > 0 ? trimmed : null };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },

    async ingestLostCalls(
      source: 'vobiz_cdr' | 'csv_upload',
      rows: unknown,
    ): Promise<LostCallIngestResult> {
      if (
        (source !== 'vobiz_cdr' && source !== 'csv_upload') ||
        !Array.isArray(rows)
      ) {
        return { ok: false, error: 'invalid_payload' };
      }
      if (!client || typeof client.rpc !== 'function') {
        return { ok: false, error: 'store_error' };
      }
      try {
        const res = await client.rpc('phase8_lost_call_ingest', {
          p_source: source,
          p_rows: rows,
        });
        if (!isPlainObject(res)) return { ok: false, error: 'store_error' };
        if (hasError(res.error)) return { ok: false, error: errorCode(res.error) };
        if (!isPlainObject(res.data)) return { ok: false, error: 'store_error' };
        if (res.data.ok !== true) {
          return { ok: false, error: errorCode(res.data.error) };
        }
        const shaped = shapeLostCallCounts(res.data);
        if (!shaped.ok) return { ok: false, error: 'store_error' };
        return { ok: true, counts: shaped.counts };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },
  };
}
