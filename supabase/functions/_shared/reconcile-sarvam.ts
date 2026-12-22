/**
 * Phase 8 Sarvam provider port for the reconcile job (PIPE-13, T-8-20,
 * T-8-22, T-8-24).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports,
 * no environment reads, no logging and no direct table access. Every request
 * goes through the shared `sarvamRequest` transport (15 second timeout,
 * X-API-Key header, relative https://apps.sarvam.ai paths only, GET/PUT-style
 * safe retries, never an implicit POST retry).
 *
 * Endpoints (confirmed in .planning/research/STACK.md):
 *   - analytics interactions: GET
 *     /api/analytics/v1/{org}/{ws}/{app_id}/interactions?from=&to=&limit=1000
 *     &include_transcript=true&include_forwarded_calls=true (last 24 hours);
 *   - webhook deliveries list: GET
 *     /api/scheduling/v1/orgs/{org}/workspaces/{ws}/deployments/{id}/webhooks
 *     (status failed, time window, limit <=250);
 *   - webhook delivery retry: POST
 *     /api/scheduling/v1/orgs/{org}/workspaces/{ws}/deployments/{id}/webhooks/retry
 *     with { attempt_ids } (at most 200 ids).
 *
 * Safety contract:
 *   - `available` is true only when a nonblank API key was injected; every
 *     method returns fixed `provider_not_configured` with zero fetch calls
 *     when unavailable;
 *   - invalid or missing inputs return fixed `invalid_request` with zero
 *     fetch calls;
 *   - analytics interactions are reduced to the allowlisted provider fields
 *     used by reconcile-rules (never forwarded_calls, audio_url, recordings or
 *     arbitrary provider content) and deliveries to unique attempt id strings;
 *   - all transport/fetch failures and malformed responses map to fixed
 *     `provider_error`; the api key, raw provider body, phone numbers,
 *     transcripts, attempt ids and auth headers are never logged or returned
 *     in an error.
 */

import { sarvamRequest } from './sarvam.ts';
import type { SarvamFetchLike } from './sarvam.ts';

export const RECONCILE_INTERACTIONS_LIMIT = 1000;
export const RECONCILE_DELIVERIES_LIMIT = 200;
export const RECONCILE_MAX_RETRY_ATTEMPTS = 200;
const DAY_MS = 86400000;

const ALLOWED_INTERACTION_KEYS: string[] = [
  'interaction_id',
  'id',
  'app_id',
  'app_version',
  'deployment_id',
  'channel_direction',
  'user_contact',
  'started_at',
  'created_at',
  'ended_at',
  'duration',
  'duration_seconds',
  'transcript',
  'agent_variables',
  'ended_by',
  'language',
  'language_name',
  'metadata',
];

const ALLOWED_METADATA_KEYS = [
  'language',
  'language_name',
  'end_reason',
  'ended_by',
];

export type ReconcileProviderErrorCode =
  | 'provider_not_configured'
  | 'invalid_request'
  | 'provider_error';

export interface ReconcileInteractionInput {
  orgId: unknown;
  workspaceId: unknown;
  appId: unknown;
  now: unknown;
}

export interface ReconcileDeliveriesInput {
  orgId: unknown;
  workspaceId: unknown;
  deploymentId: unknown;
  now: unknown;
}

export interface ReconcileRetryInput {
  orgId: unknown;
  workspaceId: unknown;
  deploymentId: unknown;
  attemptIds: unknown;
}

export type ReconcileInteractionsResult =
  | { ok: true; interactions: unknown[] }
  | { ok: false; error: ReconcileProviderErrorCode };

export type ReconcileFailedDeliveriesResult =
  | { ok: true; attemptIds: string[] }
  | { ok: false; error: ReconcileProviderErrorCode };

export type ReconcileRetryResult =
  | { ok: true; accepted: boolean; count: number }
  | { ok: false; error: ReconcileProviderErrorCode };

export interface SarvamReconcilePort {
  available: boolean;
  listInteractionsLast24h(input: ReconcileInteractionInput): Promise<ReconcileInteractionsResult>;
  listFailedDeliveries(input: ReconcileDeliveriesInput): Promise<ReconcileFailedDeliveriesResult>;
  retryDeliveries(input: ReconcileRetryInput): Promise<ReconcileRetryResult>;
}

