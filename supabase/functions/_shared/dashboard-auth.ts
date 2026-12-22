/**
 * Shared dashboard authentication, role, body and error helpers for Phase 5
 * user-facing Edge Functions (UI-01, UI-14, SEC-01, SEC-03, PRIV-04, T-5-06,
 * T-5-10).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports, no
 * environment reads, no I/O and no logging. Only Web globals (Request,
 * Response, Headers, TextEncoder, TextDecoder) are used so `node --test` runs
 * this module today and Deno runs it unchanged in the Edge entries.
 *
 * Security contract (T-5-06): authenticateDashboardRequest checks the
 * Authorization header, verifies the user access token through the injected
 * adapter, then loads the staff profile and requires active === true and a
 * valid allowlisted role before any handler may reach a store RPC. Failures
 * return fixed JSON errors that never echo the token, profile or raw database
 * text. Body parsing caps request size at 64 KiB and requires a plain object.
 * Error mapping uses sanitiseErrorText so unknown database text is redacted
 * before it can reach a response.
 */

import { sanitiseErrorText } from './webhook-processor.ts';

export type DashboardRole = 'admin' | 'manager' | 'agent' | 'viewer';

export interface DashboardProfile {
  id: string;
  role: string;
  active: boolean;
  full_name?: string | null;
}

export interface DashboardAuthAdapter {
  verifyAccessToken(token: string): Promise<{ id: string } | null>;
  loadProfile(userId: string): Promise<DashboardProfile | null>;
}

export type DashboardCapability =
  | 'viewAll'
  | 'addNotes'
  | 'writeContacts'
  | 'blockContact'
  | 'lockScore'
  | 'eraseContact'
  | 'reviewCalls'
  | 'streamAudio'
  | 'updateAnyTicket'
  | 'updateAssignedTicket'
  | 'readManagerAlerts';

/**
 * UI-SPEC role capability matrix (UI mirrors backend; SQL + RLS enforce).
 */
export const ROLE_CAPABILITIES: Record<DashboardRole, DashboardCapability[]> = {
  admin: [
    'viewAll',
    'addNotes',
    'writeContacts',
    'blockContact',
    'lockScore',
    'eraseContact',
    'reviewCalls',
    'streamAudio',
    'updateAnyTicket',
    'updateAssignedTicket',
    'readManagerAlerts',
  ],
  manager: [
    'viewAll',
    'addNotes',
    'writeContacts',
    'blockContact',
    'lockScore',
    'eraseContact',
    'reviewCalls',
    'streamAudio',
    'updateAnyTicket',
    'updateAssignedTicket',
    'readManagerAlerts',
  ],
  agent: [
    'viewAll',
    'addNotes',
    'reviewCalls',
    'streamAudio',
    'updateAssignedTicket',
  ],
  viewer: ['viewAll'],
};

export function hasDashboardCapability(role: string, capability: DashboardCapability): boolean {
  if (typeof role !== 'string' || typeof capability !== 'string') return false;
  const record = ROLE_CAPABILITIES as unknown as Record<string, DashboardCapability[] | undefined>;
  const capabilities = record[role];
  return Array.isArray(capabilities) && capabilities.includes(capability);
}

export const MAX_DASHBOARD_BODY_BYTES = 65536;

const VALID_ROLES: DashboardRole[] = ['admin', 'manager', 'agent', 'viewer'];

const NOT_FOUND_CODES = ['contact_not_found', 'call_not_found', 'ticket_not_found'];

const INVALID_CODES = [
  'invalid_payload',
  'invalid_action',
  'invalid_reason',
  'invalid_note',
  'invalid_outcome',
  'invalid_status',
  'invalid_ticket_transition',
  'invalid_ticket_close',
  'call_not_transferred',
];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export const DASHBOARD_CORS_ALLOW_ORIGIN = '*';
export const DASHBOARD_CORS_ALLOW_HEADERS = 'authorization, apikey, content-type';

export function jsonResponse(
  status: number,
  body: unknown,
  extraHeaders: Record<string, string> = {},
): Response {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'access-control-allow-origin': DASHBOARD_CORS_ALLOW_ORIGIN,
  };
  if (extraHeaders !== null && typeof extraHeaders === 'object') {
    for (const [key, value] of Object.entries(extraHeaders)) {
      if (typeof value === 'string') {
        headers[key] = value;
      }
    }
  }
  return new Response(JSON.stringify(body), { status, headers });
}

export function methodNotAllowed(allowed: string[]): Response {
  const allow = Array.isArray(allowed)
    ? allowed.filter((method) => typeof method === 'string' && method.trim().length > 0).join(', ')
    : '';
  return jsonResponse(405, { ok: false, error: 'method_not_allowed' }, { Allow: allow });
}

