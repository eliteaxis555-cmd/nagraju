/**
 * Supabase service-role store adapter for the Phase 8 audio archive job
 * (JOB-08, PRIV-03, T-8-32..T-8-34).
 *
 * Erasable TypeScript only: no Node/Deno imports, no environment reads, no
 * network calls and no logging. The injected service-role client is created
 * by the thin Edge entry.
 *
 * Wraps ONLY the migration 022 audio archive RPCs
 * (phase8_audio_archive_state/pending/evict_candidates/clear/mark), reads
 * settings allowlisted columns sarvam_org_id and sarvam_workspace_id, and
 * uploads/removes objects in the private phase8-call-audio Storage bucket via
 * the injected client. No direct table writes are performed. All failures
 * map to fixed safe codes; raw database/storage error text is never returned
 * or logged.
 */

import {
  AUDIO_ARCHIVE_BUCKET,
  PENDING_FETCH_LIMIT,
  normaliseAudioArchiveState,
  normaliseChangedResult,
  normaliseEvictResult,
  normalisePendingResult,
  trimmedText,
} from './audio-archive-rules.ts';
import type { PendingCall } from './audio-archive-rules.ts';

interface SupabaseErrorCarrier {
  error?: unknown;
}

interface SupabaseRpcClientLike {
  rpc(
    name: string,
    params?: Record<string, unknown>,
  ): Promise<SupabaseErrorCarrier | null> | SupabaseErrorCarrier | null;
}

interface SettingsMaybeSingleLike {
  maybeSingle(): Promise<SupabaseErrorCarrier | null> | SupabaseErrorCarrier | null;
}

interface SettingsSelectLike {
  eq(column: string, value: unknown): SettingsMaybeSingleLike;
}

interface SettingsTableLike {
  select(columns: string): SettingsSelectLike;
}

interface StorageBucketLike {
  upload(
    path: string,
    body: Uint8Array,
    options?: Record<string, unknown>,
  ): Promise<unknown> | unknown;
  remove(paths: string[]): Promise<unknown> | unknown;
}

interface SupabaseAudioArchiveClientLike extends SupabaseRpcClientLike {
  from(table: string): SettingsTableLike;
  storage: {
    from(bucket: string): StorageBucketLike;
  };
}

export type ArchiveStoreErrorCode = 'invalid_payload' | 'store_error' | 'storage_error';

export type ArchiveStateStoreResult =
  | { ok: false; error: ArchiveStoreErrorCode }
  | {
      ok: true;
      audio_mode: string;
      cap_mb: number;
      cap_bytes: number;
      archive_bytes: number;
      archived_count: number;
      pending_count: number;
    };

export type ProviderConfigResult =
  | { ok: false; error: 'store_error' }
  | {
      ok: true;
      configured: boolean;
      org_id: string | null;
      workspace_id: string | null;
    };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasError(value: unknown): boolean {
  return value !== null && value !== undefined && value !== false;
}

function resultHasError(res: unknown): boolean {
  if (!isPlainObject(res)) return true;
  return hasError(res.error);
}

async function callArchiveRpc(
  client: SupabaseRpcClientLike,
  name: string,
  params?: Record<string, unknown>,
): Promise<{ ok: true; data: unknown } | { ok: false; error: 'store_error' }> {
  if (!client || typeof client.rpc !== 'function') {
    return { ok: false, error: 'store_error' };
  }
  try {
    const res = await client.rpc(name, params);
    if (!isPlainObject(res)) return { ok: false, error: 'store_error' };
    if (hasError(res.error)) return { ok: false, error: 'store_error' };
    return { ok: true, data: res.data };
  } catch {
    return { ok: false, error: 'store_error' };
  }
}

