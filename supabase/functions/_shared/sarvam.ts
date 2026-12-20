/**
 * Shared Sarvam API transport (Phase 1 hardened contract, D-14 / AGENT-16).
 *
 * Policy (plan section 14, AGENT-16, D-14):
 *   - one module for every Sarvam REST call;
 *   - 15 second default timeout per attempt, enforced with AbortController
 *     for both the request and the response body read; the timeout is
 *     injectable so tests stay fast;
 *   - two retries with deterministic, jitter-free exponential backoff on
 *     429/5xx for safe calls (initial attempt + 2 retries = max 3 attempts).
 *     A 429 honours a Retry-After header (numeric seconds or HTTP-date) only
 *     when present and parseable, capped at the caller's timeout budget;
 *     absent/unparseable values fall back to exponential backoff. Timeouts
 *     and network throws are never retried;
 *   - explicit `idempotent` contract: only the safe/idempotent methods GET,
 *     HEAD, OPTIONS, PUT and DELETE are treated as safe to retry by default.
 *     PATCH and POST are NOT retried unless the caller passes
 *     `idempotent: true` (a duplicate create or replayed partial update is
 *     worse than a surfaced error); a flagged call gets the same 3-attempt
 *     ceiling;
 *   - paths must be relative to https://apps.sarvam.ai: absolute URLs,
 *     scheme-prefixed paths and protocol-relative paths are rejected before
 *     any fetch so the API key can never be sent to another host;
 *   - concurrency: every attempt counter, timer and AbortController is local
 *     to one invocation — there is no module-level mutable state, so
 *     concurrent calls share nothing;
 *   - the API key is a caller-supplied parameter, sent as the `X-API-Key`
 *     header on every attempt; this module never reads env vars or hardcodes
 *     a key, and never places the key in a log line, error or return value;
 *   - every error/retry/timeout log goes through safeLog + redactPii from
 *     `./log.ts`; raw response bodies, headers, phone numbers and transcript
 *     text are never logged;
 *   - SarvamError carries status, category and attempt count only.
 *
 * Endpoint-specific wrappers (deployments, analytics, outbound, webhook
 * delivery APIs) are deliberately NOT added in Phase 1 — see COVERAGE.md.
 *
 * Erasable TypeScript only (interfaces/annotations, no enums/namespaces) and
 * global fetch/AbortController so `node --test` runs it today and Deno runs it
 * later.
 */

import { redactPii, safeLog } from './log.ts';

export const DEFAULT_TIMEOUT_MS = 15000;
const SARVAM_BASE_URL = 'https://apps.sarvam.ai';
const MAX_ATTEMPTS = 3; // initial attempt + 2 retries
const BASE_BACKOFF_MS = 250;
const MAX_BACKOFF_MS = 2000;

export type SarvamErrorCategory = 'timeout' | 'network' | 'http' | 'rate_limited' | 'config';

export interface SarvamResponseLike {
  status: number;
  ok?: boolean;
  headers?: unknown;
  text?: () => Promise<string>;
  json?: () => Promise<unknown>;
  body?: unknown;
}

export interface SarvamFetchInit {
  method: string;
  headers: Record<string, string>;
  body?: unknown;
  signal?: AbortSignal;
}

export type SarvamFetchLike = (url: string, init: SarvamFetchInit) => Promise<SarvamResponseLike>;

export interface SarvamRequestOptions {
  fetchImpl?: SarvamFetchLike;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
  idempotent?: boolean;
}

/**
 * Typed transport error. Never carries a response body, headers, the API key
 * value, or any phone/transcript content — status, category and attempt count
 * only.
 */
export class SarvamError extends Error {
  name: string;
  status: number | null;
  category: SarvamErrorCategory;
  attempts: number;

  constructor(
    category: SarvamErrorCategory,
    message: string,
    status: number | null = null,
    attempts: number = 1,
  ) {
    super(message);
    this.name = 'SarvamError';
    this.status = status;
    this.category = category;
    this.attempts = attempts;
  }
}

/**
 * URL-encode an interaction_id for use as a path segment.
 * Sarvam interaction ids are opaque and may contain a slash (`<YYYYMMDD>/<id>`),
 * so the whole id is encoded (`%2F`).
 */
export function buildInteractionPath(interactionId: string): string {
  return encodeURIComponent(interactionId);
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function resolveUrl(path: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith('//')) {
    throw new SarvamError(
      'config',
      'Sarvam path must be relative to https://apps.sarvam.ai',
      null,
      0,
    );
  }
  return `${SARVAM_BASE_URL}${path.startsWith('/') ? '' : '/'}${path}`;
}

