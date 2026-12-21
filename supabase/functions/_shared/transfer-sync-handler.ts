/**
 * Phase 7 transfer-sync HTTP handler with injected auth, store, analytics port
 * and clock (FOLLOW-02, PIPE-03, PRIV-04, SEC-03, T-7-19, T-7-20, T-7-21).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports, no
 * environment reads, no direct network calls, no logging and no direct table
 * access. Only Web globals (Request, Response) are used so `node --test` runs
 * this module today and Deno runs it unchanged in the Edge entry.
 *
 * Fixed pipeline per request:
 *   - OPTIONS -> 204 CORS preflight before any auth/body/store/analytics call;
 *   - non-POST -> 405 method_not_allowed with Allow: POST;
 *   - authenticateDashboardRequest roles admin and manager only (agent and
 *     viewer are denied before body parsing or any store/analytics call);
 *   - readJsonBody 64 KiB and validateTransferSyncInput (optional integer days
 *     1..7, default 1; empty object allowed; unknown keys rejected 400);
 *   - analytics unavailable -> 409 provider_not_configured with zero
 *     store/analytics calls;
 *   - store.getSyncConfig(): store errors map safely; unconfigured settings
 *     return 409 provider_not_configured with zero analytics calls;
 *   - read transferred calls in the [now - days, now] window, fetch analytics
 *     interactions with forwarded calls (limit 1000), map interaction_id to
 *     parseTransferEnrichment results and apply allowlisted enrichment through
 *     store.applyTransferEnrichment. Responses carry counts, dates and days
 *     only: never user_contact, phones, transcripts, interaction ids or raw
 *     provider/DB errors.
 */

import type { DashboardAuthAdapter } from './dashboard-auth.ts';
import {
  authenticateDashboardRequest,
  jsonResponse,
  methodNotAllowed,
  preflightResponse,
  readJsonBody,
} from './dashboard-auth.ts';
import { mapFollowupFailure, validateTransferSyncInput } from './followups-rules.ts';
import { parseTransferEnrichment } from './transfer-analytics.ts';

export type SyncConfigResult =
  | { ok: true; configured: true; orgId: string; workspaceId: string; appId: string }
  | { ok: true; configured: false; missing: string[] }
  | { ok: false; error: string };

export interface TransferredCallRef {
  id: string;
  interaction_id: string | null;
}

export type TransferredCallsResult =
  | { ok: true; calls: TransferredCallRef[] }
  | { ok: false; error: string };

export type ApplyTransferEnrichmentResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string };

export interface TransferSyncStore {
  getSyncConfig(): Promise<SyncConfigResult>;
  listTransferredCallsInWindow(
    fromIso: string,
    toIso: string,
  ): Promise<TransferredCallsResult>;
  applyTransferEnrichment(
    callId: string,
    answered: boolean,
    status: string,
    source: string,
  ): Promise<ApplyTransferEnrichmentResult>;
}

export interface AnalyticsListInput {
  orgId: string;
  workspaceId: string;
  appId: string;
  from: string;
  to: string;
  limit: number;
}

export type AnalyticsListResult =
  | { ok: true; interactions: unknown[] }
  | { ok: false; error: string };

export interface AnalyticsPort {
  available: boolean;
  listInteractions(input: AnalyticsListInput): Promise<AnalyticsListResult>;
}

export interface TransferSyncDeps {
  auth: DashboardAuthAdapter;
  store: TransferSyncStore;
  analytics: AnalyticsPort;
  now?: () => number;
}

const DAY_MS = 86400000;
const SYNC_INTERACTIONS_LIMIT = 1000;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function internalError(): Response {
  return jsonResponse(500, { ok: false, error: 'internal_error' });
}

/**
 * Create the admin/manager role-checked transfer-sync handler. All
 * dependencies are injected; the handler never reads the environment, network
 * or clock directly and never logs.
 */
