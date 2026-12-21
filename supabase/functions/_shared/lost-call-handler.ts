/**
 * Phase 8 lost-call-check cron handler and lost-call-import browser handler
 * (PIPE-14, PRIV-04, SEC-03, T-8-19, T-8-20, T-8-21, T-8-22).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports,
 * no environment reads, no direct network calls and no logging. Only Web
 * globals (Request, Response, Headers, TextEncoder) and injected ports are
 * used so `node --test` imports this module unchanged.
 *
 * lost-call-check (cron-only POST x-cron-secret):
 *   - missing Vobiz credentials, missing settings.business_number, or an
 *     unavailable provider port returns fixed
 *     {ok:true, missed_created:0, missed_calls_created:0,
 *      provider_configured:false} with zero provider calls;
 *   - otherwise fetches at most 5 pages of 100 inbound CDRs for the last
 *     2 hours, filters/normalises rows against the configured business
 *     number through lost-call-rules, ingests them with
 *     phase8_lost_call_ingest('vobiz_cdr', rows) and returns counts only
 *     (missed_created equals followups_created).
 *
 * lost-call-import (browser, admin/manager only):
 *   - OPTIONS -> 204 CORS preflight before auth and non-POST -> 405;
 *   - authenticateDashboardRequest roles admin and manager before reading
 *     any body or touching the store (agent/viewer 403, zero store calls);
 *   - raw JSON body cap 32 MiB (covers JSON escaping of the 5 MiB CSV) and
 *     decoded UTF-8 csv_text cap 5 MiB both return 413 too_large without
 *     calling the store; strict {csv_text} body only;
 *   - CSV parsed in memory via RFC 4180 rules, never echoed, previewed or
 *     retained; ingests with phase8_lost_call_ingest('csv_upload', rows) and
 *     returns the exact count object only.
 */

import { guardCronRequest } from './job-cron-auth.ts';
import {
  authenticateDashboardRequest,
  jsonResponse,
  methodNotAllowed,
  preflightResponse,
} from './dashboard-auth.ts';
import {
  buildLostCallCheckResponse,
  buildLostCallImportResponse,
  mergeLostCallCounts,
  normaliseVobizCdrRecords,
  parseLostCallCsv,
  shapeLostCallCounts,
  unconfiguredLostCallCheckResponse,
} from './lost-call-rules.ts';

export const LOST_CALL_JSON_BODY_MAX_BYTES = 32 * 1024 * 1024;
export const LOST_CALL_CSV_TEXT_MAX_BYTES = 5 * 1024 * 1024;
const LOST_CALL_CHECK_PAGE_LIMIT = 100;
const LOST_CALL_CHECK_MAX_PAGES = 5;
const TWO_HOURS_MS = 2 * 60 * 60 * 1000;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function trimmedText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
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

