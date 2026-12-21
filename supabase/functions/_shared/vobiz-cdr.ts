/**
 * Phase 8 Vobiz CDR API client (PIPE-14, PRIV-04, T-8-20, T-8-22).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports,
 * no environment reads, no logging and no table access. Network access uses
 * only the injected fetch implementation (or globalThis.fetch in the Edge
 * runtime) with an AbortController timeout (15 seconds default).
 *
 * Endpoint:
 *   GET https://api.vobiz.ai/api/v1/Account/{auth_id}/cdr
 *   headers: X-Auth-ID: authId, X-Auth-Token: authToken
 *   query:   from, to, call_direction=inbound, limit (<=100), page
 *
 * Safety contract:
 *   - `available` is true only when both injected auth values are nonblank;
 *     otherwise every call returns fixed `provider_not_configured` with zero
 *     fetch calls;
 *   - invalid query inputs return fixed `invalid_request` with zero fetch
 *     calls;
 *   - exactly one GET is issued per page (never retried on provider error);
 *   - response rows are reduced to allowlisted CDR fields only (uuid/call_id,
 *     caller/from/from_number, destination/to/to_number, start_time/started_at,
 *     duration/duration_sec/billsec, call_direction/direction) - provider cost,
 *     auth headers, raw body and unrelated fields are dropped;
 *   - errors (`provider_not_configured`, `provider_error`, `invalid_request`)
 *     never include auth header values, caller numbers, raw body or response
 *     text.
 */

export const VOBIZ_CDR_DEFAULT_TIMEOUT_MS = 15000;
export const VOBIZ_CDR_DEFAULT_LIMIT = 100;
export const VOBIZ_CDR_MAX_LIMIT = 100;
export const VOBIZ_CDR_BASE_URL = 'https://api.vobiz.ai/api/v1/Account';

const ALLOWED_RECORD_KEYS: string[] = [
  'uuid',
  'call_id',
  'caller',
  'from',
  'from_number',
  'destination',
  'to',
  'to_number',
  'start_time',
  'started_at',
  'duration',
  'duration_sec',
  'billsec',
  'call_direction',
  'direction',
];

export type VobizCdrErrorCode =
  | 'provider_not_configured'
  | 'provider_error'
  | 'invalid_request';

export interface VobizCdrFetchInit {
  method: string;
  headers: Record<string, string>;
  signal: AbortSignal;
}

export interface VobizCdrFetchResponseLike {
  status?: unknown;
  ok?: unknown;
  json?: () => Promise<unknown>;
  text?: () => Promise<string>;
}

export type VobizCdrFetch = (
  url: string,
  init: VobizCdrFetchInit,
) => Promise<VobizCdrFetchResponseLike>;

export interface VobizCdrPageInput {
  from: unknown;
  to: unknown;
  page: unknown;
  limit?: unknown;
}

export type VobizCdrPageResult =
  | { ok: true; records: Record<string, unknown>[] }
  | { ok: false; error: VobizCdrErrorCode };

export interface VobizCdrClient {
  available: boolean;
  listCdrsPage(input: VobizCdrPageInput): Promise<VobizCdrPageResult>;
}

export interface VobizCdrClientDeps {
  authId?: unknown;
  authToken?: unknown;
  fetchImpl?: VobizCdrFetch;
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

function isIsoLike(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim().length === 0) return false;
  const ms = Date.parse(value.trim());
  return Number.isFinite(ms);
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1;
}

function extractRecordArray(raw: unknown): unknown[] | null {
  if (Array.isArray(raw)) return raw;
  if (!isPlainObject(raw)) return null;
  const keys = ['records', 'cdrs', 'items', 'data'];
  for (const key of keys) {
    if (Array.isArray(raw[key])) return raw[key] as unknown[];
  }
  if (isPlainObject(raw.data)) {
    for (const key of keys) {
      if (Array.isArray(raw.data[key])) return raw.data[key] as unknown[];
    }
  }
  return null;
}

function extractAllowlistedRecord(record: unknown): Record<string, unknown> | null {
  if (!isPlainObject(record)) return null;
  const out: Record<string, unknown> = {};
  let any = false;
  for (const key of ALLOWED_RECORD_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(record, key)) continue;
    const value = record[key];
    if (
      value === null ||
      typeof value === 'string' ||
      (typeof value === 'number' && Number.isFinite(value))
    ) {
      out[key] = value;
      any = true;
    }
  }
  return any ? out : null;
}

