/**
 * Shared cron-only HTTP authentication for Phase 8 scheduled job Edge
 * Functions (JOB-02, JOB-10, PIPE-12, TICKET-04, T-8-06).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports,
 * no environment reads, no network calls and no logging. Uses the shared
 * constant-time compare from webhook-processor.ts.
 *
 * Contract:
 *   - a blank/missing cron secret fails closed with a constant JSON 500
 *     { ok: false, error: 'server_misconfigured' } (never echoes values);
 *   - OPTIONS and every non-POST method return 405 with Allow: POST before
 *     auth (no OPTIONS preflight, no CORS headers, no JWT/Bearer handling);
 *   - the x-cron-secret header must match in constant time, otherwise 401
 *     { ok: false, error: 'unauthorized' } before any handler work;
 *   - valid POST delegates once; thrown handler errors map to fixed JSON 500
 *     { ok: false, error: 'internal_error' } without raw error text.
 */

import { constantTimeEqualString } from './webhook-processor.ts';

export const CRON_SECRET_HEADER = 'x-cron-secret';

function cronJsonResponse(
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

export function isCronSecretConfigured(secret: unknown): boolean {
  return typeof secret === 'string' && secret.trim().length > 0;
}

export function cronMisconfiguredResponse(): Response {
  return cronJsonResponse(500, { ok: false, error: 'server_misconfigured' });
}

export function cronMethodNotAllowedResponse(): Response {
  return cronJsonResponse(
    405,
    { ok: false, error: 'method_not_allowed' },
    { Allow: 'POST' },
  );
}

export function cronUnauthorizedResponse(): Response {
  return cronJsonResponse(401, { ok: false, error: 'unauthorized' });
}

export function cronInternalErrorResponse(): Response {
  return cronJsonResponse(500, { ok: false, error: 'internal_error' });
}

export type CronGuardResult =
  | { ok: true }
  | { ok: false; response: Response };

export function guardCronRequest(
  request: Request,
  cronSecret: unknown,
): CronGuardResult {
  if (!isCronSecretConfigured(cronSecret)) {
    return { ok: false, response: cronMisconfiguredResponse() };
  }

  const method =
    request && typeof request.method === 'string'
      ? request.method.toUpperCase()
      : '';
  if (method !== 'POST') {
    return { ok: false, response: cronMethodNotAllowedResponse() };
  }

  let provided: string | null = null;
  try {
    provided = request.headers ? request.headers.get(CRON_SECRET_HEADER) : null;
  } catch {
    provided = null;
  }
  if (
    typeof provided !== 'string' ||
    !constantTimeEqualString(provided, cronSecret as string)
  ) {
    return { ok: false, response: cronUnauthorizedResponse() };
  }

  return { ok: true };
}

export function createJobCronHandler(deps: {
  cronSecret: string;
  handler: (request: Request) => Promise<Response> | Response;
}): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    try {
      const guard = guardCronRequest(request, deps ? deps.cronSecret : null);
      if (!guard.ok) return guard.response;

      if (!deps || typeof deps.handler !== 'function') {
        return cronInternalErrorResponse();
      }
      const response = await deps.handler(request);
      if (response instanceof Response) return response;
      return cronInternalErrorResponse();
    } catch {
      return cronInternalErrorResponse();
    }
  };
}
