/**
 * Phase 7 pure transfer analytics enrichment module (FOLLOW-02, PIPE-03,
 * T-7-10, T-7-12).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports, no
 * environment reads, no direct network calls, no logging and no table access.
 * Provider calls use only the shared `sarvamRequest` transport in `./sarvam.ts`
 * (GET is retry-safe there, X-API-Key header, relative https://apps.sarvam.ai
 * paths only).
 *
 * Safety contract:
 *   - `interactionsPath` mirrors the verified scripts/staging-probe.ts path
 *     builder exactly: same validation, URL encoding and query parameter order
 *     (from, to, limit, include_transcript=false, include_forwarded_calls=true);
 *   - `parseInteractionList` extracts interactions from a raw array or an
 *     object `items`/`data`/`interactions` array and returns only
 *     `{interaction_id, forwarded_calls:[{status}]}` summaries, dropping items
 *     without a usable id and never copying any other provider field;
 *   - `parseTransferEnrichment` maps allowlisted forwarded_calls statuses
 *     deterministically: `connected` wins (transfer_answered true), otherwise
 *     the highest-priority failing status in the order failed, voicemail,
 *     no_answer, busy yields transfer_answered false (voicemail and ring-out
 *     count as failed per FOLLOW-02); unknown statuses, malformed rows, missing
 *     or empty forwarded_calls return null (no fabricated truth);
 *   - `createSarvamAnalyticsPort` exposes `available` (true only with a
 *     non-empty API key string) and `listInteractions`, which returns
 *     `provider_not_configured` or `invalid_request` with zero provider calls
 *     for unavailable/invalid input, maps transport failures/malformed
 *     responses to fixed `provider_error` without returning or logging the key,
 *     provider body or personal data, and returns only allowlisted summaries.
 */

import { sarvamRequest } from './sarvam.ts';
import type { SarvamFetchLike } from './sarvam.ts';

export const INTERACTIONS_LIMIT_MAX = 1000;
export const INTERACTIONS_LIMIT_DEFAULT = 100;

const ISO_LIKE_RE = /^\d{4}-\d{2}-\d{2}/;

export interface InteractionsPathParams {
  from?: unknown;
  to?: unknown;
  limit?: unknown;
}

export interface ForwardedCallSummary {
  status: string;
}

export interface InteractionSummary {
  interaction_id: string;
  forwarded_calls: ForwardedCallSummary[];
}

export type TransferStatus =
  | 'connected'
  | 'failed'
  | 'voicemail'
  | 'no_answer'
  | 'busy';

export interface TransferEnrichment {
  transfer_answered: boolean;
  transfer_status: TransferStatus;
}

export interface AnalyticsListInput {
  orgId?: unknown;
  workspaceId?: unknown;
  appId?: unknown;
  from?: unknown;
  to?: unknown;
  limit?: unknown;
}

export type AnalyticsListResult =
  | { ok: true; interactions: InteractionSummary[] }
  | {
      ok: false;
      error: 'provider_not_configured' | 'invalid_request' | 'provider_error';
    };

export interface SarvamAnalyticsPortConfig {
  apiKey?: string;
  fetchImpl?: SarvamFetchLike;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
}

export interface SarvamAnalyticsPort {
  available: boolean;
  listInteractions(input: AnalyticsListInput): Promise<AnalyticsListResult>;
}

const ALLOWED_TRANSFER_STATUSES: TransferStatus[] = [
  'connected',
  'no_answer',
  'busy',
  'failed',
  'voicemail',
];

const FAILING_PRIORITY: TransferStatus[] = [
  'failed',
  'voicemail',
  'no_answer',
  'busy',
];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function requireNonEmptyString(label: string, value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error('Missing required field: ' + label);
  }
  return value.trim();
}

/**
 * Build the analytics interactions path with encoded query params, mirroring
 * scripts/staging-probe.ts exactly. `from`/`to` are required ISO-like strings,
 * `limit` defaults to 100 and must be an integer 1..1000.
 * `include_transcript` is always false and `include_forwarded_calls` is
 * always true; callers cannot override either.
 */
export function interactionsPath(
  org: unknown,
  workspace: unknown,
  appId: unknown,
  params: InteractionsPathParams | unknown,
): string {
  const safeOrg = requireNonEmptyString('org', org);
  const safeWorkspace = requireNonEmptyString('workspace', workspace);
  const safeAppId = requireNonEmptyString('appId', appId);
  if (params === null || typeof params !== 'object' || Array.isArray(params)) {
    throw new Error('Interactions path parameters are required');
  }
  const safeParams = params as Record<string, unknown>;

  const from = typeof safeParams.from === 'string' ? safeParams.from.trim() : '';
  const to = typeof safeParams.to === 'string' ? safeParams.to.trim() : '';
  if (from === '' || !ISO_LIKE_RE.test(from)) {
    throw new Error('from must be a non-empty ISO-like date/time');
  }
  if (to === '' || !ISO_LIKE_RE.test(to)) {
    throw new Error('to must be a non-empty ISO-like date/time');
  }

  const rawLimit =
    safeParams.limit === undefined ? INTERACTIONS_LIMIT_DEFAULT : safeParams.limit;
  if (
    typeof rawLimit !== 'number' ||
    !Number.isFinite(rawLimit) ||
    !Number.isInteger(rawLimit) ||
    rawLimit < 1
  ) {
    throw new Error('limit must be a positive integer');
  }
  if (rawLimit > INTERACTIONS_LIMIT_MAX) {
    throw new Error('limit must be 1000 or less');
  }

  const search = new URLSearchParams();
  search.set('from', from);
  search.set('to', to);
  search.set('limit', String(rawLimit));
  search.set('include_transcript', 'false');
  search.set('include_forwarded_calls', 'true');
  return (
    '/api/analytics/v1/' +
    encodeURIComponent(safeOrg) +
    '/' +
    encodeURIComponent(safeWorkspace) +
    '/' +
    encodeURIComponent(safeAppId) +
    '/interactions?' +
    search.toString()
  );
}

