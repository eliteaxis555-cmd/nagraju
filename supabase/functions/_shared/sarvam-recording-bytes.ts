/**
 * Injected-fetch recording bytes port for the Phase 8 audio archive job
 * (JOB-08, PRIV-03, T-8-32, T-8-34).
 *
 * Uses the shared Sarvam streaming transport (sarvamStreamRequest) with the
 * exact recordings path
 *   /api/analytics/v1/{org}/{workspace}/{app_id}/recordings/{interaction_id}
 * (each id encoded, interaction_id via buildInteractionPath) and a 15 second
 * default timeout. The upstream stream is read incrementally with a hard
 * 25 MiB cap; more bytes return {ok:false, error:'too_large'} without
 * buffering beyond the cap. Blank apiKey or any blank path id returns
 * {ok:false, error:'provider_not_configured'} with zero fetch. Every failure
 * maps to a fixed safe error code and never carries raw body text, the API
 * key, phone numbers or interaction id. Nothing is logged here.
 */

import type { SarvamFetchLike, SarvamStreamResult } from './sarvam.ts';
import { buildInteractionPath, sarvamStreamRequest } from './sarvam.ts';
import { MAX_RECORDING_BYTES, trimmedText } from './audio-archive-rules.ts';

export const DEFAULT_RECORDING_TIMEOUT_MS = 15000;

export type RecordingBytesError =
  | 'provider_not_configured'
  | 'provider_error'
  | 'too_large';

export type RecordingBytesResult =
  | { ok: true; bytes: Uint8Array; content_type: string }
  | { ok: false; error: RecordingBytesError };

export interface FetchRecordingArgs {
  orgId: string;
  workspaceId: string;
  appId: string;
  interactionId: string;
}

export interface RecordingBytesPort {
  available: boolean;
  fetchRecording(args: FetchRecordingArgs): Promise<RecordingBytesResult>;
}

type StreamBodyLike = {
  getReader?: () => {
    read(): Promise<{ done?: boolean; value?: unknown }>;
    cancel?: () => Promise<unknown> | unknown;
  };
  cancel?: () => Promise<unknown> | unknown;
  [Symbol.asyncIterator]?: () => AsyncIterator<unknown>;
};

function toBytes(chunk: unknown): Uint8Array | null {
  if (chunk instanceof Uint8Array) return chunk;
  if (chunk instanceof ArrayBuffer) return new Uint8Array(chunk);
  if (ArrayBuffer.isView(chunk)) {
    return new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  }
  if (typeof chunk === 'string') return new TextEncoder().encode(chunk);
  return null;
}

function concatChunks(chunks: Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function safeCancel(readerOrBody: unknown): Promise<void> {
  try {
    if (readerOrBody && typeof readerOrBody === 'object') {
      const candidate = readerOrBody as { cancel?: unknown; return?: unknown };
      if (typeof candidate.cancel === 'function') {
        await (candidate.cancel as () => unknown)();
      } else if (typeof candidate.return === 'function') {
        await (candidate.return as () => unknown)();
      }
    }
  } catch {
    // Cancellation is best effort; the cap already stopped buffering.
  }
}

async function readLimitedBody(
  body: unknown,
  maxBytes: number,
): Promise<RecordingBytesResult> {
  if (body === null || body === undefined) {
    return { ok: false, error: 'provider_error' };
  }

  if (
    body instanceof Uint8Array ||
    body instanceof ArrayBuffer ||
    ArrayBuffer.isView(body) ||
    typeof body === 'string'
  ) {
    const bytes = toBytes(body);
    if (bytes === null) return { ok: false, error: 'provider_error' };
    if (bytes.byteLength > maxBytes) return { ok: false, error: 'too_large' };
    return { ok: true, bytes, content_type: '' };
  }

  if (typeof body !== 'object') {
    return { ok: false, error: 'provider_error' };
  }

  const stream = body as StreamBodyLike;
  if (typeof stream.getReader === 'function') {
    const reader = stream.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      for (;;) {
        const step = await reader.read();
        if (step && step.done === true) break;
        const chunk = toBytes(step ? step.value : null);
        if (chunk === null) {
          await safeCancel(reader);
          return { ok: false, error: 'provider_error' };
        }
        if (chunk.byteLength === 0) continue;
        if (total + chunk.byteLength > maxBytes) {
          await safeCancel(reader);
          return { ok: false, error: 'too_large' };
        }
        total += chunk.byteLength;
        chunks.push(chunk);
      }
    } catch {
      await safeCancel(reader);
      return { ok: false, error: 'provider_error' };
    }
    return { ok: true, bytes: concatChunks(chunks, total), content_type: '' };
  }

  if (typeof stream[Symbol.asyncIterator] === 'function') {
    const chunks: Uint8Array[] = [];
    let total = 0;
    let tooLarge = false;
    try {
      for await (const value of stream as AsyncIterable<unknown>) {
        const chunk = toBytes(value);
        if (chunk === null) {
          return { ok: false, error: 'provider_error' };
        }
        if (chunk.byteLength === 0) continue;
        if (total + chunk.byteLength > maxBytes) {
          tooLarge = true;
          break;
        }
        total += chunk.byteLength;
        chunks.push(chunk);
      }
    } catch {
      return { ok: false, error: 'provider_error' };
    }
    if (tooLarge) return { ok: false, error: 'too_large' };
    return { ok: true, bytes: concatChunks(chunks, total), content_type: '' };
  }

  return { ok: false, error: 'provider_error' };
}