export function preflightResponse(allowed: string[]): Response {
  const methods = Array.isArray(allowed)
    ? allowed.filter((method) => typeof method === 'string' && method.trim().length > 0)
    : [];
  const allowedMethods = [...methods, 'OPTIONS'].join(', ');
  return new Response(null, {
    status: 204,
    headers: {
      'access-control-allow-origin': DASHBOARD_CORS_ALLOW_ORIGIN,
      'access-control-allow-methods': allowedMethods,
      'access-control-allow-headers': DASHBOARD_CORS_ALLOW_HEADERS,
      'access-control-max-age': '86400',
      Allow: methods.join(', '),
    },
  });
}

export type DashboardAuthResult =
  | { ok: true; profile: DashboardProfile }
  | { ok: false; response: Response };

/**
 * Authenticate a dashboard request in fixed order: exact Bearer header ->
 * verifyAccessToken (401 on null/throw) -> loadProfile (403 on null/throw) ->
 * active true -> valid role -> role in the handler's allowed roles.
 * Any failure returns before touching a store.
 */
export async function authenticateDashboardRequest(
  request: Request,
  deps: { auth: DashboardAuthAdapter; roles: DashboardRole[] },
): Promise<DashboardAuthResult> {
  const unauthorized = (): DashboardAuthResult => ({
    ok: false,
    response: jsonResponse(401, { ok: false, error: 'unauthorized' }),
  });
  const forbidden = (): DashboardAuthResult => ({
    ok: false,
    response: jsonResponse(403, { ok: false, error: 'forbidden' }),
  });

  try {
    const header = request && request.headers ? request.headers.get('authorization') : null;
    if (typeof header !== 'string') return unauthorized();
    if (!header.startsWith('Bearer ')) return unauthorized();
    const token = header.slice('Bearer '.length).trim();
    if (token.length === 0 || /\s/.test(token)) return unauthorized();

    let verified: { id: string } | null = null;
    try {
      verified = await deps.auth.verifyAccessToken(token);
    } catch {
      return unauthorized();
    }
    if (
      !verified ||
      typeof verified !== 'object' ||
      typeof verified.id !== 'string' ||
      verified.id.trim().length === 0
    ) {
      return unauthorized();
    }
    const userId = verified.id;

    let profile: DashboardProfile | null = null;
    try {
      profile = await deps.auth.loadProfile(userId);
    } catch {
      return forbidden();
    }
    if (!profile || typeof profile !== 'object') return forbidden();
    if (profile.active !== true) return forbidden();
    if (typeof profile.id !== 'string' || profile.id.trim().length === 0) return forbidden();

    const role = profile.role;
    if (typeof role !== 'string' || !VALID_ROLES.includes(role as DashboardRole)) {
      return forbidden();
    }

    const allowedRoles = Array.isArray(deps.roles) ? deps.roles : [];
    if (!allowedRoles.includes(role as DashboardRole)) return forbidden();

    return {
      ok: true,
      profile: {
        id: profile.id,
        role,
        active: true,
        full_name: typeof profile.full_name === 'string' ? profile.full_name : null,
      },
    };
  } catch {
    return unauthorized();
  }
}

export type DashboardBodyResult =
  | { ok: true; body: Record<string, unknown> }
  | { ok: false; response: Response };

export type CappedRequestTextResult =
  | { ok: true; raw: string }
  | { ok: false; tooLarge: boolean };

/**
 * Read a request body as UTF-8 text with a hard byte cap. Uses a streaming
 * reader when available so an oversized chunked/no-Content-Length body is
 * cancelled as soon as the cap is crossed instead of buffering the full body.
 * Falls back to request.text() for simple test doubles without a stream.
 */