function cronJson(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function internalError(): Response {
  return jsonResponse(500, { ok: false, error: 'internal_error' });
}

function cronInternalError(): Response {
  return cronJson(500, { ok: false, error: 'internal_error' });
}

function providerError(): Response {
  return cronJson(502, { ok: false, error: 'provider_error' });
}

function unconfiguredCheck(): Response {
  return cronJson(200, unconfiguredLostCallCheckResponse());
}

export interface LostCallCheckHandlerDeps {
  cronSecret?: unknown;
  auth?: unknown;
  store?: unknown;
  vobiz?: unknown;
  now?: unknown;
}

/**
 * Create the hourly Vobiz CDR lost-call-check cron handler.
 */
export function createLostCallCheckHandler(
  deps: LostCallCheckHandlerDeps,
): (request: Request) => Promise<Response> {
  const safeDeps: Record<string, unknown> = isPlainObject(deps) ? deps : {};
  const cronSecret = resolveCronSecret(safeDeps);
  const store = safeDeps.store as Record<string, unknown> | undefined;
  const vobiz = safeDeps.vobiz as Record<string, unknown> | undefined;

  return async function lostCallCheckHandler(request: Request): Promise<Response> {
    try {
      const guard = guardCronRequest(request, cronSecret);
      if (!guard.ok) return guard.response;

      if (!store || typeof store !== 'object') return cronInternalError();

      const vobizAvailable =
        isPlainObject(vobiz) &&
        vobiz.available === true &&
        typeof vobiz.listCdrsPage === 'function';
      if (!vobizAvailable) return unconfiguredCheck();

      const nowMs = resolveNowMs(safeDeps.now);
      if (nowMs === null) return cronInternalError();
      const toIso = new Date(nowMs).toISOString();
      const fromIso = new Date(nowMs - TWO_HOURS_MS).toISOString();

      let businessResult: unknown;
      try {
        if (typeof store.getBusinessNumber !== 'function') {
          return cronInternalError();
        }
        businessResult = await (
          store.getBusinessNumber as () => Promise<unknown>
        )();
      } catch {
        return cronInternalError();
      }
      if (!isPlainObject(businessResult) || businessResult.ok !== true) {
        return cronInternalError();
      }
      const businessNumber = trimmedText(businessResult.businessNumber);
      if (businessNumber.length === 0) return unconfiguredCheck();

      const records: unknown[] = [];
      for (let page = 1; page <= LOST_CALL_CHECK_MAX_PAGES; page += 1) {
        let pageResult: unknown;
        try {
          pageResult = await (
            vobiz!.listCdrsPage as (input: Record<string, unknown>) => Promise<unknown>
          )({
            from: fromIso,
            to: toIso,
            page,
            limit: LOST_CALL_CHECK_PAGE_LIMIT,
          });
        } catch {
          return providerError();
        }
        if (!isPlainObject(pageResult)) return providerError();
        if (pageResult.ok !== true) {
          if (pageResult.error === 'provider_not_configured') {
            return unconfiguredCheck();
          }
          return providerError();
        }
        if (!Array.isArray(pageResult.records)) return providerError();
        const pageRows = pageResult.records.slice(0, LOST_CALL_CHECK_PAGE_LIMIT);
        for (const row of pageRows) records.push(row);
        if (pageRows.length < LOST_CALL_CHECK_PAGE_LIMIT) break;
      }

      const normalised = normaliseVobizCdrRecords(records, { businessNumber });

      let ingestResult: unknown;
      try {
        if (typeof store.ingestLostCalls !== 'function') {
          return cronInternalError();
        }
        ingestResult = await (
          store.ingestLostCalls as (
            source: string,
            rows: unknown[],
          ) => Promise<unknown>
        )('vobiz_cdr', normalised.rows);
      } catch {
        return cronInternalError();
      }
      if (!isPlainObject(ingestResult) || ingestResult.ok !== true) {
        return cronInternalError();
      }
      const shaped = shapeLostCallCounts(ingestResult.counts);
      if (!shaped.ok) return cronInternalError();

      const counts = mergeLostCallCounts(shaped.counts, normalised);
      return cronJson(200, buildLostCallCheckResponse(counts));
    } catch {
      return cronInternalError();
    }
  };
}

type CappedJsonBodyResult =
  | { ok: true; body: Record<string, unknown> }
  | { ok: false; response: Response };

function invalidPayloadResponse(): Response {
  return jsonResponse(400, { ok: false, error: 'invalid_payload' });
}

function tooLargeResponse(): Response {
  return jsonResponse(413, { ok: false, error: 'too_large' });
}

async function readJsonBodyWithCap(
  request: Request,
  maxBytes: number,
): Promise<CappedJsonBodyResult> {
  const contentLengthHeader =
    request && request.headers ? request.headers.get('content-length') : null;
  if (typeof contentLengthHeader === 'string' && /^\d+$/.test(contentLengthHeader.trim())) {
    const declared = Number(contentLengthHeader.trim());
    if (Number.isFinite(declared) && declared > maxBytes) {
      return { ok: false, response: tooLargeResponse() };
    }
  }
  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return { ok: false, response: invalidPayloadResponse() };
  }
  if (typeof raw !== 'string') {
    return { ok: false, response: invalidPayloadResponse() };
  }
  let bytes: number;
  try {
    bytes = new TextEncoder().encode(raw).length;
  } catch {
    return { ok: false, response: invalidPayloadResponse() };
  }
  if (bytes > maxBytes) {
    return { ok: false, response: tooLargeResponse() };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, response: invalidPayloadResponse() };
  }
  if (!isPlainObject(parsed)) {
    return { ok: false, response: invalidPayloadResponse() };
  }
  return { ok: true, body: parsed };
}

