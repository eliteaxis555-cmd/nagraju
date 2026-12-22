/**
 * Phase 8 reconcile cron HTTP handler (PIPE-13, PIPE-15, PRIV-04, T-8-19,
 * T-8-20, T-8-21, T-8-22).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports,
 * no environment reads, no direct network calls and no logging. Only Web
 * globals (Request, Response, Headers) and injected ports are used, so
 * `node --test` imports this module unchanged.
 *
 * Fixed pipeline on a valid cron POST:
 *   1. job-cron-auth guard (misconfigured 500, OPTIONS/non-POST 405 Allow
 *      POST, missing/wrong x-cron-secret 401; no JWT handling);
 *   2. best-effort store.syncJobDispatches() and store.claimJobAlerts(nowIso);
 *   3. drain the notification outbox via drainNotificationOutbox (counts are
 *      not part of the response);
 *   4. run the quote-mismatch backfill RPC (best-effort);
 *   5. read allowlisted provider config (settings org/workspace/deployment/
 *      business_number/alert_email + newest agents.sarvam_app_id ordered
 *      app_version desc nulls last);
 *   6. when analytics is unavailable or org/workspace/deployment/app_id is
 *      missing/blank, make ZERO provider calls and return
 *      {ok:true, backfilled:0, deliveries_retried:0, provider_configured:false};
 *   7. otherwise list Sarvam analytics interactions for the last 24 hours
 *      with {orgId, workspaceId, appId, now}, load normalise context
 *      (mask_pii/scoring/languages, rates, catalog rows, contact by phone;
 *      isRepeatCaller7d is deterministically false for reconcile), skip
 *      interaction ids already present in calls, map each inbound interaction
 *      through reconcile-rules and normaliseInboundPayload, and apply it via
 *      store.applyReconciledResult counting only ok processed responses;
 *      at most MAX_APPLY_PER_RUN (100) missing interactions are applied per
 *      run so the run stays under the 90s dispatch timeout (later runs skip
 *      existing ids and continue);
 *   8. list failed webhook deliveries for the last 24 hours, retry at most
 *      200 attempt ids, counting deliveries_retried only when accepted;
 *   9. return {ok:true, backfilled, deliveries_retried,
 *      provider_configured:true}.
 *
 * Provider failures map to fixed 502 {ok:false, error:'provider_error'};
 * unexpected failures map to fixed 500 {ok:false, error:'internal_error'}.
 * Counts only leave the function - never phone numbers, names, transcripts,
 * user_contact, interaction ids, tokens or raw provider/database text.
 */

import { guardCronRequest } from './job-cron-auth.ts';
import { drainNotificationOutbox } from './notification-outbox.ts';
import { normaliseInboundPayload } from './inbound-payload.ts';
import { normalisePhoneE164 } from './phone.ts';
import { mapReconcileInteraction } from './reconcile-rules.ts';

export interface ReconcileHandlerDeps {
  cronSecret?: unknown;
  auth?: unknown;
  store?: unknown;
  analytics?: unknown;
  emailSender?: unknown;
  now?: unknown;
}

const MAX_DELIVERY_RETRY_ATTEMPTS = 200;
const DEFAULT_BACKFILL_LIMIT = 100;
const DEFAULT_BACKFILL_DAYS = 30;
// Bound per-run interaction apply work under the 90s dispatch timeout; later
// runs skip already-backfilled ids and continue with the remaining interactions.
const MAX_APPLY_PER_RUN = 100;
const DAY_MS = 86400000;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function trimmedText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function jsonResponse(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function internalError(): Response {
  return jsonResponse(500, { ok: false, error: 'internal_error' });
}

function providerError(): Response {
  return jsonResponse(502, { ok: false, error: 'provider_error' });
}

function unconfiguredResponse(): Response {
  return jsonResponse(200, {
    ok: true,
    backfilled: 0,
    deliveries_retried: 0,
    provider_configured: false,
  });
}

function resolveCronSecret(deps: Record<string, unknown>): unknown {
  if (typeof deps.cronSecret === 'string') return deps.cronSecret;
  if (typeof deps.auth === 'string') return deps.auth;
  if (isPlainObject(deps.auth) && typeof deps.auth.cronSecret === 'string') {
    return deps.auth.cronSecret;
  }
  return null;
}

function resolveNowMs(now: unknown): number | null {
  if (typeof now !== 'function') return Date.now();
  try {
    const value = (now as () => unknown)();
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (value instanceof Date) {
      const ms = value.getTime();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof value === 'string' && value.trim().length > 0) {
      const ms = Date.parse(value.trim());
      return Number.isFinite(ms) ? ms : null;
    }
  } catch {
    return null;
  }
  return null;
}

function safeUniqueAttemptIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of value) {
    const id = trimmedText(entry);
    if (id.length === 0 || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= MAX_DELIVERY_RETRY_ATTEMPTS) break;
  }
  return out;
}

