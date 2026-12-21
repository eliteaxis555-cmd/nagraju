/**
 * Cron-only HTTP handler for the Phase 8 daily-digest job
 * (JOB-07, PRIV-04, SEC-03, T-8-37..T-8-41).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports,
 * no environment reads, no direct network calls, no direct table access and
 * no logging. Web globals (Request, Response) and injected ports only, so
 * `node --test` imports this module unchanged.
 *
 * Contract:
 *   - uses job-cron-auth: blank configured secret returns constant JSON 500
 *     {ok:false, error:'server_misconfigured'}; OPTIONS and every non-POST
 *     method return 405 with Allow: POST before auth; wrong/missing
 *     x-cron-secret returns 401 before any store call; no JWT/CORS handling;
 *   - reads allowlisted settings digest_enabled, digest_time and alert_email;
 *   - when digest_enabled is not true or digest_time is null/blank returns
 *     HTTP 200 {ok:true, sent:false, delivery_status:'not_configured',
 *     skipped:true} with ZERO provider calls and ZERO notification writes;
 *   - otherwise computes yesterday's IST calendar date from the injected
 *     clock, calls store.digestSummary(yesterday) and builds a plain-text
 *     email from summary counts only plus the honesty notes that the digest
 *     sends only when enabled at the client time and WhatsApp is not
 *     available yet (no phone numbers, caller names or transcripts);
 *   - when alert_email is blank or the sender is unavailable calls
 *     store.recordDigestDelivery(yesterday, 'not_configured', false, summary),
 *     makes ZERO provider calls and returns HTTP 200 {ok:true, sent:false,
 *     delivery_status:'not_configured'};
 *   - otherwise sends via the injected HTTPS email sender to alert_email with
 *     subject 'Daily summary for <yesterday>': provider_accepted records
 *     provider_accepted/sent true and returns HTTP 200 {ok:true, sent:true,
 *     delivery_status:'provider_accepted'}; provider failure records
 *     failed/sent false and returns HTTP 200 {ok:false, error:'email_failed',
 *     sent:false, delivery_status:'failed'} so dispatch sync records the
 *     failed job honestly; not_configured records not_configured/sent false
 *     and returns HTTP 200 {ok:true, sent:false,
 *     delivery_status:'not_configured'};
 *   - never logs the email address, API key, body or PII, never claims inbox
 *     delivery or sender verification and never attempts WhatsApp.
 */

import { guardCronRequest } from './job-cron-auth.ts';
import type { DigestDeliveryStatus, DigestSummary } from './digest-store-supabase.ts';

export const IST_OFFSET_MS = 330 * 60 * 1000;

export interface DailyDigestStorePort {
  getDigestSettings?: () => Promise<unknown> | unknown;
  digestSummary?: (day: string) => Promise<unknown> | unknown;
  recordDigestDelivery?: (
    day: string,
    status: DigestDeliveryStatus,
    sent: boolean,
    summary: DigestSummary,
  ) => Promise<unknown> | unknown;
}

export interface DailyDigestEmailSenderPort {
  available?: boolean;
  send?: (input: Record<string, unknown>) => Promise<unknown> | unknown;
}

