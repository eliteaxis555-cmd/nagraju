/**
 * Pure rules and validators for the Phase 8 audio archive job
 * (JOB-08, PRIV-03, T-8-33, T-8-34).
 *
 * Erasable TypeScript only: no Node/Deno imports, no environment reads, no
 * network calls, no logging and no table access. Used by the shared
 * audio-archive handler, the Supabase store adapter and tests so the 25 MiB
 * per-file cap, pending/state/eviction shapes and exact allowlisted response
 * keys stay identical everywhere.
 */

export const MAX_RECORDING_BYTES = 25 * 1024 * 1024;
export const AUDIO_ARCHIVE_BUCKET = 'phase8-call-audio';
// Bounded batch: 3 recordings x 15s provider timeout = 45s worst case, safely
// under the 60s audio-archive dispatch timeout (and 150s Edge wall clock).
export const MAX_PENDING_PER_RUN = 3;
export const PENDING_FETCH_LIMIT = 50;

export const AUDIO_MODES = ['on_demand', 'flagged_only', 'all'];
export const PENDING_STATES = ['remote', 'archive_pending'];

export const AUDIO_ARCHIVE_RESPONSE_KEYS = [
  'ok',
  'archived_count',
  'archive_bytes',
  'cap_mb',
  'evicted_count',
  'pending_count',
];

export type AudioMode = 'on_demand' | 'flagged_only' | 'all';

export interface AudioArchiveState {
  ok: true;
  audio_mode: AudioMode;
  cap_mb: number;
  cap_bytes: number;
  archive_bytes: number;
  archived_count: number;
  pending_count: number;
}

export interface PendingCall {
  call_id: string;
  interaction_id: string;
  started_at: string | null;
  starred_for_archive: boolean;
  audio_state: 'remote' | 'archive_pending';
  app_id: string;
}

export interface EvictCandidate {
  call_id: string;
  audio_path: string;
  audio_archived_bytes: number;
  started_at: string | null;
}

export interface EvictPlan {
  ok: true;
  candidates: EvictCandidate[];
  total_bytes: number;
}

export interface AudioArchiveResponse {
  ok: true;
  archived_count: number;
  archive_bytes: number;
  cap_mb: number;
  evicted_count: number;
  pending_count: number;
}

export interface AudioArchiveErrorBody {
  ok: false;
  error: 'provider_not_configured' | 'provider_error' | 'storage_error' | 'internal_error';
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasOwn(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

export function trimmedText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function nonNegativeInt(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return Math.trunc(value);
  }
  return null;
}

function positiveInt(value: unknown): number | null {
  const parsed = nonNegativeInt(value);
  if (parsed === null || parsed < 1) return null;
  return parsed;
}

function nonNegativeNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return value;
  }
  return null;
}

function optionalTimestamp(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value;
  return undefined;
}

export function isAudioMode(value: unknown): value is AudioMode {
  return typeof value === 'string' && AUDIO_MODES.includes(value);
}

export function normaliseAudioArchiveState(raw: unknown): AudioArchiveState | null {
  if (!isPlainObject(raw) || raw.ok !== true) return null;
  if (!isAudioMode(raw.audio_mode)) return null;
  const capMb = positiveInt(raw.cap_mb);
  const capBytes = positiveInt(raw.cap_bytes);
  const archiveBytes = nonNegativeInt(raw.archive_bytes);
  const archivedCount = nonNegativeInt(raw.archived_count);
  const pendingCount = nonNegativeInt(raw.pending_count);
  if (
    capMb === null ||
    capBytes === null ||
    archiveBytes === null ||
    archivedCount === null ||
    pendingCount === null
  ) {
    return null;
  }
  return {
    ok: true,
    audio_mode: raw.audio_mode,
    cap_mb: capMb,
    cap_bytes: capBytes,
    archive_bytes: archiveBytes,
    archived_count: archivedCount,
    pending_count: pendingCount,
  };
}

