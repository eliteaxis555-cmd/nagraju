/**
 * Phase 7 transfer-settings-update HTTP handler with injected auth and store
 * ports (FOLLOW-01, FOLLOW-02, UI-06, T-7-13, T-7-15, T-7-16).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports, no
 * environment reads, no network calls, no table access and no logging. Only
 * Web globals (Request, Response) are used so `node --test` runs this module
 * today and Deno runs it unchanged in the Edge entry.
 *
 * Pipeline (fixed order):
 *   - OPTIONS returns 204 CORS preflight before the non-POST 405 check, with
 *     zero auth, body or store calls;
 *   - non-POST requests return 405 with Allow: POST;
 *   - authenticateDashboardRequest verifies the Bearer token, active profile
 *     and the admin/manager-only role allowlist before any body read;
 *   - readJsonBody enforces the 64 KiB cap and a plain JSON object;
 *   - the outer body must be exactly `{patch}` with a plain-object patch;
 *     validateTransferSettingsPatch validates and normalises the patch;
 *   - one store.updateTransferSettings(verified profile id, patch) call runs;
 *   - store failures map through mapFollowupFailure; success passes only a
 *     plain object with ok === true, else 500 invalid_response;
 *   - the response allowlists only `{ok, changed, changed_fields}` (field names
 *     only, never transfer number/hours/settings values); throws become fixed
 *     500 internal_error without echoing tokens, bodies or raw database text.
 */

import type { DashboardAuthAdapter, DashboardRole } from './dashboard-auth.ts';
import {
  authenticateDashboardRequest,
  jsonResponse,
  methodNotAllowed,
  preflightResponse,
  readJsonBody,
} from './dashboard-auth.ts';
import { mapFollowupFailure, validateTransferSettingsPatch } from './followups-rules.ts';

export type TransferSettingsStoreResult =
  | { ok: true; data: unknown }
  | { ok: false; error: string };

export interface TransferSettingsStore {
  updateTransferSettings(
    actor: string,
    patch: Record<string, unknown>,
  ): Promise<TransferSettingsStoreResult>;
}

interface TransferHandlerDeps {
  auth: DashboardAuthAdapter;
  store: TransferSettingsStore;
}

const TRANSFER_ROLES: DashboardRole[] = ['admin', 'manager'];

const TRANSFER_FIELD_NAMES: string[] = [
  'transfer_enabled',
  'transfer_number',
  'transfer_start',
  'transfer_end',
  'transfer_days',
  'large_order_rule_confirmed',
];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasOwn(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function invalidRequest(): Response {
  return jsonResponse(400, { ok: false, error: 'invalid_request' });
}

function invalidPayload(): Response {
  return jsonResponse(400, { ok: false, error: 'invalid_payload' });
}

function invalidResponse(): Response {
  return jsonResponse(500, { ok: false, error: 'invalid_response' });
}

function internalError(): Response {
  return jsonResponse(500, { ok: false, error: 'internal_error' });
}

export function createTransferSettingsUpdateHandler(
  deps: TransferHandlerDeps,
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
        roles: TRANSFER_ROLES,
      });
      if (!authResult.ok) return authResult.response;

      const bodyResult = await readJsonBody(request);
      if (!bodyResult.ok) return bodyResult.response;
      const body = bodyResult.body;

      const keys = Object.keys(body);
      if (keys.length !== 1 || keys[0] !== 'patch' || !hasOwn(body, 'patch')) {
        return invalidRequest();
      }
      const rawPatch = body.patch;
      if (!isPlainObject(rawPatch)) return invalidRequest();

      const validated = validateTransferSettingsPatch(rawPatch);
      if (!validated.ok) return invalidPayload();
      const patch = validated.value as Record<string, unknown>;

      let result: unknown;
      try {
        result = await deps.store.updateTransferSettings(authResult.profile.id, patch);
      } catch {
        return internalError();
      }
      if (!isPlainObject(result)) return invalidResponse();
      if (result.ok !== true) {
        if (result.ok === false) return mapFollowupFailure(result.error);
        return invalidResponse();
      }
      const data = result.data;
      if (!isPlainObject(data) || data.ok !== true) {
        return invalidResponse();
      }

      const changedFields: string[] = [];
      if (Array.isArray(data.changed_fields)) {
        for (const field of data.changed_fields) {
          if (typeof field === 'string' && TRANSFER_FIELD_NAMES.includes(field)) {
            if (!changedFields.includes(field)) changedFields.push(field);
          }
        }
      }

      return jsonResponse(200, {
        ok: true,
        changed: data.changed === true,
        changed_fields: changedFields,
      });
    } catch {
      return internalError();
    }
  };
}
