/**
 * Phase 7 Sarvam instant-outbound port and pure payload builders
 * (FOLLOW-07, FOLLOW-08, AGENT-16, PRIV-04, WALLET-02, T-7-09, T-7-10).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports, no
 * environment reads, no direct network calls, no logging and no table access.
 * Every provider call goes through the shared `sarvamRequest` transport in
 * `./sarvam.ts` (15 second default timeout, X-API-Key header, relative
 * https://apps.sarvam.ai paths only).
 *
 * Safety contract:
 *   - `outboundsPath` mirrors the verified S8 instant-outbound path and returns
 *     null for blank/non-string org or workspace (the port maps null to
 *     `invalid_request` before any network call);
 *   - `buildOutboundBody` validates app id, connection id, positive integer app
 *     version, trimmed E.164 agent/user phones and a plain agent-variables
 *     object whose values are all strings; it emits only the documented
 *     `app_config` + `user_config` keys and never an inline `webhook_config`;
 *   - `buildCallbackAgentVariables` emits exactly the five callback variables
 *     (caller_name, previous_summary, callback_time_text, call_type='callback',
 *     ticket_reason), collapsing whitespace and applying fixed caps, using the
 *     ticket summary before the source-call summary;
 *   - `parseOutboundResponse` reads only `attempt_id` from the response;
 *   - `createSarvamOutboundPort(...).placeCallback` calls `sarvamRequest` with
 *     POST and no retry flag, so the provider create is a single attempt
 *     (no blind create retry per AGENT-16/S8). Unavailable or invalid
 *     inputs make zero provider calls. Provider failures map to fixed safe
 *     error codes (`provider_not_configured`, `invalid_request`,
 *     `provider_error`) and never return, log or embed the API key, phone
 *     numbers, caller name/summary or raw response body; a missing/blank
 *     attempt_id is `provider_error`, never an invented id.
 */

import { sarvamRequest } from './sarvam.ts';
import type { SarvamFetchLike } from './sarvam.ts';

export const OUTBOUNDS_PATH_PREFIX = '/api/outbounds/v1/orgs';

const E164_RE = /^\+[1-9][0-9]{7,14}$/;

export interface OutboundBodyInput {
  appId?: unknown;
  appVersion?: unknown;
  connectionId?: unknown;
  agentPhoneNumber?: unknown;
  userPhoneNumber?: unknown;
  agentVariables?: unknown;
}

export interface OutboundRequestBody {
  app_config: {
    app_id: string;
    app_version: number;
    connection_config: {
      connection_id: string;
      agent_phone_number: string;
    };
    agent_variables: Record<string, string>;
  };
  user_config: {
    user_phone_number: string;
  };
}

export interface CallbackAgentVariablesInput {
  callerName?: unknown;
  previousSummary?: unknown;
  requestedText?: unknown;
  ticketSummary?: unknown;
  sourceCallSummary?: unknown;
}

export interface CallbackAgentVariables {
  caller_name: string;
  previous_summary: string;
  callback_time_text: string;
  call_type: 'callback';
  ticket_reason: string;
}

export interface OutboundPlaceInput {
  orgId?: unknown;
  workspaceId?: unknown;
  appId?: unknown;
  appVersion?: unknown;
  connectionId?: unknown;
  agentPhoneNumber?: unknown;
  userPhoneNumber?: unknown;
  agentVariables?: unknown;
}

export type OutboundPlaceResult =
  | { ok: true; attempt_id: string }
  | {
      ok: false;
      error: 'provider_not_configured' | 'invalid_request' | 'provider_error';
    };

export interface SarvamOutboundPortConfig {
  apiKey?: string;
  fetchImpl?: SarvamFetchLike;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
}

export interface SarvamOutboundPort {
  available: boolean;
  placeCallback(input: OutboundPlaceInput): Promise<OutboundPlaceResult>;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isPositiveInteger(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value > 0
  );
}

/**
 * S8 instant-outbound path for an org/workspace pair. Returns null when either
 * argument is not a non-empty trimmed string so callers can fail closed with
 * `invalid_request` before any provider call.
 */
export function outboundsPath(org: unknown, workspace: unknown): string | null {
  const safeOrg = typeof org === 'string' ? org.trim() : '';
  const safeWorkspace = typeof workspace === 'string' ? workspace.trim() : '';
  if (safeOrg.length === 0 || safeWorkspace.length === 0) return null;
  return (
    OUTBOUNDS_PATH_PREFIX +
    '/' +
    encodeURIComponent(safeOrg) +
    '/workspaces/' +
    encodeURIComponent(safeWorkspace) +
    '/outbounds'
  );
}

/**
 * Build the documented S8 instant outbound body, or return null when any field
 * is invalid. Only app_config/user_config keys are emitted; no inline
 * webhook_config and no extra keys are ever added. Inputs are never mutated.
 */