export interface SarvamReconcilePortConfig {
  apiKey?: unknown;
  fetchImpl?: SarvamFetchLike;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function trimmedString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function requireNonEmpty(value: unknown): string | null {
  const trimmed = trimmedString(value);
  return trimmed.length > 0 ? trimmed : null;
}

function normaliseNowToMs(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === 'string' && value.trim().length > 0) {
    const ms = Date.parse(value.trim());
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

function extractArrayResponse(
  raw: unknown,
  arrayKeys: string[],
): unknown[] | null {
  if (Array.isArray(raw)) return raw;
  if (!isPlainObject(raw)) return null;
  for (const key of arrayKeys) {
    if (Array.isArray(raw[key])) return raw[key] as unknown[];
  }
  if (isPlainObject(raw.data)) {
    for (const key of arrayKeys) {
      if (Array.isArray(raw.data[key])) return raw.data[key] as unknown[];
    }
  }
  return null;
}

function pickAllowlistedInteraction(item: unknown): Record<string, unknown> | null {
  if (!isPlainObject(item)) return null;
  const out: Record<string, unknown> = {};
  for (const key of ALLOWED_INTERACTION_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(item, key)) continue;
    if (key === 'metadata') {
      if (!isPlainObject(item.metadata)) continue;
      const meta: Record<string, unknown> = {};
      for (const metaKey of ALLOWED_METADATA_KEYS) {
        if (
          Object.prototype.hasOwnProperty.call(item.metadata, metaKey) &&
          typeof item.metadata[metaKey] === 'string'
        ) {
          meta[metaKey] = item.metadata[metaKey];
        }
      }
      if (Object.keys(meta).length > 0) out.metadata = meta;
      continue;
    }
    out[key] = item[key];
  }
  return out;
}

function buildAnalyticsPath(
  orgId: string,
  workspaceId: string,
  appId: string,
  fromIso: string,
  toIso: string,
): string {
  const search = new URLSearchParams();
  search.set('start_datetime', fromIso);
  search.set('end_datetime', toIso);
  search.set('limit', String(RECONCILE_INTERACTIONS_LIMIT));
  search.set('include_transcript', 'true');
  search.set('include_forwarded_calls', 'true');
  return (
    '/api/analytics/v1/' +
    encodeURIComponent(orgId) +
    '/' +
    encodeURIComponent(workspaceId) +
    '/' +
    encodeURIComponent(appId) +
    '/interactions?' +
    search.toString()
  );
}

function buildDeliveriesPath(
  orgId: string,
  workspaceId: string,
  deploymentId: string,
): string {
  return (
    '/api/scheduling/v1/orgs/' +
    encodeURIComponent(orgId) +
    '/workspaces/' +
    encodeURIComponent(workspaceId) +
    '/deployments/' +
    encodeURIComponent(deploymentId) +
    '/webhooks'
  );
}

function buildRetryPath(
  orgId: string,
  workspaceId: string,
  deploymentId: string,
): string {
  return buildDeliveriesPath(orgId, workspaceId, deploymentId) + '/retry';
}

/**
 * Create the reconcile provider port backed by the shared `sarvamRequest`
 * transport. `available` is true only with a nonblank injected API key.
 */
export function createSarvamReconcilePort(
  config?: SarvamReconcilePortConfig,
): SarvamReconcilePort {
  const safeConfig: Record<string, unknown> = isPlainObject(config)
    ? (config as Record<string, unknown>)
    : {};
  const apiKey = typeof safeConfig.apiKey === 'string' ? safeConfig.apiKey : '';
  const available = apiKey.trim().length > 0;
  const baseOptions = {
    fetchImpl: safeConfig.fetchImpl as SarvamFetchLike | undefined,
    sleep: safeConfig.sleep as ((ms: number) => Promise<void>) | undefined,
    timeoutMs:
      typeof safeConfig.timeoutMs === 'number' ? safeConfig.timeoutMs : undefined,
  };

  return {
    available,

    async listInteractionsLast24h(
      input: ReconcileInteractionInput,
    ): Promise<ReconcileInteractionsResult> {
      if (!available) return { ok: false, error: 'provider_not_configured' };
      if (!isPlainObject(input)) return { ok: false, error: 'invalid_request' };

      const orgId = requireNonEmpty(input.orgId);
      const workspaceId = requireNonEmpty(input.workspaceId);
      const appId = requireNonEmpty(input.appId);
      const nowMs = normaliseNowToMs(input.now);
      if (orgId === null || workspaceId === null || appId === null || nowMs === null) {
        return { ok: false, error: 'invalid_request' };
      }

      const toIso = new Date(nowMs).toISOString();
      const fromIso = new Date(nowMs - DAY_MS).toISOString();
      const path = buildAnalyticsPath(orgId, workspaceId, appId, fromIso, toIso);

      try {
        const response = await sarvamRequest<unknown>(
          'GET',
          path,
          undefined,
          apiKey,
          baseOptions,
        );
        const items = extractArrayResponse(response, ['interactions', 'items', 'data']);
        if (items === null) return { ok: false, error: 'provider_error' };
        const interactions: unknown[] = [];
        for (const item of items) {
          const picked = pickAllowlistedInteraction(item);
          if (picked !== null) interactions.push(picked);
        }
        return { ok: true, interactions };
      } catch {
        return { ok: false, error: 'provider_error' };
      }
    },

    async listFailedDeliveries(
      input: ReconcileDeliveriesInput,
    ): Promise<ReconcileFailedDeliveriesResult> {
      if (!available) return { ok: false, error: 'provider_not_configured' };
      if (!isPlainObject(input)) return { ok: false, error: 'invalid_request' };

      const orgId = requireNonEmpty(input.orgId);
      const workspaceId = requireNonEmpty(input.workspaceId);
      const deploymentId = requireNonEmpty(input.deploymentId);
      const nowMs = normaliseNowToMs(input.now);
      if (
        orgId === null ||
        workspaceId === null ||
        deploymentId === null ||
        nowMs === null
      ) {
        return { ok: false, error: 'invalid_request' };
      }

      const toIso = new Date(nowMs).toISOString();
      const fromIso = new Date(nowMs - DAY_MS).toISOString();
      const search = new URLSearchParams();
      search.set('status', 'failed');
      search.set('from', fromIso);
      search.set('to', toIso);
      search.set('limit', String(RECONCILE_DELIVERIES_LIMIT));
      const path = buildDeliveriesPath(orgId, workspaceId, deploymentId) + '?' + search.toString();

      try {
        const response = await sarvamRequest<unknown>(
          'GET',
          path,
          undefined,
          apiKey,
          baseOptions,
        );
        const items = extractArrayResponse(response, ['deliveries', 'items', 'webhooks', 'data']);
        if (items === null) return { ok: false, error: 'provider_error' };

        const seen = new Set<string>();
        const attemptIds: string[] = [];
        for (const item of items) {
          if (!isPlainObject(item)) continue;
          const status = trimmedString(item.status).toLowerCase();
          if (status.length > 0 && status !== 'failed') continue;
          const attempt =
            requireNonEmpty(item.attempt_id) ?? requireNonEmpty(item.id);
          if (attempt === null) continue;
          if (seen.has(attempt)) continue;
          seen.add(attempt);
          attemptIds.push(attempt);
          if (attemptIds.length >= RECONCILE_MAX_RETRY_ATTEMPTS) break;
        }
        return { ok: true, attemptIds };
      } catch {
        return { ok: false, error: 'provider_error' };
      }
    },

    async retryDeliveries(input: ReconcileRetryInput): Promise<ReconcileRetryResult> {
      if (!available) return { ok: false, error: 'provider_not_configured' };
      if (!isPlainObject(input)) return { ok: false, error: 'invalid_request' };

      const orgId = requireNonEmpty(input.orgId);
      const workspaceId = requireNonEmpty(input.workspaceId);
      const deploymentId = requireNonEmpty(input.deploymentId);
      if (orgId === null || workspaceId === null || deploymentId === null) {
        return { ok: false, error: 'invalid_request' };
      }
      if (!Array.isArray(input.attemptIds)) {
        return { ok: false, error: 'invalid_request' };
      }

      const seen = new Set<string>();
      const attemptIds: string[] = [];
      for (const entry of input.attemptIds) {
        const attempt = requireNonEmpty(entry);
        if (attempt === null) continue;
        if (seen.has(attempt)) continue;
        seen.add(attempt);
        attemptIds.push(attempt);
        if (attemptIds.length >= RECONCILE_MAX_RETRY_ATTEMPTS) break;
      }
      if (attemptIds.length === 0) {
        return { ok: true, accepted: false, count: 0 };
      }

      const path = buildRetryPath(orgId, workspaceId, deploymentId);
      try {
        // POST is never retried unless explicitly flagged idempotent; the
        // transport default leaves this single attempt only.
        await sarvamRequest<unknown>(
          'POST',
          path,
          { attempt_ids: attemptIds },
          apiKey,
          baseOptions,
        );
        return { ok: true, accepted: true, count: attemptIds.length };
      } catch {
        return { ok: false, error: 'provider_error' };
      }
    },
  };
}