export function createReconcileHandler(
  deps: ReconcileHandlerDeps,
): (request: Request) => Promise<Response> {
  const safeDeps: Record<string, unknown> = isPlainObject(deps) ? deps : {};
  const cronSecret = resolveCronSecret(safeDeps);
  const store = safeDeps.store as Record<string, unknown> | undefined;
  const analytics = safeDeps.analytics as Record<string, unknown> | undefined;

  return async function reconcileHandler(request: Request): Promise<Response> {
    try {
      const guard = guardCronRequest(request, cronSecret);
      if (!guard.ok) return guard.response;

      if (!store || typeof store !== 'object') return internalError();

      const nowMs = resolveNowMs(safeDeps.now);
      if (nowMs === null) return internalError();
      const nowIso = new Date(nowMs).toISOString();

      // Best-effort job bookkeeping: never abort the run on failures.
      if (typeof store.syncJobDispatches === 'function') {
        try {
          await (store.syncJobDispatches as () => Promise<unknown>)();
        } catch {
          // continue with zero counts
        }
      }
      if (typeof store.claimJobAlerts === 'function') {
        try {
          await (store.claimJobAlerts as (iso: string) => Promise<unknown>)(nowIso);
        } catch {
          // continue with zero counts
        }
      }

      try {
        await drainNotificationOutbox({
          store: store as never,
          emailSender: (safeDeps.emailSender ?? null) as never,
          batchLimit: 50,
        });
      } catch {
        // outbox drain is best-effort and counts are not returned
      }

      if (typeof store.runQuoteMismatchBackfill === 'function') {
        try {
          await (store.runQuoteMismatchBackfill as (
            limit: number,
            days: number,
          ) => Promise<unknown>)(DEFAULT_BACKFILL_LIMIT, DEFAULT_BACKFILL_DAYS);
        } catch {
          // quote backfill is best-effort and does not block call sync
        }
      }

      let config: unknown;
      try {
        if (typeof store.getProviderConfig !== 'function') return internalError();
        config = await (store.getProviderConfig as () => Promise<unknown>)();
      } catch {
        return internalError();
      }
      if (!isPlainObject(config) || config.ok !== true) return internalError();

      if (config.configured !== true) return unconfiguredResponse();
      const orgId = trimmedText(config.orgId);
      const workspaceId = trimmedText(config.workspaceId);
      const deploymentId = trimmedText(config.deploymentId);
      const appId = trimmedText(config.appId);
      const businessNumber = trimmedText(config.businessNumber);
      if (
        orgId.length === 0 ||
        workspaceId.length === 0 ||
        deploymentId.length === 0 ||
        appId.length === 0
      ) {
        return unconfiguredResponse();
      }

      const analyticsAvailable =
        isPlainObject(analytics) &&
        analytics.available === true &&
        typeof analytics.listInteractionsLast24h === 'function' &&
        typeof analytics.listFailedDeliveries === 'function' &&
        typeof analytics.retryDeliveries === 'function';
      if (!analyticsAvailable) return unconfiguredResponse();

      // 1. List Sarvam analytics interactions for the last 24 hours.
      let interactionsResult: unknown;
      try {
        interactionsResult = await (
          analytics!.listInteractionsLast24h as (input: Record<string, unknown>) => Promise<unknown>
        )({ orgId, workspaceId, appId, now: nowIso });
      } catch {
        return providerError();
      }
      if (
        !isPlainObject(interactionsResult) ||
        interactionsResult.ok !== true ||
        !Array.isArray(interactionsResult.interactions)
      ) {
        return providerError();
      }
      const interactions = interactionsResult.interactions;

      // 2. Load normalise context once from allowlisted store reads.
      let normaliseSettings: unknown;
      let ratesResult: unknown;
      let catalogResult: unknown;
      try {
        if (
          typeof store.getNormaliseSettings !== 'function' ||
          typeof store.getRates !== 'function' ||
          typeof store.getCatalogItems !== 'function'
        ) {
          return internalError();
        }
        normaliseSettings = await (store.getNormaliseSettings as () => Promise<unknown>)();
        ratesResult = await (store.getRates as () => Promise<unknown>)();
        catalogResult = await (store.getCatalogItems as () => Promise<unknown>)();
      } catch {
        return internalError();
      }
      if (
        !isPlainObject(normaliseSettings) ||
        normaliseSettings.ok !== true ||
        !isPlainObject(ratesResult) ||
        ratesResult.ok !== true ||
        !Array.isArray(ratesResult.rates) ||
        !isPlainObject(catalogResult) ||
        catalogResult.ok !== true ||
        !Array.isArray(catalogResult.items)
      ) {
        return internalError();
      }

      const normaliseContext = {
        maskPii: normaliseSettings.maskPii !== false,
        scoring: normaliseSettings.scoring,
        languages: Array.isArray(normaliseSettings.languages)
          ? normaliseSettings.languages.filter(
              (entry): entry is string => typeof entry === 'string',
            )
          : null,
        publishedCatalog: catalogResult.items as never,
        rates: ratesResult.rates as never,
        // Deterministic for reconcile: never invent a repeat-caller signal
        // from a stale or unrelated contact lookup.
        isRepeatCaller7d: false,
      };

      // 3. Map inbound interactions and batch-check interaction ids in calls.
      const mapped: { id: string; payload: Record<string, unknown> }[] = [];
      const seenIds = new Set<string>();
      for (const raw of interactions) {
        const mappedResult = mapReconcileInteraction(raw, {
          appId,
          businessNumber,
        });
        if (!mappedResult.ok) continue;
        const id = mappedResult.payload.interaction_id;
        if (seenIds.has(id)) continue;
        seenIds.add(id);
        mapped.push({ id, payload: mappedResult.payload as unknown as Record<string, unknown> });
      }

      const existingIds = new Set<string>();
      if (mapped.length > 0) {
        let existingResult: unknown;
        try {
          if (typeof store.listExistingInteractionIds !== 'function') {
            return internalError();
          }
          existingResult = await (
            store.listExistingInteractionIds as (ids: string[]) => Promise<unknown>
          )(mapped.map((entry) => entry.id));
        } catch {
          return internalError();
        }
        if (
          !isPlainObject(existingResult) ||
          existingResult.ok !== true ||
          !Array.isArray(existingResult.interactionIds)
        ) {
          return internalError();
        }
        for (const entry of existingResult.interactionIds) {
          const id = trimmedText(entry);
          if (id.length > 0) existingIds.add(id);
        }
      }

      // 4. Normalise and apply only missing interactions, bounded per run.
      // Per-interaction failures are skipped without aborting the rest.
      let backfilled = 0;
      let applyAttempts = 0;
      for (const entry of mapped) {
        if (existingIds.has(entry.id)) continue;
        if (applyAttempts >= MAX_APPLY_PER_RUN) break;
        applyAttempts += 1;

        try {
          if (typeof store.getContactByPhone === 'function') {
            const phone = normalisePhoneE164(entry.payload.user_phone_number);
            if (phone !== null) {
              await (store.getContactByPhone as (p: string) => Promise<unknown>)(phone);
            }
          }
        } catch {
          // Contact lookup is informational only; isRepeatCaller7d stays false.
        }

        let normalised: unknown;
        try {
          normalised = normaliseInboundPayload(entry.payload, normaliseContext);
        } catch {
          continue;
        }
        if (!isPlainObject(normalised)) continue;

        let applied: unknown;
        try {
          if (typeof store.applyReconciledResult !== 'function') continue;
          applied = await (
            store.applyReconciledResult as (
              id: string,
              result: unknown,
            ) => Promise<unknown>
          )(entry.id, normalised);
        } catch {
          continue;
        }
        if (
          isPlainObject(applied) &&
          applied.ok === true &&
          applied.processed === true
        ) {
          backfilled += 1;
        }
      }

      // 5. Failed webhook deliveries from the last 24 hours, bounded to 200.
      let deliveriesResult: unknown;
      try {
        deliveriesResult = await (
          analytics!.listFailedDeliveries as (
            input: Record<string, unknown>,
          ) => Promise<unknown>
        )({ orgId, workspaceId, deploymentId, now: nowIso });
      } catch {
        return providerError();
      }
      if (!isPlainObject(deliveriesResult) || deliveriesResult.ok !== true) {
        return providerError();
      }
      const attemptIds = safeUniqueAttemptIds(deliveriesResult.attemptIds);

      let deliveriesRetried = 0;
      if (attemptIds.length > 0) {
        let retryResult: unknown;
        try {
          retryResult = await (
            analytics!.retryDeliveries as (
              input: Record<string, unknown>,
            ) => Promise<unknown>
          )({ orgId, workspaceId, deploymentId, attemptIds });
        } catch {
          return providerError();
        }
        if (!isPlainObject(retryResult) || retryResult.ok !== true) {
          return providerError();
        }
        if (retryResult.accepted === true) {
          deliveriesRetried = attemptIds.length;
        }
      }

      return jsonResponse(200, {
        ok: true,
        backfilled,
        deliveries_retried: deliveriesRetried,
        provider_configured: true,
      });
    } catch {
      return internalError();
    }
  };
}

export const RECONCILE_DAY_MS = DAY_MS;
