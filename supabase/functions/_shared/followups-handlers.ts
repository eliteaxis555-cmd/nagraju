/**
 * Phase 7 follow-up HTTP handlers with injected auth, store and outbound ports
 * (FOLLOW-04, FOLLOW-05, FOLLOW-07, FOLLOW-08, UI-06, T-7-13..T-7-16).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports, no
 * environment reads, no network calls, no table access and no logging. Only
 * Web globals (Request, Response) are used so `node --test` runs this module
 * today and Deno runs it unchanged in the Edge entries.
 *
 * Fixed pipeline per handler:
 *   - OPTIONS returns 204 CORS preflight before the non-POST 405 check, with
 *     zero auth, body, store or outbound calls;
 *   - non-POST requests return 405 with Allow: POST;
 *   - authenticateDashboardRequest verifies the Bearer token, active profile
 *     and the admin/manager/agent role allowlist before any body read;
 *   - readJsonBody enforces the 64 KiB cap and a plain JSON object;
 *   - strict validators from followups-rules.ts reject unknown keys and bad
 *     types with mapped 400 errors and zero store calls;
 *   - exactly one store call runs with the verified profile id as actor;
 *   - known store failures map through mapFollowupFailure; success passes only
 *     a plain object with ok === true, else 500 invalid_response; throws
 *     become fixed 500 internal_error without echoing tokens or bodies.
 *
 * Call now sequencing: provider availability and outbound config are checked
 * before any claim; the atomic claim RPC runs next; the provider is called
 * once via the injected port; success is reported only after the dispatch
 * RPC succeeds. Provider failure records one failed dispatch (best effort)
 * and returns 502 provider_error. Record result is the staff-triggered result
 * capture path (no unattended outbound-result ingestion is claimed).
 */

import type { DashboardAuthAdapter, DashboardRole } from './dashboard-auth.ts';
import {
  authenticateDashboardRequest,
  jsonResponse,
  methodNotAllowed,
  preflightResponse,
  readJsonBody,
} from './dashboard-auth.ts';
import {
  mapFollowupFailure,
  validateFollowupCreateInput,
  validateFollowupUpdateInput,
  validateFollowupsCallInput,
} from './followups-rules.ts';
import { buildCallbackAgentVariables } from './outbound-sarvam.ts';
import { callbackWindowFromSettings, planAutoRetry } from './callback-scheduler.ts';

export type FollowupsStoreResult =
  | { ok: true; data: unknown }
  | { ok: false; error: string };

export interface CallbackResultInput {
  followup_id: string;
  connected: boolean;
  call_id?: string | null;
  outcome?: string | null;
  note?: string | null;
  retry_due_at?: string | null;
}

export type CallbackSettingsResult =
  | { ok: true; settings: Record<string, unknown> }
  | { ok: false; error: string };

export interface OutboundConfigLike {
  orgId?: unknown;
  workspaceId?: unknown;
  appId?: unknown;
  appVersion?: unknown;
  connectionId?: unknown;
  agentPhoneNumber?: unknown;
}

export type OutboundConfigReadResult =
  | { ok: true; configured: true; config: OutboundConfigLike }
  | { ok: true; configured: false; missing?: string[] }
  | { ok: false; error: string };

export interface FollowupsStore {
  createFollowup(actor: string, input: Record<string, unknown>): Promise<FollowupsStoreResult>;
  updateFollowup(
    actor: string,
    followupId: string,
    action: string,
    patch: Record<string, unknown>,
  ): Promise<FollowupsStoreResult>;
  claimCallNow(actor: string, followupId: string): Promise<FollowupsStoreResult>;
  recordCallbackDispatch(
    followupId: string,
    attemptId: string | null,
    ok: boolean,
    errorCode: string | null,
    retryDueAt: string | null,
  ): Promise<FollowupsStoreResult>;
  recordCallbackResult(actor: string, input: CallbackResultInput): Promise<FollowupsStoreResult>;
  getCallbackSettings(): Promise<CallbackSettingsResult>;
  getOutboundConfig(): Promise<OutboundConfigReadResult>;
}

export type PlaceCallbackResult =
  | { ok: true; attempt_id: string }
  | { ok: false; error: string };

export interface OutboundPort {
  available: boolean;
  placeCallback(input: Record<string, unknown>): Promise<PlaceCallbackResult>;
}

interface CreateHandlerDeps {
  auth: DashboardAuthAdapter;
  store: FollowupsStore;
}

interface CallHandlerDeps {
  auth: DashboardAuthAdapter;
  store: FollowupsStore;
  outbound: OutboundPort;
  now?: () => number;
}

const FOLLOWUP_ROLES: DashboardRole[] = ['admin', 'manager', 'agent'];

const FOLLOWUP_RESPONSE_FIELDS: string[] = [
  'id',
  'contact_id',
  'ticket_id',
  'kind',
  'status',
  'mode',
  'due_at',
  'requested_due_at',
  'adjusted',
  'needs_review',
  'attempts',
  'assigned_to',
  'created_at',
  'updated_at',
];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function invalidResponse(): Response {
  return jsonResponse(500, { ok: false, error: 'invalid_response' });
}