export async function readRequestTextWithCap(
  request: Request,
  maxBytes: number = MAX_DASHBOARD_BODY_BYTES,
): Promise<CappedRequestTextResult> {
  const limit =
    typeof maxBytes === 'number' && Number.isFinite(maxBytes) && maxBytes >= 0
      ? Math.floor(maxBytes)
      : MAX_DASHBOARD_BODY_BYTES;
  try {
    const contentLength = request && request.headers ? request.headers.get('content-length') : null;
    if (typeof contentLength === 'string' && /^\d+$/.test(contentLength.trim())) {
      const declared = Number(contentLength.trim());
      if (Number.isFinite(declared) && declared > limit) {
        return { ok: false, tooLarge: true };
      }
    }

    const body = request ? (request as unknown as { body?: unknown }).body : null;
    const stream =
      body !== null && typeof body === 'object'
        ? (body as { getReader?: unknown })
        : null;
    if (stream && typeof stream.getReader === 'function') {
      const reader = (stream as {
        getReader(): {
          read(): Promise<{ done?: boolean; value?: unknown }>;
          cancel?: () => unknown;
        };
      }).getReader();
      const decoder = new TextDecoder();
      const encoder = new TextEncoder();
      let total = 0;
      let raw = '';
      const cancel = async (): Promise<void> => {
        try {
          if (typeof reader.cancel === 'function') await reader.cancel();
        } catch {
          // Best-effort stream cancellation.
        }
      };
      try {
        for (;;) {
          const step = await reader.read();
          if (!step || step.done === true) break;
          const value = step.value;
          let chunk: Uint8Array;
          if (value instanceof Uint8Array) chunk = value;
          else if (value instanceof ArrayBuffer) chunk = new Uint8Array(value);
          else if (ArrayBuffer.isView(value)) {
            chunk = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
          } else if (typeof value === 'string') chunk = encoder.encode(value);
          else {
            await cancel();
            return { ok: false, tooLarge: false };
          }
          total += chunk.byteLength;
          if (total > limit) {
            await cancel();
            return { ok: false, tooLarge: true };
          }
          raw += decoder.decode(chunk, { stream: true });
        }
        raw += decoder.decode();
        return { ok: true, raw };
      } catch {
        await cancel();
        return { ok: false, tooLarge: false };
      }
    }

    let raw: string;
    try {
      raw = await request.text();
    } catch {
      return { ok: false, tooLarge: false };
    }
    if (typeof raw !== 'string') return { ok: false, tooLarge: false };
    const bytes = new TextEncoder().encode(raw).length;
    if (bytes > limit) return { ok: false, tooLarge: true };
    return { ok: true, raw };
  } catch {
    return { ok: false, tooLarge: false };
  }
}

/**
 * Read and validate a JSON object body with a hard 64 KiB cap. Never echoes
 * raw body content, invalid JSON text or parser messages.
 */
export async function readJsonBody(
  request: Request,
  maxBytes: number = MAX_DASHBOARD_BODY_BYTES,
): Promise<DashboardBodyResult> {
  const limit =
    typeof maxBytes === 'number' && Number.isFinite(maxBytes) && maxBytes >= 0
      ? Math.floor(maxBytes)
      : MAX_DASHBOARD_BODY_BYTES;
  const invalidJson = (): DashboardBodyResult => ({
    ok: false,
    response: jsonResponse(400, { ok: false, error: 'invalid_json' }),
  });
  const tooLarge = (): DashboardBodyResult => ({
    ok: false,
    response: jsonResponse(413, { ok: false, error: 'payload_too_large' }),
  });

  try {
    const textResult = await readRequestTextWithCap(request, limit);
    if (!textResult.ok) return textResult.tooLarge ? tooLarge() : invalidJson();
    const raw = textResult.raw;

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return invalidJson();
    }
    if (!isPlainObject(parsed)) return invalidJson();
    return { ok: true, body: parsed };
  } catch {
    return invalidJson();
  }
}

/**
 * Map an unknown RPC error value to a fixed safe response. Known migration
 * 013 error codes map to 403/404/400; everything else becomes a sanitised
 * 500 internal_error without echoing raw database or secret text.
 */
export function mapRpcErrorToResponse(error: unknown): Response {
  let text = '';
  try {
    text = sanitiseErrorText(error);
  } catch {
    text = '';
  }
  if (typeof text === 'string' && text.includes('forbidden_actor')) {
    return jsonResponse(403, { ok: false, error: 'forbidden' });
  }
  if (typeof text === 'string') {
    for (const code of NOT_FOUND_CODES) {
      if (text.includes(code)) {
        return jsonResponse(404, { ok: false, error: code });
      }
    }
    for (const code of INVALID_CODES) {
      if (text.includes(code)) {
        return jsonResponse(400, { ok: false, error: code });
      }
    }
  }
  return jsonResponse(500, { ok: false, error: 'internal_error' });
}

/**
 * Map a store failure code (from dashboard-store-supabase.ts) to a fixed safe
 * response. Unknown codes and transport failures become 500 internal_error.
 */
export function mapStoreFailure(errorCode: unknown): Response {
  const code = typeof errorCode === 'string' ? errorCode.trim() : '';
  if (code === 'forbidden_actor') {
    return jsonResponse(403, { ok: false, error: 'forbidden' });
  }
  if (NOT_FOUND_CODES.includes(code)) {
    return jsonResponse(404, { ok: false, error: code });
  }
  if (INVALID_CODES.includes(code)) {
    return jsonResponse(400, { ok: false, error: code });
  }
  return jsonResponse(500, { ok: false, error: 'internal_error' });
}