export function normalisePendingResult(
  raw: unknown,
): { ok: true; pending: PendingCall[] } | null {
  if (!isPlainObject(raw) || raw.ok !== true || !Array.isArray(raw.pending)) return null;
  const pending: PendingCall[] = [];
  for (const row of raw.pending) {
    if (!isPlainObject(row)) return null;
    const callId = trimmedText(row.call_id);
    const interactionId = trimmedText(row.interaction_id);
    const appId = trimmedText(row.app_id);
    const startedAt = optionalTimestamp(row.started_at);
    const audioState = row.audio_state;
    if (
      callId.length === 0 ||
      interactionId.length === 0 ||
      startedAt === undefined ||
      typeof row.starred_for_archive !== 'boolean' ||
      (audioState !== 'remote' && audioState !== 'archive_pending')
    ) {
      return null;
    }
    pending.push({
      call_id: callId,
      interaction_id: interactionId,
      started_at: startedAt,
      starred_for_archive: row.starred_for_archive,
      audio_state: audioState,
      app_id: appId,
    });
  }
  return { ok: true, pending };
}

export function normaliseEvictResult(raw: unknown): EvictPlan | null {
  if (!isPlainObject(raw) || raw.ok !== true || !Array.isArray(raw.candidates)) return null;
  const candidates: EvictCandidate[] = [];
  let total = 0;
  for (const row of raw.candidates) {
    if (!isPlainObject(row)) return null;
    const callId = trimmedText(row.call_id);
    const audioPath = trimmedText(row.audio_path);
    const bytes = nonNegativeInt(row.audio_archived_bytes);
    const startedAt = optionalTimestamp(row.started_at);
    if (
      callId.length === 0 ||
      audioPath.length === 0 ||
      bytes === null ||
      startedAt === undefined
    ) {
      return null;
    }
    candidates.push({
      call_id: callId,
      audio_path: audioPath,
      audio_archived_bytes: bytes,
      started_at: startedAt,
    });
    total += bytes;
  }
  return { ok: true, candidates, total_bytes: total };
}

export function normaliseChangedResult(
  raw: unknown,
): { ok: true; changed: boolean } | null {
  if (!isPlainObject(raw) || raw.ok !== true || typeof raw.changed !== 'boolean') {
    return null;
  }
  return { ok: true, changed: raw.changed };
}

export function buildAudioArchiveResponse(counts: {
  archived_count?: unknown;
  archive_bytes?: unknown;
  cap_mb?: unknown;
  evicted_count?: unknown;
  pending_count?: unknown;
}): AudioArchiveResponse {
  const source = isPlainObject(counts) ? counts : {};
  return {
    ok: true,
    archived_count: nonNegativeInt(source.archived_count) ?? 0,
    archive_bytes: nonNegativeInt(source.archive_bytes) ?? 0,
    cap_mb: positiveInt(source.cap_mb) ?? 1,
    evicted_count: nonNegativeInt(source.evicted_count) ?? 0,
    pending_count: nonNegativeInt(source.pending_count) ?? 0,
  };
}

export function buildOnDemandResponse(state: AudioArchiveState): AudioArchiveResponse {
  return buildAudioArchiveResponse({
    archived_count: 0,
    archive_bytes: state.archive_bytes,
    cap_mb: state.cap_mb,
    evicted_count: 0,
    pending_count: 0,
  });
}

export function buildAudioArchiveError(
  error: AudioArchiveErrorBody['error'],
): AudioArchiveErrorBody {
  return { ok: false, error };
}

export function archiveObjectPath(callId: unknown): string {
  const id = trimmedText(callId);
  return `calls/${id}.wav`;
}

export function exceedsRecordingCap(bytes: unknown): boolean {
  if (bytes instanceof Uint8Array) return bytes.byteLength > MAX_RECORDING_BYTES;
  const length = nonNegativeNumber(
    isPlainObject(bytes) || Array.isArray(bytes) ? (bytes as { length?: unknown }).length : null,
  );
  return length !== null && length > MAX_RECORDING_BYTES;
}

export function hasAllowlistedKeys(value: unknown, keys: string[]): boolean {
  if (!isPlainObject(value)) return false;
  const own = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (own.length !== expected.length) return false;
  for (let i = 0; i < expected.length; i += 1) {
    if (own[i] !== expected[i]) return false;
    if (!hasOwn(value, expected[i])) return false;
  }
  return true;
}
