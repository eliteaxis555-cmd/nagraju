/**
 * On-demand call audio stream handler (Phase 5, PRIV-02, UI-03, UI-14,
 * T-5-22..T-5-25).
 *
 * Deno-agnostic and Node-testable: Web globals (Request, Response, URL) and
 * erasable TypeScript only. No environment reads, no logging, no direct
 * network calls and no table access live here; auth, call lookup and the
 * shared Sarvam transport are injected.
 *
 * Rules:
 *   - a missing/blank configured Sarvam API key returns a constant 500
 *     server_misconfigured response before any auth or lookup;
 *   - only GET is allowed (405 with Allow: GET otherwise);
 *   - the request must authenticate through the shared dashboard helper with
 *     an active admin, manager or agent profile before any lookup; other or
 *     inactive roles are denied and unauthenticated requests get 401;
 *   - the query parameter call_id must look like a UUID (400 invalid_request);
 *   - the store is called once for that call id; missing calls return 404
 *     call_not_found and store failures become a sanitised 500 internal_error;
 *   - the call's interaction_id, agent Sarvam app id and settings org/workspace
 *     are required; if any is absent the response is 404 recording_unavailable
 *     and no upstream request is made;
 *   - the recordings path encodes each identifier segment and URL-encodes the
 *     whole interaction_id (its slash becomes %2F), then calls the shared
 *     streaming transport exactly once;
 *   - a 2xx stream body is passed straight into a 200 Response with
 *     no-store/nosniff headers and never read or buffered here; nothing is
 *     persisted by the dashboard;
 *   - upstream 404 maps to 404 recording_unavailable and every other upstream
 *     failure maps to 502 recording_upstream_failed; errors and responses
 *     never contain the API key, interaction_id, URL, upstream body text or
 *     raw error messages.
 */

import type { DashboardAuthAdapter } from './dashboard-auth.ts';
import {
  authenticateDashboardRequest,
  DASHBOARD_CORS_ALLOW_ORIGIN,
  jsonResponse,
  methodNotAllowed,
  preflightResponse,
} from './dashboard-auth.ts';
import type { SarvamFetchLike, SarvamStreamResult } from './sarvam.ts';
import { buildInteractionPath, SarvamError, sarvamStreamRequest } from './sarvam.ts';

export interface RecordingStore {
  getCallForAudio(callId: string): Promise<
    | {
        ok: true;
        call: { id: string; interaction_id: string | null; app_id: string | null };
        settings: { sarvam_org_id: string | null; sarvam_workspace_id: string | null };
      }
    | { ok: false; error: string }
  >;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function trimmedText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function createRecordingStreamHandler(deps: {
  auth: DashboardAuthAdapter;
  store: RecordingStore;
  sarvamApiKey: string;
  fetchImpl?: unknown;
  timeoutMs?: number;
}): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    if (request && request.method === 'OPTIONS') {
      return preflightResponse(['GET']);
    }

    if (typeof deps.sarvamApiKey !== 'string' || deps.sarvamApiKey.trim().length === 0) {
      return jsonResponse(500, { ok: false, error: 'server_misconfigured' });
    }

    if (!request || request.method !== 'GET') {
      return methodNotAllowed(['GET']);
    }

    const authResult = await authenticateDashboardRequest(request, {
      auth: deps.auth,
      roles: ['admin', 'manager', 'agent'],
    });
    if (!authResult.ok) {
      return authResult.response;
    }

    let callId = '';
    try {
      const url = new URL(request.url);
      callId = (url.searchParams.get('call_id') ?? '').trim();
    } catch {
      return jsonResponse(400, { ok: false, error: 'invalid_request' });
    }
    if (!UUID_RE.test(callId)) {
      return jsonResponse(400, { ok: false, error: 'invalid_request' });
    }

    let storeResult: unknown;
    try {
      storeResult = await deps.store.getCallForAudio(callId);
    } catch {
      return jsonResponse(500, { ok: false, error: 'internal_error' });
    }
    if (!isPlainObject(storeResult)) {
      return jsonResponse(500, { ok: false, error: 'internal_error' });
    }
    if (storeResult.ok !== true) {
      if (storeResult.error === 'call_not_found') {
        return jsonResponse(404, { ok: false, error: 'call_not_found' });
      }
      return jsonResponse(500, { ok: false, error: 'internal_error' });
    }

    const call = isPlainObject(storeResult.call) ? storeResult.call : null;
    const settings = isPlainObject(storeResult.settings) ? storeResult.settings : null;
    const interactionId = call ? trimmedText(call.interaction_id) : '';
    const appId = call ? trimmedText(call.app_id) : '';
    const orgId = settings ? trimmedText(settings.sarvam_org_id) : '';
    const workspaceId = settings ? trimmedText(settings.sarvam_workspace_id) : '';
    if (
      interactionId.length === 0 ||
      appId.length === 0 ||
      orgId.length === 0 ||
      workspaceId.length === 0
    ) {
      return jsonResponse(404, { ok: false, error: 'recording_unavailable' });
    }

    const path =
      `/api/analytics/v1/${encodeURIComponent(orgId)}/${encodeURIComponent(workspaceId)}/` +
      `${encodeURIComponent(appId)}/recordings/${buildInteractionPath(interactionId)}`;

    let streamResult: SarvamStreamResult;
    try {
      streamResult = await sarvamStreamRequest('GET', path, deps.sarvamApiKey, {
        fetchImpl: deps.fetchImpl as SarvamFetchLike | undefined,
        timeoutMs: deps.timeoutMs,
      });
    } catch (err) {
      if (err instanceof SarvamError && err.status === 404) {
        return jsonResponse(404, { ok: false, error: 'recording_unavailable' });
      }
      return jsonResponse(502, { ok: false, error: 'recording_upstream_failed' });
    }

    if (!streamResult || typeof streamResult !== 'object') {
      return jsonResponse(502, { ok: false, error: 'recording_upstream_failed' });
    }
    if (streamResult.body === null || streamResult.body === undefined) {
      return jsonResponse(404, { ok: false, error: 'recording_unavailable' });
    }
    const contentType = trimmedText(streamResult.contentType) || 'audio/wav';

    return new Response(streamResult.body as BodyInit, {
      status: 200,
      headers: {
        'content-type': contentType,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'access-control-allow-origin': DASHBOARD_CORS_ALLOW_ORIGIN,
      },
    });
  };
}