function internalError(): Response {
  return jsonResponse(500, { ok: false, error: 'internal_error' });
}

function allowlistedFollowup(raw: unknown): Record<string, unknown> | null {
  if (!isPlainObject(raw)) return null;
  const out: Record<string, unknown> = {};
  for (const field of FOLLOWUP_RESPONSE_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(raw, field)) {
      out[field] = raw[field];
    }
  }
  return out;
}

function isValidTimestamp(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length === 0) return false;
  return Number.isFinite(Date.parse(trimmed));
}

/**
 * Compute a retry due ISO timestamp from allowlisted callback_* settings and
 * the pure planner. Returns null when now is unavailable, the settings read
 * fails or the planner yields no positive finite instant.
 */
async function computeRetryDueAt(
  store: FollowupsStore,
  now: (() => number) | undefined,
): Promise<string | null> {
  try {
    if (typeof now !== 'function') return null;
    const nowMs = now();
    if (typeof nowMs !== 'number' || !Number.isFinite(nowMs)) return null;

    const settingsResult = await store.getCallbackSettings();
    if (
      !isPlainObject(settingsResult) ||
      settingsResult.ok !== true ||
      !isPlainObject(settingsResult.settings)
    ) {
      return null;
    }
    const settings = settingsResult.settings as Record<string, unknown>;
    const window = callbackWindowFromSettings(settings);
    const gapRaw = settings.callback_gap_minutes;
    const gapMinutes = typeof gapRaw === 'number' ? gapRaw : undefined;
    const plan = planAutoRetry({ nowMs, gapMinutes, window });
    if (
      !isPlainObject(plan) ||
      typeof plan.dueAtMs !== 'number' ||
      !Number.isFinite(plan.dueAtMs) ||
      plan.dueAtMs <= 0
    ) {
      return null;
    }
    const iso = new Date(plan.dueAtMs).toISOString();
    return isValidTimestamp(iso) ? iso : null;
  } catch {
    return null;
  }
}

async function callNow(
  profile: { id: string },
  followupId: string,
  deps: CallHandlerDeps,
): Promise<Response> {
  try {
    if (!deps.outbound || deps.outbound.available !== true) {
      return jsonResponse(409, { ok: false, error: 'provider_not_configured' });
    }

    let configResult: unknown;
    try {
      configResult = await deps.store.getOutboundConfig();
    } catch {
      configResult = null;
    }
    if (
      !isPlainObject(configResult) ||
      configResult.ok !== true ||
      configResult.configured !== true ||
      !isPlainObject(configResult.config)
    ) {
      return jsonResponse(409, { ok: false, error: 'provider_not_configured' });
    }
    const config = configResult.config as Record<string, unknown>;

    let claimResult: unknown;
    try {
      claimResult = await deps.store.claimCallNow(profile.id, followupId);
    } catch {
      return internalError();
    }
    if (!isPlainObject(claimResult)) return invalidResponse();
    if (claimResult.ok !== true) {
      if (claimResult.ok === false) return mapFollowupFailure(claimResult.error);
      return invalidResponse();
    }
    if (!isPlainObject(claimResult.data) || claimResult.data.ok !== true) {
      return invalidResponse();
    }
    const row = claimResult.data;

    const variables = buildCallbackAgentVariables({
      callerName: row.caller_name,
      previousSummary: row.previous_summary,
      requestedText: row.requested_text,
      ticketSummary: row.ticket_summary,
      sourceCallSummary: row.source_call_summary,
    });

    let placeResult: unknown;
    try {
      placeResult = await deps.outbound.placeCallback({
        orgId: config.orgId,
        workspaceId: config.workspaceId,
        appId: config.appId,
        appVersion: config.appVersion,
        connectionId: config.connectionId,
        agentPhoneNumber: config.agentPhoneNumber,
        userPhoneNumber: row.phone_e164,
        agentVariables: variables,
      });
    } catch {
      placeResult = { ok: false, error: 'provider_error' };
    }

    const placeOk =
      isPlainObject(placeResult) &&
      placeResult.ok === true &&
      typeof placeResult.attempt_id === 'string' &&
      placeResult.attempt_id.trim().length > 0;

    if (placeOk) {
      const attemptId = (placeResult as { attempt_id: string }).attempt_id;
      let dispatchResult: unknown;
      try {
        dispatchResult = await deps.store.recordCallbackDispatch(
          row.followup_id as string,
          attemptId,
          true,
          null,
          null,
        );
      } catch {
        return internalError();
      }
      if (!isPlainObject(dispatchResult)) return invalidResponse();
      if (dispatchResult.ok !== true) {
        if (dispatchResult.ok === false) return mapFollowupFailure(dispatchResult.error);
        return invalidResponse();
      }
      const dispatchData = dispatchResult.data;
      if (!isPlainObject(dispatchData) || dispatchData.ok !== true) {
        return invalidResponse();
      }
      return jsonResponse(200, {
        ok: true,
        action: 'call_now',
        followup_id: row.followup_id,
        status: dispatchData.status,
        dispatched: true,
      });
    }

    const retryDueAt = await computeRetryDueAt(deps.store, deps.now);
    try {
      await deps.store.recordCallbackDispatch(
        row.followup_id as string,
        null,
        false,
        'provider_error',
        retryDueAt,
      );
    } catch {
      // Best-effort failed-dispatch record; still return the honest provider error.
    }
    return jsonResponse(502, { ok: false, error: 'provider_error' });
  } catch {
    return internalError();
  }
}