function extractInteractionArray(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (!isPlainObject(raw)) return [];
  if (Array.isArray(raw.items)) return raw.items;
  if (Array.isArray(raw.data)) return raw.data;
  if (Array.isArray(raw.interactions)) return raw.interactions;
  return [];
}

function compactForwardedCalls(value: unknown): ForwardedCallSummary[] {
  if (!Array.isArray(value)) return [];
  const out: ForwardedCallSummary[] = [];
  for (const row of value) {
    if (!isPlainObject(row)) continue;
    const status = typeof row.status === 'string' ? row.status.trim().toLowerCase() : '';
    if (status.length === 0) continue;
    out.push({ status });
  }
  return out;
}

/**
 * Extract interactions from an array or an object `items`/`data`/`interactions`
 * array and reduce each to the allowlisted summary shape
 * `{interaction_id, forwarded_calls:[{status}]}`. Items without a non-empty
 * string id (checked as interaction_id then id) are dropped; no other
 * provider field is copied.
 */
export function parseInteractionList(raw: unknown): InteractionSummary[] {
  const items = extractInteractionArray(raw);
  const out: InteractionSummary[] = [];
  for (const item of items) {
    if (!isPlainObject(item)) continue;

    let interactionId = '';
    if (typeof item.interaction_id === 'string' && item.interaction_id.trim().length > 0) {
      interactionId = item.interaction_id.trim();
    } else if (typeof item.id === 'string' && item.id.trim().length > 0) {
      interactionId = item.id.trim();
    }
    if (interactionId.length === 0) continue;

    out.push({
      interaction_id: interactionId,
      forwarded_calls: compactForwardedCalls(item.forwarded_calls),
    });
  }
  return out;
}

function isAllowedTransferStatus(value: string): value is TransferStatus {
  return (ALLOWED_TRANSFER_STATUSES as string[]).includes(value);
}

/**
 * Extract deterministic transfer enrichment from an interaction's
 * forwarded_calls array. Returns null when forwarded_calls is missing, empty
 * or non-array, or when no allowlisted status is present. `connected` wins;
 * otherwise the failing priority is failed, voicemail, no_answer, busy.
 */
export function parseTransferEnrichment(interaction: unknown): TransferEnrichment | null {
  if (!isPlainObject(interaction)) return null;
  const forwarded = interaction.forwarded_calls;
  if (!Array.isArray(forwarded) || forwarded.length === 0) return null;

  const statuses = new Set<TransferStatus>();
  for (const row of forwarded) {
    if (!isPlainObject(row)) continue;
    const raw = row.status;
    if (typeof raw !== 'string') continue;
    const status = raw.trim().toLowerCase();
    if (status.length === 0) continue;
    if (isAllowedTransferStatus(status)) statuses.add(status);
  }

  if (statuses.has('connected')) {
    return { transfer_answered: true, transfer_status: 'connected' };
  }
  for (const status of FAILING_PRIORITY) {
    if (statuses.has(status)) {
      return { transfer_answered: false, transfer_status: status };
    }
  }
  return null;
}

function isInteractionListResponse(raw: unknown): boolean {
  if (Array.isArray(raw)) return true;
  if (!isPlainObject(raw)) return false;
  return (
    Array.isArray(raw.items) ||
    Array.isArray(raw.data) ||
    Array.isArray(raw.interactions)
  );
}

/**
 * Create the analytics provider port backed by the shared `sarvamRequest`
 * transport (GET retry-safe). `available` is true only when a non-empty API key
 * string was supplied. The port never reads environment variables, never logs
 * and never returns the key, raw provider body or personal data.
 */
export function createSarvamAnalyticsPort(config: SarvamAnalyticsPortConfig): SarvamAnalyticsPort {
  const safeConfig: SarvamAnalyticsPortConfig = isPlainObject(config) ? config : {};
  const apiKey = typeof safeConfig.apiKey === 'string' ? safeConfig.apiKey : '';
  const available = apiKey.trim().length > 0;
  const baseOptions = {
    fetchImpl: safeConfig.fetchImpl,
    sleep: safeConfig.sleep,
    timeoutMs: safeConfig.timeoutMs,
  };

  return {
    available,

    async listInteractions(input: AnalyticsListInput): Promise<AnalyticsListResult> {
      if (!available) return { ok: false, error: 'provider_not_configured' };
      if (!isPlainObject(input)) return { ok: false, error: 'invalid_request' };

      const safe = input as Record<string, unknown>;
      let path: string;
      try {
        path = interactionsPath(safe.orgId, safe.workspaceId, safe.appId, {
          from: safe.from,
          to: safe.to,
          limit: safe.limit,
        });
      } catch {
        return { ok: false, error: 'invalid_request' };
      }

      try {
        const response = await sarvamRequest<unknown>(
          'GET',
          path,
          undefined,
          apiKey,
          baseOptions,
        );
        if (!isInteractionListResponse(response)) {
          return { ok: false, error: 'provider_error' };
        }
        return { ok: true, interactions: parseInteractionList(response) };
      } catch {
        return { ok: false, error: 'provider_error' };
      }
    },
  };
}
