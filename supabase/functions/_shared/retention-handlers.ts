/**
 * Cron-only HTTP handler for the Phase 8 daily-maintenance job
 * (JOB-03, PRIV-06, T-8-31, T-8-32, T-8-35).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports,
 * no environment reads, no direct network calls and no logging. Web globals
 * (Request, Response) and injected ports only, so `node --test` imports this
 * module unchanged.
 *
 * Contract:
 *   - uses job-cron-auth: blank configured secret returns constant JSON 500
 *     {ok:false, error:'server_misconfigured'}; OPTIONS and every non-POST
 *     method return 405 with Allow: POST before auth; wrong/missing
 *     x-cron-secret returns 401 before any store call; no JWT/CORS handling;
 *   - on a valid POST resolves the injected clock to an ISO timestamp and
 *     calls store.dailyMaintenance(nowIso) exactly once;
 *   - validates the store result is a plain object with ok true and returns
 *     JSON 200 with ONLY the allowlisted keys:
 *       { ok:true, raw_payloads_purged, job_logs_purged, db_percent,
 *         storage_percent, transcript_trimmed, transcript_retention_days,
 *         alerts_created }
 *     (transcript_retention_days may be null);
 *   - any store exception, malformed/incomplete result or clock error maps
 *     to fixed JSON 500 {ok:false, error:'internal_error'} without raw DB
 *     text, PII or secrets;
 *   - nothing (secret, body, counts) is logged.
 */

import { guardCronRequest } from './job-cron-auth.ts';

export interface RetentionStorePort {
  dailyMaintenance(nowIso: string): Promise<unknown> | unknown;
}

export interface DailyMaintenanceHandlerDeps {
  auth?: unknown;
  cronSecret?: unknown;
  store?: RetentionStorePort | unknown;
  now?: unknown;
}

const RESPONSE_KEYS = [
  'raw_payloads_purged',
  'job_logs_purged',
  'db_percent',
  'storage_percent',
  'transcript_trimmed',
  'transcript_retention_days',
  'alerts_created',
];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasOwn(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function jsonResponse(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function internalErrorResponse(): Response {
  return jsonResponse(500, { ok: false, error: 'internal_error' });
}

function resolveCronSecret(deps: Record<string, unknown>): unknown {
  if (typeof deps.cronSecret === 'string') return deps.cronSecret;
  if (typeof deps.auth === 'string') return deps.auth;
  if (isPlainObject(deps.auth) && typeof deps.auth.cronSecret === 'string') {
    return deps.auth.cronSecret;
  }
  return null;
}

function resolveNowIso(now: unknown): string | null {
  let raw: unknown;
  try {
    raw = typeof now === 'function' ? (now as () => unknown)() : new Date();
  } catch {
    return null;
  }
  let date: Date;
  try {
    if (raw instanceof Date || typeof raw === 'number' || typeof raw === 'string') {
      date = new Date(raw as Date | number | string);
    } else {
      date = new Date(NaN);
    }
  } catch {
    return null;
  }
  if (!Number.isFinite(date.getTime())) return null;
  return date.toISOString();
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

function unwrapResult(raw: unknown): Record<string, unknown> | null {
  if (!isPlainObject(raw)) return null;
  if (raw.ok === true) {
    if (isPlainObject(raw.data) && raw.data.ok === true) return raw.data;
    return raw;
  }
  return null;
}

function shapeResult(source: Record<string, unknown>): Record<string, unknown> | null {
  for (const key of RESPONSE_KEYS) {
    if (!hasOwn(source, key)) return null;
  }

  const rawPurged = nonNegativeInt(source.raw_payloads_purged);
  const jobLogs = nonNegativeInt(source.job_logs_purged);
  const dbPercent = nonNegativeNumber(source.db_percent);
  const storagePercent = nonNegativeNumber(source.storage_percent);
  const trimmed = nonNegativeInt(source.transcript_trimmed);
  const alerts = nonNegativeInt(source.alerts_created);
  if (
    rawPurged === null ||
    jobLogs === null ||
    dbPercent === null ||
    storagePercent === null ||
    trimmed === null ||
    alerts === null
  ) {
    return null;
  }

  let retention: number | null = null;
  if (source.transcript_retention_days !== null) {
    if (
      typeof source.transcript_retention_days !== 'number' ||
      !Number.isFinite(source.transcript_retention_days) ||
      !Number.isInteger(source.transcript_retention_days)
    ) {
      return null;
    }
    retention = source.transcript_retention_days;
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
}

export function createDailyMaintenanceHandler(
  deps: DailyMaintenanceHandlerDeps,
): (request: Request) => Promise<Response> {
  const safeDeps: Record<string, unknown> = isPlainObject(deps)
    ? (deps as unknown as Record<string, unknown>)
    : {};
  const cronSecret = resolveCronSecret(safeDeps);

  return async function dailyMaintenanceHandler(request: Request): Promise<Response> {
    try {
      const guard = guardCronRequest(request, cronSecret);
      if (!guard.ok) return guard.response;

      const store = safeDeps.store;
      if (!isPlainObject(store) || typeof store.dailyMaintenance !== 'function') {
        return internalErrorResponse();
      }

      const nowIso = resolveNowIso(safeDeps.now);
      if (nowIso === null) return internalErrorResponse();

      let raw: unknown;
      try {
        const method = store.dailyMaintenance as (nowIso: string) => Promise<unknown> | unknown;
        raw = await method.call(store, nowIso);
      } catch {
        return internalErrorResponse();
      }

      const source = unwrapResult(raw);
      if (source === null) return internalErrorResponse();

      const shaped = shapeResult(source);
      if (shaped === null) return internalErrorResponse();

      return jsonResponse(200, shaped);
    } catch {
      return internalErrorResponse();
    }
  };
}
