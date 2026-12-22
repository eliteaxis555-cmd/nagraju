/**
 * Phase 8 DPDP contact-erasure storage cleanup (PRIV-05, PRIV-03, JOB-09).
 *
 * Wraps migration 013 erase_contact for the contact-erase Edge entry. Before
 * the database erasure runs it records the erased contact's archived audio
 * object paths (phase8-call-audio) and lists stored backup objects
 * (phase8-weekly-backups) that may contain the erased contact. After a
 * successful erase it removes those Storage objects and reports honest
 * cleanup statuses. Emailed backup attachments cannot be retracted by the
 * service; the runbook documents the operator follow-up. No object paths,
 * phone numbers, names or raw database/provider text are echoed or logged.
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports,
 * no environment reads, no network calls and no logging. The injected
 * service-role client is created by the thin Edge entry. When a test double
 * exposes only the RPC port (no Storage/table query ports), the wrapper is a
 * transparent pass-through so the Phase 5 API contract is unchanged.
 */

const AUDIO_BUCKET = 'phase8-call-audio';
const BACKUP_BUCKET = 'phase8-weekly-backups';
const BACKUP_PREFIX = 'backups/';
const BACKUP_LIST_PREFIX = 'backups';

interface QueryResultLike {
  data?: unknown;
  error?: unknown;
}

interface CallsQueryLike extends PromiseLike<QueryResultLike> {
  eq(column: string, value: unknown): PromiseLike<QueryResultLike>;
}

interface CallsTableLike {
  select(columns: string): CallsQueryLike;
}

interface StorageBucketLike {
  list?(
    prefix: string,
    options?: Record<string, unknown>,
  ): Promise<QueryResultLike | null> | QueryResultLike | null;
  remove?(
    names: string[],
  ): Promise<QueryResultLike | null> | QueryResultLike | null;
}

interface CleanupClientLike {
  from?: (table: string) => CallsTableLike;
  storage?: {
    from?: (bucket: string) => StorageBucketLike;
  };
}

