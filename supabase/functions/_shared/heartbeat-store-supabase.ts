/**
 * Supabase service-role store adapter for the Phase 8 heartbeat handler
 * (JOB-02, JOB-10, T-8-06, T-8-08, T-8-10).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports,
 * no environment reads, no network calls and no logging. The injected
 * service-role client is created by the thin Edge entry.
 *
 * Wraps RPCs:
 *   - phase8_heartbeat_cycle(p_now) -> counts + health_ok
 *   - phase8_claim_notifications(p_limit) -> id/kind/ref_id/body rows only
 *   - phase8_finish_notification(p_id, p_status, p_sent) -> boolean changed
 * and one allowlisted read of settings.alert_email (never any other column
 * or table write). Errors map to fixed safe codes; raw DB text is never
 * returned or logged.
 */

import type {
  NotificationDeliveryStatus,
  NotificationOutboxStore,
} from './notification-outbox.ts';

interface SupabaseErrorLike {
  code?: unknown;
  message?: unknown;
}

interface SupabaseRpcResponseLike {
  data?: unknown;
  error?: SupabaseErrorLike | null;
}

interface SupabaseMaybeSingleResult {
  data?: unknown;
  error?: SupabaseErrorLike | null;
}

interface SupabaseSelectChain {
  select(columns: string): {
    eq(column: string, value: unknown): {
      maybeSingle():
        | Promise<SupabaseMaybeSingleResult>
        | SupabaseMaybeSingleResult;
    };
  };
}

export interface SupabaseHeartbeatClientLike {
  rpc(
    name: string,
    params?: Record<string, unknown>,
  ): Promise<SupabaseRpcResponseLike> | SupabaseRpcResponseLike;
  from(table: string): SupabaseSelectChain;
}

export interface HeartbeatCycleStoreResult {
  ok: true;
  alerts_created: number;
  synced: number;
  failed_alerts: number;
  missed_alerts: number;
  health_ok: boolean;
}

export type SupabaseHeartbeatStore = NotificationOutboxStore & {
  heartbeatCycle(
    nowIso: string,
  ): Promise<HeartbeatCycleStoreResult | { ok: false; error: string }>;
  claimPendingNotifications(
    limit: number,
  ): Promise<
    | { ok: true; rows: { id: number; kind: string; ref_id: string | null; body: string }[] }
    | { ok: false; error: string }
  >;
  getAlertEmail(): Promise<
    { ok: true; email: string | null } | { ok: false; error: string }
  >;
  finishNotification(
    id: number,
    status: NotificationDeliveryStatus,
    sent: boolean,
  ): Promise<{ ok: true; changed: boolean } | { ok: false; error: string }>;
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasRpcError(error: unknown): boolean {
  if (error === null || error === undefined || error === false) return false;
  return true;
}

function safeCount(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.trunc(value);
  }
  return 0;
}

function clampLimit(limit: unknown): number {
  let value = 50;
  if (typeof limit === 'number' && Number.isFinite(limit)) {
    value = Math.trunc(limit);
  }
  return Math.min(Math.max(value, 1), 50);
}

function toHolderInt(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === 'string' && /^[0-9]+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
}

export function createSupabaseHeartbeatStore(
  client: SupabaseHeartbeatClientLike,
): SupabaseHeartbeatStore {
  return {
    async heartbeatCycle(nowIso: string) {
      if (typeof nowIso !== 'string' || nowIso.trim().length === 0) {
        return { ok: false, error: 'invalid_payload' };
      }
      if (!client || typeof client.rpc !== 'function') {
        return { ok: false, error: 'store_error' };
      }
      try {
        const res = await client.rpc('phase8_heartbeat_cycle', {
          p_now: nowIso,
        });
        if (!isPlainObject(res)) return { ok: false, error: 'store_error' };
        if (hasRpcError(res.error)) return { ok: false, error: 'store_error' };
        const data = res.data;
        if (!isPlainObject(data) || data.ok !== true) {
          return { ok: false, error: 'store_error' };
        }
        return {
          ok: true,
          alerts_created: safeCount(data.alerts_created),
          synced: safeCount(data.synced),
          failed_alerts: safeCount(data.failed_alerts),
          missed_alerts: safeCount(data.missed_alerts),
          health_ok: data.health_ok === true,
        };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },

    async claimPendingNotifications(limit: number) {
      if (!client || typeof client.rpc !== 'function') {
        return { ok: false, error: 'store_error' };
      }
      try {
        const res = await client.rpc('phase8_claim_notifications', {
          p_limit: clampLimit(limit),
        });
        if (!isPlainObject(res)) return { ok: false, error: 'store_error' };
        if (hasRpcError(res.error)) return { ok: false, error: 'store_error' };
        if (!Array.isArray(res.data)) return { ok: false, error: 'store_error' };

        const rows: { id: number; kind: string; ref_id: string | null; body: string }[] = [];
        for (const entry of res.data) {
          if (!isPlainObject(entry)) continue;
          const id = toHolderInt(entry.id);
          if (id === null) continue;
          const kind =
            typeof entry.kind === 'string' && entry.kind.trim().length > 0
              ? entry.kind.trim()
              : 'unknown';
          const refId =
            typeof entry.ref_id === 'string'
              ? entry.ref_id
              : entry.ref_id === null || entry.ref_id === undefined
                ? null
                : String(entry.ref_id);
          const body = typeof entry.body === 'string' ? entry.body : '';
          rows.push({ id, kind, ref_id: refId, body });
        }
        return { ok: true, rows };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },

    async getAlertEmail() {
      if (!client || typeof client.from !== 'function') {
        return { ok: false, error: 'store_error' };
      }
      try {
        const query = client
          .from('settings')
          .select('alert_email')
          .eq('id', 1);
        const res = await query.maybeSingle();
        if (!isPlainObject(res)) return { ok: false, error: 'store_error' };
        if (hasRpcError(res.error)) return { ok: false, error: 'store_error' };
        const data = res.data;
        if (data === null || data === undefined) {
          return { ok: true, email: null };
        }
        if (!isPlainObject(data)) return { ok: false, error: 'store_error' };
        const raw = data.alert_email;
        if (typeof raw !== 'string') return { ok: true, email: null };
        const trimmed = raw.trim();
        return { ok: true, email: trimmed.length > 0 ? trimmed : null };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },

    async finishNotification(
      id: number,
      status: NotificationDeliveryStatus,
      sent: boolean,
    ) {
      if (
        typeof id !== 'number' ||
        !Number.isFinite(id) ||
        id <= 0 ||
        (status !== 'provider_accepted' &&
          status !== 'not_configured' &&
          status !== 'failed') ||
        typeof sent !== 'boolean'
      ) {
        return { ok: false, error: 'invalid_payload' };
      }
      if (!client || typeof client.rpc !== 'function') {
        return { ok: false, error: 'store_error' };
      }
      try {
        const res = await client.rpc('phase8_finish_notification', {
          p_id: Math.trunc(id),
          p_status: status,
          p_sent: sent,
        });
        if (!isPlainObject(res)) return { ok: false, error: 'store_error' };
        if (hasRpcError(res.error)) return { ok: false, error: 'store_error' };
        return { ok: true, changed: res.data === true };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },
  };
}
