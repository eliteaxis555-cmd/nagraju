/**
 * Live create_ticket HTTP handler with an injected store port
 * (Phase 4, LIVE-01, LIVE-02, LIVE-04, LIVE-06, OPS-05, T-4-01..T-4-04).
 *
 * Deno-agnostic and Node-testable: Web globals (Request/Response) only, no
 * environment reads, no direct network calls and no table access here.
 *
 * Rules (plan section 7):
 *   - auth is the x-tool-secret header compared in constant time through the
 *     Phase 3 constantTimeEqualString helper; missing/wrong secret returns
 *     401 before any store call; a missing/blank configured secret or an
 *     invalid mode returns a constant 500 server_misconfigured body;
 *   - lite mode answers immediately with the plain noted reply and makes
 *     ZERO store calls (no database read);
 *   - on mode performs exactly ONE store.applyTicketTool call inside a
 *     Promise.race timeout (default TOOL_TIMEOUT_MS = 2500 ms, inside
 *     Sarvam's 3000 ms Max wait);
 *   - ANY malformed input, invalid arguments, store failure, thrown error,
 *     unexpected result or timeout returns HTTP 200 with the calm fallback
 *     reply and NO error key - the agent is never handed an error;
 *   - 200 tool responses never contain phone numbers, summaries, caller
 *     names, transcripts, secrets or an error property; logs carry only
 *     tool/outcome/duplicate/ms through safeLog/redactPii.
 */

import { constantTimeEqualString } from './webhook-processor.ts';
import {
  CALM_FAILURE_REPLY,
  LITE_TICKET_REPLY,
  TOOL_NAME,
  TOOL_TIMEOUT_MS,
  computeArgsDigest,
  normaliseTicketArguments,
} from './tool-request.ts';
import { redactPii, safeLog } from './log.ts';

export interface LiveCallStore {
  applyTicketTool(input: {
    tool: 'create_ticket';
    interaction_id: string;
    args: Record<string, unknown>;
    argsDigest: string;
  }): Promise<
    | { ok: true; ticket_id?: unknown; ticket_number?: unknown; duplicate?: unknown }
    | { ok: false; error?: string }
  >;
  getCallerContextBundle(phone_e164: string | null): Promise<unknown>;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('tool_timeout')), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export function createTicketToolHandler(deps: {
  store: LiveCallStore;
  toolSecret: string;
  mode: 'on' | 'lite';
  timeoutMs?: number;
  now?: () => number;
}): (request: Request) => Promise<Response> {
  const json = (status: number, body: Record<string, unknown>): Response =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });

  const now = deps && typeof deps.now === 'function' ? deps.now : () => Date.now();
  const timeoutMs =
    deps &&
    typeof deps.timeoutMs === 'number' &&
    Number.isFinite(deps.timeoutMs) &&
    deps.timeoutMs > 0
      ? deps.timeoutMs
      : TOOL_TIMEOUT_MS;

  const log = (level: 'info' | 'warn', fields: Record<string, unknown>): void => {
    safeLog(level, 'live_tool_call', redactPii(fields) as Record<string, unknown>);
  };

  return async (request: Request): Promise<Response> => {
    const startedAt = now();

    if (
      !deps ||
      typeof deps.toolSecret !== 'string' ||
      deps.toolSecret.trim().length === 0 ||
      (deps.mode !== 'on' && deps.mode !== 'lite')
    ) {
      return json(500, { ok: false, error: 'server_misconfigured' });
    }

    if (request.method !== 'POST') {
      return json(405, { ok: false, error: 'method_not_allowed' });
    }

    const provided = request.headers.get('x-tool-secret');
    if (!constantTimeEqualString(provided, deps.toolSecret)) {
      log('warn', {
        tool: TOOL_NAME,
        outcome: 'unauthorized',
        ms: Math.max(0, now() - startedAt),
      });
      return json(401, { ok: false, error: 'unauthorized' });
    }

    if (deps.mode === 'lite') {
      log('info', {
        tool: TOOL_NAME,
        outcome: 'lite',
        ms: Math.max(0, now() - startedAt),
      });
      return json(200, {
        ok: true,
        reply: LITE_TICKET_REPLY,
        ticket_number: '',
        ticket_id: '',
        mode: 'lite',
      });
    }

    const fallback = (outcome: string): Response => {
      log('warn', {
        tool: TOOL_NAME,
        outcome,
        ms: Math.max(0, now() - startedAt),
      });
      return json(200, {
        ok: true,
        reply: CALM_FAILURE_REPLY,
        ticket_number: '',
        ticket_id: '',
        mode: 'fallback',
      });
    };

    try {
      let raw: unknown;
      try {
        const text = await request.text();
        raw = JSON.parse(text);
      } catch {
        return fallback('fallback');
      }

      const normalised = normaliseTicketArguments(raw);
      if (normalised === null) {
        return fallback('fallback');
      }

      const argsDigest = await computeArgsDigest(normalised.args);
      const result = await withTimeout(
        deps.store.applyTicketTool({
          tool: TOOL_NAME,
          interaction_id: normalised.interaction_id,
          args: normalised.args as unknown as Record<string, unknown>,
          argsDigest,
        }),
        timeoutMs,
      );

      if (!isPlainObject(result) || result.ok !== true) {
        return fallback('fallback');
      }

      const ticketId =
        typeof result.ticket_id === 'string' ? result.ticket_id.trim() : '';
      const ticketNumber =
        typeof result.ticket_number === 'string' ? result.ticket_number.trim() : '';
      if (ticketId.length === 0 || ticketNumber.length === 0) {
        return fallback('fallback');
      }

      const duplicate = result.duplicate === true;
      log('info', {
        tool: TOOL_NAME,
        outcome: 'ok',
        duplicate,
        ms: Math.max(0, now() - startedAt),
      });
      return json(200, {
        ok: true,
        reply: ticketNumber,
        ticket_number: ticketNumber,
        ticket_id: ticketId,
        duplicate,
        mode: 'on',
      });
    } catch (err) {
      const timedOut = err instanceof Error && err.message === 'tool_timeout';
      return fallback(timedOut ? 'timeout' : 'fallback');
    }
  };
}
