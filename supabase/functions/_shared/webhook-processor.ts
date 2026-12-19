/**
 * Signed Sarvam webhook and retry reprocessor core with an injected store
 * port (Phase 3, PIPE-01/02/03/09/11, TICKET-09, PRIV-01).
 *
 * The HTTP handlers here are Deno-agnostic and Node-testable: only Web
 * globals (Request/Response/Headers/URL) and imports from the shared Plan
 * 03-01 modules are used. No environment reads, no direct network calls and
 * no platform-specific APIs live in this module.
 *
 * Failure semantics (plan section 8 steps 1-6, threat T-3-15):
 *   - missing, malformed, tampered or stale signatures return 401 before any
 *     store call;
 *   - after verification the raw JSON body is saved into webhook_events
 *     first (source 'sarvam', state 'received', signature_ok true);
 *   - a duplicate (source, interaction_id) returns 200 immediately without
 *     re-applying;
 *   - ONLY failure to save the raw payload returns 500;
 *   - apply failures, context-load failures and thrown errors mark the event
 *     failed with a PII-sanitised error (max 500 chars) and return 200;
 *   - a payload whose deployment_id differs from a configured non-empty
 *     settings.deployment_id is marked ignored and returns 200;
 *   - all pipeline writes go through the single apply_inbound_result RPC on
 *     the store port (never direct table writes from this module).
 *
 * retry-events core: header auth via constant-time CRON_SECRET compare,
 * batches failed or stale-received events with tries < 5, reports counts
 * only. Scheduling via pg_cron, job_runs rows and exhausted-event alerting
 * belong to Phase 8 and are intentionally not implemented here.
 *
 * Logs carry ids, states and counts only through safeLog/redactPii; secrets,
 * phone numbers, transcripts and raw payloads never appear in logs or
 * responses.
 */

import { verifySarvamSignature } from './webhook-signature.ts';
import {
  extractInteractionId,
  isRepeatCallerWithin7Days,
  normaliseInboundPayload,
} from './inbound-payload.ts';
import { callerIdentity } from './phone.ts';
import { redactPii, safeLog } from './log.ts';

export const MAX_EVENT_TRIES = 5;
export const RETRY_BATCH_LIMIT = 10;
export const STALE_RECEIVED_SECONDS = 120;
export const WEBHOOK_SOURCE = 'sarvam';
export const MAX_WEBHOOK_BODY_BYTES = 1024 * 1024;

export interface WebhookSettings {
  deployment_id?: string | null;
  mask_pii?: boolean | null;
  scoring?: unknown;
  languages?: unknown;
  published_catalog_version?: number | null;
}

export interface RetryCandidate {
  id: number;
  interaction_id: string;
  payload: unknown;
  tries: number | null;
  state: string;
}

export interface WebhookStore {
  insertRawEvent(input: {
    source: string;
    interaction_id: string;
    payload: unknown;
  }): Promise<{ id: number } | { duplicate: true } | { error: string }>;
  getSettings(): Promise<WebhookSettings | null>;
  getContactByPhone(
    phone_e164: string,
  ): Promise<{ id: string; last_call_at?: string | null } | null>;
  getRates(): Promise<unknown[]>;
  /**
   * Returns all catalog_items rows (confirmed and unconfirmed/inactive) for
   * quote checking; quote-check's eligibility filter decides published prices
   * while ineligible rows still drive name-mention mismatch detection.
   */
  getConfirmedCatalog(): Promise<unknown[]>;
  applyEvent(
    eventId: number,
    normalised: unknown,
  ): Promise<{ ok: true; summary?: unknown } | { ok: false; error: string }>;
  markEventFailed(
    eventId: number,
    errorMessage: string,
  ): Promise<{ tries?: number } | void>;
  markEventIgnored(eventId: number, reason: string): Promise<void>;
  listRetryCandidates(limit: number): Promise<RetryCandidate[]>;
}

export type EventOutcome = 'processed' | 'failed' | 'ignored';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Length-safe constant-time string compare. Returns false for any non-string
 * input and never throws.
 */
export function constantTimeEqualString(
  a: string | null | undefined,
  b: string,
): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const lenA = a.length;
  const lenB = b.length;
  const max = Math.max(lenA, lenB);
  let diff = 0;
  for (let i = 0; i < max; i++) {
    const ca = i < lenA ? a.charCodeAt(i) : 0;
    const cb = i < lenB ? b.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0 && lenA === lenB;
}

