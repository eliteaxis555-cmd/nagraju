/**
 * Phase 8 browser-facing wallet-summary and wallet-topup HTTP handlers
 * (WALLET-01, WALLET-03, WALLET-04, UI-11, SEC-03, SEC-04, T-8-01..T-8-04).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports, no
 * environment reads, no network calls and no logging. Only Web globals
 * (Request, Response, Headers) are used so `node --test` runs this module and
 * Deno runs it unchanged in the Edge entries.
 *
 * Pipeline (fixed order):
 *   - OPTIONS returns 204 CORS preflight before the non-POST 405 check, with
 *     zero auth, body or store calls;
 *   - non-POST requests return 405 with Allow: POST;
 *   - authenticateDashboardRequest verifies the Bearer token, active profile
 *     and role allowlist before any body read (all four active roles for
 *     wallet-summary; admin only for wallet-topup);
 *   - readJsonBody enforces the 64 KiB cap and a plain JSON object;
 *   - wallet-summary requires exactly `{}`; wallet-topup requires the strict
 *     allowlisted {amount, gst_amount, reference, note, idempotency_key} body
 *     validated by wallet-rules.ts;
 *   - one store call runs (getWalletSummary with the injected clock or
 *     recordTopup with the verified profile id - never a request actor);
 *   - store failures map to fixed safe 400/403/500 codes; success shapes pass
 *     through the allowlisting shapers and never echo raw database text,
 *     tokens, bodies, PII, provider cost or margin fields.
 */

import type { DashboardAuthAdapter } from './dashboard-auth.ts';
import {
  authenticateDashboardRequest,
  jsonResponse,
  methodNotAllowed,
  preflightResponse,
  readJsonBody,
} from './dashboard-auth.ts';
import {
  WALLET_SUMMARY_ROLES,
  WALLET_TOPUP_ROLES,
  mapWalletFailure,
  shapeWalletSummaryResult,
  shapeWalletTopupResult,
  validateWalletSummaryBody,
  validateWalletTopupBody,
} from './wallet-rules.ts';

export type WalletStoreResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string };

export interface WalletStore {
  getWalletSummary(nowIso: string): Promise<WalletStoreResult>;
  recordTopup(actor: string, payload: Record<string, unknown>): Promise<WalletStoreResult>;
}

interface WalletHandlerDeps {
  auth: DashboardAuthAdapter;
  store: WalletStore;
  now?: () => string | Date;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function internalError(): Response {
  return jsonResponse(500, { ok: false, error: 'internal_error' });
}

function invalidError(): Response {
  return jsonResponse(400, { ok: false, error: 'invalid_payload' });
}

function invalidResponse(): Response {
  return jsonResponse(500, { ok: false, error: 'invalid_response' });
}

function failureResponse(error: unknown): Response {
  const mapped = mapWalletFailure(error);
  return jsonResponse(mapped.status, { ok: false, error: mapped.code });
}

function resolveNow(now: (() => string | Date) | undefined): string {
  try {
    if (typeof now === 'function') {
      const value = now();
      if (value instanceof Date) {
        const ms = value.getTime();
        if (Number.isFinite(ms)) return new Date(ms).toISOString();
      } else if (typeof value === 'string' && value.trim().length > 0) {
        return value.trim();
      }
    }
  } catch {
    // Fall through to the current clock.
  }
  return new Date().toISOString();
}

export function createWalletSummaryHandler(
  deps: WalletHandlerDeps,
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    try {
      if (request && request.method === 'OPTIONS') {
        return preflightResponse(['POST']);
      }
      if (!request || request.method !== 'POST') {
        return methodNotAllowed(['POST']);
      }

      const authResult = await authenticateDashboardRequest(request, {
        auth: deps.auth,
        roles: WALLET_SUMMARY_ROLES,
      });
      if (!authResult.ok) return authResult.response;

      const bodyResult = await readJsonBody(request);
      if (!bodyResult.ok) return bodyResult.response;
      const bodyCheck = validateWalletSummaryBody(bodyResult.body);
      if (!bodyCheck.ok) return invalidError();

      const nowIso = resolveNow(deps.now);
      let result: unknown;
      try {
        result = await deps.store.getWalletSummary(nowIso);
      } catch {
        return internalError();
      }
      if (!isPlainObject(result)) return invalidResponse();
      if (result.ok !== true) {
        if (result.ok === false) return failureResponse(result.error);
        return invalidResponse();
      }

      const shaped = shapeWalletSummaryResult(result.data);
      if (!shaped.ok) return invalidResponse();
      return jsonResponse(200, shaped.data);
    } catch {
      return internalError();
    }
  };
}

export function createWalletTopupHandler(
  deps: WalletHandlerDeps,
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    try {
      if (request && request.method === 'OPTIONS') {
        return preflightResponse(['POST']);
      }
      if (!request || request.method !== 'POST') {
        return methodNotAllowed(['POST']);
      }

      const authResult = await authenticateDashboardRequest(request, {
        auth: deps.auth,
        roles: WALLET_TOPUP_ROLES,
      });
      if (!authResult.ok) return authResult.response;

      const bodyResult = await readJsonBody(request);
      if (!bodyResult.ok) return bodyResult.response;
      const validated = validateWalletTopupBody(bodyResult.body);
      if (!validated.ok) {
        return jsonResponse(400, { ok: false, error: validated.error });
      }

      const payload: Record<string, unknown> = {
        amount: validated.payload.amount,
        gst_amount: validated.payload.gst_amount,
        reference: validated.payload.reference,
        note: validated.payload.note,
        idempotency_key: validated.payload.idempotency_key,
      };

      let result: unknown;
      try {
        result = await deps.store.recordTopup(authResult.profile.id, payload);
      } catch {
        return internalError();
      }
      if (!isPlainObject(result)) return invalidResponse();
      if (result.ok !== true) {
        if (result.ok === false) return failureResponse(result.error);
        return invalidResponse();
      }

      const shaped = shapeWalletTopupResult(result.data);
      if (!shaped.ok) return invalidResponse();
      return jsonResponse(200, shaped.data);
    } catch {
      return internalError();
    }
  };
}