async function drainResponseBody(res: SarvamResponseLike): Promise<void> {
  try {
    if (typeof res.text === 'function') {
      await res.text();
      return;
    }
    const body = res.body as { cancel?: () => Promise<void> } | undefined;
    if (body !== null && body !== undefined && typeof body.cancel === 'function') {
      await body.cancel();
    }
  } catch {
    // Best-effort drain: a failed body read must not mask the HTTP error.
  }
}

function getResponseHeader(res: SarvamResponseLike, name: string): string | null {
  const headers = res.headers;
  if (headers === null || headers === undefined) return null;
  if (typeof (headers as { get?: unknown }).get === 'function') {
    const value = (headers as { get: (n: string) => string | null }).get(name);
    return value === undefined || value === null ? null : String(value);
  }
  if (typeof headers === 'object') {
    const lower = name.toLowerCase();
    for (const [key, value] of Object.entries(headers as Record<string, unknown>)) {
      if (key.toLowerCase() === lower && value !== undefined && value !== null) {
        return String(value);
      }
    }
  }
  return null;
}

/**
 * Retry-After honouring for 429 responses only: numeric seconds or an HTTP-date.
 * Absent/unparseable values return null (caller falls back to exponential
 * backoff); parseable values are capped at the caller's timeout budget so a
 * single wait cannot exceed timeoutMs.
 */
function parseRetryAfterMs(res: SarvamResponseLike, timeoutMs: number): number | null {
  const raw = getResponseHeader(res, 'retry-after');
  if (raw === null) return null;
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number.parseInt(trimmed, 10);
    if (!Number.isFinite(seconds)) return null;
    return Math.min(seconds * 1000, timeoutMs);
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isNaN(dateMs)) return null;
  const delta = dateMs - Date.now();
  if (!Number.isFinite(delta)) return null;
  return Math.min(Math.max(delta, 0), timeoutMs);
}

async function readResponseBody(res: SarvamResponseLike): Promise<unknown> {
  if (typeof res.text === 'function') {
    const raw = await res.text();
    if (raw === undefined || raw === null) return null;
    if (typeof raw !== 'string') return raw;
    if (raw.length === 0) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }
  if (typeof res.json === 'function') {
    return await res.json();
  }
  if (res.body !== undefined) return res.body;
  return null;
}

/**
 * Send one Sarvam REST request through the shared transport.
 *
 * `apiKey` is always supplied by the caller (Edge Function secrets in later
 * phases) and is sent as `X-API-Key` on every attempt including retries.
 */
