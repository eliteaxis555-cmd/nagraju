/**
 * Phase 8 browser-facing report HTTP handlers (UI-12, PIPE-15, OPS-03,
 * SEC-03, T-8-13..T-8-16).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports, no
 * environment reads, no network calls and no logging. Only Web globals
 * (Request, Response, Headers) are used so `node --test` runs this module and
 * Deno runs it unchanged in the Edge entries.
 *
 * Fixed pipeline per request:
 *   - OPTIONS returns 204 CORS preflight before the non-POST 405 check, with
 *     zero auth, body or store calls;
 *   - non-POST requests return 405 with Allow: POST;
 *   - authenticateDashboardRequest verifies the Bearer token, active profile
 *     and role allowlist before any body read (manager/map roles are fixed in
 *     report-rules.ts: report-capacity denies agent with 403 before any store
 *     call; the other five reports allow all four active roles);
 *   - readJsonBody enforces the 64 KiB cap and a plain JSON object;
 *   - validateReportRangeInput requires exactly `{ from, to }` with real
 *     YYYY-MM-DD dates, from on or before to and a range of at most 366 days;
 *   - one store call runs with the report name and normalized range;
 *   - store failures map to fixed safe 400/403/500 codes; success responses
 *     are allowlisted and role-stripped before returning `{ ok: true, ... }`.
 *     No phone numbers, transcripts, raw payloads, provider cost or margin
 *     fields, tokens, request bodies or raw database text ever appear.
 */

import type { DashboardAuthAdapter, DashboardRole } from './dashboard-auth.ts';
import {
  authenticateDashboardRequest,
  jsonResponse,
  methodNotAllowed,
  preflightResponse,
  readJsonBody,
} from './dashboard-auth.ts';
import type { ReportName } from './report-rules.ts';
import {
  REPORT_ALLOWED_ROLES,
  mapReportError,
  stripReportForRole,
  validateReportRangeInput,
} from './report-rules.ts';

export type ReportStoreResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string };

export interface ReportStore {
  getReport(
    report: ReportName,
    from: string,
    to: string,
  ): Promise<ReportStoreResult> | ReportStoreResult;
}

export interface ReportHandlerDeps {
  report: ReportName;
  auth: DashboardAuthAdapter;
  store: ReportStore;
  now?: () => unknown;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function internalError(): Response {
  return jsonResponse(500, { ok: false, error: 'internal_error' });
}

export function createReportHandler(
  deps: ReportHandlerDeps,
): (request: Request) => Promise<Response> {
  const safeDeps: Record<string, unknown> = isPlainObject(deps) ? deps : {};
  const reportName = typeof safeDeps.report === 'string' ? safeDeps.report : '';
  const roles: DashboardRole[] =
    (REPORT_ALLOWED_ROLES as Record<string, DashboardRole[] | undefined>)[reportName] ?? [];
  const auth = safeDeps.auth as DashboardAuthAdapter;
  const store = safeDeps.store as ReportStore;

  return async function reportHandler(request: Request): Promise<Response> {
    try {
      if (request && request.method === 'OPTIONS') {
        return preflightResponse(['POST']);
      }
      if (!request || request.method !== 'POST') {
        return methodNotAllowed(['POST']);
      }
      if (
        roles.length === 0 ||
        !auth ||
        typeof auth.verifyAccessToken !== 'function' ||
        !store ||
        typeof store.getReport !== 'function'
      ) {
        return internalError();
      }

      const authResult = await authenticateDashboardRequest(request, { auth, roles });
      if (!authResult.ok) return authResult.response;

      const bodyResult = await readJsonBody(request);
      if (!bodyResult.ok) return bodyResult.response;

      const validated = validateReportRangeInput(bodyResult.body);
      if (!validated.ok) return mapReportError(validated.error);

      let result: unknown;
      try {
        result = await store.getReport(
          reportName as ReportName,
          validated.value.from,
          validated.value.to,
        );
      } catch {
        return internalError();
      }
      if (!isPlainObject(result)) return internalError();
      if (result.ok !== true) {
        if (result.ok === false) return mapReportError(result.error);
        return internalError();
      }

      const stripped = stripReportForRole(
        reportName,
        authResult.profile.role,
        result.data,
      );
      if (stripped === null) return internalError();

      const responseBody: Record<string, unknown> = { ok: true, ...stripped };
      return jsonResponse(200, responseBody);
    } catch {
      return internalError();
    }
  };
}
