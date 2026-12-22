/**
 * Phase 8 weekly-export cron handler and manual backup-export browser
 * handler (JOB-09, PRIV-04, SEC-03, T-8-37..T-8-41).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports,
 * no environment reads, no direct network calls, no direct table access and
 * no logging. Web globals (Request, Response, Headers, TextEncoder) and
 * injected ports only, so `node --test` imports this module unchanged.
 *
 * weekly-export (cron-only POST x-cron-secret):
 *   - uses job-cron-auth: blank secret -> constant JSON 500
 *     {ok:false, error:'server_misconfigured'}; OPTIONS/non-POST -> 405 with
 *     Allow: POST; wrong/missing x-cron-secret -> 401 before any store call;
 *   - runs the shared backup core with trigger weekly and returns JSON 200
 *     with EXACTLY {ok, copies_kept, storage_copy, email_copy,
 *     trigger:'weekly'} where ok is true only when storage_copy is 'created'
 *     AND email_copy is 'accepted' (so 018 dispatch sync records job_runs ok
 *     and allowlisted detail honestly);
 *   - unexpected errors return fixed JSON 500 {ok:false,
 *     error:'internal_error'} with no raw text, export data or secrets.
 *
 * backup-export (browser, admin/manager only):
 *   - OPTIONS -> 204 CORS preflight before non-POST 405;
 *   - authenticateDashboardRequest roles admin and manager before reading any
 *     body or touching the store/core (agent/viewer 403, zero core/store
 *     calls);
 *   - readJsonBody 64 KiB cap and strict exact {action:'manual'} body only
 *     (unknown keys or invalid value -> 400 invalid_payload);
 *   - runs the same core with trigger manual, records job_runs through
 *     store.recordJobRun('weekly-export', nowIso, ok, {copies_kept,
 *     storage_copy, email_copy, trigger:'manual'}) and returns exactly
 *     {ok:true, run_id, created_at, storage_copy, email_copy, copies_kept}
 *     (statuses inside ok true so the UI can show warnings);
 *   - unexpected errors return fixed JSON 500 {ok:false,
 *     error:'internal_error'}; export contents, attachment, recipient, API
 *     key and PII never appear in responses or logs.
 */

import { guardCronRequest } from './job-cron-auth.ts';
import {
  authenticateDashboardRequest,
  jsonResponse,
  methodNotAllowed,
  preflightResponse,
  readJsonBody,
} from './dashboard-auth.ts';
import { runBackupExport } from './backup-export-core.ts';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function resolveCronSecret(deps: Record<string, unknown>): unknown {
  if (typeof deps.cronSecret === 'string') return deps.cronSecret;
  if (typeof deps.auth === 'string') return deps.auth;
  if (isPlainObject(deps.auth) && typeof deps.auth.cronSecret === 'string') {
    return deps.auth.cronSecret;
  }
  return null;
}

function resolveNowIso(now: unknown): string | null {
  let raw: unknown;
  try {
    raw = typeof now === 'function' ? (now as () => unknown)() : new Date();
  } catch {
    return null;
  }
  let date: Date;
  try {
    if (raw instanceof Date || typeof raw === 'number' || typeof raw === 'string') {
      date = new Date(raw as Date | number | string);
    } else {
      date = new Date(NaN);
    }
  } catch {
    return null;
  }
  if (!Number.isFinite(date.getTime())) return null;
  return date.toISOString();
}