/**
 * PII-sanitised failure text for webhook_events.error: redacts phone-like
 * digit runs, caps at 500 chars and defaults to 'apply_failed'.
 */
export function sanitiseErrorText(value: unknown): string {
  let raw: unknown;
  if (typeof value === 'string') {
    raw = value;
  } else if (value !== null && typeof value === 'object') {
    raw = (value as { message?: unknown }).message ?? 'apply_failed';
  } else {
    raw = 'apply_failed';
  }
  let text: string;
  try {
    text = String(redactPii(typeof raw === 'string' ? raw : String(raw))).slice(0, 500);
  } catch {
    text = 'apply_failed';
  }
  return text.trim().length > 0 ? text : 'apply_failed';
}

interface ProcessStoredEventResult {
  outcome: EventOutcome;
  tries: number | null;
}

function persistedTriesFrom(marked: { tries?: number } | void): number | null {
  if (
    marked !== null &&
    typeof marked === 'object' &&
    typeof marked.tries === 'number' &&
    Number.isFinite(marked.tries)
  ) {
    return marked.tries;
  }
  return null;
}

/**
 * Mark an event failed and return the persisted tries count, or null when
 * marking failed. Only the event id is logged (never content or PII).
 */
async function markFailedSafely(
  store: WebhookStore,
  eventId: number,
  message: unknown,
): Promise<number | null> {
  try {
    const marked = await store.markEventFailed(eventId, sanitiseErrorText(message));
    const tries = persistedTriesFrom(marked);
    if (tries === null) {
      safeLog('error', 'webhook_event_mark_failed_failed', { event_id: eventId });
    }
    return tries;
  } catch {
    safeLog('error', 'webhook_event_mark_failed_failed', { event_id: eventId });
    return null;
  }
}

async function processStoredEventDetailed(
  store: WebhookStore,
  event: { id: number; interaction_id: string; payload: unknown },
): Promise<ProcessStoredEventResult> {
  const fail = async (message: unknown): Promise<ProcessStoredEventResult> => {
    const tries = await markFailedSafely(store, event.id, message);
    return { outcome: 'failed', tries };
  };

  let settings: WebhookSettings | null;
  try {
    settings = await store.getSettings();
  } catch {
    return fail('settings_unavailable');
  }
  if (settings === null || settings === undefined) {
    return fail('settings_unavailable');
  }

  const payload: Record<string, unknown> = isPlainObject(event.payload) ? event.payload : {};

  const configuredDeployment =
    typeof settings.deployment_id === 'string' ? settings.deployment_id.trim() : '';
  const payloadDeployment =
    typeof payload.deployment_id === 'string' ? payload.deployment_id.trim() : '';
  if (
    configuredDeployment.length > 0 &&
    payloadDeployment.length > 0 &&
    configuredDeployment !== payloadDeployment
  ) {
    try {
      await store.markEventIgnored(event.id, 'unknown_deployment');
    } catch {
      return fail('mark_ignored_failed');
    }
    safeLog('info', 'webhook_event_ignored', {
      event_id: event.id,
      state: 'ignored',
      reason: 'unknown_deployment',
    });
    return { outcome: 'ignored', tries: null };
  }

  const identity = callerIdentity(payload.user_phone_number);
  let contact: { id: string; last_call_at?: string | null } | null = null;
  if (!identity.withheld && identity.phone_e164 !== null) {
    try {
      contact = await store.getContactByPhone(identity.phone_e164);
    } catch {
      return fail('context_load_failed');
    }
  }

  const isRepeatCaller7d = isRepeatCallerWithin7Days(
    contact?.last_call_at ?? null,
    typeof payload.start_datetime === 'string' ? payload.start_datetime : null,
  );

  let rates: unknown[];
  try {
    rates = await store.getRates();
  } catch {
    return fail('context_load_failed');
  }
  let catalog: unknown[];
  try {
    // All catalog rows (not only confirmed+active): quote-check detects
    // unconfirmed/inactive brand/series mentions without an amount too.
    catalog = await store.getConfirmedCatalog();
  } catch {
    return fail('context_load_failed');
  }

  let normalised: unknown;
  try {
    normalised = normaliseInboundPayload(payload, {
      maskPii: settings.mask_pii !== false,
      scoring: settings.scoring,
      publishedCatalog:
        catalog as Parameters<typeof normaliseInboundPayload>[1]['publishedCatalog'],
      languages: Array.isArray(settings.languages)
        ? settings.languages.filter((entry): entry is string => typeof entry === 'string')
        : null,
      isRepeatCaller7d,
      rates: rates as Parameters<typeof normaliseInboundPayload>[1]['rates'],
    });
  } catch {
    return fail('normalise_failed');
  }

  let applied: Awaited<ReturnType<WebhookStore['applyEvent']>>;
  try {
    applied = await store.applyEvent(event.id, normalised);
  } catch {
    return fail('apply_threw');
  }
  if (!applied || applied.ok !== true) {
    safeLog('error', 'webhook_event_apply_failed', {
      event_id: event.id,
      state: 'failed',
    });
    const message =
      applied && typeof applied === 'object' && 'error' in applied
        ? applied.error
        : 'apply_failed';
    return fail(message);
  }
  safeLog('info', 'webhook_event_processed', {
    event_id: event.id,
    state: 'processed',
  });
  return { outcome: 'processed', tries: null };
}

