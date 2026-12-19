/**
 * Signed synthetic webhook fixture CLI (Phase 3, Plan 03-04, PIPE-01/02/11).
 *
 * Operator CLI used from a local shell by the project owner/orchestrator to
 * sign and send the synthetic fixtures in
 * supabase/staging/fixtures/webhook-fixtures/inbound-webhook-fixtures.json
 * against a deployed webhook-sarvam Edge Function URL.
 *
 * Modes:
 *   --fixture=<id>       required synthetic fixture id from the fixture JSON
 *   --url=<https://...>  required https Edge Function URL
 *   --timestamp=<sec>    optional unix-seconds integer override
 *   --dry-run            print a safe summary and exit without any network call
 *   --tamper             sign the original body, send body + one trailing space
 *   --expired            sign with a timestamp EXPIRED_TIMESTAMP_MARGIN_SEC
 *                        (330) seconds in the past, safely beyond the server's
 *                        inclusive 300 s window (when no explicit --timestamp
 *                        is supplied)
 *   --no-signature       omit Sarvam-Signature (and do not require the secret)
 *
 * Safety (T-3-19, T-3-23):
 *   - signing always goes through the shared computeSarvamSignature module;
 *     there is no duplicate HMAC implementation here;
 *   - SARVAM_WEBHOOK_SIGNING_SECRET is read from process.env only inside the
 *     guarded CLI entry and is never printed, logged or placed in output;
 *   - dry-run output carries only fixture id, method, url (query stripped),
 *     body byte count, timestamp, flags and signed boolean — never the secret,
 *     signature value, headers or body content;
 *   - live output carries only status/ok/state/duplicate/error/response_bytes
 *     passed through redactPii — never headers, request body, secret or raw
 *     response text;
 *   - fetch runs only inside the guarded main after the --dry-run early return.
 *
 * Pure helpers are exported for tests (tests/phase3-fixture-cli.test.mjs).
 * Erasable TypeScript only; zero npm dependencies.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeSarvamSignature } from '../supabase/functions/_shared/webhook-signature.ts';
import { redactPii } from '../supabase/functions/_shared/log.ts';

export interface FixtureCliArgs {
  fixture: string;
  url: string;
  timestamp?: string;
  tamper: boolean;
  expired: boolean;
  noSignature: boolean;
  dryRun: boolean;
}

export interface SelectedWebhookFixture {
  id: string;
  raw: unknown;
}

export interface SignedFixtureRequest {
  fixture_id: string;
  body: string;
  headers: Record<string, string>;
  timestamp: string;
}

export interface DryRunSummary {
  fixture_id: string;
  method: 'POST';
  url: string;
  body_bytes: number;
  signed: boolean;
  timestamp: string;
  tamper: boolean;
  expired: boolean;
  dry_run: boolean;
}

interface BuildSignedFixtureRequestInput {
  fixture: { id: string; raw: unknown };
  secret: string;
  nowSec: number;
  timestamp?: string;
  tamper: boolean;
  expired: boolean;
  noSignature: boolean;
}

interface DryRunRequestShape {
  fixture_id: string;
  url: string;
  body: string;
  headers: Record<string, string>;
  timestamp: string;
}

interface DryRunOptions {
  tamper?: boolean;
  expired?: boolean;
  noSignature?: boolean;
  dryRun?: boolean;
}

/**
 * Safe expiry margin for `--expired`: strictly beyond the server's inclusive
 * 300-second timestamp window so ordinary client/server clock skew cannot
 * make the negative check valid.
 */
export const EXPIRED_TIMESTAMP_MARGIN_SEC = 330;

const BOOLEAN_FLAGS = new Set(['tamper', 'expired', 'no-signature', 'dry-run']);
const VALUE_FLAGS = new Set(['fixture', 'url', 'timestamp']);

/**
 * Parse long CLI flags. Missing required values, non-https URLs, non-integer
 * timestamps and unknown flags throw errors naming only the flag (never any
 * value, secret or body).
 */
