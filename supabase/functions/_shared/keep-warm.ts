/**
 * Keep-warm HTTP handler (Phase 4, JOB-01, OPS-05, T-4-07/T-4-10).
 *
 * Deno-agnostic and Node-testable: Web globals only, no environment reads,
 * no direct network calls outside the injected fetch implementation and no
 * logging beyond safeLog. The handler never throws.
 *
 * Rules:
 *   - a missing/blank configured CRON_SECRET or a non-https live warm URL
 *     returns a constant 500 server_misconfigured body (never echoes values);
 *   - non-POST requests return 405; the x-cron-secret header must match
 *     CRON_SECRET in constant time through constantTimeEqualString or the
 *     handler returns 401 with zero outbound calls;
 *   - an authenticated POST makes exactly ONE GET request to the injected
 *     https live warm URL (the live-call function's auth-free /warm route)
 *     under an AbortController timeout (default KEEP_WARM_TIMEOUT_MS = 3000);
 *   - the response is HTTP 200 with only ok, live_ok, live_status and
 *     latency_ms (finite, >= 0). A thrown, aborted or timed-out request
 *     yields live_ok false and live_status null. The URL, query string,
 *     secret, headers and any response body are never returned or logged.
 *
 * Scheduling (pg_cron every 5 minutes), job_runs bookkeeping and missed-run
 * alerting belong to Phase 8 JOB-10 and are intentionally not part of this
 * module or the Phase 4 keep-warm entry.
 */

import { constantTimeEqualString } from './webhook-processor.ts';
import { safeLog } from './log.ts';

export const KEEP_WARM_TIMEOUT_MS = 3000;

export interface KeepWarmFetchInit {
  method: string;
  signal: AbortSignal;
}

export type KeepWarmFetch = (
  url: string,
  init: KeepWarmFetchInit,
) => Promise<{ status: number }>;

export function createKeepWarmHandler(deps: {
  cronSecret: string;
  liveWarmUrl: string;
  fetchImpl?: KeepWarmFetch;
  timeoutMs?: number;
  now?: () => number;
}): (request: Request) => Promise<Response> {
  const json = (status: number, body: Record<string, unknown>): Response =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });

  return async (request: Request): Promise<Response> => {
    try {
      if (
        !deps ||
        typeof deps.cronSecret !== 'string' ||
        deps.cronSecret.trim().length === 0 ||
        typeof deps.liveWarmUrl !== 'string' ||
        !deps.liveWarmUrl.startsWith('https://')
      ) {
        return json(500, { ok: false, error: 'server_misconfigured' });
      }

      if (request.method !== 'POST') {
        return json(405, { ok: false, error: 'method_not_allowed' });
      }

      const provided = request.headers.get('x-cron-secret');
      if (!constantTimeEqualString(provided, deps.cronSecret)) {
        return json(401, { ok: false, error: 'unauthorized' });
      }

      const nowFn = typeof deps.now === 'function' ? deps.now : () => Date.now();
      const timeoutMs =
        typeof deps.timeoutMs === 'number' &&
        Number.isFinite(deps.timeoutMs) &&
        deps.timeoutMs > 0
          ? deps.timeoutMs
          : KEEP_WARM_TIMEOUT_MS;
      const fetchFn: KeepWarmFetch = deps.fetchImpl ?? globalThis.fetch;

      const startMs = nowFn();
      const controller = new AbortController();
      let status: number | null = null;
      let rejectTimeout: ((reason: Error) => void) | undefined;
      const timeoutPromise = new Promise<never>((_, reject) => {
        rejectTimeout = reject;
      });
      const timer = setTimeout(() => {
        try {
          controller.abort();
        } catch {
          // Abort is best-effort; the race below still settles the request.
        }
        if (rejectTimeout) rejectTimeout(new Error('keep_warm_timeout'));
      }, timeoutMs);

      try {
        const response = await Promise.race([
          fetchFn(deps.liveWarmUrl, { method: 'GET', signal: controller.signal }),
          timeoutPromise,
        ]);
        const rawStatus =
          response !== null && typeof response === 'object'
            ? (response as { status?: unknown }).status
            : undefined;
        status =
          typeof rawStatus === 'number' && Number.isFinite(rawStatus)
            ? rawStatus
            : null;
      } catch {
        status = null;
      } finally {
        clearTimeout(timer);
      }

      const rawLatency = nowFn() - startMs;
      const latencyMs = Number.isFinite(rawLatency) ? Math.max(0, rawLatency) : 0;
      const summary = {
        live_ok: status === 200,
        live_status: status,
        latency_ms: latencyMs,
      };
      safeLog('info', 'keep_warm_ping', summary);
      return json(200, { ok: true, ...summary });
    } catch {
      return json(200, { ok: true, live_ok: false, live_status: null, latency_ms: 0 });
    }
  };
}
