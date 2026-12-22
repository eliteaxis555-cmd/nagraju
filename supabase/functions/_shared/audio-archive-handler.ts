/**
 * Cron-only HTTP handler for the Phase 8 audio archive job
 * (JOB-08, PRIV-03, T-8-31..T-8-34).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports,
 * no environment reads, no direct network calls and no logging. Web globals
 * (Request, Response) and injected ports only, so `node --test` imports this
 * module unchanged.
 *
 * Contract:
 *   - uses job-cron-auth: constant-time x-cron-secret, POST only (405 with
 *     Allow: POST for OPTIONS/non-POST), 401 wrong/missing, constant JSON 500
 *     when misconfigured; no JWT/CORS handling;
 *   - reads state first; on_demand returns
 *     { ok:true, archived_count:0, evicted_count:0, archive_bytes,
 *       cap_mb, pending_count:0 } with zero provider/storage/evict calls;
 *   - flagged_only/all read provider config; blank org/workspace settings or
 *     unavailable recording port returns HTTP 502
 *     { ok:false, error:'provider_not_configured' } with zero provider/
 *     storage/evict calls;
 *   - with no pending calls returns zeros honestly;
 *   - processes at most 3 pending candidates per run in listed order (bounded
 *     under the 60s dispatch timeout: 3 x 15s recording timeout = 45s worst
 *     case); rows
 *     with a blank app_id stay pending with zero fetch/evict/upload;
 *     too_large recording bytes leave that call pending and continue;
 *     provider errors return HTTP 502 { ok:false, error:'provider_error' }
 *     without counts; need bytes = max(0, archive_bytes + new bytes -
 *     cap_bytes); evict candidates with total_bytes < need stop the run
 *     without uploading/archiving (cap held by starred calls); eviction
 *     objects are removed from Storage before clear RPCs and upload; upload
 *     path is calls/<call_id>.wav with contentType audio/wav and upsert true;
 *     upload or remove failure returns HTTP 502
 *     { ok:false, error:'storage_error' }; mark RPC counts archived calls;
 *   - recomputes state after the loop and returns ONLY
 *     { ok:true, archived_count, archive_bytes, cap_mb, evicted_count,
 *       pending_count };
 *   - unexpected store errors map to JSON 500 { ok:false,
 *     error:'internal_error' }; bytes, API keys, phones and interaction ids
 *     are never logged or returned.
 */

import { guardCronRequest } from './job-cron-auth.ts';
import {
  MAX_PENDING_PER_RUN,
  MAX_RECORDING_BYTES,
  PENDING_FETCH_LIMIT,
  archiveObjectPath,
  buildAudioArchiveError,
  buildAudioArchiveResponse,
  buildOnDemandResponse,
  normaliseAudioArchiveState,
  normaliseChangedResult,
  normaliseEvictResult,
  normalisePendingResult,
  trimmedText,
} from './audio-archive-rules.ts';
import type {
  AudioArchiveResponse,
  AudioArchiveState,
  EvictPlan,
  PendingCall,
} from './audio-archive-rules.ts';

export interface AudioArchiveStorePort {
  getState(): Promise<unknown> | unknown;
  getPending(limit: number): Promise<unknown> | unknown;
  getProviderConfig(): Promise<unknown> | unknown;
  getEvictCandidates(needBytes: number, protectCallId: string): Promise<unknown> | unknown;
  clearArchived(callId: string): Promise<unknown> | unknown;
  markArchived(callId: string, path: string, bytes: number): Promise<unknown> | unknown;
  uploadAudio(path: string, bytes: Uint8Array): Promise<unknown> | unknown;
  removeAudio(paths: string[]): Promise<unknown> | unknown;
}

export interface RecordingPort {
  available?: boolean;
  fetchRecording(args: {
    orgId: string;
    workspaceId: string;
    appId: string;
    interactionId: string;
  }): Promise<unknown> | unknown;
}