async function recordResult(
  profile: { id: string },
  value: {
    followup_id: string;
    connected: boolean;
    call_id: string | null;
    outcome: string | null;
    note: string | null;
    retry_due_at: string | null;
  },
  deps: CallHandlerDeps,
): Promise<Response> {
  try {
    let retryDueAt: string | null = null;
    if (value.connected !== true) {
      if (value.retry_due_at !== null && value.retry_due_at !== undefined) {
        retryDueAt = value.retry_due_at;
      } else {
        retryDueAt = await computeRetryDueAt(deps.store, deps.now);
      }
    }

    let result: unknown;
    try {
      result = await deps.store.recordCallbackResult(profile.id, {
        followup_id: value.followup_id,
        connected: value.connected,
        call_id: value.call_id ?? null,
        outcome: value.outcome ?? null,
        note: value.note ?? null,
        retry_due_at: retryDueAt,
      });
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

    return jsonResponse(200, {
      ok: true,
      changed: data.changed === true,
      status: typeof data.status === 'string' ? data.status : null,
      ticket_updated: data.ticket_updated === true,
      ticket_id: typeof data.ticket_id === 'string' ? data.ticket_id : null,
      result_outcome: typeof data.result_outcome === 'string' ? data.result_outcome : null,
      notified: data.notified === true,
      next_due_at: typeof data.next_due_at === 'string' ? data.next_due_at : null,
      followup_id: value.followup_id,
    });
  } catch {
    return internalError();
  }
}

export function createFollowupsCreateHandler(
  deps: CreateHandlerDeps,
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
        roles: FOLLOWUP_ROLES,
      });
      if (!authResult.ok) return authResult.response;

      const bodyResult = await readJsonBody(request);
      if (!bodyResult.ok) return bodyResult.response;

      const validated = validateFollowupCreateInput(bodyResult.body);
      if (!validated.ok) return mapFollowupFailure(validated.error);

      let result: unknown;
      try {
        result = await deps.store.createFollowup(
          authResult.profile.id,
          validated.value as Record<string, unknown>,
        );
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
      return jsonResponse(200, {
        ok: true,
        created: data.created === true,
        followup: allowlistedFollowup(data.followup),
        superseded_count:
          typeof data.superseded_count === 'number' && Number.isFinite(data.superseded_count)
            ? data.superseded_count
            : 0,
      });
    } catch {
      return internalError();
    }
  };
}

export function createFollowupsUpdateHandler(
  deps: CreateHandlerDeps,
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
        roles: FOLLOWUP_ROLES,
      });
      if (!authResult.ok) return authResult.response;

      const bodyResult = await readJsonBody(request);
      if (!bodyResult.ok) return bodyResult.response;

      const validated = validateFollowupUpdateInput(bodyResult.body);
      if (!validated.ok) return mapFollowupFailure(validated.error);
      const value = validated.value as {
        followup_id: string;
        action: string;
        patch: Record<string, unknown>;
      };

      let result: unknown;
      try {
        result = await deps.store.updateFollowup(
          authResult.profile.id,
          value.followup_id,
          value.action,
          value.patch,
        );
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
      return jsonResponse(200, {
        ok: true,
        changed: data.changed === true,
        action: typeof data.action === 'string' ? data.action : value.action,
        followup: allowlistedFollowup(data.followup),
      });
    } catch {
      return internalError();
    }
  };
}

export function createFollowupsCallHandler(
  deps: CallHandlerDeps,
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
        roles: FOLLOWUP_ROLES,
      });
      if (!authResult.ok) return authResult.response;

      const bodyResult = await readJsonBody(request);
      if (!bodyResult.ok) return bodyResult.response;

      const validated = validateFollowupsCallInput(bodyResult.body);
      if (!validated.ok) return mapFollowupFailure(validated.error);
      const value = validated.value as Record<string, unknown>;
      const followupId = value.followup_id as string;
      const action = value.action as string;

      if (action === 'call_now') {
        return callNow(authResult.profile, followupId, deps);
      }
      return recordResult(
        authResult.profile,
        {
          followup_id: followupId,
          connected: value.connected === true,
          call_id: (value.call_id ?? null) as string | null,
          outcome: (value.outcome ?? null) as string | null,
          note: (value.note ?? null) as string | null,
          retry_due_at: (value.retry_due_at ?? null) as string | null,
        },
        deps,
      );
    } catch {
      return internalError();
    }
  };
}