export function createVobizCdrClient(deps?: VobizCdrClientDeps): VobizCdrClient {
  const safeDeps: Record<string, unknown> = isPlainObject(deps)
    ? (deps as Record<string, unknown>)
    : {};
  const authId = trimmedString(safeDeps.authId);
  const authToken = trimmedString(safeDeps.authToken);
  const available = authId.length > 0 && authToken.length > 0;
  const timeoutMs =
    typeof safeDeps.timeoutMs === 'number' &&
    Number.isFinite(safeDeps.timeoutMs) &&
    safeDeps.timeoutMs > 0
      ? safeDeps.timeoutMs
      : VOBIZ_CDR_DEFAULT_TIMEOUT_MS;

  return {
    available,

    async listCdrsPage(input: VobizCdrPageInput): Promise<VobizCdrPageResult> {
      if (!available) return { ok: false, error: 'provider_not_configured' };
      if (!isPlainObject(input)) return { ok: false, error: 'invalid_request' };

      const from = trimmedString(input.from);
      const to = trimmedString(input.to);
      if (!isIsoLike(from) || !isIsoLike(to)) {
        return { ok: false, error: 'invalid_request' };
      }
      const page = input.page;
      if (!isPositiveInt(page)) return { ok: false, error: 'invalid_request' };

      let limit = VOBIZ_CDR_DEFAULT_LIMIT;
      if (input.limit !== undefined) {
        if (
          typeof input.limit !== 'number' ||
          !Number.isInteger(input.limit) ||
          input.limit < 1 ||
          input.limit > VOBIZ_CDR_MAX_LIMIT
        ) {
          return { ok: false, error: 'invalid_request' };
        }
        limit = input.limit;
      }

      let fetchFn: VobizCdrFetch | undefined;
      try {
        if (typeof safeDeps.fetchImpl === 'function') {
          fetchFn = safeDeps.fetchImpl as VobizCdrFetch;
        } else if (typeof (globalThis as { fetch?: unknown }).fetch === 'function') {
          fetchFn = (globalThis as { fetch: VobizCdrFetch }).fetch;
        }
      } catch {
        fetchFn = undefined;
      }
      if (typeof fetchFn !== 'function') {
        return { ok: false, error: 'provider_error' };
      }

      const search = new URLSearchParams();
      search.set('from', from);
      search.set('to', to);
      search.set('call_direction', 'inbound');
      search.set('limit', String(limit));
      search.set('page', String(page));
      const url =
        VOBIZ_CDR_BASE_URL +
        '/' +
        encodeURIComponent(authId) +
        '/cdr?' +
        search.toString();

      const controller = new AbortController();
      let rejectTimeout: ((reason: Error) => void) | undefined;
      const timeoutPromise = new Promise<never>((_, reject) => {
        rejectTimeout = reject;
      });
      const timer = setTimeout(() => {
        try {
          controller.abort();
        } catch {
          // Abort is best-effort; the race below still settles.
        }
        if (rejectTimeout) rejectTimeout(new Error('timeout'));
      }, timeoutMs);

      let response: VobizCdrFetchResponseLike;
      try {
        response = await Promise.race([
          fetchFn(url, {
            method: 'GET',
            headers: {
              'X-Auth-ID': authId,
              'X-Auth-Token': authToken,
            },
            signal: controller.signal,
          }),
          timeoutPromise,
        ]);
      } catch {
        clearTimeout(timer);
        return { ok: false, error: 'provider_error' };
      }
      clearTimeout(timer);

      const status =
        response !== null &&
        typeof response === 'object' &&
        typeof response.status === 'number'
          ? response.status
          : response !== null && typeof response === 'object' && response.ok === true
            ? 200
            : 0;
      if (!(status >= 200 && status < 300)) {
        return { ok: false, error: 'provider_error' };
      }

      let payload: unknown;
      try {
        if (typeof response.json === 'function') {
          payload = await response.json();
        } else if (typeof response.text === 'function') {
          const text = await response.text();
          payload = JSON.parse(text);
        } else {
          return { ok: false, error: 'provider_error' };
        }
      } catch {
        return { ok: false, error: 'provider_error' };
      }

      const rows = extractRecordArray(payload);
      if (rows === null) return { ok: false, error: 'provider_error' };
      const records: Record<string, unknown>[] = [];
      for (const row of rows) {
        const picked = extractAllowlistedRecord(row);
        if (picked !== null) records.push(picked);
      }
      return { ok: true, records };
    },
  };
}