export function parseFixtureCliArgs(argv: string[]): FixtureCliArgs {
  let fixture: string | undefined;
  let url: string | undefined;
  let timestamp: string | undefined;
  let tamper = false;
  let expired = false;
  let noSignature = false;
  let dryRun = false;

  const list = Array.isArray(argv) ? argv : [];
  for (const arg of list) {
    if (typeof arg !== 'string' || !arg.startsWith('--')) {
      throw new Error('Unknown flag: expected --flag or --flag=value');
    }
    const eq = arg.indexOf('=');
    const name = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
    const value = eq === -1 ? undefined : arg.slice(eq + 1);

    if (BOOLEAN_FLAGS.has(name)) {
      if (eq !== -1) {
        throw new Error(`Flag --${name} does not take a value`);
      }
      if (name === 'tamper') tamper = true;
      else if (name === 'expired') expired = true;
      else if (name === 'no-signature') noSignature = true;
      else if (name === 'dry-run') dryRun = true;
      continue;
    }

    if (VALUE_FLAGS.has(name)) {
      if (value === undefined || value.trim() === '') {
        throw new Error(`Missing required value for --${name}`);
      }
      const trimmed = value.trim();
      if (name === 'fixture') fixture = trimmed;
      else if (name === 'url') url = trimmed;
      else timestamp = trimmed;
      continue;
    }

    throw new Error(`Unknown flag: --${name}`);
  }

  if (fixture === undefined) {
    throw new Error('Missing required flag: --fixture');
  }
  if (url === undefined) {
    throw new Error('Missing required flag: --url');
  }
  if (!url.startsWith('https://')) {
    throw new Error('Flag --url must start with https://');
  }
  if (timestamp !== undefined) {
    if (!/^\d+$/.test(timestamp)) {
      throw new Error('Flag --timestamp must be an integer number of unix seconds');
    }
    const numericTimestamp = Number(timestamp);
    if (!Number.isFinite(numericTimestamp) || !Number.isInteger(numericTimestamp)) {
      throw new Error('Flag --timestamp must be an integer number of unix seconds');
    }
    // Canonicalise (strip leading zeros) so the signed timestamp string matches
    // the verifier's canonical integer string.
    timestamp = String(numericTimestamp);
  }

  const parsed: FixtureCliArgs = {
    fixture,
    url,
    tamper,
    expired,
    noSignature,
    dryRun,
  };
  if (timestamp !== undefined) parsed.timestamp = timestamp;
  return parsed;
}

/**
 * Select one fixture by id from the fixture array. Throws an error listing the
 * available ids when the array is invalid or the id is not found.
 */
export function selectWebhookFixture(
  fixtures: unknown[],
  id: string,
): SelectedWebhookFixture {
  if (!Array.isArray(fixtures)) {
    throw new Error('Fixtures must be an array');
  }
  const available: string[] = [];
  for (const entry of fixtures) {
    if (
      entry !== null &&
      typeof entry === 'object' &&
      typeof (entry as { id?: unknown }).id === 'string'
    ) {
      available.push((entry as { id: string }).id);
    }
  }
  const requested = typeof id === 'string' ? id.trim() : '';
  if (requested !== '') {
    for (const entry of fixtures) {
      if (entry === null || typeof entry !== 'object') continue;
      const record = entry as { id?: unknown; raw?: unknown };
      if (record.id === requested) {
        return { id: record.id, raw: record.raw };
      }
    }
  }
  const list = available.length > 0 ? available.join(', ') : '(none)';
  throw new Error(`Unknown fixture id: ${String(id)}. Available ids: ${list}`);
}

/**
 * Build one signed (or unsigned) POST request for a fixture. `--tamper`
 * computes the signature over the original JSON string and appends one
 * trailing space to the sent body; `--expired` moves the default timestamp
 * EXPIRED_TIMESTAMP_MARGIN_SEC (330) seconds into the past (an explicit
 * `timestamp` always wins).
 */
export async function buildSignedFixtureRequest(
  input: BuildSignedFixtureRequestInput,
): Promise<SignedFixtureRequest> {
  const safe = input ?? ({} as BuildSignedFixtureRequestInput);
  const fixture = safe.fixture;
  if (
    fixture === null ||
    typeof fixture !== 'object' ||
    typeof fixture.id !== 'string'
  ) {
    throw new Error('fixture is required');
  }

  const originalBody = JSON.stringify(fixture.raw);

  // Explicit timestamp wins; --expired only shifts the default timestamp.
  // A decimal-integer explicit timestamp is canonicalised before signing so
  // leading zeros cannot produce a signature over a non-canonical string.
  let timestamp: string;
  if (typeof safe.timestamp === 'string' && safe.timestamp.trim() !== '') {
    const trimmedTimestamp = safe.timestamp.trim();
    const numericTimestamp = Number(trimmedTimestamp);
    timestamp =
      /^\d+$/.test(trimmedTimestamp) &&
      Number.isFinite(numericTimestamp) &&
      Number.isInteger(numericTimestamp)
        ? String(numericTimestamp)
        : trimmedTimestamp;
  } else if (safe.expired === true) {
    timestamp = String(
      Math.trunc(Number(safe.nowSec)) - EXPIRED_TIMESTAMP_MARGIN_SEC,
    );
  } else {
    timestamp = String(Math.trunc(Number(safe.nowSec)));
  }

  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'sarvam-timestamp': timestamp,
  };

  if (safe.noSignature !== true) {
    if (typeof safe.secret !== 'string' || safe.secret.trim() === '') {
      throw new Error('SARVAM_WEBHOOK_SIGNING_SECRET is required');
    }
    const signature = await computeSarvamSignature(originalBody, timestamp, safe.secret);
    headers['sarvam-signature'] = `sha256=${signature}`;
  }

  // --tamper: signature covers the original body, sent body gains one space.
  const body = safe.tamper === true ? `${originalBody} ` : originalBody;

  return {
    fixture_id: fixture.id,
    body,
    headers,
    timestamp,
  };
}

