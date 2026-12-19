/**
 * Sarvam inbound webhook signature verification (Phase 3, PIPE-01, T-3-01/T-3-02).
 *
 * Sarvam signs deliveries only when the deployment references a stored
 * webhook config: `Sarvam-Signature: sha256=<hex HMAC-SHA256 of
 * "<timestamp>.<raw body>">` plus `Sarvam-Timestamp` (unix seconds). The
 * signing secret is shown once and is used verbatim, including any prefix.
 *
 * Rules:
 *   - HMAC-SHA256 is computed over the exact raw request body string before
 *     any JSON parsing; a re-serialised body must never be accepted;
 *   - the timestamp is a decimal integer string and must be within 300
 *     seconds of now (older or future skew beyond the window is rejected);
 *   - the hex comparison is length-safe and constant-time (no early exit);
 *   - verification returns reason codes only and never logs or returns the
 *     secret, signature, timestamp or raw body.
 *
 * Erasable TypeScript only (no Node imports, no env reads, no I/O) using the
 * global Web Crypto API so Node tests and Deno Edge Functions share it.
 */

export const SIGNATURE_TOLERANCE_SEC = 300;

export interface VerifySarvamSignatureInput {
  rawBody: string;
  signature: string | null | undefined;
  timestamp: string | null | undefined;
  secret: string;
  nowSec?: number;
  toleranceSec?: number;
}

export type VerifySarvamSignatureReason =
  | 'ok'
  | 'missing_secret'
  | 'missing_signature'
  | 'missing_timestamp'
  | 'invalid_timestamp'
  | 'expired'
  | 'bad_signature';

export interface VerifySarvamSignatureResult {
  ok: boolean;
  reason: VerifySarvamSignatureReason;
}

function toHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

/** Compute lowercase hex HMAC-SHA256 over `${timestamp}.${rawBody}`. */
export async function computeSarvamSignature(
  rawBody: string,
  timestamp: string | number,
  secret: string,
): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const message = encoder.encode(`${String(timestamp)}.${rawBody}`);
  const signature = await crypto.subtle.sign('HMAC', key, message);
  return toHex(new Uint8Array(signature));
}

/** Constant-time compare of two equal-length lowercase hex strings. */
function constantTimeEqualHex(expected: string, actual: string): boolean {
  const expectedLen = expected.length;
  const actualLen = actual.length;
  let diff = expectedLen ^ actualLen;
  const length = Math.max(expectedLen, actualLen);
  for (let i = 0; i < length; i++) {
    const a = i < expectedLen ? expected.charCodeAt(i) : 0;
    const b = i < actualLen ? actual.charCodeAt(i) : 0;
    diff |= a ^ b;
  }
  return diff === 0;
}

function parseTimestampSeconds(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || !Number.isInteger(value) || value < 0) return null;
    return value;
  }
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) return null;
  return parsed;
}

/**
 * Verify a raw Sarvam delivery. Returns only `{ ok, reason }`; never echoes
 * the secret, signature, timestamp or body.
 */
export async function verifySarvamSignature(
  input: VerifySarvamSignatureInput,
): Promise<VerifySarvamSignatureResult> {
  const safe = input ?? ({} as VerifySarvamSignatureInput);
  const secret = safe.secret;
  if (typeof secret !== 'string' || secret.trim().length === 0) {
    return { ok: false, reason: 'missing_secret' };
  }

  const rawSignature = safe.signature;
  if (rawSignature === null || rawSignature === undefined) {
    return { ok: false, reason: 'missing_signature' };
  }
  if (typeof rawSignature !== 'string') {
    return { ok: false, reason: 'bad_signature' };
  }
  const signature = rawSignature.trim();
  if (signature.length === 0) {
    return { ok: false, reason: 'missing_signature' };
  }
  if (!signature.startsWith('sha256=')) {
    return { ok: false, reason: 'bad_signature' };
  }
  const providedHex = signature.slice('sha256='.length);
  if (!/^[0-9a-fA-F]{64}$/.test(providedHex)) {
    return { ok: false, reason: 'bad_signature' };
  }

  const rawTimestamp = safe.timestamp;
  if (rawTimestamp === null || rawTimestamp === undefined) {
    return { ok: false, reason: 'missing_timestamp' };
  }
  if (typeof rawTimestamp === 'string' && rawTimestamp.trim().length === 0) {
    return { ok: false, reason: 'missing_timestamp' };
  }
  const parsedTimestamp = parseTimestampSeconds(rawTimestamp);
  if (parsedTimestamp === null) {
    return { ok: false, reason: 'invalid_timestamp' };
  }

  const nowSec =
    typeof safe.nowSec === 'number' && Number.isFinite(safe.nowSec)
      ? safe.nowSec
      : Math.floor(Date.now() / 1000);
  const tolerance =
    typeof safe.toleranceSec === 'number' && Number.isFinite(safe.toleranceSec)
      ? safe.toleranceSec
      : SIGNATURE_TOLERANCE_SEC;
  if (Math.abs(nowSec - parsedTimestamp) > tolerance) {
    return { ok: false, reason: 'expired' };
  }

  const rawBody = typeof safe.rawBody === 'string' ? safe.rawBody : '';
  const expectedHex = await computeSarvamSignature(
    rawBody,
    String(parsedTimestamp),
    secret,
  );
  const actualHex = providedHex.toLowerCase();
  if (!constantTimeEqualHex(expectedHex, actualHex)) {
    return { ok: false, reason: 'bad_signature' };
  }
  return { ok: true, reason: 'ok' };
}