/**
 * Normalise, plan and apply one stored event through the store port.
 * Returns the outcome; failures are marked on the store and never throw.
 */
export async function processStoredEvent(
  store: WebhookStore,
  event: { id: number; interaction_id: string; payload: unknown },
  options?: { now?: () => number },
): Promise<EventOutcome> {
  void options;
  const result = await processStoredEventDetailed(store, event);
  return result.outcome;
}

type CappedBodyResult =
  | { ok: true; text: string }
  | { ok: false; tooLarge: boolean };

/**
 * Read the raw request body with an early size cap before signature/JSON
 * handling. Rejects a declared Content-Length above the cap immediately and
 * otherwise stops reading the stream once the byte count exceeds the cap.
 */
async function readRequestBodyCapped(
  request: Request,
  maxBytes: number,
): Promise<CappedBodyResult> {
  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader !== null) {
    const declared = Number(contentLengthHeader.trim());
    if (Number.isFinite(declared) && declared > maxBytes) {
      return { ok: false, tooLarge: true };
    }
  }
  if (request.body === null || typeof request.body.getReader !== 'function') {
    let text: string;
    try {
      text = await request.text();
    } catch {
      return { ok: false, tooLarge: false };
    }
    if (new TextEncoder().encode(text).byteLength > maxBytes) {
      return { ok: false, tooLarge: true };
    }
    return { ok: true, text };
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value === undefined) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        try {
          await reader.cancel();
        } catch {
          // Reject regardless of cancel outcome.
        }
        return { ok: false, tooLarge: true };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, tooLarge: false };
  }
  const decoder = new TextDecoder();
  let text = '';
  for (const chunk of chunks) {
    text += decoder.decode(chunk, { stream: true });
  }
  text += decoder.decode();
  return { ok: true, text };
}

/**
 * Create the public webhook HTTP handler for Sarvam signed deliveries.
 */
