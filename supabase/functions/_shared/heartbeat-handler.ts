/**
 * Phase 8 cron heartbeat and public health HTTP handlers (JOB-02, JOB-10,
 * T-8-06, T-8-10).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports,
 * no environment reads, no direct network calls and no logging. Web globals
 * (Request, Response, Headers) and injected ports only, so `node --test`
 * imports this module unchanged.
 *
 * Heartbeat handler (cron-only):
 *   - uses job-cron-auth: misconfigured secret -> 500 server_misconfigured;
 *     OPTIONS/every non-POST -> 405 with Allow: POST (no CORS preflight);
 *     missing/wrong x-cron-secret -> 401; no JWT/Bearer handling;
 *   - calls store.heartbeatCycle(nowIso) which invokes RPC
 *     phase8_heartbeat_cycle (claim job alerts + health ping in one
 *     transaction), drains the notification outbox with the same store and
 *     the injected Resend sender, and returns ONLY the exact counts
 *     { ok, alerts_created, outbox_sent, outbox_not_configured, outbox_failed,
 *       synced, failed_alerts, missed_alerts };
 *   - raw store/provider errors are mapped to fixed safe JSON errors
 *     (500 internal_error / 502 health_unhealthy) and are never echoed.
 *
 * Public health handler (unauthenticated GET/HEAD):
 *   - misconfigured/missing client returns constant JSON 500
 *     { ok: false, error: 'server_misconfigured' } for every request;
 *   - GET/HEAD only; every other method including OPTIONS returns 405 with
 *     Allow: GET, HEAD and zero RPC calls;
 *   - calls RPC phase8_health_ping (must return true) and responds 200
 *     { ok: true, status: 'healthy' } or 503
 *     { ok: false, status: 'unhealthy' } with cache-control: no-store and
 *     content-type: application/json. No PII, secrets or DB error text.
 */

import { guardCronRequest } from './job-cron-auth.ts';
import { drainNotificationOutbox } from './notification-outbox.ts';
import type {
  NotificationOutboxStore,
  OutboxDrainCounts,
  OutboxEmailSender,
} from './notification-outbox.ts';

export interface HeartbeatCyclePayload {
  ok: true;
  alerts_created: number;
  synced: number;
  failed_alerts: number;
  missed_alerts: number;
  health_ok: boolean;
}

export interface HeartbeatStore extends NotificationOutboxStore {
  heartbeatCycle(nowIso: string): Promise<unknown>;
}

export interface HeartbeatHandlerDeps {
  cronSecret: string;
  store: HeartbeatStore;
  emailSender?: OutboxEmailSender | null;
  now?: () => string | Date | number;
}