export function createSupabaseAudioArchiveStore(client: SupabaseAudioArchiveClientLike) {
  return {
    async getState(): Promise<ArchiveStateStoreResult> {
      const res = await callArchiveRpc(client, 'phase8_audio_archive_state');
      if (!res.ok) return res;
      const state = normaliseAudioArchiveState(res.data);
      if (state === null) return { ok: false, error: 'store_error' };
      return state;
    },

    async getPending(
      limit: number = PENDING_FETCH_LIMIT,
    ): Promise<
      | { ok: false; error: ArchiveStoreErrorCode }
      | { ok: true; pending: PendingCall[] }
    > {
      const requested =
        typeof limit === 'number' && Number.isFinite(limit)
          ? Math.min(Math.max(Math.trunc(limit), 1), PENDING_FETCH_LIMIT)
          : PENDING_FETCH_LIMIT;
      const res = await callArchiveRpc(client, 'phase8_audio_archive_pending', {
        p_limit: requested,
      });
      if (!res.ok) return res;
      const normalised = normalisePendingResult(res.data);
      if (normalised === null) return { ok: false, error: 'store_error' };
      return normalised;
    },

    async getProviderConfig(): Promise<ProviderConfigResult> {
      if (!client || typeof client.from !== 'function') {
        return { ok: false, error: 'store_error' };
      }
      try {
        const res = await client
          .from('settings')
          .select('sarvam_org_id, sarvam_workspace_id')
          .eq('id', 1)
          .maybeSingle();
        if (!isPlainObject(res)) return { ok: true, configured: false, org_id: null, workspace_id: null };
        if (hasError(res.error)) return { ok: false, error: 'store_error' };
        const row = isPlainObject(res.data) ? res.data : {};
        const orgId = trimmedText(row.sarvam_org_id) || null;
        const workspaceId = trimmedText(row.sarvam_workspace_id) || null;
        return {
          ok: true,
          configured: orgId !== null && workspaceId !== null,
          org_id: orgId,
          workspace_id: workspaceId,
        };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },

    async getEvictCandidates(needBytes: number, protectCallId: string) {
      if (
        typeof needBytes !== 'number' ||
        !Number.isFinite(needBytes) ||
        needBytes < 0 ||
        typeof protectCallId !== 'string' ||
        protectCallId.trim().length === 0
      ) {
        return { ok: false as const, error: 'invalid_payload' as const };
      }
      const res = await callArchiveRpc(client, 'phase8_audio_archive_evict_candidates', {
        p_need_bytes: Math.trunc(needBytes),
        p_protect_call_id: protectCallId.trim(),
      });
      if (!res.ok) return res;
      const normalised = normaliseEvictResult(res.data);
      if (normalised === null) return { ok: false as const, error: 'store_error' as const };
      return normalised;
    },

    async clearArchived(callId: string) {
      if (typeof callId !== 'string' || callId.trim().length === 0) {
        return { ok: false as const, error: 'invalid_payload' as const };
      }
      const res = await callArchiveRpc(client, 'phase8_audio_archive_clear', {
        p_call_id: callId.trim(),
      });
      if (!res.ok) return res;
      const normalised = normaliseChangedResult(res.data);
      if (normalised === null) return { ok: false as const, error: 'store_error' as const };
      return normalised;
    },

    async markArchived(callId: string, path: string, bytes: number) {
      if (
        typeof callId !== 'string' ||
        callId.trim().length === 0 ||
        typeof path !== 'string' ||
        path.trim().length === 0 ||
        typeof bytes !== 'number' ||
        !Number.isFinite(bytes) ||
        bytes <= 0
      ) {
        return { ok: false as const, error: 'invalid_payload' as const };
      }
      const res = await callArchiveRpc(client, 'phase8_audio_archive_mark', {
        p_call_id: callId.trim(),
        p_path: path.trim(),
        p_bytes: Math.trunc(bytes),
      });
      if (!res.ok) return res;
      const normalised = normaliseChangedResult(res.data);
      if (normalised === null) return { ok: false as const, error: 'store_error' as const };
      return normalised;
    },

    async uploadAudio(path: string, bytes: Uint8Array) {
      if (
        typeof path !== 'string' ||
        path.trim().length === 0 ||
        !(bytes instanceof Uint8Array) ||
        bytes.byteLength === 0
      ) {
        return { ok: false as const, error: 'invalid_payload' as const };
      }
      if (!client || !client.storage || typeof client.storage.from !== 'function') {
        return { ok: false as const, error: 'storage_error' as const };
      }
      try {
        const bucket = client.storage.from(AUDIO_ARCHIVE_BUCKET);
        const res = await bucket.upload(path.trim(), bytes, {
          contentType: 'audio/wav',
          upsert: true,
        });
        if (!isPlainObject(res)) return { ok: false as const, error: 'storage_error' as const };
        if (hasError(res.error)) return { ok: false as const, error: 'storage_error' as const };
        return { ok: true as const };
      } catch {
        return { ok: false as const, error: 'storage_error' as const };
      }
    },

    async removeAudio(paths: string[]) {
      if (!Array.isArray(paths) || paths.some((p) => typeof p !== 'string' || p.trim().length === 0)) {
        return { ok: false as const, error: 'invalid_payload' as const };
      }
      if (paths.length === 0) return { ok: true as const };
      if (!client || !client.storage || typeof client.storage.from !== 'function') {
        return { ok: false as const, error: 'storage_error' as const };
      }
      try {
        const bucket = client.storage.from(AUDIO_ARCHIVE_BUCKET);
        const res = await bucket.remove(paths.map((p) => p.trim()));
        if (!isPlainObject(res)) return { ok: false as const, error: 'storage_error' as const };
        if (hasError(res.error)) return { ok: false as const, error: 'storage_error' as const };
        return { ok: true as const };
      } catch {
        return { ok: false as const, error: 'storage_error' as const };
      }
    },
  };
}