export interface DailyDigestHandlerDeps {
  auth?: unknown;
  cronSecret?: unknown;
  store?: unknown;
  emailSender?: unknown;
  now?: unknown;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function cronJson(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function internalError(): Response {
  return cronJson(500, { ok: false, error: 'internal_error' });
}

function resolveCronSecret(deps: Record<string, unknown>): unknown {
  if (typeof deps.cronSecret === 'string') return deps.cronSecret;
  if (typeof deps.auth === 'string') return deps.auth;
  if (isPlainObject(deps.auth) && typeof deps.auth.cronSecret === 'string') {
    return deps.auth.cronSecret;
  }
  return null;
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

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/**
 * Return the IST (UTC+05:30) calendar date of the instant `nowMs` minus one
 * day, formatted YYYY-MM-DD. Handles IST midnight and year boundaries.
 */
export function istYesterdayDate(nowMs: number): string {
  const istNow = new Date(nowMs + IST_OFFSET_MS);
  const year = istNow.getUTCFullYear();
  const month = istNow.getUTCMonth();
  const day = istNow.getUTCDate();
  const yesterday = new Date(Date.UTC(year, month, day) - 86400000);
  return `${yesterday.getUTCFullYear()}-${pad2(yesterday.getUTCMonth() + 1)}-${pad2(
    yesterday.getUTCDate(),
  )}`;
}

export function buildDigestEmailText(summary: DigestSummary): string {
  const gate = summary.sla_gate_open ? 'open' : 'closed';
  return [
    `Daily summary for ${summary.day} (IST)`,
    `Calls: ${summary.calls}`,
    `Requests: ${summary.requests}`,
    `Hot-interest callers: ${summary.hot_leads}`,
    `Planned visits: ${summary.planned_visits}`,
    `Missed due requests: ${summary.missed_due}`,
    `Due-time SLA gate: ${gate}`,
    '',
    "The daily summary email sends only when enabled at the client's chosen time in Settings.",
    'WhatsApp is not available yet.',
  ].join('\n');
}

function normaliseSummary(raw: unknown): DigestSummary | null {
  if (!isPlainObject(raw)) return null;
  const day = typeof raw.day === 'string' ? raw.day.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const counts = ['calls', 'requests', 'hot_leads', 'planned_visits', 'missed_due'] as const;
  const values: Record<string, number> = {};
  for (const key of counts) {
    const value = raw[key];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
    values[key] = Math.trunc(value);
  }
  if (typeof raw.sla_gate_open !== 'boolean') return null;
  return {
    day,
    calls: values.calls,
    requests: values.requests,
    hot_leads: values.hot_leads,
    planned_visits: values.planned_visits,
    missed_due: values.missed_due,
    sla_gate_open: raw.sla_gate_open,
  };
}

function extractSummary(result: unknown): DigestSummary | null {
  if (!isPlainObject(result) || result.ok !== true) return null;
  if (isPlainObject(result.summary)) return normaliseSummary(result.summary);
  return normaliseSummary(result);
}

function senderUsable(sender: unknown): sender is DailyDigestEmailSenderPort {
  return (
    isPlainObject(sender) &&
    sender.available === true &&
    typeof sender.send === 'function'
  );
}

export function createDailyDigestHandler(
  deps: DailyDigestHandlerDeps,
): (request: Request) => Promise<Response> {
  const safeDeps: Record<string, unknown> = isPlainObject(deps)
    ? (deps as unknown as Record<string, unknown>)
    : {};
  const cronSecret = resolveCronSecret(safeDeps);

  return async function dailyDigestHandler(request: Request): Promise<Response> {
    try {
      const guard = guardCronRequest(request, cronSecret);
      if (!guard.ok) return guard.response;

      const store = safeDeps.store;
      if (
        !isPlainObject(store) ||
        typeof store.getDigestSettings !== 'function' ||
        typeof store.digestSummary !== 'function' ||
        typeof store.recordDigestDelivery !== 'function'
      ) {
        return internalError();
      }

      let settingsRaw: unknown;
      try {
        settingsRaw = await (
          store.getDigestSettings as () => Promise<unknown> | unknown
        ).call(store);
      } catch {
        return internalError();
      }
      if (!isPlainObject(settingsRaw) || settingsRaw.ok !== true) {
        return internalError();
      }

      const digestEnabled = settingsRaw.digest_enabled === true;
      const digestTime =
        typeof settingsRaw.digest_time === 'string'
          ? settingsRaw.digest_time.trim()
          : '';
      if (!digestEnabled || digestTime.length === 0) {
        return cronJson(200, {
          ok: true,
          sent: false,
          delivery_status: 'not_configured',
          skipped: true,
        });
      }

      const nowMs = resolveNowMs(safeDeps.now);
      if (nowMs === null) return internalError();
      const yesterday = istYesterdayDate(nowMs);

      let summaryRaw: unknown;
      try {
        summaryRaw = await (
          store.digestSummary as (day: string) => Promise<unknown> | unknown
        ).call(store, yesterday);
      } catch {
        return internalError();
      }
      const summary = extractSummary(summaryRaw);
      if (summary === null) return internalError();

      const record = async (
        status: DigestDeliveryStatus,
        sent: boolean,
      ): Promise<boolean> => {
        try {
          const rec = await (
            store.recordDigestDelivery as (
              day: string,
              status: DigestDeliveryStatus,
              sent: boolean,
              summary: DigestSummary,
            ) => Promise<unknown> | unknown
          ).call(store, yesterday, status, sent, summary);
          if (isPlainObject(rec) && rec.ok === false) return false;
          return true;
        } catch {
          return false;
        }
      };

      const alertEmail =
        typeof settingsRaw.alert_email === 'string'
          ? settingsRaw.alert_email.trim()
          : '';
      const sender = safeDeps.emailSender;
      if (alertEmail.length === 0 || !senderUsable(sender)) {
        const recorded = await record('not_configured', false);
        if (!recorded) return internalError();
        return cronJson(200, {
          ok: true,
          sent: false,
          delivery_status: 'not_configured',
        });
      }

      const text = buildDigestEmailText(summary);
      let sendResult: unknown;
      try {
        const sendFn = sender.send as (
          input: Record<string, unknown>,
        ) => Promise<unknown> | unknown;
        sendResult = await sendFn.call(sender, {
          to: alertEmail,
          subject: `Daily summary for ${yesterday}`,
          text,
        });
      } catch {
        sendResult = null;
      }

      if (
        isPlainObject(sendResult) &&
        sendResult.ok === true &&
        sendResult.status === 'provider_accepted'
      ) {
        const recorded = await record('provider_accepted', true);
        if (!recorded) return internalError();
        return cronJson(200, {
          ok: true,
          sent: true,
          delivery_status: 'provider_accepted',
        });
      }

      if (
        isPlainObject(sendResult) &&
        sendResult.ok === true &&
        sendResult.status === 'not_configured'
      ) {
        const recorded = await record('not_configured', false);
        if (!recorded) return internalError();
        return cronJson(200, {
          ok: true,
          sent: false,
          delivery_status: 'not_configured',
        });
      }

      const recorded = await record('failed', false);
      if (!recorded) return internalError();
      return cronJson(200, {
        ok: false,
        error: 'email_failed',
        sent: false,
        delivery_status: 'failed',
      });
    } catch {
      return internalError();
    }
  };
}