export interface ContactEraseBaseResult {
  ok: boolean;
  data?: Record<string, unknown>;
  error?: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function trimmedText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function hasError(value: unknown): boolean {
  return value !== null && value !== undefined && value !== false;
}

function getStorageBucket(
  client: CleanupClientLike,
  bucketName: string,
): StorageBucketLike | null {
  try {
    if (
      !client ||
      !client.storage ||
      typeof client.storage.from !== 'function'
    ) {
      return null;
    }
    const bucket = client.storage.from(bucketName);
    return bucket !== null && typeof bucket === 'object'
      ? (bucket as StorageBucketLike)
      : null;
  } catch {
    return null;
  }
}

function hasCallsQuery(client: CleanupClientLike): boolean {
  return Boolean(client && typeof client.from === 'function');
}

function hasStorage(client: CleanupClientLike): boolean {
  return getStorageBucket(client, AUDIO_BUCKET) !== null;
}

function collectAudioPaths(rows: unknown): string[] {
  if (!Array.isArray(rows)) return [];
  const paths = new Set<string>();
  for (const row of rows) {
    if (!isPlainObject(row)) continue;
    const id = trimmedText(row.id);
    const audioPath = trimmedText(row.audio_path);
    if (audioPath.length > 0) paths.add(audioPath);
    if (audioPath.length === 0 && trimmedText(row.audio_state) === 'archived' && id.length > 0) {
      paths.add(`calls/${id}.wav`);
    }
  }
  return [...paths];
}

function collectBackupNames(rows: unknown): string[] {
  if (!Array.isArray(rows)) return [];
  const names = new Set<string>();
  for (const row of rows) {
    if (!isPlainObject(row)) continue;
    const rawName = trimmedText(row.name);
    if (rawName.length === 0 || rawName.endsWith('/')) continue;
    const name = rawName.startsWith(BACKUP_PREFIX)
      ? rawName
      : `${BACKUP_PREFIX}${rawName}`;
    names.add(name);
  }
  return [...names];
}

async function queryArchivedAudioPaths(
  client: CleanupClientLike,
  contactId: string,
): Promise<{ ok: boolean; paths: string[] }> {
  if (!hasCallsQuery(client)) return { ok: false, paths: [] };
  try {
    const table = (client.from as (table: string) => CallsTableLike)('calls');
    if (!table || typeof table.select !== 'function') return { ok: false, paths: [] };
    const query = table.select('id, audio_path, audio_state');
    if (!query || typeof query.eq !== 'function') return { ok: false, paths: [] };
    const res = await query.eq('contact_id', contactId);
    if (!isPlainObject(res) || hasError(res.error) || !Array.isArray(res.data)) {
      return { ok: false, paths: [] };
    }
    return { ok: true, paths: collectAudioPaths(res.data) };
  } catch {
    return { ok: false, paths: [] };
  }
}

async function listStoredBackups(
  client: CleanupClientLike,
): Promise<{ ok: boolean; names: string[] }> {
  const bucket = getStorageBucket(client, BACKUP_BUCKET);
  if (bucket === null || typeof bucket.list !== 'function') {
    return { ok: false, names: [] };
  }
  try {
    const res = await bucket.list(BACKUP_LIST_PREFIX, { limit: 1000 });
    if (!isPlainObject(res) || hasError(res.error) || !Array.isArray(res.data)) {
      return { ok: false, names: [] };
    }
    return { ok: true, names: collectBackupNames(res.data) };
  } catch {
    return { ok: false, names: [] };
  }
}

async function removeObjects(
  client: CleanupClientLike,
  bucketName: string,
  names: string[],
): Promise<boolean> {
  if (names.length === 0) return true;
  const bucket = getStorageBucket(client, bucketName);
  if (bucket === null || typeof bucket.remove !== 'function') return false;
  try {
    const res = await bucket.remove(names);
    if (!isPlainObject(res)) return false;
    if (hasError(res.error)) return false;
    if (res.ok === false) return false;
    return true;
  } catch {
    return false;
  }
}

export function createContactEraseCleanupStore<Store extends {
  eraseContact(
    actor: string,
    contactId: string,
    reason: string,
  ): Promise<ContactEraseBaseResult>;
}>(client: unknown, baseStore: Store): Store {
  return {
    ...baseStore,
    async eraseContact(actor: string, contactId: string, reason: string) {
      const cleanupClient = (isPlainObject(client)
        ? client
        : {}) as unknown as CleanupClientLike;
      const cleanupCapable =
        hasCallsQuery(cleanupClient) || hasStorage(cleanupClient);
      if (!cleanupCapable) {
        return baseStore.eraseContact(actor, contactId, reason);
      }

      const queryId = trimmedText(contactId);
      const [audioTargets, backupTargets] = await Promise.all([
        queryArchivedAudioPaths(cleanupClient, queryId),
        listStoredBackups(cleanupClient),
      ]);

      const base = await baseStore.eraseContact(actor, contactId, reason);
      if (!isPlainObject(base) || base.ok !== true || !isPlainObject(base.data)) {
        return base;
      }

      const audioRemoved =
        audioTargets.paths.length > 0
          ? await removeObjects(cleanupClient, AUDIO_BUCKET, audioTargets.paths)
          : true;
      const backupsRemoved =
        backupTargets.names.length > 0
          ? await removeObjects(cleanupClient, BACKUP_BUCKET, backupTargets.names)
          : true;

      let audioStatus: string;
      if (!audioTargets.ok) audioStatus = 'archive_status_unknown';
      else if (audioTargets.paths.length === 0) audioStatus = 'remote_not_stored';
      else audioStatus = audioRemoved ? 'archived_deleted' : 'archive_delete_failed';

      let backupsStatus: string;
      if (!backupTargets.ok) backupsStatus = 'list_failed';
      else if (backupTargets.names.length === 0) backupsStatus = 'none';
      else backupsStatus = backupsRemoved ? 'deleted' : 'delete_failed';

      return {
        ok: true,
        data: {
          ...base.data,
          audio: audioStatus,
          audio_archive_objects_deleted:
            audioTargets.ok && audioRemoved ? audioTargets.paths.length : 0,
          backups: backupsStatus,
          backup_copies_deleted:
            backupTargets.ok && backupsRemoved ? backupTargets.names.length : 0,
          emailed_backups: 'not_retractable',
        },
      };
    },
  };
}
