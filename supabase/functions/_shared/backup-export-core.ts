/**
 * Pure orchestration for the Phase 8 weekly-export and manual backup jobs
 * (JOB-09, PRIV-04, SEC-03, T-8-37..T-8-41).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports,
 * no environment reads, no direct network calls, no direct table access and
 * no logging. Web globals (TextEncoder) and injected ports only, so
 * `node --test` imports this module unchanged.
 *
 * Flow:
 *   - resolves the injected clock to ISO; calls store.buildBackupExport(nowIso)
 *     to get the deterministic export object and serialises it to JSON;
 *   - uploads the JSON to the private phase8-weekly-backups bucket under
 *     backups/<UTC millisecond timestamp>.json (content type
 *     application/json set by the storage adapter; millisecond precision
 *     avoids same-second path collisions);
 *   - after a successful upload lists backups under backups/, keeps the
 *     newest 4, removes older objects via storage.remove and reports
 *     copies_kept as the number of kept objects (never more than 4);
 *   - when the upload fails no prune occurs and copies_kept is the count of
 *     existing kept objects capped at 4;
 *   - off-project email copy: when the developer recipient or sender config is
 *     missing email_copy is 'not_configured' with ZERO provider calls; the
 *     UTF-8 JSON is base64-encoded in-module and checked against a hard
 *     10 MiB base64 length cap (over the cap -> email_copy 'failed' with ZERO
 *     provider calls); otherwise sends one email with subject
 *     'Weekly backup <date>', plain-text summary without PII and attachment
 *     filename 'phase8-backup-<date>.json', setting email_copy 'accepted'
 *     ONLY on provider_accepted else 'failed';
 *   - returns only statuses, copies_kept and created_at. Export contents,
 *     attachment bytes, recipient, sender key and signed URLs are never
 *     returned, logged or exposed.
 */

export const BACKUP_BUCKET = 'phase8-weekly-backups';
export const BACKUP_PREFIX = 'backups/';
export const MAX_BACKUP_COPIES = 4;
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

export interface BackupExportStatusResult {
  ok: boolean;
  created_at: string;
  storage_copy: 'created' | 'failed';
  email_copy: 'accepted' | 'not_configured' | 'failed';
  copies_kept: number | null;
}

export interface BackupStoragePort {
  uploadJson?: (path: string, jsonText: string) => Promise<unknown> | unknown;
  listBackups?: () => Promise<unknown> | unknown;
  remove?: (names: string[]) => Promise<unknown> | unknown;
}

export interface BackupEmailSenderPort {
  available?: boolean;
  send?: (input: Record<string, unknown>) => Promise<unknown> | unknown;
}

export interface BackupExportStorePort {
  buildBackupExport?: (nowIso: string) => Promise<unknown> | unknown;
}

export interface BackupExportCoreDeps {
  store?: unknown;
  storage?: unknown;
  storageFactory?: unknown;
  emailSender?: unknown;
  developerEmail?: unknown;
  now?: unknown;
  trigger?: unknown;
}

const BASE64_CHARS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function pad3(value: number): string {
  return value < 10 ? `00${value}` : value < 100 ? `0${value}` : String(value);
}

/**
 * Pure base64 encoder over raw bytes. No Node imports.
 */
export function encodeBase64Bytes(bytes: Uint8Array): string {
  let out = '';
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const has1 = i + 1 < len;
    const has2 = i + 2 < len;
    const b1 = has1 ? bytes[i + 1] : 0;
    const b2 = has2 ? bytes[i + 2] : 0;
    out += BASE64_CHARS[b0 >> 2];
    out += BASE64_CHARS[((b0 & 0x03) << 4) | (b1 >> 4)];
    out += has1 ? BASE64_CHARS[((b1 & 0x0f) << 2) | (b2 >> 6)] : '=';
    out += has2 ? BASE64_CHARS[b2 & 0x3f] : '=';
  }
  return out;
}

export function encodeBase64Utf8(text: string): string {
  return encodeBase64Bytes(new TextEncoder().encode(text));
}

