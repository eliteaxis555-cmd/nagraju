/**
 * Supabase service-role store adapter for the Phase 8 daily-maintenance job
 * (JOB-03, PRIV-06, T-8-32, T-8-35).
 *
 * Erasable TypeScript only: no Node/Deno imports, no environment reads, no
 * network calls and no logging. The injected service-role client is created
 * by the thin Edge entry.
 *
 * Wraps ONLY the migration 022 RPC phase8_daily_maintenance(p_now) and
 * returns the exact allowlisted numeric/count keys. Missing or malformed
 * responses and RPC errors map to fixed safe codes
 * ({ok:false, error:'invalid_payload'|'store_error'}); raw database error
 * text is never returned or logged.
 */

interface SupabaseRetentionRpcClientLike {
  rpc(
    name: string,
    params?: Record<string, unknown>,
  ): Promise<{ data?: unknown; error?: unknown } | null> | { data?: unknown; error?: unknown } | null;
}

export type RetentionStoreResult =
  | { ok: false; error: 'invalid_payload' | 'store_error' }
  | {
      ok: true;
      raw_payloads_purged: number;
      job_logs_purged: number;
      db_percent: number;
      storage_percent: number;
      transcript_trimmed: number;
      transcript_retention_days: number | null;
      alerts_created: number;
    };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasError(value: unknown): boolean {
  return value !== null && value !== undefined && value !== false;
}

function hasOwn(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function nonNegativeInt(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return Math.trunc(value);
  }
  return null;
}

function nonNegativeNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return value;
  }
  return null;
}

export function createSupabaseRetentionStore(client: SupabaseRetentionRpcClientLike) {
  return {
    async dailyMaintenance(nowIso: string): Promise<RetentionStoreResult> {
      if (typeof nowIso !== 'string' || nowIso.trim().length === 0) {
        return { ok: false, error: 'invalid_payload' };
      }
      if (!client || typeof client.rpc !== 'function') {
        return { ok: false, error: 'store_error' };
      }

      let res: unknown;
      try {
        res = await client.rpc('phase8_daily_maintenance', { p_now: nowIso.trim() });
      } catch {
        return { ok: false, error: 'store_error' };
      }
      if (!isPlainObject(res)) return { ok: false, error: 'store_error' };
      if (hasError(res.error)) return { ok: false, error: 'store_error' };

      const data = res.data;
      if (!isPlainObject(data) || data.ok !== true) {
        return { ok: false, error: 'store_error' };
      }

      for (const key of [
        'raw_payloads_purged',
        'job_logs_purged',
        'db_percent',
        'storage_percent',
        'transcript_trimmed',
        'transcript_retention_days',
        'alerts_created',
      ]) {
        if (!hasOwn(data, key)) return { ok: false, error: 'store_error' };
      }

      const rawPurged = nonNegativeInt(data.raw_payloads_purged);
      const jobLogs = nonNegativeInt(data.job_logs_purged);
      const dbPercent = nonNegativeNumber(data.db_percent);
      const storagePercent = nonNegativeNumber(data.storage_percent);
      const trimmed = nonNegativeInt(data.transcript_trimmed);
      const alerts = nonNegativeInt(data.alerts_created);
      const retentionRaw = data.transcript_retention_days;

      let retention: number | null = null;
      if (retentionRaw !== null) {
        if (
          typeof retentionRaw !== 'number' ||
          !Number.isFinite(retentionRaw) ||
          !Number.isInteger(retentionRaw)
        ) {
          return { ok: false, error: 'store_error' };
        }
        retention = retentionRaw;
      }

      if (
        rawPurged === null ||
        jobLogs === null ||
        dbPercent === null ||
        storagePercent === null ||
        trimmed === null ||
        alerts === null
      ) {
        return { ok: false, error: 'store_error' };
      }

      return {
        ok: true,
        raw_payloads_purged: rawPurged,
        job_logs_purged: jobLogs,
        db_percent: dbPercent,
        storage_percent: storagePercent,
        transcript_trimmed: trimmed,
        transcript_retention_days: retention,
        alerts_created: alerts,
      };
    },
  };
}