export function createWebhookHandler(deps: {
  store: WebhookStore;
  secret: string;
  now?: () => number;
}): (request: Request) => Promise<Response> {
  const json = (status: number, body: Record<string, unknown>): Response =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });

  return async (request: Request): Promise<Response> => {
    if (typeof deps?.secret !== 'string' || deps.secret.trim() === '') {
      return json(500, { ok: false, error: 'server_misconfigured' });
    }
    if (request.method !== 'POST') {
      return json(405, { ok: false, error: 'method_not_allowed' });
    }

    const bodyResult = await readRequestBodyCapped(request, MAX_WEBHOOK_BODY_BYTES);
    if (!bodyResult.ok) {
      if (bodyResult.tooLarge) {
        return json(413, { ok: false, error: 'payload_too_large' });
      }
      return json(400, { ok: false, error: 'invalid_json' });
    }
    const rawBody = bodyResult.text;

    const verified = await verifySarvamSignature({
      rawBody,
      signature: request.headers.get('sarvam-signature'),
      timestamp: request.headers.get('sarvam-timestamp'),
      secret: deps.secret,
      nowSec: deps.now ? deps.now() : undefined,
    });
    if (!verified.ok) {
      return json(401, {
        ok: false,
        error: 'unauthorized',
        reason: verified.reason,
      });
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      return json(400, { ok: false, error: 'invalid_json' });
    }
    if (!isPlainObject(parsed)) {
      return json(400, { ok: false, error: 'invalid_json' });
    }

    const interactionId = extractInteractionId(parsed);
    if (interactionId === null) {
      return json(400, { ok: false, error: 'missing_interaction_id' });
    }

    let inserted: Awaited<ReturnType<WebhookStore['insertRawEvent']>>;
    try {
      inserted = await deps.store.insertRawEvent({
        source: WEBHOOK_SOURCE,
        interaction_id: interactionId,
        payload: parsed,
      });
    } catch {
      return json(500, { ok: false, error: 'raw_save_failed' });
    }

    if (
      inserted !== null &&
      typeof inserted === 'object' &&
      'duplicate' in inserted &&
      inserted.duplicate === true
    ) {
      return json(200, { ok: true, duplicate: true });
    }

    if (
      inserted === null ||
      typeof inserted !== 'object' ||
      'error' in inserted ||
      !('id' in inserted) ||
      typeof inserted.id !== 'number' ||
      !Number.isFinite(inserted.id)
    ) {
      return json(500, { ok: false, error: 'raw_save_failed' });
    }

    const eventId = inserted.id;
    let outcome: EventOutcome;
    try {
      outcome = await processStoredEvent(
        deps.store,
        { id: eventId, interaction_id: interactionId, payload: parsed },
        { now: deps.now },
      );
    } catch {
      await markFailedSafely(deps.store, eventId, 'process_threw');
      outcome = 'failed';
    }

    return json(200, { ok: true, state: outcome });
  };
}

/**
 * Create the retry reprocessor HTTP handler (operator/cron authenticated).
 */
export function createRetryHandler(deps: {
  store: WebhookStore;
  cronSecret: string;
  now?: () => number;
  limit?: number;
}): (request: Request) => Promise<Response> {
  const json = (status: number, body: Record<string, unknown>): Response =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });

  return async (request: Request): Promise<Response> => {
    if (typeof deps?.cronSecret !== 'string' || deps.cronSecret.trim() === '') {
      return json(500, { ok: false, error: 'server_misconfigured' });
    }
    if (request.method !== 'POST') {
      return json(405, { ok: false, error: 'method_not_allowed' });
    }

    const provided = request.headers.get('x-cron-secret');
    if (!constantTimeEqualString(provided, deps.cronSecret)) {
      return json(401, { ok: false, error: 'unauthorized' });
    }

    const requestedLimit =
      typeof deps.limit === 'number' && Number.isFinite(deps.limit)
        ? Math.trunc(deps.limit)
        : RETRY_BATCH_LIMIT;
    const limit = Math.min(Math.max(1, requestedLimit), RETRY_BATCH_LIMIT);

    let candidates: RetryCandidate[];
    try {
      const listed = await deps.store.listRetryCandidates(limit);
      candidates = Array.isArray(listed) ? listed : [];
    } catch {
      safeLog('error', 'retry_events_list_failed', { scanned: 0 });
      return json(500, { ok: false, error: 'list_failed' });
    }

    let processed = 0;
    let failed = 0;
    let ignored = 0;
    let exhausted = 0;

    for (const event of candidates) {
      let outcome: EventOutcome;
      let persistedTries: number | null = null;
      try {
        const result = await processStoredEventDetailed(deps.store, {
          id: event.id,
          interaction_id: event.interaction_id,
          payload: event.payload,
        });
        outcome = result.outcome;
        persistedTries = result.tries;
      } catch {
        persistedTries = await markFailedSafely(deps.store, event.id, 'process_threw');
        outcome = 'failed';
      }

      if (outcome === 'processed') {
        processed += 1;
      } else if (outcome === 'ignored') {
        ignored += 1;
      } else {
        failed += 1;
        // Exhaustion is authoritative from the persisted tries returned by
        // the failure-marking RPC, never from the stale candidate snapshot.
        if (persistedTries !== null && persistedTries >= MAX_EVENT_TRIES) {
          exhausted += 1;
        }
      }
    }

    const summary = { scanned: candidates.length, processed, failed, ignored, exhausted };
    safeLog('info', 'retry_events_run', summary);
    return json(200, { ok: true, ...summary });
  };
}
