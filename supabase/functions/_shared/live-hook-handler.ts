/**
 * Live caller-context start-hook HTTP handler with an injected store port
 * (Phase 4, LIVE-05, LIVE-06, CALLER-04, OPS-05, T-4-06..T-4-10).
 *
 * Deno-agnostic and Node-testable: Web globals (Request/Response) only, no
 * environment reads, no direct network calls and no table access here.
 *
 * Rules (plan section 7 live function rules):
 *   - auth is the x-tool-secret header compared in constant time through the
 *     Phase 3 constantTimeEqualString helper; missing/wrong secret returns
 *     401 before any store or body work; a missing/blank configured secret or
 *     an invalid mode returns a constant 500 server_misconfigured body;
 *   - mode 'off' and mode 'lite' return the frozen safe-default nine-variable
 *     EMPTY_CALLER_CONTEXT immediately with ZERO store calls and without
 *     reading the request body (lite never reads the database);
 *   - mode 'full' parses the JSON body defensively, extracts the caller
 *     number ONLY from call-context fields (user_phone_number, caller_number,
 *     user_identifier) via normalisePhoneE164 - never from a spoken field -
 *     and makes EXACTLY ONE store.getCallerContextBundle phone call inside a
 *     timeout race (default HOOK_TIMEOUT_MS = 3000 ms, inside Sarvam's
 *     max_wait_ms = 3000);
 *   - ANY invalid JSON, non-object body, store failure, thrown error, timeout
 *     or non-object bundle returns HTTP 200 with EMPTY_CALLER_CONTEXT and NO
 *     error key - the agent is never handed an error or extra variable;
 *   - logs carry only outcome/mode/keys/ms through safeLog and never caller
 *     name, phone, summary, open-ticket text, transcript or secret.
 */

import { constantTimeEqualString } from './webhook-processor.ts';
import { normalisePhoneE164 } from './phone.ts';
import {
  buildCallerContextVariables,
  EMPTY_CALLER_CONTEXT,
} from './caller-context.ts';
import { safeLog } from './log.ts';
import type { LiveCallStore } from './live-tool-handler.ts';

export const HOOK_TIMEOUT_MS = 3000;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

async function runWithTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('hook_timeout')), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function firstNonEmptyString(values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.trim().length > 0) return value;
  }
  return '';
}

export function createCallerContextHandler(deps: {
  store: LiveCallStore;
  toolSecret: string;
  mode: 'off' | 'lite' | 'full';
  timeoutMs?: number;
  now?: () => number;
}): (request: Request) => Promise<Response> {
  const json = (status: number, body: unknown): Response =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });

  const now =
    deps && typeof deps.now === 'function' ? deps.now : () => Date.now();
  const timeoutMs =
    deps &&
    typeof deps.timeoutMs === 'number' &&
    Number.isFinite(deps.timeoutMs) &&
    deps.timeoutMs > 0
      ? deps.timeoutMs
      : HOOK_TIMEOUT_MS;

  return async (request: Request): Promise<Response> => {
    const startedAt = now();
    const log = (
      level: 'info' | 'warn',
      mode: string,
      outcome: string,
      fields: Record<string, unknown> = {},
    ): void => {
      safeLog(level, 'live_hook_call', {
        mode,
        outcome,
        ...fields,
        ms: Math.max(0, now() - startedAt),
      });
    };

    if (
      !deps ||
      typeof deps.toolSecret !== 'string' ||
      deps.toolSecret.trim().length === 0 ||
      (deps.mode !== 'off' && deps.mode !== 'lite' && deps.mode !== 'full')
    ) {
      return json(500, { ok: false, error: 'server_misconfigured' });
    }

    if (request.method !== 'POST') {
      return json(405, { ok: false, error: 'method_not_allowed' });
    }

    const provided = request.headers.get('x-tool-secret');
    if (!constantTimeEqualString(provided, deps.toolSecret)) {
      log('warn', deps.mode, 'unauthorized');
      return json(401, { ok: false, error: 'unauthorized' });
    }

    if (deps.mode === 'off' || deps.mode === 'lite') {
      log('info', deps.mode, deps.mode);
      return json(200, EMPTY_CALLER_CONTEXT);
    }

    try {
      let raw: unknown;
      try {
        const text = await request.text();
        raw = JSON.parse(text);
      } catch {
        log('warn', deps.mode, 'empty');
        return json(200, EMPTY_CALLER_CONTEXT);
      }

      if (!isPlainObject(raw)) {
        log('warn', deps.mode, 'empty');
        return json(200, EMPTY_CALLER_CONTEXT);
      }

      // Caller identity comes only from call-context fields, never speech.
      const rawPhone = firstNonEmptyString([
        raw.user_phone_number,
        raw.caller_number,
        raw.user_identifier,
      ]);
      const phone = normalisePhoneE164(rawPhone);

      const bundle = await runWithTimeout(
        Promise.resolve(deps.store.getCallerContextBundle(phone)),
        timeoutMs,
      );

      if (!isPlainObject(bundle)) {
        log('warn', deps.mode, 'empty');
        return json(200, EMPTY_CALLER_CONTEXT);
      }

      const nowMs = now();
      const variables = buildCallerContextVariables(bundle, nowMs);
      log('info', deps.mode, 'ok', { keys: Object.keys(variables).length });
      return json(200, variables);
    } catch (err) {
      const timedOut = err instanceof Error && err.message === 'hook_timeout';
      log('warn', deps.mode, timedOut ? 'timeout' : 'fallback');
      return json(200, EMPTY_CALLER_CONTEXT);
    }
  };
}
