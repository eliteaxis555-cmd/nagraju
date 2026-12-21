/**
 * Shared cron-only HTTP handlers for the Phase 8 guard jobs: wallet-guard,
 * ticket-sla and capacity-watch (JOB-04, JOB-05, JOB-06, WALLET-03,
 * TICKET-04, OPS-03, T-8-25, T-8-28).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports,
 * no environment reads, no direct network calls and no logging. Web globals
 * (Request, Response) and injected ports only, so `node --test` imports this
 * module unchanged.
 *
 * Contract for every job handler created by createGuardJobHandler:
 *   - uses job-cron-auth: OPTIONS and every non-POST method return 405 with
 *     Allow: POST before auth (no CORS preflight, no CORS headers); a
 *     missing/wrong x-cron-secret returns 401 before any store call; a blank
 *     configured secret returns constant JSON 500 {ok:false,
 *     error:'server_misconfigured'}; no JWT/Bearer handling;
 *   - on a valid POST resolves the injected clock to an ISO timestamp and
 *     calls the matching store cycle method exactly once with that ISO now;
 *   - validates the store result is a plain object with ok true and returns
 *     JSON 200 with `{ok:true, ...}` and ONLY the allowlisted keys:
 *       wallet-guard   -> level, alerts_created
 *       ticket-sla     -> gate_open, near, past, alerts_created, escalated
 *       capacity-watch -> configured, peak, limit, status, alerts_created
 *   - any store exception or malformed result maps to fixed JSON 500
 *     {ok:false, error:'internal_error'} without raw DB text, PII or secrets;
 *   - nothing (secret, body, rows) is logged.
 */

import { guardCronRequest } from './job-cron-auth.ts';

export type GuardJobName = 'wallet-guard' | 'ticket-sla' | 'capacity-watch';

export interface GuardStorePort {
  walletGuardCycle?(nowIso: string): Promise<unknown> | unknown;
  ticketSlaCycle?(nowIso: string): Promise<unknown> | unknown;
  capacityWatchCycle?(nowIso: string): Promise<unknown> | unknown;
}

export interface GuardJobHandlerDeps {
  job: GuardJobName;
  auth?: unknown;
  cronSecret?: unknown;
  store?: GuardStorePort | unknown;
  now?: unknown;
}

const WALLET_LEVELS = ['ok', 'unset', 'low', 'one_day', 'zero', 'grace'];
const CAPACITY_STATUSES = ['unconfigured', 'within', 'near', 'at_limit'];

const STORE_METHOD_BY_JOB: Record<GuardJobName, keyof GuardStorePort> = {
  'wallet-guard': 'walletGuardCycle',
  'ticket-sla': 'ticketSlaCycle',
  'capacity-watch': 'capacityWatchCycle',
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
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

function safeCount(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.trunc(value);
  }
  return 0;
}

function isGuardJob(job: unknown): job is GuardJobName {
  return (
    job === 'wallet-guard' ||
    job === 'ticket-sla' ||
    job === 'capacity-watch'
  );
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
    raw =
      typeof now === 'function'
        ? (now as () => unknown)()
        : new Date();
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

function unwrapResult(raw: unknown): Record<string, unknown> | null {
  if (!isPlainObject(raw)) return null;
  if (raw.ok === true) {
    if (isPlainObject(raw.data) && raw.data.ok === true) return raw.data;
    return raw;
  }
  return null;
}

function shapeResult(
  job: GuardJobName,
  source: Record<string, unknown>,
): Record<string, unknown> | null {
  if (job === 'wallet-guard') {
    const level = source.level;
    if (typeof level !== 'string' || !WALLET_LEVELS.includes(level)) return null;
    return {
      ok: true,
      level,
      alerts_created: safeCount(source.alerts_created),
    };
  }

  if (job === 'ticket-sla') {
    if (typeof source.gate_open !== 'boolean') return null;
    return {
      ok: true,
      gate_open: source.gate_open,
      near: safeCount(source.near),
      past: safeCount(source.past),
      alerts_created: safeCount(source.alerts_created),
      escalated: safeCount(source.escalated),
    };
  }

  const status = source.status;
  if (
    typeof source.configured !== 'boolean' ||
    typeof status !== 'string' ||
    !CAPACITY_STATUSES.includes(status)
  ) {
    return null;
  }
  let limit: number | null = null;
  if (source.limit !== null && source.limit !== undefined) {
    if (
      typeof source.limit !== 'number' ||
      !Number.isFinite(source.limit) ||
      source.limit < 0
    ) {
      return null;
    }
    limit = Math.trunc(source.limit);
  }
  return {
    ok: true,
    configured: source.configured,
    peak: safeCount(source.peak),
    limit,
    status,
    alerts_created: safeCount(source.alerts_created),
  };
}

export function createGuardJobHandler(
  deps: GuardJobHandlerDeps,
): (request: Request) => Promise<Response> {
  const safeDeps: Record<string, unknown> = isPlainObject(deps)
    ? (deps as unknown as Record<string, unknown>)
    : {};
  const cronSecret = resolveCronSecret(safeDeps);
  const job = safeDeps.job;

  return async function guardJobHandler(request: Request): Promise<Response> {
    try {
      const guard = guardCronRequest(request, cronSecret);
      if (!guard.ok) return guard.response;

      if (!isGuardJob(job)) return internalErrorResponse();

      const store = safeDeps.store;
      const methodName = STORE_METHOD_BY_JOB[job];
      if (
        !isPlainObject(store) ||
        typeof (store as Record<string, unknown>)[methodName] !== 'function'
      ) {
        return internalErrorResponse();
      }

      const nowIso = resolveNowIso(safeDeps.now);
      if (nowIso === null) return internalErrorResponse();

      let raw: unknown;
      try {
        const method = (store as Record<string, unknown>)[methodName] as (
          nowIso: string,
        ) => Promise<unknown> | unknown;
        raw = await method(nowIso);
      } catch {
        return internalErrorResponse();
      }

      const source = unwrapResult(raw);
      if (source === null) return internalErrorResponse();

      const shaped = shapeResult(job, source);
      if (shaped === null) return internalErrorResponse();

      return jsonResponse(200, shaped);
    } catch {
      return internalErrorResponse();
    }
  };
}
