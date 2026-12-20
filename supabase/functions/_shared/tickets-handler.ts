/**
 * Ticket update HTTP handler with an injected auth adapter and store port
 * (Phase 5, UI-05, UI-14, TICKET-05, TICKET-08, T-5-18..T-5-20).
 *
 * Node-testable and Deno-agnostic: Request/Response and plain TypeScript only,
 * no environment reads, no network calls, no table access, no logging.
 *
 * Pipeline:
 *   - non-POST requests return 405 with Allow: POST before any other work;
 *   - authenticateDashboardRequest checks the Bearer token, active profile and
 *     admin/manager/agent role (viewer is rejected with 403) before the body
 *     or store is touched; the assigned-agent restriction is enforced by the
 *     migration 013 RPC and surfaced through store error forbidden_actor;
 *   - readJsonBody enforces the 64 KiB plain-object JSON body cap;
 *   - the body must contain only ticket_id (UUID) and a non-empty patch plain
 *     object whose keys are limited to status, outcome, resolution_note and
 *     note (any assignment, priority or unknown key is rejected before the
 *     store, because assignment and reassign controls are deferred out of
 *     Phase 5);
 *   - only provided patch keys are normalised and passed through to a single
 *     store.updateTicket(verifiedActor, ticketId, patchOut) call;
 *   - transition graphs, estimate-close rules and the outcome/resolution_note
 *     closed-estimate-only scope guard stay in migration 013 SQL;
 *   - store failures map through mapStoreFailure; success passes through only
 *     a plain-object RPC result with ok === true, otherwise 500
 *     invalid_response; thrown errors return 500 internal_error.
 *
 * No token, request body, caller/ticket PII or raw store/database error text
 * is ever logged or returned. The actor always comes from the verified token
 * profile, never from the request body.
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

export interface TicketsStore {
  updateTicket(
    actor: string,
    ticketId: string,
    patch: Record<string, unknown>,
  ): Promise<{ ok: true; data: unknown } | { ok: false; error: string }>;
}

const BODY_KEYS = ['ticket_id', 'patch'];
const PATCH_KEYS = ['status', 'outcome', 'resolution_note', 'note'];
const ALLOWED_STATUSES = ['open', 'in_progress', 'waiting_customer', 'resolved', 'closed'];
const ALLOWED_OUTCOMES = ['won', 'lost', 'no_response'];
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

export function createTicketsUpdateHandler(deps: {
  auth: DashboardAuthAdapter;
  store: TicketsStore;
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
      if (!BODY_KEYS.includes(key)) return invalidRequest();
    }

    const ticketId = body.ticket_id;
    if (typeof ticketId !== 'string' || !UUID_RE.test(ticketId)) {
      return invalidRequest();
    }

    const patch = body.patch;
    if (!isPlainObject(patch) || Object.keys(patch).length === 0) {
      return invalidRequest();
    }
    for (const key of Object.keys(patch)) {
      if (!PATCH_KEYS.includes(key)) return invalidRequest();
    }

    const patchOut: Record<string, unknown> = {};

    if (hasOwn(patch, 'status')) {
      if (typeof patch.status !== 'string') return invalidRequest();
      const status = patch.status.trim().toLowerCase();
      if (!ALLOWED_STATUSES.includes(status)) return invalidRequest();
      patchOut.status = status;
    }

    if (hasOwn(patch, 'outcome')) {
      if (patch.outcome === null) {
        patchOut.outcome = null;
      } else if (typeof patch.outcome === 'string') {
        const outcome = patch.outcome.trim().toLowerCase();
        if (!ALLOWED_OUTCOMES.includes(outcome)) return invalidRequest();
        patchOut.outcome = outcome;
      } else {
        return invalidRequest();
      }
    }

    if (hasOwn(patch, 'resolution_note')) {
      if (patch.resolution_note === null) {
        patchOut.resolution_note = null;
      } else if (typeof patch.resolution_note === 'string') {
        const resolutionNote = patch.resolution_note.trim();
        if (resolutionNote.length > 2000) return invalidRequest();
        patchOut.resolution_note = resolutionNote === '' ? null : resolutionNote;
      } else {
        return invalidRequest();
      }
    }

    if (hasOwn(patch, 'note')) {
      if (typeof patch.note !== 'string') return invalidRequest();
      const note = patch.note.trim();
      if (note.length < 1 || note.length > 2000) return invalidRequest();
      patchOut.note = note;
    }

    if (Object.keys(patchOut).length === 0) return invalidRequest();

    return runStore(() =>
      deps.store.updateTicket(authResult.profile.id, ticketId, patchOut),
    );
  };
}
