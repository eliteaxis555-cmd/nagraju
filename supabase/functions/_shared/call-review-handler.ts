/**
 * Call review HTTP handler with an injected auth adapter and store port
 * (Phase 5, UI-03, UI-14, CALLER-06, T-5-18..T-5-20).
 *
 * Node-testable and Deno-agnostic: Request/Response and plain TypeScript only,
 * no environment reads, no network calls, no table access, no logging.
 *
 * Pipeline:
 *   - non-POST requests return 405 with Allow: POST before further work;
 *   - authenticateDashboardRequest checks the Bearer token, active profile and
 *     admin/manager/agent role (viewer is rejected with 403) before the body
 *     or store is touched;
 *   - readJsonBody enforces the 64 KiB plain-object JSON body cap;
 *   - strict key/type validation builds one CallReviewInput for a single
 *     store.reviewCall(verifiedActor, callId, input) call;
 *   - outcome corrections use the Phase 2 output-variable allowlist imported
 *     from agent-variables.ts (never re-declared here);
 *   - store failures map through mapStoreFailure; success passes through only
 *     a plain-object RPC result with ok === true, else 500 invalid_response;
 *     thrown errors return 500 internal_error.
 *
 * No token, request body, caller data or raw store/database error text is
 * ever logged or returned.
 */

import type { DashboardAuthAdapter } from './dashboard-auth.ts';
import {
  authenticateDashboardRequest,
  jsonResponse,
  mapStoreFailure,
  methodNotAllowed,
  preflightResponse,
  readJsonBody,
} from './dashboard-auth.ts';
import { OUTPUT_VARIABLE_ENUMS } from './agent-variables.ts';

export type CallReviewAction = 'correct_outcome' | 'transfer_answered' | 'star' | 'unstar';

export interface CallReviewInput {
  action: CallReviewAction;
  outcome: string | null;
  transfer_answered: boolean | null;
  reason: string | null;
}

export interface CallReviewStore {
  reviewCall(
    actor: string,
    callId: string,
    input: CallReviewInput,
  ): Promise<{ ok: true; data: unknown } | { ok: false; error: string }>;
}

const ALLOWED_KEYS = ['call_id', 'action', 'outcome', 'transfer_answered', 'reason'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type StoreResult = { ok: true; data: unknown } | { ok: false; error: string };

function invalidRequest(): Response {
  return jsonResponse(400, { ok: false, error: 'invalid_request' });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasOwn(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

async function runStore(call: () => Promise<StoreResult>): Promise<Response> {
  let result: unknown;
  try {
    result = await call();
  } catch {
    return jsonResponse(500, { ok: false, error: 'internal_error' });
  }
  if (!isPlainObject(result)) {
    return mapStoreFailure(undefined);
  }
  if (result.ok !== true) {
    return mapStoreFailure(result.error);
  }
  const data = result.data;
  if (!isPlainObject(data) || data.ok !== true) {
    return jsonResponse(500, { ok: false, error: 'invalid_response' });
  }
  return jsonResponse(200, data);
}

export function createCallReviewHandler(deps: {
  auth: DashboardAuthAdapter;
  store: CallReviewStore;
}): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    if (request && request.method === 'OPTIONS') {
      return preflightResponse(['POST']);
    }
    if (!request || request.method !== 'POST') {
      return methodNotAllowed(['POST']);
    }

    const authResult = await authenticateDashboardRequest(request, {
      auth: deps.auth,
      roles: ['admin', 'manager', 'agent'],
    });
    if (!authResult.ok) return authResult.response;

    const bodyResult = await readJsonBody(request);
    if (!bodyResult.ok) return bodyResult.response;
    const body = bodyResult.body;

    for (const key of Object.keys(body)) {
      if (!ALLOWED_KEYS.includes(key)) return invalidRequest();
    }

    const callId = body.call_id;
    if (typeof callId !== 'string' || !UUID_RE.test(callId)) {
      return invalidRequest();
    }

    if (typeof body.action !== 'string') return invalidRequest();
    const action = body.action.trim();
    if (
      action !== 'correct_outcome' &&
      action !== 'transfer_answered' &&
      action !== 'star' &&
      action !== 'unstar'
    ) {
      return invalidRequest();
    }

    let reason: string | null = null;
    if (hasOwn(body, 'reason') && body.reason !== null) {
      if (typeof body.reason !== 'string') return invalidRequest();
      const trimmedReason = body.reason.trim();
      if (trimmedReason.length > 500) return invalidRequest();
      reason = trimmedReason === '' ? null : trimmedReason;
    }

    const outcomeValue = hasOwn(body, 'outcome') ? body.outcome : null;
    const transferValue = hasOwn(body, 'transfer_answered')
      ? body.transfer_answered
      : null;

    let input: CallReviewInput;
    if (action === 'correct_outcome') {
      if (!hasOwn(body, 'outcome') || typeof body.outcome !== 'string') {
        return invalidRequest();
      }
      if (transferValue !== null) return invalidRequest();
      const normalisedOutcome = body.outcome.trim().toLowerCase();
      if (!OUTPUT_VARIABLE_ENUMS.call_outcome.includes(normalisedOutcome)) {
        return invalidRequest();
      }
      input = {
        action: 'correct_outcome',
        outcome: normalisedOutcome,
        transfer_answered: null,
        reason,
      };
    } else if (action === 'transfer_answered') {
      if (outcomeValue !== null) return invalidRequest();
      if (typeof body.transfer_answered !== 'boolean') return invalidRequest();
      input = {
        action: 'transfer_answered',
        outcome: null,
        transfer_answered: body.transfer_answered,
        reason,
      };
    } else {
      if (outcomeValue !== null || transferValue !== null) return invalidRequest();
      input = {
        action: action === 'star' ? 'star' : 'unstar',
        outcome: null,
        transfer_answered: null,
        reason,
      };
    }

    return runStore(() =>
      deps.store.reviewCall(authResult.profile.id, callId, input),
    );
  };
}