function stripQuery(url: string): string {
  const queryIndex = url.indexOf('?');
  return queryIndex === -1 ? url : url.slice(0, queryIndex);
}

/**
 * Build the safe dry-run summary: fixture id, method, url without query
 * string, body byte count, signed flag, timestamp and mode booleans only.
 * Never includes the secret, signature value, headers or body content.
 */
export function summariseDryRun(
  req: DryRunRequestShape,
  options?: DryRunOptions,
): DryRunSummary {
  const safeReq = req ?? ({} as DryRunRequestShape);
  const safeOptions = options ?? {};
  const headers =
    safeReq.headers !== null && typeof safeReq.headers === 'object'
      ? safeReq.headers
      : {};
  const hasSignatureHeader =
    typeof headers['sarvam-signature'] === 'string' &&
    headers['sarvam-signature'].length > 0;
  const body = typeof safeReq.body === 'string' ? safeReq.body : '';
  const bodyBytes = new TextEncoder().encode(body).length;
  return {
    fixture_id: typeof safeReq.fixture_id === 'string' ? safeReq.fixture_id : '',
    method: 'POST',
    url: stripQuery(typeof safeReq.url === 'string' ? safeReq.url : ''),
    body_bytes: bodyBytes,
    signed: safeOptions.noSignature === true ? false : hasSignatureHeader,
    timestamp: typeof safeReq.timestamp === 'string' ? safeReq.timestamp : '',
    tamper: safeOptions.tamper === true,
    expired: safeOptions.expired === true,
    dry_run: safeOptions.dryRun !== false,
  };
}

const FIXTURE_URL = new URL(
  '../supabase/staging/fixtures/webhook-fixtures/inbound-webhook-fixtures.json',
  import.meta.url,
);

async function main(argv: string[]): Promise<number> {
  let args: FixtureCliArgs;
  try {
    args = parseFixtureCliArgs(argv);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'invalid_arguments';
    process.stderr.write(`Error: ${message}\n`);
    return 1;
  }

  try {
    const loaded: unknown = JSON.parse(readFileSync(FIXTURE_URL, 'utf8'));
    const fixture = selectWebhookFixture(Array.isArray(loaded) ? loaded : [], args.fixture);

    const secret = args.noSignature
      ? ''
      : process.env.SARVAM_WEBHOOK_SIGNING_SECRET ?? '';
    if (!args.noSignature && secret.trim() === '') {
      process.stderr.write(
        'Error: SARVAM_WEBHOOK_SIGNING_SECRET is required in the local shell environment. Never commit or paste its value.\n',
      );
      return 1;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const request = await buildSignedFixtureRequest({
      fixture,
      secret,
      nowSec,
      timestamp: args.timestamp,
      tamper: args.tamper,
      expired: args.expired,
      noSignature: args.noSignature,
    });

    if (args.dryRun) {
      const summary = summariseDryRun(
        {
          fixture_id: request.fixture_id,
          url: args.url,
          body: request.body,
          headers: request.headers,
          timestamp: request.timestamp,
        },
        {
          tamper: args.tamper,
          expired: args.expired,
          noSignature: args.noSignature,
          dryRun: true,
        },
      );
      process.stdout.write(`${JSON.stringify(summary)}\n`);
      return 0;
    }

    const response = await fetch(args.url, {
      method: 'POST',
      headers: request.headers,
      body: request.body,
    });
    const responseText = await response.text();
    const responseBytes = new TextEncoder().encode(responseText).length;
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(responseText);
    } catch {
      parsed = null;
    }
    const obj =
      parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    const summary = redactPii({
      fixture_id: request.fixture_id,
      status: response.status,
      ok: typeof obj.ok === 'boolean' ? obj.ok : null,
      state: typeof obj.state === 'string' ? obj.state : null,
      duplicate: typeof obj.duplicate === 'boolean' ? obj.duplicate : null,
      error: typeof obj.error === 'string' ? obj.error : null,
      response_bytes: responseBytes,
    });
    console.log(JSON.stringify(summary));
    return response.status === 200 ? 0 : 1;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown_error';
    process.stderr.write(`Error: ${message}\n`);
    return 1;
  }
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
const modulePath = fileURLToPath(import.meta.url);
if (invokedPath && invokedPath === path.resolve(modulePath)) {
  main(process.argv.slice(2))
    .then((code) => {
      if (code !== 0) process.exitCode = code;
    })
    .catch(() => {
      process.stderr.write('Error: unexpected failure\n');
      process.exitCode = 1;
    });
}