export function createSarvamRecordingBytesPort(deps: {
  apiKey?: unknown;
  fetchImpl?: SarvamFetchLike;
  timeoutMs?: number;
}): RecordingBytesPort {
  const safeDeps: Record<string, unknown> =
    deps !== null && typeof deps === 'object' ? (deps as unknown as Record<string, unknown>) : {};
  const rawKey = typeof safeDeps.apiKey === 'string' ? safeDeps.apiKey.trim() : '';
  const available = rawKey.length > 0;
  const timeoutMs =
    typeof safeDeps.timeoutMs === 'number' &&
    Number.isFinite(safeDeps.timeoutMs) &&
    safeDeps.timeoutMs > 0
      ? safeDeps.timeoutMs
      : DEFAULT_RECORDING_TIMEOUT_MS;
  const fetchImpl = safeDeps.fetchImpl as SarvamFetchLike | undefined;

  return {
    available,
    async fetchRecording(args: FetchRecordingArgs): Promise<RecordingBytesResult> {
      const input = args !== null && typeof args === 'object' ? args : ({} as FetchRecordingArgs);
      const orgId = trimmedText(input.orgId);
      const workspaceId = trimmedText(input.workspaceId);
      const appId = trimmedText(input.appId);
      const interactionId = trimmedText(input.interactionId);

      if (
        !available ||
        orgId.length === 0 ||
        workspaceId.length === 0 ||
        appId.length === 0 ||
        interactionId.length === 0
      ) {
        return { ok: false, error: 'provider_not_configured' };
      }

      const path =
        `/api/analytics/v1/${encodeURIComponent(orgId)}/` +
        `${encodeURIComponent(workspaceId)}/` +
        `${encodeURIComponent(appId)}/recordings/` +
        `${buildInteractionPath(interactionId)}`;

      let streamResult: SarvamStreamResult;
      try {
        streamResult = await sarvamStreamRequest('GET', path, rawKey, {
          fetchImpl,
          timeoutMs,
        });
      } catch {
        return { ok: false, error: 'provider_error' };
      }

      if (!streamResult || typeof streamResult !== 'object') {
        return { ok: false, error: 'provider_error' };
      }

      const contentType =
        typeof streamResult.contentType === 'string' &&
        streamResult.contentType.trim().length > 0
          ? streamResult.contentType.trim()
          : 'audio/wav';

      let read: RecordingBytesResult;
      try {
        read = await readLimitedBody(streamResult.body, MAX_RECORDING_BYTES);
      } catch {
        return { ok: false, error: 'provider_error' };
      }
      if (!read.ok) return read;
      return { ok: true, bytes: read.bytes, content_type: contentType };
    },
  };
}
