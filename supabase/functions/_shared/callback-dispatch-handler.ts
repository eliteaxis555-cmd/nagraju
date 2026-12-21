/**
 * Phase 7 automatic-callback dispatcher HTTP handler with injected store,
 * outbound port and clock (FOLLOW-04, FOLLOW-06, FOLLOW-07, FOLLOW-08,
 * T-7-17..T-7-21).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports, no
 * environment reads, no direct network calls, no logging and no direct table
 * access. Only Web globals (Request, Response) are used so `node --test` runs
 * this module today and Deno runs it unchanged in the Edge entry.
 *
 * Fixed pipeline per request:
 *   - missing/blank cronSecret -> constant 500 server_misconfigured (cron-only
 *     endpoint: no OPTIONS preflight handling);
 *   - non-POST (including OPTIONS) -> 405 method_not_allowed with Allow: POST;
 *   - constant-time compare of the x-cron-secret header -> 401 unauthorized
 *     before any store or outbound call;
 *   - no JSON body is required or parsed;
 *   - read settings; an incomplete/disabled gate returns 200 gate_open false
 *     with zero list/claim/outbound calls (manual default);
 *   - gate open: list unprepared automatic callbacks (limit 50), plan each
 *     with planAutoCallback and commit the exact UTC ISO plan payload;
 *   - provider unavailable or outbound config unconfigured -> 200
 *     provider_configured false with zero claim/dial calls after prepare;
 *   - configured: claim due callbacks (now ISO, settings.max_parallel_instant),
 *     dial each claimed row through the injected single-attempt outbound port
 *     with buildCallbackAgentVariables, record dispatch success/failure
 *     honestly. A successful dispatch leaves the follow-up dialing awaiting
 *     staff-triggered result capture; unattended retry-to-missed applies only
 *     to provider dispatch errors.
 *
 * Responses carry counts/status/booleans only: never phone numbers, names,
 * summaries, attempt ids, tokens or raw provider/DB errors.
 */

import { constantTimeEqualString } from './webhook-processor.ts';
import {
  callbackAutoGateOpen,
  callbackWindowFromSettings,
  planAutoCallback,
  planAutoRetry,
} from './callback-scheduler.ts';
import { buildCallbackAgentVariables } from './outbound-sarvam.ts';

export interface DispatchSettings {
  callback_auto_enabled?: unknown;
  callback_start?: unknown;
  callback_end?: unknown;
  callback_days?: unknown;
  callback_max_attempts?: unknown;
  callback_gap_minutes?: unknown;
  callback_max_days_ahead?: unknown;
  max_parallel_instant?: unknown;
}

export type DispatchSettingsReadResult =
  | { ok: true; settings: Record<string, unknown> }
  | { ok: false; error: string };

export interface UnpreparedCallbackRow {
  id: unknown;
  requested_text?: unknown;
  requested_due_at?: unknown;
  due_at?: unknown;
  source_started_at?: unknown;
}

export type UnpreparedListResult =
  | { ok: true; rows: UnpreparedCallbackRow[] }
  | { ok: false; error: string };

export interface CallbackPlanPayload {
  due_at: string | null;
  requested_due_at: string | null;
  adjusted: boolean;
  needs_time: boolean;
}

export interface ClaimedCallbackRow {
  followup_id?: unknown;
  phone_e164?: unknown;
  caller_name?: unknown;
  previous_summary?: unknown;
  requested_text?: unknown;
  ticket_summary?: unknown;
  source_call_summary?: unknown;
}

export type DispatchStoreWriteResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string };

export type ClaimCallbacksResult =
  | {
      ok: true;
      data: {
        claimed: ClaimedCallbackRow[];
        skipped: Record<string, unknown>;
      };
    }
  | { ok: false; error: string };

export interface DispatchOutboundConfig {
  orgId: string;
  workspaceId: string;
  appId: string;
  appVersion: number;
  connectionId: string;
  agentPhoneNumber: string;
}

export type DispatchOutboundConfigResult =
  | { ok: true; configured: true; config: DispatchOutboundConfig }
  | { ok: true; configured: false; missing?: string[] }
  | { ok: false; error: string };

export interface DispatchDueStore {
  getDispatchSettings(): Promise<DispatchSettingsReadResult>;
  getOutboundConfig(): Promise<DispatchOutboundConfigResult>;
  listUnpreparedAutoCallbacks(limit: number): Promise<UnpreparedListResult>;
  commitCallbackPlan(
    followupId: string,
    plan: CallbackPlanPayload,
  ): Promise<DispatchStoreWriteResult>;
  claimDueCallbacks(nowIso: string, limit: unknown): Promise<ClaimCallbacksResult>;
  recordCallbackDispatch(
    followupId: string,
    attemptId: string | null,
    ok: boolean,
    errorCode: string | null,
    retryDueAt: string | null,
  ): Promise<DispatchStoreWriteResult>;
}

export interface OutboundPlaceInput {
  orgId: string;
  workspaceId: string;
  appId: string;
  appVersion: number;
  connectionId: string;
  agentPhoneNumber: string;
  userPhoneNumber: unknown;
  agentVariables: Record<string, string>;
}