export function buildOutboundBody(input: OutboundBodyInput | unknown): OutboundRequestBody | null {
  if (!isPlainObject(input)) return null;
  const safe = input as Record<string, unknown>;

  const appId = typeof safe.appId === 'string' ? safe.appId.trim() : '';
  const connectionId =
    typeof safe.connectionId === 'string' ? safe.connectionId.trim() : '';
  if (appId.length === 0) return null;
  if (connectionId.length === 0) return null;
  if (!isPositiveInteger(safe.appVersion)) return null;

  const agentPhoneNumber =
    typeof safe.agentPhoneNumber === 'string' ? safe.agentPhoneNumber.trim() : '';
  const userPhoneNumber =
    typeof safe.userPhoneNumber === 'string' ? safe.userPhoneNumber.trim() : '';
  if (!E164_RE.test(agentPhoneNumber)) return null;
  if (!E164_RE.test(userPhoneNumber)) return null;

  if (!isPlainObject(safe.agentVariables)) return null;
  const variables = safe.agentVariables as Record<string, unknown>;
  const entries: Array<[string, string]> = [];
  for (const key of Object.keys(variables)) {
    const value = variables[key];
    if (typeof value !== 'string') return null;
    entries.push([key, value]);
  }
  const agentVariables = Object.fromEntries(entries) as Record<string, string>;

  return {
    app_config: {
      app_id: appId,
      app_version: safe.appVersion,
      connection_config: {
        connection_id: connectionId,
        agent_phone_number: agentPhoneNumber,
      },
      agent_variables: agentVariables,
    },
    user_config: {
      user_phone_number: userPhoneNumber,
    },
  };
}

function normaliseCappedText(value: unknown, cap: number): string {
  if (typeof value !== 'string') return '';
  const collapsed = value.replace(/\s+/g, ' ').trim();
  return collapsed.slice(0, cap);
}

/**
 * Build exactly the five callback agent variables used by dispatch-due and
 * followups-call call_now. Strings are whitespace-collapsed, trimmed and capped
 * (caller_name 120, previous_summary 500, callback_time_text 200,
 * ticket_reason 500). ticket_reason prefers the ticket summary, then the
 * source-call summary, then ''. Inputs are never mutated.
 */
export function buildCallbackAgentVariables(input: CallbackAgentVariablesInput | unknown): CallbackAgentVariables {
  const safe = isPlainObject(input) ? (input as Record<string, unknown>) : {};

  const callerName = normaliseCappedText(safe.callerName, 120);
  const previousSummary = normaliseCappedText(safe.previousSummary, 500);
  const callbackTimeText = normaliseCappedText(safe.requestedText, 200);

  let ticketReason = normaliseCappedText(safe.ticketSummary, 500);
  if (ticketReason.length === 0) {
    ticketReason = normaliseCappedText(safe.sourceCallSummary, 500);
  }

  return {
    caller_name: callerName,
    previous_summary: previousSummary,
    callback_time_text: callbackTimeText,
    call_type: 'callback',
    ticket_reason: ticketReason,
  };
}

/**
 * Read only the documented S8 `attempt_id` from a provider response. Returns
 * null when missing, blank, non-string or when the response is not a plain
 * object; every other field is ignored.
 */
export function parseOutboundResponse(raw: unknown): string | null {
  if (!isPlainObject(raw)) return null;
  const value = raw.attempt_id;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Create the instant-outbound provider port backed by the shared
 * `sarvamRequest` transport. `available` is true only when a non-empty API key
 * string was supplied. The port never reads environment variables, never logs
 * and never returns the key, phones or raw provider body.
 */
export function createSarvamOutboundPort(config: SarvamOutboundPortConfig): SarvamOutboundPort {
  const safeConfig: SarvamOutboundPortConfig = isPlainObject(config)
    ? config
    : {};
  const apiKey = typeof safeConfig.apiKey === 'string' ? safeConfig.apiKey : '';
  const available = apiKey.trim().length > 0;

  const baseOptions = {
    fetchImpl: safeConfig.fetchImpl,
    sleep: safeConfig.sleep,
    timeoutMs: safeConfig.timeoutMs,
  };

  return {
    available,

    async placeCallback(input: OutboundPlaceInput): Promise<OutboundPlaceResult> {
      if (!available) return { ok: false, error: 'provider_not_configured' };
      if (!isPlainObject(input)) return { ok: false, error: 'invalid_request' };

      const safe = input as Record<string, unknown>;
      const path = outboundsPath(safe.orgId, safe.workspaceId);
      const body = buildOutboundBody({
        appId: safe.appId,
        appVersion: safe.appVersion,
        connectionId: safe.connectionId,
        agentPhoneNumber: safe.agentPhoneNumber,
        userPhoneNumber: safe.userPhoneNumber,
        agentVariables: safe.agentVariables,
      });
      if (path === null || body === null) {
        return { ok: false, error: 'invalid_request' };
      }

      try {
        // POST create: deliberately no retry flag, so the shared transport
        // performs a single attempt and never retries a create call.
        const response = await sarvamRequest<unknown>(
          'POST',
          path,
          body,
          apiKey,
          baseOptions,
        );
        const attemptId = parseOutboundResponse(response);
        if (attemptId === null) return { ok: false, error: 'provider_error' };
        return { ok: true, attempt_id: attemptId };
      } catch {
        return { ok: false, error: 'provider_error' };
      }
    },
  };
}