export interface AudioArchiveHandlerDeps {
  auth?: unknown;
  cronSecret?: unknown;
  store?: AudioArchiveStorePort | unknown;
  recordingPort?: RecordingPort | unknown;
  now?: unknown;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function jsonResponse(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function internalErrorResponse(): Response {
  return jsonResponse(500, buildAudioArchiveError('internal_error') as unknown as Record<string, unknown>);
}

function errorResponse(
  status: number,
  error: 'provider_not_configured' | 'provider_error' | 'storage_error',
): Response {
  return jsonResponse(status, buildAudioArchiveError(error) as unknown as Record<string, unknown>);
}

function resolveCronSecret(deps: Record<string, unknown>): unknown {
  if (typeof deps.cronSecret === 'string') return deps.cronSecret;
  if (typeof deps.auth === 'string') return deps.auth;
  if (isPlainObject(deps.auth) && typeof deps.auth.cronSecret === 'string') {
    return deps.auth.cronSecret;
  }
  return null;
}

function isStorePort(store: unknown): store is AudioArchiveStorePort {
  if (!isPlainObject(store)) return false;
  const required = [
    'getState',
    'getPending',
    'getProviderConfig',
    'getEvictCandidates',
    'clearArchived',
    'markArchived',
    'uploadAudio',
    'removeAudio',
  ];
  for (const method of required) {
    if (typeof (store as Record<string, unknown>)[method] !== 'function') return false;
  }
  return true;
}

function isRecordingPort(port: unknown): port is RecordingPort {
  if (!isPlainObject(port)) return false;
  return (
    port.available === true &&
    typeof (port as Record<string, unknown>).fetchRecording === 'function'
  );
}

function normaliseProviderConfig(
  raw: unknown,
): { configured: boolean; orgId: string; workspaceId: string } | null {
  if (!isPlainObject(raw) || raw.ok !== true) return null;
  if (typeof raw.configured !== 'boolean') return null;
  const orgId = trimmedText(raw.org_id);
  const workspaceId = trimmedText(raw.workspace_id);
  const configured = raw.configured === true && orgId.length > 0 && workspaceId.length > 0;
  return { configured, orgId, workspaceId };
}

async function safeStoreCall<T>(
  fn: () => Promise<unknown> | unknown,
): Promise<{ ok: true; value: unknown } | { ok: false }> {
  try {
    return { ok: true, value: await fn() };
  } catch {
    return { ok: false };
  }
}

export function createAudioArchiveHandler(
  deps: AudioArchiveHandlerDeps,
): (request: Request) => Promise<Response> {
  const safeDeps: Record<string, unknown> = isPlainObject(deps)
    ? (deps as unknown as Record<string, unknown>)
    : {};
  const cronSecret = resolveCronSecret(safeDeps);
  const store = safeDeps.store;
  const recordingPort = safeDeps.recordingPort;

  return async function audioArchiveHandler(request: Request): Promise<Response> {
    try {
      const guard = guardCronRequest(request, cronSecret);
      if (!guard.ok) return guard.response;

      if (!isStorePort(store)) return internalErrorResponse();

      const stateResult = await safeStoreCall(() => store.getState());
      if (!stateResult.ok) return internalErrorResponse();
      const state: AudioArchiveState | null = normaliseAudioArchiveState(stateResult.value);
      if (state === null) return internalErrorResponse();

      if (state.audio_mode === 'on_demand') {
        return jsonResponse(200, buildOnDemandResponse(state) as unknown as Record<string, unknown>);
      }

      const configResult = await safeStoreCall(() => store.getProviderConfig());
      if (!configResult.ok) return internalErrorResponse();
      const config = normaliseProviderConfig(configResult.value);
      if (config === null) return internalErrorResponse();
      if (!config.configured || !isRecordingPort(recordingPort)) {
        return errorResponse(502, 'provider_not_configured');
      }

      const pendingResult = await safeStoreCall(() => store.getPending(PENDING_FETCH_LIMIT));
      if (!pendingResult.ok) return internalErrorResponse();
      const pendingNormalised = normalisePendingResult(pendingResult.value);
      if (pendingNormalised === null) return internalErrorResponse();
      const pending: PendingCall[] = pendingNormalised.pending;

      if (pending.length === 0) {
        return jsonResponse(
          200,
          buildAudioArchiveResponse({
            archived_count: 0,
            archive_bytes: state.archive_bytes,
            cap_mb: state.cap_mb,
            evicted_count: 0,
            pending_count: state.pending_count,
          }) as unknown as Record<string, unknown>,
        );
      }

      let archivedCount = 0;
      let evictedCount = 0;
      let currentArchiveBytes = state.archive_bytes;
      const capBytes = state.cap_bytes;

      for (const candidate of pending.slice(0, MAX_PENDING_PER_RUN)) {
        if (typeof candidate.app_id !== 'string' || candidate.app_id.trim().length === 0) {
          continue;
        }
        if (
          typeof candidate.call_id !== 'string' ||
          candidate.call_id.trim().length === 0 ||
          typeof candidate.interaction_id !== 'string' ||
          candidate.interaction_id.trim().length === 0
        ) {
          continue;
        }

        let recording: unknown;
        try {
          recording = await recordingPort.fetchRecording({
            orgId: config.orgId,
            workspaceId: config.workspaceId,
            appId: candidate.app_id.trim(),
            interactionId: candidate.interaction_id.trim(),
          });
        } catch {
          return errorResponse(502, 'provider_error');
        }
        if (!isPlainObject(recording) || typeof recording.ok !== 'boolean') {
          return errorResponse(502, 'provider_error');
        }
        if (recording.ok !== true) {
          const err = recording.error;
          if (err === 'too_large') {
            continue;
          }
          if (err === 'provider_not_configured') {
            return errorResponse(502, 'provider_not_configured');
          }
          return errorResponse(502, 'provider_error');
        }
        const bytes = recording.bytes;
        if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) {
          return errorResponse(502, 'provider_error');
        }
        if (bytes.byteLength > MAX_RECORDING_BYTES) {
          continue;
        }

        const needBytes = Math.max(0, currentArchiveBytes + bytes.byteLength - capBytes);
        const evictResult = await safeStoreCall(() =>
          store.getEvictCandidates(needBytes, candidate.call_id),
        );
        if (!evictResult.ok) return internalErrorResponse();
        const evictPlan: EvictPlan | null = normaliseEvictResult(evictResult.value);
        if (evictPlan === null) return internalErrorResponse();

        // Defensive filter: never evict the call being archived.
        const candidatesToEvict = evictPlan.candidates.filter(
          (row) => row.call_id !== candidate.call_id,
        );
        const evictableBytes = candidatesToEvict.reduce(
          (sum, row) => sum + row.audio_archived_bytes,
          0,
        );

        if (evictableBytes < needBytes) {
          // The cap is held by starred/protected audio: stop without
          // evicting, uploading or archiving this still-pending call.
          break;
        }

        if (candidatesToEvict.length > 0) {
          const removeResult = await safeStoreCall(() =>
            store.removeAudio(candidatesToEvict.map((row) => row.audio_path)),
          );
          if (!removeResult.ok) return internalErrorResponse();
          const removeValue = removeResult.value;
          if (!isPlainObject(removeValue) || removeValue.ok !== true) {
            return errorResponse(502, 'storage_error');
          }

          for (const evictRow of candidatesToEvict) {
            const clearResult = await safeStoreCall(() =>
              store.clearArchived(evictRow.call_id),
            );
            if (!clearResult.ok) return internalErrorResponse();
            const cleared = normaliseChangedResult(clearResult.value);
            if (cleared === null) return internalErrorResponse();
            if (cleared.changed) {
              evictedCount += 1;
              currentArchiveBytes = Math.max(
                0,
                currentArchiveBytes - evictRow.audio_archived_bytes,
              );
            }
          }
        }

        const objectPath = archiveObjectPath(candidate.call_id);
        const uploadResult = await safeStoreCall(() =>
          store.uploadAudio(objectPath, bytes),
        );
        if (!uploadResult.ok) return internalErrorResponse();
        const uploadValue = uploadResult.value;
        if (!isPlainObject(uploadValue) || uploadValue.ok !== true) {
          return errorResponse(502, 'storage_error');
        }

        const markResult = await safeStoreCall(() =>
          store.markArchived(candidate.call_id, objectPath, bytes.byteLength),
        );
        if (!markResult.ok) return internalErrorResponse();
        const marked = normaliseChangedResult(markResult.value);
        if (marked === null) return internalErrorResponse();
        if (marked.changed) {
          archivedCount += 1;
          currentArchiveBytes += bytes.byteLength;
        }
      }

      const finalStateResult = await safeStoreCall(() => store.getState());
      if (!finalStateResult.ok) return internalErrorResponse();
      const finalState = normaliseAudioArchiveState(finalStateResult.value);
      if (finalState === null) return internalErrorResponse();

      const responseBody: AudioArchiveResponse = buildAudioArchiveResponse({
        archived_count: archivedCount,
        archive_bytes: finalState.archive_bytes,
        cap_mb: finalState.cap_mb,
        evicted_count: evictedCount,
        pending_count: finalState.pending_count,
      });
      return jsonResponse(200, responseBody as unknown as Record<string, unknown>);
    } catch {
      return internalErrorResponse();
    }
  };
}