export interface LostCallImportHandlerDeps {
  auth?: unknown;
  store?: unknown;
}

/**
 * Create the admin/manager browser-facing CSV fallback upload handler.
 */
export function createLostCallImportHandler(
  deps: LostCallImportHandlerDeps,
): (request: Request) => Promise<Response> {
  const safeDeps: Record<string, unknown> = isPlainObject(deps) ? deps : {};
  const auth = safeDeps.auth;
  const store = safeDeps.store as Record<string, unknown> | undefined;

  return async function lostCallImportHandler(request: Request): Promise<Response> {
    try {
      if (request && request.method === 'OPTIONS') {
        return preflightResponse(['POST']);
      }
      if (!request || request.method !== 'POST') {
        return methodNotAllowed(['POST']);
      }
      if (
        !auth ||
        typeof auth !== 'object' ||
        !store ||
        typeof store !== 'object'
      ) {
        return internalError();
      }

      const authResult = await authenticateDashboardRequest(request, {
        auth: auth as never,
        roles: ['admin', 'manager'],
      });
      if (!authResult.ok) return authResult.response;

      const bodyResult = await readJsonBodyWithCap(
        request,
        LOST_CALL_JSON_BODY_MAX_BYTES,
      );
      if (!bodyResult.ok) return bodyResult.response;

      const body = bodyResult.body;
      const keys = Object.keys(body);
      if (keys.length !== 1 || keys[0] !== 'csv_text') {
        return invalidPayloadResponse();
      }
      if (!Object.prototype.hasOwnProperty.call(body, 'csv_text')) {
        return invalidPayloadResponse();
      }
      if (typeof body.csv_text !== 'string') {
        return invalidPayloadResponse();
      }

      let csvText = body.csv_text;
      if (csvText.trim().length === 0) {
        csvText = '';
        return jsonResponse(400, { ok: false, error: 'invalid_file' });
      }
      if (csvText.length > LOST_CALL_CSV_TEXT_MAX_BYTES) {
        csvText = '';
        return tooLargeResponse();
      }
      let csvBytes: number;
      try {
        csvBytes = new TextEncoder().encode(csvText).length;
      } catch {
        csvText = '';
        return invalidPayloadResponse();
      }
      if (csvBytes > LOST_CALL_CSV_TEXT_MAX_BYTES) {
        csvText = '';
        return tooLargeResponse();
      }

      let businessResult: unknown;
      try {
        if (typeof store.getBusinessNumber !== 'function') {
          return internalError();
        }
        businessResult = await (
          store.getBusinessNumber as () => Promise<unknown>
        )();
      } catch {
        return internalError();
      }
      if (!isPlainObject(businessResult) || businessResult.ok !== true) {
        return internalError();
      }
      const businessNumber = trimmedText(businessResult.businessNumber);

      const parsed = parseLostCallCsv(csvText, { businessNumber });
      csvText = '';
      if (!parsed.ok) {
        return jsonResponse(400, { ok: false, error: parsed.error });
      }

      let ingestResult: unknown;
      try {
        if (typeof store.ingestLostCalls !== 'function') {
          return internalError();
        }
        ingestResult = await (
          store.ingestLostCalls as (
            source: string,
            rows: unknown[],
          ) => Promise<unknown>
        )('csv_upload', parsed.rows);
      } catch {
        return internalError();
      }
      if (!isPlainObject(ingestResult) || ingestResult.ok !== true) {
        if (isPlainObject(ingestResult) && ingestResult.error === 'invalid_payload') {
          return invalidPayloadResponse();
        }
        return internalError();
      }
      const shaped = shapeLostCallCounts(ingestResult.counts);
      if (!shaped.ok) return internalError();

      const counts = mergeLostCallCounts(shaped.counts, {
        totalRows: parsed.totalRows,
        invalidRows: parsed.invalidRows,
        duplicateRows: parsed.duplicateRows,
      });
      return jsonResponse(200, buildLostCallImportResponse(counts));
    } catch {
      return internalError();
    }
  };
}