function cronJson(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function cronInternalError(): Response {
  return cronJson(500, { ok: false, error: 'internal_error' });
}

function internalError(): Response {
  return jsonResponse(500, { ok: false, error: 'internal_error' });
}

function normaliseCoreResult(raw: unknown): {
  ok: boolean;
  created_at: string;
  storage_copy: 'created' | 'failed';
  email_copy: 'accepted' | 'not_configured' | 'failed';
  copies_kept: number | null;
} | null {
  if (!isPlainObject(raw)) return null;
  const storageCopy = raw.storage_copy === 'created' ? 'created' : 'failed';
  const emailCopy =
    raw.email_copy === 'accepted'
      ? 'accepted'
      : raw.email_copy === 'not_configured'
        ? 'not_configured'
        : 'failed';
  const createdRaw = raw.created_at;
  const createdAt = typeof createdRaw === 'string' ? createdRaw : '';
  let copiesKept: number | null = null;
  if (raw.copies_kept === null) {
    copiesKept = null;
  } else if (
    typeof raw.copies_kept === 'number' &&
    Number.isFinite(raw.copies_kept) &&
    raw.copies_kept >= 0
  ) {
    copiesKept = Math.min(Math.trunc(raw.copies_kept), 4);
  }
  return {
    ok: storageCopy === 'created' && emailCopy === 'accepted',
    created_at: createdAt,
    storage_copy: storageCopy,
    email_copy: emailCopy,
    copies_kept: copiesKept,
  };
}

function isManualActionBody(body: unknown): boolean {
  if (!isPlainObject(body)) return false;
  const keys = Object.keys(body);
  if (keys.length !== 1 || keys[0] !== 'action') return false;
  return body.action === 'manual';
}

export function createWeeklyExportHandler(
  deps: unknown,
): (request: Request) => Promise<Response> {
  const safeDeps: Record<string, unknown> = isPlainObject(deps)
    ? (deps as Record<string, unknown>)
    : {};
  const cronSecret = resolveCronSecret(safeDeps);

  return async function weeklyExportHandler(request: Request): Promise<Response> {
    try {
      const guard = guardCronRequest(request, cronSecret);
      if (!guard.ok) return guard.response;

      const nowIso = resolveNowIso(safeDeps.now);
      if (nowIso === null) return cronInternalError();

      const store = safeDeps.store;
      if (!isPlainObject(store) || typeof store.buildBackupExport !== 'function') {
        return cronInternalError();
      }

      const raw = await runBackupExport({
        store: safeDeps.store,
        storage: safeDeps.storage,
        storageFactory: safeDeps.storageFactory,
        emailSender: safeDeps.emailSender,
        developerEmail: safeDeps.developerEmail,
        now: () => nowIso,
        trigger: 'weekly',
      });
      const result = normaliseCoreResult(raw);
      if (result === null) return cronInternalError();

      return cronJson(200, {
        ok: result.ok,
        copies_kept: result.copies_kept,
        storage_copy: result.storage_copy,
        email_copy: result.email_copy,
        trigger: 'weekly',
      });
    } catch {
      return cronInternalError();
    }
  };
}

export function createManualBackupHandler(
  deps: unknown,
): (request: Request) => Promise<Response> {
  const safeDeps: Record<string, unknown> = isPlainObject(deps)
    ? (deps as Record<string, unknown>)
    : {};

  return async function manualBackupHandler(request: Request): Promise<Response> {
    try {
      if (request && request.method === 'OPTIONS') {
        return preflightResponse(['POST']);
      }
      if (!request || request.method !== 'POST') {
        return methodNotAllowed(['POST']);
      }

      const authResult = await authenticateDashboardRequest(request, {
        auth: safeDeps.auth as Parameters<typeof authenticateDashboardRequest>[1]['auth'],
        roles: ['admin', 'manager'],
      });
      if (!authResult.ok) return authResult.response;

      const bodyResult = await readJsonBody(request);
      if (!bodyResult.ok) return bodyResult.response;
      if (!isManualActionBody(bodyResult.body)) {
        return jsonResponse(400, { ok: false, error: 'invalid_payload' });
      }

      const nowIso = resolveNowIso(safeDeps.now);
      if (nowIso === null) return internalError();

      const store = safeDeps.store;
      if (
        !isPlainObject(store) ||
        typeof store.buildBackupExport !== 'function' ||
        typeof store.recordJobRun !== 'function'
      ) {
        return internalError();
      }

      const raw = await runBackupExport({
        store: safeDeps.store,
        storage: safeDeps.storage,
        storageFactory: safeDeps.storageFactory,
        emailSender: safeDeps.emailSender,
        developerEmail: safeDeps.developerEmail,
        now: () => nowIso,
        trigger: 'manual',
      });
      const result = normaliseCoreResult(raw);
      if (result === null) return internalError();

      let recordRaw: unknown;
      try {
        recordRaw = await (
          store.recordJobRun as (
            job: string,
            startedAt: string,
            ok: boolean,
            detail: Record<string, unknown>,
          ) => Promise<unknown> | unknown
        ).call(store, 'weekly-export', nowIso, result.ok, {
          copies_kept: result.copies_kept,
          storage_copy: result.storage_copy,
          email_copy: result.email_copy,
          trigger: 'manual',
        });
      } catch {
        recordRaw = null;
      }
      if (!isPlainObject(recordRaw) || recordRaw.ok !== true) {
        return internalError();
      }
      const runId = recordRaw.run_id;
      const validRunId =
        (typeof runId === 'number' && Number.isFinite(runId)) ||
        (typeof runId === 'string' && runId.trim().length > 0);
      if (!validRunId) return internalError();

      return jsonResponse(200, {
        ok: true,
        run_id: runId,
        created_at: result.created_at.length > 0 ? result.created_at : nowIso,
        storage_copy: result.storage_copy,
        email_copy: result.email_copy,
        copies_kept: result.copies_kept,
      });
    } catch {
      return internalError();
    }
  };
}