export type OutboundPlaceResult =
  | { ok: true; attempt_id: string }
  | { ok: false; error: string };

export interface OutboundPort {
  available: boolean;
  placeCallback(input: OutboundPlaceInput): Promise<OutboundPlaceResult>;
}

export interface DispatchDueDeps {
  store: DispatchDueStore;
  outbound: OutboundPort;
  cronSecret: string;
  now?: () => number;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function json(
  status: number,
  body: Record<string, unknown>,
  extraHeaders: Record<string, string> = {},
): Response {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  for (const key of Object.keys(extraHeaders)) {
    headers[key] = extraHeaders[key];
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function parseDateMs(value: unknown): number {
  if (typeof value !== 'string' || value.trim().length === 0) return NaN;
  return Date.parse(value);
}

function toIsoOrNull(value: unknown): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const date = new Date(value);
  const time = date.getTime();
  if (!Number.isFinite(time)) return null;
  return date.toISOString();
}

function positiveGapMinutes(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null;
}

/**
 * Create the CRON_SECRET-authenticated dispatch-due handler. All dependencies
 * are injected; the handler never reads the environment, network or clock
 * directly and never logs.
 */
export function createDispatchDueHandler(
  deps: DispatchDueDeps,
): (request: Request) => Promise<Response> {
  const safeDeps: Record<string, unknown> = isPlainObject(deps) ? deps : {};
  const cronSecret = typeof safeDeps.cronSecret === 'string' ? safeDeps.cronSecret : '';
  const store = safeDeps.store as DispatchDueStore;
  const outbound = safeDeps.outbound as OutboundPort;
  const now =
    typeof safeDeps.now === 'function' ? (safeDeps.now as () => number) : () => NaN;

  const readNowMs = (): number => {
    try {
      const value = now();
      return typeof value === 'number' && Number.isFinite(value) ? value : NaN;
    } catch {
      return NaN;
    }
  };

  return async function dispatchDueHandler(request: Request): Promise<Response> {
    try {
      if (cronSecret.trim().length === 0) {
        return json(500, { ok: false, error: 'server_misconfigured' });
      }
      if (!request || request.method !== 'POST') {
        return json(405, { ok: false, error: 'method_not_allowed' }, { Allow: 'POST' });
      }

      const provided =
        request && request.headers ? request.headers.get('x-cron-secret') : null;
      if (!constantTimeEqualString(provided, cronSecret)) {
        return json(401, { ok: false, error: 'unauthorized' });
      }

      let settingsResult: unknown;
      try {
        settingsResult = await store.getDispatchSettings();
      } catch {
        return json(500, { ok: false, error: 'settings_failed' });
      }
      if (
        !isPlainObject(settingsResult) ||
        settingsResult.ok !== true ||
        !isPlainObject(settingsResult.settings)
      ) {
        return json(500, { ok: false, error: 'settings_failed' });
      }
      const settings = settingsResult.settings;

      if (!callbackAutoGateOpen(settings)) {
        return json(200, {
          ok: true,
          gate_open: false,
          dialed: 0,
          prepared: 0,
          needs_time: 0,
          claimed: 0,
          failed: 0,
          reason: 'auto_disabled',
        });
      }

      // WR-01: read and validate the clock once before any list/commit call so
      // a broken dependency never downgrades pending automatic callbacks.
      const nowMs = readNowMs();
      if (!Number.isFinite(nowMs)) {
        return json(500, { ok: false, error: 'clock_failed' });
      }

      let listResult: unknown;
      try {
        listResult = await store.listUnpreparedAutoCallbacks(50);
      } catch {
        return json(500, { ok: false, error: 'list_failed' });
      }
      if (!isPlainObject(listResult) || listResult.ok !== true) {
        return json(500, { ok: false, error: 'list_failed' });
      }
      const rows = Array.isArray(listResult.rows) ? listResult.rows : [];

      const window = callbackWindowFromSettings(settings);
      let prepared = 0;
      let needsTimeCount = 0;
      let failed = 0;

      for (const rawRow of rows) {
        if (
          !isPlainObject(rawRow) ||
          typeof rawRow.id !== 'string' ||
          rawRow.id.trim().length === 0
        ) {
          failed += 1;
          continue;
        }
        const rowId = rawRow.id;
        const requestedAtMs = rawRow.requested_due_at
          ? parseDateMs(rawRow.requested_due_at)
          : rawRow.due_at
            ? parseDateMs(rawRow.due_at)
            : NaN;
        const callStartedAtMs = rawRow.source_started_at
          ? parseDateMs(rawRow.source_started_at)
          : NaN;
        const plan = planAutoCallback({
          nowMs,
          requestedAtMs,
          requestedText: rawRow.requested_text,
          callStartedAtMs,
          window,
        });
        const commitPayload: CallbackPlanPayload = {
          due_at: plan.needsTime ? null : toIsoOrNull(plan.dueAtMs),
          requested_due_at:
            plan.requestedAtMs === null ? null : toIsoOrNull(plan.requestedAtMs),
          adjusted: plan.adjusted === true,
          needs_time: plan.needsTime === true,
        };

        let commitResult: unknown;
        try {
          commitResult = await store.commitCallbackPlan(rowId, commitPayload);
        } catch {
          failed += 1;
          continue;
        }
        if (!isPlainObject(commitResult) || commitResult.ok !== true) {
          failed += 1;
          continue;
        }
        // IN-02: only count rows this invocation actually changed.
        const changed =
          isPlainObject(commitResult.data) && commitResult.data.changed === true;
        if (!changed) {
          continue;
        }
        if (plan.needsTime === true) {
          needsTimeCount += 1;
        } else {
          prepared += 1;
        }
      }

      const outboundAvailable =
        outbound !== undefined &&
        outbound !== null &&
        outbound.available === true &&
        typeof outbound.placeCallback === 'function';
      let config: DispatchOutboundConfig | null = null;
      if (outboundAvailable) {
        let configResult: unknown;
        try {
          configResult = await store.getOutboundConfig();
        } catch {
          configResult = null;
        }
        if (
          isPlainObject(configResult) &&
          configResult.ok === true &&
          configResult.configured === true &&
          isPlainObject(configResult.config)
        ) {
          config = configResult.config as unknown as DispatchOutboundConfig;
        }
      }
      if (!outboundAvailable || config === null) {
        return json(200, {
          ok: true,
          gate_open: true,
          provider_configured: false,
          prepared,
          needs_time: needsTimeCount,
          claimed: 0,
          dialed: 0,
          failed,
          reason: 'provider_not_configured',
        });
      }

      const claimNowIso = new Date(nowMs).toISOString();

      let claimResult: unknown;
      try {
        claimResult = await store.claimDueCallbacks(
          claimNowIso,
          settings.max_parallel_instant,
        );
      } catch {
        return json(500, { ok: false, error: 'claim_failed' });
      }
      if (
        !isPlainObject(claimResult) ||
        claimResult.ok !== true ||
        !isPlainObject(claimResult.data)
      ) {
        return json(500, { ok: false, error: 'claim_failed' });
      }
      const claimData = claimResult.data;
      const claimed = Array.isArray(claimData.claimed) ? claimData.claimed : [];
      const skipped = isPlainObject(claimData.skipped) ? claimData.skipped : {};

      let dialed = 0;
      let recordFailed = 0;

      for (const rawClaimed of claimed) {
        if (
          !isPlainObject(rawClaimed) ||
          typeof rawClaimed.followup_id !== 'string' ||
          rawClaimed.followup_id.trim().length === 0
        ) {
          failed += 1;
          continue;
        }
        const followupId = rawClaimed.followup_id;

        let outboundResult: unknown;
        try {
          outboundResult = await outbound.placeCallback({
            orgId: config.orgId,
            workspaceId: config.workspaceId,
            appId: config.appId,
            appVersion: config.appVersion,
            connectionId: config.connectionId,
            agentPhoneNumber: config.agentPhoneNumber,
            userPhoneNumber: rawClaimed.phone_e164,
            agentVariables: buildCallbackAgentVariables({
              callerName: rawClaimed.caller_name,
              previousSummary: rawClaimed.previous_summary,
              requestedText: rawClaimed.requested_text,
              ticketSummary: rawClaimed.ticket_summary,
              sourceCallSummary: rawClaimed.source_call_summary,
            }) as unknown as Record<string, string>,
          });
        } catch {
          outboundResult = { ok: false, error: 'provider_error' };
        }

        if (isPlainObject(outboundResult) && outboundResult.ok === true) {
          dialed += 1;
          const attemptId =
            typeof outboundResult.attempt_id === 'string' &&
            outboundResult.attempt_id.trim().length > 0
              ? outboundResult.attempt_id
              : null;
          let recordResult: unknown;
          try {
            recordResult = await store.recordCallbackDispatch(
              followupId,
              attemptId,
              true,
              null,
              null,
            );
          } catch {
            recordResult = null;
          }
          if (!isPlainObject(recordResult) || recordResult.ok !== true) {
            recordFailed += 1;
          }
        } else {
          failed += 1;
          const gap = positiveGapMinutes(settings.callback_gap_minutes);
          let retryDueAtIso: string | null = null;
          if (gap !== null) {
            const retryPlan = planAutoRetry({
              nowMs,
              gapMinutes: gap,
              window,
            });
            retryDueAtIso = isPlainObject(retryPlan)
              ? toIsoOrNull(retryPlan.dueAtMs)
              : null;
          }
          let recordResult: unknown;
          try {
            recordResult = await store.recordCallbackDispatch(
              followupId,
              null,
              false,
              'provider_error',
              retryDueAtIso,
            );
          } catch {
            recordResult = null;
          }
          if (!isPlainObject(recordResult) || recordResult.ok !== true) {
            recordFailed += 1;
          }
        }
      }

      return json(200, {
        ok: true,
        gate_open: true,
        provider_configured: true,
        prepared,
        needs_time: needsTimeCount,
        claimed: claimed.length,
        dialed,
        failed,
        record_failed: recordFailed,
        skipped,
      });
    } catch {
      return json(500, { ok: false, error: 'internal_error' });
    }
  };
}