export async function sarvamRequest<T = unknown>(
  method: string,
  path: string,
  body: unknown,
  apiKey: string,
  options: SarvamRequestOptions = {},
): Promise<T> {
  const upperMethod = String(method || 'GET').toUpperCase();
  if (typeof apiKey !== 'string' || apiKey.length === 0) {
    throw new SarvamError('config', 'Sarvam API key must be supplied by the caller', null, 0);
  }
  const fetchImpl =
    options.fetchImpl ?? (globalThis.fetch as unknown as SarvamFetchLike | undefined);
  if (typeof fetchImpl !== 'function') {
    throw new SarvamError('config', 'No fetch implementation is available', null, 1);
  }
  const sleep = options.sleep ?? defaultSleep;
  const timeoutMs =
    typeof options.timeoutMs === 'number' &&
    Number.isFinite(options.timeoutMs) &&
    options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_TIMEOUT_MS;

  const SAFE_TO_RETRY = new Set(['GET', 'HEAD', 'OPTIONS', 'PUT', 'DELETE']);
  const canRetry = SAFE_TO_RETRY.has(upperMethod) || options.idempotent === true;
  const maxAttempts = canRetry ? MAX_ATTEMPTS : 1;
  const url = resolveUrl(String(path));
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new SarvamError('config', 'Sarvam URL could not be resolved', null, 0);
  }
  if (parsedUrl.origin !== SARVAM_BASE_URL) {
    throw new SarvamError(
      'config',
      'Sarvam path must resolve to https://apps.sarvam.ai',
      null,
      0,
    );
  }
  const safePath = String(path);

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const headers: Record<string, string> = { 'X-API-Key': apiKey };
    const init: SarvamFetchInit = {
      method: upperMethod,
      headers,
      signal: controller.signal,
    };
    if (body !== undefined) {
      if (body === null || typeof body === 'string') {
        init.body = body;
        if (typeof body === 'string' && body.length > 0) {
          headers['Content-Type'] = 'application/json';
        }
      } else {
        init.body = JSON.stringify(body);
        headers['Content-Type'] = 'application/json';
      }
    }

    let res: SarvamResponseLike;
    try {
      res = await fetchImpl(url, init);
    } catch {
      clearTimeout(timer);
      const aborted = controller.signal.aborted;
      const category: SarvamErrorCategory = aborted ? 'timeout' : 'network';
      const message = aborted
        ? `Sarvam request timed out after ${timeoutMs}ms`
        : 'Sarvam request failed before a response was received';
      safeLog(
        aborted ? 'warn' : 'error',
        aborted ? 'sarvam_request_timeout' : 'sarvam_request_network_error',
        redactPii({
          method: upperMethod,
          path: safePath,
          category,
          attempt,
          maxAttempts,
          timeoutMs,
        }),
      );
      throw new SarvamError(category, message, null, attempt);
    }

    const status =
      typeof res.status === 'number' ? res.status : res.ok === true ? 200 : 0;

    if (status >= 200 && status < 300) {
      try {
        return (await readResponseBody(res)) as T;
      } catch {
        const aborted = controller.signal.aborted;
        safeLog(
          aborted ? 'warn' : 'error',
          aborted ? 'sarvam_request_timeout' : 'sarvam_request_network_error',
          redactPii({
            method: upperMethod,
            path: safePath,
            attempt,
            maxAttempts,
            timeoutMs,
          }),
        );
        throw new SarvamError(
          aborted ? 'timeout' : 'network',
          aborted
            ? `Sarvam request timed out after ${timeoutMs}ms`
            : 'Sarvam request failed while reading the response body',
          null,
          attempt,
        );
      } finally {
        clearTimeout(timer);
      }
    }

    // Non-2xx: drain/cancel the failed response body while the attempt timer
    // still bounds it so sockets/streams are not left open on retry or throw.
    await drainResponseBody(res);
    clearTimeout(timer);

    if ((status === 429 || status >= 500) && canRetry && attempt < maxAttempts) {
      const exponentialDelayMs = Math.min(BASE_BACKOFF_MS * 2 ** (attempt - 1), MAX_BACKOFF_MS);
      const retryAfterMs = status === 429 ? parseRetryAfterMs(res, timeoutMs) : null;
      const delayMs = retryAfterMs !== null ? retryAfterMs : exponentialDelayMs;
      safeLog(
        'warn',
        'sarvam_request_retry',
        redactPii({
          method: upperMethod,
          path: safePath,
          status,
          attempt,
          maxAttempts,
          delayMs,
        }),
      );
      await sleep(delayMs);
      continue;
    }

    const category: SarvamErrorCategory = status === 429 ? 'rate_limited' : 'http';
    safeLog(
      'error',
      'sarvam_request_failed',
      redactPii({
        method: upperMethod,
        path: safePath,
        status,
        category,
        attempt,
        maxAttempts,
      }),
    );
    throw new SarvamError(
      category,
      `Sarvam request failed with status ${status}`,
      status,
      attempt,
    );
  }

  throw new SarvamError('http', 'Sarvam request failed after exhausting attempts', null, maxAttempts);
}

export interface SarvamStreamResult {
  status: number;
  headers: unknown;
  body: unknown;
  contentType: string;
}

/**
 * Send one Sarvam REST request whose 2xx response body is returned as an
 * unread stream object (on-demand recording playback, PRIV-02).
 *
 * Same origin, key, timeout, retry and log policy as sarvamRequest: the
 * caller-supplied apiKey is sent as `X-API-Key` on every attempt; paths must
 * resolve to https://apps.sarvam.ai (absolute, scheme-prefixed and
 * protocol-relative paths are rejected before any fetch); a 15 second default
 * timeout bounds each attempt with AbortController; safe methods
 * (GET/HEAD/OPTIONS/PUT/DELETE) or an explicit `idempotent: true` flag get the
 * 3-attempt ceiling on 429/5xx, while timeouts and network throws are never
 * retried; failed response bodies are drained/cancelled while the attempt
 * timer is active; and every log call goes through safeLog + redactPii with
 * method/path/status/attempt counts only.
 *
 * On 2xx the body is NOT read or buffered here: the upstream stream object is
 * returned by identity so the caller can pass it straight through. Non-2xx
 * throws a typed SarvamError carrying status, category and attempt count only
 * (never a response body, header, query or the key).
 */
