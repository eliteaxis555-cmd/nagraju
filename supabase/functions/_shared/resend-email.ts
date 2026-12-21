/**
 * Resend HTTPS email sender port (Phase 8 JOB-02, JOB-07, JOB-09, T-8-09).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports,
 * no environment reads, no logging and no SMTP. Network access happens only
 * through the injected fetch implementation (or globalThis.fetch in Edge
 * runtime). The HTTPS endpoint is always https://api.resend.com/emails.
 *
 * Honest results only:
 *   - `available` is true only when both the injected API key and from
 *     address are non-blank strings;
 *   - not_configured returns ok true with ZERO fetch calls when unavailable;
 *   - provider_accepted is returned only for a 2xx JSON object response;
 *     provider_id is the response id string or null (never the raw body);
 *   - failed is returned on timeout, thrown fetch, non-2xx or malformed JSON.
 * The key, recipient, from address, body and raw provider text are never
 * returned, logged or included in error strings.
 */

export const RESEND_API_URL = 'https://api.resend.com/emails';
export const RESEND_DEFAULT_TIMEOUT_MS = 15000;

export interface ResendAttachmentInput {
  filename: string;
  content: string;
}

export interface ResendEmailInput {
  to?: unknown;
  subject?: unknown;
  text?: unknown;
  attachments?: unknown;
}

export type ResendSendResult =
  | { ok: true; status: 'provider_accepted'; provider_id: string | null }
  | { ok: true; status: 'not_configured' }
  | { ok: false; status: 'failed' };

export interface ResendFetchInit {
  method: string;
  headers: Record<string, string>;
  body: string;
  signal: AbortSignal;
}

export interface ResendFetchResponseLike {
  status?: unknown;
  ok?: unknown;
  json?: () => Promise<unknown>;
}

export type ResendFetch = (
  url: string,
  init: ResendFetchInit,
) => Promise<ResendFetchResponseLike>;

export interface ResendEmailSender {
  available: boolean;
  send(input: ResendEmailInput): Promise<ResendSendResult>;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function trimString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function createResendEmailSender(deps: {
  apiKey?: unknown;
  fromEmail?: unknown;
  fetchImpl?: ResendFetch;
  timeoutMs?: number;
}): ResendEmailSender {
  const apiKey = trimString(deps ? deps.apiKey : '');
  const fromEmail = trimString(deps ? deps.fromEmail : '');
  const available = apiKey.length > 0 && fromEmail.length > 0;
  const rawTimeout = deps ? deps.timeoutMs : undefined;
  const timeoutMs =
    typeof rawTimeout === 'number' && Number.isFinite(rawTimeout) && rawTimeout > 0
      ? rawTimeout
      : RESEND_DEFAULT_TIMEOUT_MS;

  const failed = (): ResendSendResult => ({ ok: false, status: 'failed' });

  return {
    available,
    async send(input: ResendEmailInput): Promise<ResendSendResult> {
      if (!available) {
        return { ok: true, status: 'not_configured' };
      }
      if (!isPlainObject(input)) return failed();

      const to = trimString(input.to);
      const subject = typeof input.subject === 'string' ? input.subject : null;
      const text = typeof input.text === 'string' ? input.text : null;
      if (to.length === 0 || subject === null || text === null) return failed();

      const attachments: ResendAttachmentInput[] = [];
      if (input.attachments !== undefined) {
        if (!Array.isArray(input.attachments)) return failed();
        for (const entry of input.attachments) {
          if (!isPlainObject(entry)) return failed();
          const filename = trimString(entry.filename);
          const content = typeof entry.content === 'string' ? entry.content : '';
          if (filename.length === 0 || content.length === 0) return failed();
          attachments.push({ filename, content });
        }
      }

      const payload: Record<string, unknown> = {
        from: fromEmail,
        to,
        subject,
        text,
      };
      if (attachments.length > 0) {
        payload.attachments = attachments;
      }

      let fetchFn: ResendFetch | undefined;
      try {
        if (deps && typeof deps.fetchImpl === 'function') {
          fetchFn = deps.fetchImpl;
        } else if (typeof (globalThis as { fetch?: unknown }).fetch === 'function') {
          fetchFn = (globalThis as { fetch: ResendFetch }).fetch;
        }
      } catch {
        fetchFn = undefined;
      }
      if (typeof fetchFn !== 'function') return failed();

      const controller = new AbortController();
      let rejectTimeout: ((reason: Error) => void) | undefined;
      const timeoutPromise = new Promise<never>((_, reject) => {
        rejectTimeout = reject;
      });
      const timer = setTimeout(() => {
        try {
          controller.abort();
        } catch {
          // Abort is best-effort; the race below still settles.
        }
        if (rejectTimeout) rejectTimeout(new Error('timeout'));
      }, timeoutMs);

      let response: ResendFetchResponseLike;
      try {
        response = await Promise.race([
          fetchFn(RESEND_API_URL, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer ' + apiKey,
            },
            body: JSON.stringify(payload),
            signal: controller.signal,
          }),
          timeoutPromise,
        ]);
      } catch {
        clearTimeout(timer);
        return failed();
      }
      clearTimeout(timer);

      const status =
        response !== null && typeof response === 'object' && typeof response.status === 'number'
          ? response.status
          : 0;
      if (!(status >= 200 && status < 300)) return failed();
      if (typeof response.json !== 'function') return failed();

      let parsed: unknown;
      try {
        parsed = await response.json();
      } catch {
        return failed();
      }
      if (!isPlainObject(parsed)) return failed();

      const providerId =
        typeof parsed.id === 'string' && parsed.id.trim().length > 0
          ? parsed.id.trim().slice(0, 200)
          : null;

      return {
        ok: true,
        status: 'provider_accepted',
        provider_id: providerId,
      };
    },
  };
}