export interface HealthRpcClient {
  rpc(
    name: string,
    params?: Record<string, unknown>,
  ): Promise<unknown> | unknown;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function jsonResponse(
  status: number,
  body: Record<string, unknown>,
  extraHeaders: Record<string, string> = {},
): Response {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
  };
  if (extraHeaders !== null && typeof extraHeaders === 'object') {
    for (const [key, value] of Object.entries(extraHeaders)) {
      if (typeof value === 'string') {
        headers[key] = value;
      }
    }
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function heartbeatJson(
  status: number,
  body: Record<string, unknown>,
  extraHeaders: Record<string, string> = {},
): Response {
  return jsonResponse(status, body, extraHeaders);
}

function healthJson(
  status: number,
  body: Record<string, unknown>,
  extraHeaders: Record<string, string> = {},
): Response {
  return jsonResponse(status, body, {
    'cache-control': 'no-store',
    ...extraHeaders,
  });
}

function safeCount(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.trunc(value);
  }
  return 0;
}

function resolveNow(now: HeartbeatHandlerDeps['now']): string {
  try {
    if (typeof now === 'function') {
      const value = now();
      if (value instanceof Date) {
        const ms = value.getTime();
        if (Number.isFinite(ms)) return new Date(ms).toISOString();
      } else if (typeof value === 'string' && value.trim().length > 0) {
        return value.trim();
      } else if (typeof value === 'number' && Number.isFinite(value)) {
        return new Date(value).toISOString();
      }
    }
  } catch {
    // Fall through to the current clock.
  }
  return new Date().toISOString();
}

function normaliseCycleResult(raw: unknown): HeartbeatCyclePayload | null {
  if (!isPlainObject(raw)) return null;
  let source: Record<string, unknown> = raw;
  if (raw.ok === true && isPlainObject(raw.data) && raw.data.ok === true) {
    source = raw.data;
  }
  if (source.ok !== true) return null;
  return {
    ok: true,
    alerts_created: safeCount(source.alerts_created),
    synced: safeCount(source.synced),
    failed_alerts: safeCount(source.failed_alerts),
    missed_alerts: safeCount(source.missed_alerts),
    health_ok: source.health_ok === true,
  };
}

export function createHeartbeatHandler(
  deps: HeartbeatHandlerDeps,
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    try {
      const guard = guardCronRequest(
        request,
        deps && typeof deps === 'object' ? deps.cronSecret : null,
      );
      if (!guard.ok) return guard.response;

      if (
        !deps ||
        !deps.store ||
        typeof deps.store.heartbeatCycle !== 'function'
      ) {
        return heartbeatJson(500, { ok: false, error: 'internal_error' });
      }

      const nowIso = resolveNow(deps.now);
      let rawCycle: unknown;
      try {
        rawCycle = await deps.store.heartbeatCycle(nowIso);
      } catch {
        return heartbeatJson(500, { ok: false, error: 'internal_error' });
      }
      const cycle = normaliseCycleResult(rawCycle);
      if (cycle === null) {
        return heartbeatJson(500, { ok: false, error: 'internal_error' });
      }
      if (cycle.health_ok !== true) {
        return heartbeatJson(502, { ok: false, error: 'health_unhealthy' });
      }

      let outbox: OutboxDrainCounts = {
        sent: 0,
        not_configured: 0,
        failed: 0,
      };
      try {
        outbox = await drainNotificationOutbox({
          store: deps.store,
          emailSender: deps.emailSender,
          batchLimit: 50,
        });
      } catch {
        outbox = { sent: 0, not_configured: 0, failed: 0 };
      }

      return heartbeatJson(200, {
        ok: true,
        alerts_created: cycle.alerts_created,
        outbox_sent: safeCount(outbox.sent),
        outbox_not_configured: safeCount(outbox.not_configured),
        outbox_failed: safeCount(outbox.failed),
        synced: cycle.synced,
        failed_alerts: cycle.failed_alerts,
        missed_alerts: cycle.missed_alerts,
      });
    } catch {
      return heartbeatJson(500, { ok: false, error: 'internal_error' });
    }
  };
}

function isHealthyRpcResult(raw: unknown): boolean {
  if (raw === true) return true;
  if (!isPlainObject(raw)) return false;
  const err = raw.error;
  if (err !== null && err !== undefined && err !== false) return false;
  return raw.data === true;
}

export function createHealthHandler(deps: {
  client?: HealthRpcClient | null;
}): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    try {
      const client = deps ? deps.client : null;
      if (!client || typeof client.rpc !== 'function') {
        return healthJson(500, { ok: false, error: 'server_misconfigured' });
      }

      const method =
        request && typeof request.method === 'string'
          ? request.method.toUpperCase()
          : '';
      if (method !== 'GET' && method !== 'HEAD') {
        return healthJson(
          405,
          { ok: false, error: 'method_not_allowed' },
          { Allow: 'GET, HEAD' },
        );
      }

      let healthy = false;
      try {
        const result = await client.rpc('phase8_health_ping');
        healthy = isHealthyRpcResult(result);
      } catch {
        healthy = false;
      }

      if (healthy) {
        return healthJson(200, { ok: true, status: 'healthy' });
      }
      return healthJson(503, { ok: false, status: 'unhealthy' });
    } catch {
      return healthJson(503, { ok: false, status: 'unhealthy' });
    }
  };
}