export async function sarvamStreamRequest(
  method: string,
  path: string,
  apiKey: string,
  options: SarvamRequestOptions = {},
): Promise<SarvamStreamResult> {
  const upperMethod = String(method || 'GET').toUpperCase();
  if (typeof apiKey !== 'string' || apiKey.length === 0) {
    throw new SarvamError('config', 'Sarvam API key must be supplied by the caller', null, 0);
  }
  const fetchImpl =
    options.fetchImpl ?? (globalThis.fetch as unknown as SarvamFetchLike | undefined);
  if (typeof fetchImpl !== 'function') {
    throw new SarvamError('config', 'No fetch implementation is available', null, 1);
  }
  const sleep = options.sleep ?? defaultSleep;
  const timeoutMs =
    typeof options.timeoutMs === 'number' &&
    Number.isFinite(options.timeoutMs) &&
    options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_TIMEOUT_MS;

  const SAFE_TO_RETRY = new Set(['GET', 'HEAD', 'OPTIONS', 'PUT', 'DELETE']);
  const canRetry = SAFE_TO_RETRY.has(upperMethod) || options.idempotent === true;
  const maxAttempts = canRetry ? MAX_ATTEMPTS : 1;
  const url = resolveUrl(String(path));
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new SarvamError('config', 'Sarvam URL could not be resolved', null, 0);
  }
  if (parsedUrl.origin !== SARVAM_BASE_URL) {
    throw new SarvamError(
      'config',
      'Sarvam path must resolve to https://apps.sarvam.ai',
      null,
      0,
    );
  }
  const safePath = String(path);

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const headers: Record<string, string> = { 'X-API-Key': apiKey };
    const init: SarvamFetchInit = {
      method: upperMethod,
      headers,
      signal: controller.signal,
    };

    let res: SarvamResponseLike;
    try {
      res = await fetchImpl(url, init);
    } catch {
      clearTimeout(timer);
      const aborted = controller.signal.aborted;
      const category: SarvamErrorCategory = aborted ? 'timeout' : 'network';
      const message = aborted
        ? `Sarvam request timed out after ${timeoutMs}ms`
        : 'Sarvam request failed before a response was received';
      safeLog(
        aborted ? 'warn' : 'error',
        aborted ? 'sarvam_stream_timeout' : 'sarvam_stream_network_error',
        redactPii({
          method: upperMethod,
          path: safePath,
          category,
          attempt,
          maxAttempts,
          timeoutMs,
        }),
      );
      throw new SarvamError(category, message, null, attempt);
    }

    const status =
      typeof res.status === 'number' ? res.status : res.ok === true ? 200 : 0;

    if (status >= 200 && status < 300) {
      clearTimeout(timer);
      const rawContentType = getResponseHeader(res, 'content-type');
      const contentType =
        rawContentType !== null && rawContentType.trim().length > 0
          ? rawContentType.trim()
          : 'audio/wav';
      return {
        status,
        headers: res.headers ?? null,
        body: res.body ?? null,
        contentType,
      };
    }

    // Non-2xx: drain/cancel the failed stream while the attempt timer bounds it.
    await drainResponseBody(res);
    clearTimeout(timer);

    if ((status === 429 || status >= 500) && canRetry && attempt < maxAttempts) {
      const exponentialDelayMs = Math.min(BASE_BACKOFF_MS * 2 ** (attempt - 1), MAX_BACKOFF_MS);
      const retryAfterMs = status === 429 ? parseRetryAfterMs(res, timeoutMs) : null;
      const delayMs = retryAfterMs !== null ? retryAfterMs : exponentialDelayMs;
      safeLog(
        'warn',
        'sarvam_stream_retry',
        redactPii({
          method: upperMethod,
          path: safePath,
          status,
          attempt,
          maxAttempts,
          delayMs,
        }),
      );
      await sleep(delayMs);
      continue;
    }

    const category: SarvamErrorCategory = status === 429 ? 'rate_limited' : 'http';
    safeLog(
      'error',
      'sarvam_stream_failed',
      redactPii({
        method: upperMethod,
        path: safePath,
        status,
        category,
        attempt,
        maxAttempts,
      }),
    );
    throw new SarvamError(
      category,
      `Sarvam request failed with status ${status}`,
      status,
      attempt,
    );
  }

  throw new SarvamError('http', 'Sarvam request failed after exhausting attempts', null, maxAttempts);
}