export function createTransferSyncHandler(
  deps: TransferSyncDeps,
): (request: Request) => Promise<Response> {
  const safeDeps: Record<string, unknown> = isPlainObject(deps) ? deps : {};
  const auth = safeDeps.auth as DashboardAuthAdapter;
  const store = safeDeps.store as TransferSyncStore;
  const analytics = safeDeps.analytics as AnalyticsPort;
  const now =
    typeof safeDeps.now === 'function' ? (safeDeps.now as () => number) : () => NaN;

  return async function transferSyncHandler(request: Request): Promise<Response> {
    try {
      if (request && request.method === 'OPTIONS') {
        return preflightResponse(['POST']);
      }
      if (!request || request.method !== 'POST') {
        return methodNotAllowed(['POST']);
      }

      const authResult = await authenticateDashboardRequest(request, {
        auth,
        roles: ['admin', 'manager'],
      });
      if (!authResult.ok) return authResult.response;

      const bodyResult = await readJsonBody(request);
      if (!bodyResult.ok) return bodyResult.response;

      const validated = validateTransferSyncInput(bodyResult.body);
      if (!validated.ok) {
        return jsonResponse(400, { ok: false, error: 'invalid_request' });
      }
      const days =
        isPlainObject(validated.value) && typeof validated.value.days === 'number'
          ? validated.value.days
          : 1;

      const analyticsAvailable =
        analytics !== undefined &&
        analytics !== null &&
        analytics.available === true &&
        typeof analytics.listInteractions === 'function';
      if (!analyticsAvailable) {
        return jsonResponse(409, { ok: false, error: 'provider_not_configured' });
      }

      let configResult: unknown;
      try {
        configResult = await store.getSyncConfig();
      } catch {
        return internalError();
      }
      if (!isPlainObject(configResult)) return internalError();
      if (configResult.ok !== true) {
        return mapFollowupFailure(
          typeof configResult.error === 'string' ? configResult.error : 'store_error',
        );
      }
      if (configResult.configured !== true) {
        return jsonResponse(409, { ok: false, error: 'provider_not_configured' });
      }
      const orgId = typeof configResult.orgId === 'string' ? configResult.orgId.trim() : '';
      const workspaceId =
        typeof configResult.workspaceId === 'string' ? configResult.workspaceId.trim() : '';
      const appId = typeof configResult.appId === 'string' ? configResult.appId.trim() : '';
      if (orgId.length === 0 || workspaceId.length === 0 || appId.length === 0) {
        return internalError();
      }

      let nowValue: number;
      try {
        nowValue = now();
      } catch {
        return internalError();
      }
      if (typeof nowValue !== 'number' || !Number.isFinite(nowValue)) {
        return internalError();
      }
      const toDate = new Date(nowValue);
      const fromDate = new Date(nowValue - days * DAY_MS);
      const toIso = toDate.toISOString();
      const fromIso = fromDate.toISOString();

      let callsResult: unknown;
      try {
        callsResult = await store.listTransferredCallsInWindow(fromIso, toIso);
      } catch {
        return internalError();
      }
      if (!isPlainObject(callsResult)) return internalError();
      if (callsResult.ok !== true) {
        return mapFollowupFailure(
          typeof callsResult.error === 'string' ? callsResult.error : 'store_error',
        );
      }
      const calls = Array.isArray(callsResult.calls) ? callsResult.calls : [];

      let interactionsResult: unknown;
      try {
        interactionsResult = await analytics.listInteractions({
          orgId,
          workspaceId,
          appId,
          from: fromIso,
          to: toIso,
          limit: SYNC_INTERACTIONS_LIMIT,
        });
      } catch {
        return jsonResponse(502, { ok: false, error: 'provider_error' });
      }
      if (
        !isPlainObject(interactionsResult) ||
        interactionsResult.ok !== true ||
        !Array.isArray(interactionsResult.interactions)
      ) {
        return jsonResponse(502, { ok: false, error: 'provider_error' });
      }
      const interactions = interactionsResult.interactions;

      const enrichmentById = new Map<
        string,
        { transfer_answered: boolean; transfer_status: string }
      >();
      for (const interaction of interactions) {
        if (!isPlainObject(interaction)) continue;
        const interactionId =
          typeof interaction.interaction_id === 'string'
            ? interaction.interaction_id.trim()
            : '';
        if (interactionId.length === 0) continue;
        const parsed = parseTransferEnrichment(interaction);
        if (parsed !== null) {
          enrichmentById.set(interactionId, parsed);
        }
      }

      let matched = 0;
      let enriched = 0;
      let unchanged = 0;
      let humanOverride = 0;
      let skipped = 0;
      let failed = 0;

      for (const rawCall of calls) {
        if (
          !isPlainObject(rawCall) ||
          typeof rawCall.id !== 'string' ||
          rawCall.id.trim().length === 0
        ) {
          skipped += 1;
          continue;
        }
        const callId = rawCall.id;
        const interactionId =
          typeof rawCall.interaction_id === 'string' ? rawCall.interaction_id.trim() : '';
        if (interactionId.length === 0) {
          skipped += 1;
          continue;
        }
        const parsed = enrichmentById.get(interactionId);
        if (!parsed) {
          skipped += 1;
          continue;
        }

        matched += 1;
        let applyResult: unknown;
        try {
          applyResult = await store.applyTransferEnrichment(
            callId,
            parsed.transfer_answered,
            parsed.transfer_status,
            'analytics',
          );
        } catch {
          failed += 1;
          continue;
        }
        if (
          !isPlainObject(applyResult) ||
          applyResult.ok !== true ||
          !isPlainObject(applyResult.data)
        ) {
          failed += 1;
          continue;
        }
        const data = applyResult.data;
        if (data.reason === 'human_override') {
          humanOverride += 1;
        } else if (data.changed === true) {
          enriched += 1;
        } else {
          unchanged += 1;
        }
      }

      return jsonResponse(200, {
        ok: true,
        from: fromIso,
        to: toIso,
        days,
        calls_scanned: calls.length,
        interactions_scanned: interactions.length,
        matched,
        enriched,
        unchanged,
        human_override: humanOverride,
        skipped,
        failed,
      });
    } catch {
      return internalError();
    }
  };
}