export function base64LengthForBytes(byteLength: number): number {
  if (!Number.isFinite(byteLength) || byteLength <= 0) return 0;
  return Math.ceil(byteLength / 3) * 4;
}

export function backupTimestamp(nowMs: number): string {
  const d = new Date(nowMs);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}T${pad2(
    d.getUTCHours(),
  )}-${pad2(d.getUTCMinutes())}-${pad2(d.getUTCSeconds())}-${pad3(d.getUTCMilliseconds())}Z`;
}

export function backupObjectPath(nowMs: number): string {
  return `${BACKUP_PREFIX}${backupTimestamp(nowMs)}.json`;
}

export function backupDateLabel(nowMs: number): string {
  const d = new Date(nowMs);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

export function backupAttachmentFilename(nowMs: number): string {
  return `phase8-backup-${backupDateLabel(nowMs)}.json`;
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

function resolveStorage(deps: Record<string, unknown>): BackupStoragePort | null {
  if (deps.storage !== null && typeof deps.storage === 'object' && !Array.isArray(deps.storage)) {
    return deps.storage as unknown as BackupStoragePort;
  }
  if (typeof deps.storageFactory === 'function') {
    try {
      const candidate = (deps.storageFactory as () => unknown)();
      if (candidate !== null && typeof candidate === 'object' && !Array.isArray(candidate)) {
        return candidate as unknown as BackupStoragePort;
      }
    } catch {
      return null;
    }
  }
  return null;
}

interface BackupObjectMeta {
  name: string;
  created_at: string | null;
}

function normaliseObjects(raw: unknown): BackupObjectMeta[] {
  if (!Array.isArray(raw)) return [];
  const out: BackupObjectMeta[] = [];
  for (const entry of raw) {
    if (!isPlainObject(entry)) continue;
    const name = typeof entry.name === 'string' ? entry.name.trim() : '';
    if (name.length === 0) continue;
    const createdAt =
      typeof entry.created_at === 'string' && entry.created_at.trim().length > 0
        ? entry.created_at.trim()
        : null;
    out.push({ name, created_at: createdAt });
  }
  return out;
}

function compareNewestFirst(a: BackupObjectMeta, b: BackupObjectMeta): number {
  const ta = a.created_at !== null ? Date.parse(a.created_at) : NaN;
  const tb = b.created_at !== null ? Date.parse(b.created_at) : NaN;
  if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return tb - ta;
  if (a.name < b.name) return 1;
  if (a.name > b.name) return -1;
  return 0;
}

export async function runBackupExport(
  deps: BackupExportCoreDeps,
): Promise<BackupExportStatusResult> {
  const safeDeps: Record<string, unknown> = isPlainObject(deps)
    ? (deps as unknown as Record<string, unknown>)
    : {};
  const nowMs = resolveNowMs(safeDeps.now);
  if (nowMs === null) {
    return {
      ok: false,
      created_at: '',
      storage_copy: 'failed',
      email_copy: 'not_configured',
      copies_kept: null,
    };
  }
  const nowIso = new Date(nowMs).toISOString();
  const storage = resolveStorage(safeDeps);
  const store = safeDeps.store;
  const canBuild =
    isPlainObject(store) && typeof store.buildBackupExport === 'function';

  let jsonText = '';
  if (canBuild) {
    let exportResult: unknown;
    try {
      exportResult = await (
        store.buildBackupExport as (nowIso: string) => Promise<unknown> | unknown
      ).call(store, nowIso);
    } catch {
      exportResult = null;
    }
    if (
      isPlainObject(exportResult) &&
      exportResult.ok === true &&
      isPlainObject(exportResult.exportData)
    ) {
      try {
        jsonText = JSON.stringify(exportResult.exportData);
      } catch {
        jsonText = '';
      }
    }
  }

  let storageCopy: 'created' | 'failed' = 'failed';
  let copiesKept: number | null = null;

  const listExistingBackups = async (): Promise<{
    ok: boolean;
    objects: BackupObjectMeta[];
  }> => {
    if (storage === null || typeof storage.listBackups !== 'function') {
      return { ok: false, objects: [] };
    }
    try {
      const listed = await storage.listBackups();
      if (isPlainObject(listed) && listed.ok === true) {
        return { ok: true, objects: normaliseObjects(listed.objects) };
      }
    } catch {
      // list failure is reported as unknown copy count, never guessed.
    }
    return { ok: false, objects: [] };
  };

  if (
    jsonText.length > 0 &&
    storage !== null &&
    typeof storage.uploadJson === 'function'
  ) {
    const path = backupObjectPath(nowMs);
    let uploadResult: unknown;
    try {
      uploadResult = await storage.uploadJson(path, jsonText);
    } catch {
      uploadResult = null;
    }
    if (isPlainObject(uploadResult) && uploadResult.ok === true) {
      storageCopy = 'created';
      const listed = await listExistingBackups();
      if (listed.ok) {
        const objects = listed.objects;
        if (!objects.some((entry) => entry.name === path)) {
          objects.push({ name: path, created_at: nowIso });
        }
        objects.sort(compareNewestFirst);
        const kept = objects.slice(0, MAX_BACKUP_COPIES);
        const older = objects.slice(MAX_BACKUP_COPIES);
        if (older.length > 0 && typeof storage.remove === 'function') {
          try {
            await storage.remove(older.map((entry) => entry.name));
          } catch {
            // Pruning failure does not change the created storage copy status.
          }
        }
        copiesKept = Math.min(kept.length, MAX_BACKUP_COPIES);
      } else {
        // Listing failed: the upload succeeded but the retained copy count is
        // unknown; do not report 1 as if the bucket were empty.
        copiesKept = null;
      }
    }
  }

  if (storageCopy === 'failed') {
    const listed = await listExistingBackups();
    if (listed.ok) {
      const objects = listed.objects;
      objects.sort(compareNewestFirst);
      copiesKept = Math.min(
        objects.slice(0, MAX_BACKUP_COPIES).length,
        MAX_BACKUP_COPIES,
      );
    } else {
      copiesKept = null;
    }
  }

  const recipient =
    typeof safeDeps.developerEmail === 'string' ? safeDeps.developerEmail.trim() : '';
  const senderRaw = safeDeps.emailSender;
  const senderUsable =
    isPlainObject(senderRaw) &&
    senderRaw.available === true &&
    typeof senderRaw.send === 'function';
  const sender = senderUsable
    ? (senderRaw as unknown as BackupEmailSenderPort)
    : null;

  let emailCopy: 'accepted' | 'not_configured' | 'failed' = 'not_configured';
  if (recipient.length === 0 || sender === null) {
    emailCopy = 'not_configured';
  } else if (jsonText.length === 0) {
    emailCopy = 'failed';
  } else {
    const bytes = new TextEncoder().encode(jsonText);
    if (base64LengthForBytes(bytes.length) > MAX_ATTACHMENT_BYTES) {
      emailCopy = 'failed';
    } else {
      const base64 = encodeBase64Bytes(bytes);
      const dateLabel = backupDateLabel(nowMs);
      const filename = backupAttachmentFilename(nowMs);
      const subject = `Weekly backup ${dateLabel}`;
      const text = [
        `Weekly backup generated at ${nowIso}.`,
        'Tables included: contacts, calls (without transcripts), tickets, follow-ups and wallet entries.',
        `Attachment: ${filename}.`,
        `Storage copy: ${storageCopy}.`,
      ].join('\n');
      let sendResult: unknown;
      try {
        const sendFn = sender.send as (
          input: Record<string, unknown>,
        ) => Promise<unknown> | unknown;
        sendResult = await sendFn.call(sender, {
          to: recipient,
          subject,
          text,
          attachments: [{ filename, content: base64 }],
        });
      } catch {
        sendResult = null;
      }
      if (
        isPlainObject(sendResult) &&
        sendResult.ok === true &&
        sendResult.status === 'provider_accepted'
      ) {
        emailCopy = 'accepted';
      } else {
        emailCopy = 'failed';
      }
    }
  }

  return {
    ok: storageCopy === 'created' && emailCopy === 'accepted',
    created_at: nowIso,
    storage_copy: storageCopy,
    email_copy: emailCopy,
    copies_kept: copiesKept,
  };
}
