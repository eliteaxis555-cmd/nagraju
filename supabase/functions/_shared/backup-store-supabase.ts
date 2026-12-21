/**
 * Supabase service-role store adapter for the Phase 8 weekly-export and
 * manual backup jobs (JOB-09, PRIV-04, SEC-03, T-8-37..T-8-41).
 *
 * Erasable TypeScript only: no Node/Deno imports, no environment reads, no
 * network calls and no logging. The injected service-role client is created
 * by the thin Edge entries.
 *
 * Wraps ONLY the migration 023 RPCs phase8_build_backup_export and
 * phase8_record_job_run and the private phase8-weekly-backups Storage bucket
 * upload/list/remove operations via the injected client. No direct table
 * writes are performed. List operations return object metadata only (name and
 * created_at); export contents, storage errors and raw database text are never
 * logged or returned to callers.
 */

import { BACKUP_BUCKET, BACKUP_PREFIX } from './backup-export-core.ts';

interface SupabaseErrorCarrier {
  error?: unknown;
  data?: unknown;
}

interface SupabaseRpcClientLike {
  rpc(
    name: string,
    params?: Record<string, unknown>,
  ): Promise<SupabaseErrorCarrier | null> | SupabaseErrorCarrier | null;
}

interface StorageBucketLike {
  upload(
    path: string,
    body: Uint8Array,
    options?: Record<string, unknown>,
  ): Promise<SupabaseErrorCarrier | null> | SupabaseErrorCarrier | null;
  list(
    path: string,
    options?: Record<string, unknown>,
  ): Promise<SupabaseErrorCarrier | null> | SupabaseErrorCarrier | null;
  remove(paths: string[]): Promise<SupabaseErrorCarrier | null> | SupabaseErrorCarrier | null;
}

interface SupabaseBackupClientLike extends SupabaseRpcClientLike {
  storage: {
    from(bucket: string): StorageBucketLike;
  };
}

export type BackupStoreErrorCode = 'invalid_payload' | 'store_error';

export type BackupBuildResult =
  | { ok: true; exportData: Record<string, unknown> }
  | { ok: false; error: BackupStoreErrorCode };

export type BackupJobRunResult =
  | { ok: true; run_id: number | string }
  | { ok: false; error: BackupStoreErrorCode };

export interface BackupObjectEntry {
  name: string;
  created_at: string | null;
}

export type BackupListResult =
  | { ok: true; objects: BackupObjectEntry[] }
  | { ok: false; error: BackupStoreErrorCode };

export type BackupStorageOpResult =
  | { ok: true }
  | { ok: false; error: BackupStoreErrorCode };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasError(value: unknown): boolean {
  return value !== null && value !== undefined && value !== false;
}

function trimmedText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function storageBucket(client: SupabaseBackupClientLike): StorageBucketLike | null {
  try {
    if (
      !client ||
      !client.storage ||
      typeof client.storage.from !== 'function'
    ) {
      return null;
    }
    const bucket = client.storage.from(BACKUP_BUCKET);
    if (bucket === null || typeof bucket !== 'object') return null;
    return bucket as unknown as StorageBucketLike;
  } catch {
    return null;
  }
}

export function createSupabaseBackupStore(client: SupabaseBackupClientLike) {
  return {
    async buildBackupExport(nowIso: string): Promise<BackupBuildResult> {
      const now = trimmedText(nowIso);
      if (now.length === 0) return { ok: false, error: 'invalid_payload' };
      if (!client || typeof client.rpc !== 'function') {
        return { ok: false, error: 'store_error' };
      }
      let res: unknown;
      try {
        res = await client.rpc('phase8_build_backup_export', { p_now: now });
      } catch {
        return { ok: false, error: 'store_error' };
      }
      if (!isPlainObject(res)) return { ok: false, error: 'store_error' };
      if (hasError(res.error)) return { ok: false, error: 'store_error' };
      const data = res.data;
      if (
        !isPlainObject(data) ||
        data.export_version !== 1 ||
        !isPlainObject(data.tables)
      ) {
        return { ok: false, error: 'store_error' };
      }
      return { ok: true, exportData: data };
    },

    async recordJobRun(
      job: string,
      startedAt: string,
      ok: boolean,
      detail: unknown,
    ): Promise<BackupJobRunResult> {
      const safeJob = trimmedText(job);
      const safeStartedAt = trimmedText(startedAt);
      if (safeJob.length === 0 || safeStartedAt.length === 0 || typeof ok !== 'boolean') {
        return { ok: false, error: 'invalid_payload' };
      }
      const safeDetail = isPlainObject(detail) ? detail : {};
      if (!client || typeof client.rpc !== 'function') {
        return { ok: false, error: 'store_error' };
      }
      let res: unknown;
      try {
        res = await client.rpc('phase8_record_job_run', {
          p_job: safeJob,
          p_started_at: safeStartedAt,
          p_ok: ok,
          p_detail: safeDetail,
        });
      } catch {
        return { ok: false, error: 'store_error' };
      }
      if (!isPlainObject(res)) return { ok: false, error: 'store_error' };
      if (hasError(res.error)) return { ok: false, error: 'store_error' };
      const data = res.data;
      if (!isPlainObject(data) || data.ok !== true) {
        return { ok: false, error: 'store_error' };
      }
      const runId = data.run_id;
      if (
        !(typeof runId === 'number' && Number.isFinite(runId)) &&
        !(typeof runId === 'string' && runId.trim().length > 0)
      ) {
        return { ok: false, error: 'store_error' };
      }
      return { ok: true, run_id: runId };
    },

    async uploadJson(path: string, jsonText: string): Promise<BackupStorageOpResult> {
      const safePath = trimmedText(path);
      if (
        !safePath.startsWith(BACKUP_PREFIX) ||
        !safePath.endsWith('.json') ||
        typeof jsonText !== 'string' ||
        jsonText.length === 0
      ) {
        return { ok: false, error: 'invalid_payload' };
      }
      const bucket = storageBucket(client);
      if (bucket === null) return { ok: false, error: 'store_error' };
      try {
        const bytes = new TextEncoder().encode(jsonText);
        const res = await bucket.upload(safePath, bytes, {
          contentType: 'application/json',
          upsert: false,
        });
        if (!isPlainObject(res)) return { ok: false, error: 'store_error' };
        if (hasError(res.error)) return { ok: false, error: 'store_error' };
        return { ok: true };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },

    async listBackups(): Promise<BackupListResult> {
      const bucket = storageBucket(client);
      if (bucket === null) return { ok: false, error: 'store_error' };
      try {
        const res = await bucket.list('backups', { limit: 100 });
        if (!isPlainObject(res)) return { ok: false, error: 'store_error' };
        if (hasError(res.error)) return { ok: false, error: 'store_error' };
        const rows = Array.isArray(res.data) ? res.data : [];
        const objects: BackupObjectEntry[] = [];
        for (const row of rows) {
          if (!isPlainObject(row)) continue;
          const rawName = trimmedText(row.name);
          if (rawName.length === 0 || rawName.endsWith('/')) continue;
          const name = rawName.startsWith(BACKUP_PREFIX)
            ? rawName
            : `${BACKUP_PREFIX}${rawName}`;
          const createdAt =
            typeof row.created_at === 'string' && row.created_at.trim().length > 0
              ? row.created_at.trim()
              : null;
          objects.push({ name, created_at: createdAt });
        }
        return { ok: true, objects };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },

    async remove(names: string[]): Promise<BackupStorageOpResult> {
      if (!Array.isArray(names)) return { ok: false, error: 'invalid_payload' };
      const safeNames: string[] = [];
      for (const entry of names) {
        const name = trimmedText(entry);
        if (name.length > 0) safeNames.push(name);
      }
      if (safeNames.length === 0) return { ok: true };
      const bucket = storageBucket(client);
      if (bucket === null) return { ok: false, error: 'store_error' };
      try {
        const res = await bucket.remove(safeNames);
        if (!isPlainObject(res)) return { ok: false, error: 'store_error' };
        if (hasError(res.error)) return { ok: false, error: 'store_error' };
        return { ok: true };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },
  };
}
