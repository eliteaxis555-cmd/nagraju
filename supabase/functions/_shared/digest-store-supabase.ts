/**
 * Supabase service-role store adapter for the Phase 8 daily digest job
 * (JOB-07, PRIV-04, SEC-03, T-8-37..T-8-41).
 *
 * Erasable TypeScript only: no Node/Deno imports, no environment reads, no
 * network calls and no logging. The injected service-role client is created
 * by the thin Edge entry.
 *
 * Wraps ONLY the migration 023 RPCs phase8_digest_summary and
 * phase8_record_digest_delivery plus the allowlisted settings read
 * digest_enabled, digest_time and alert_email. No direct table writes are
 * performed. Missing or malformed responses and RPC errors map to fixed safe
 * codes; raw database error text, PII and secrets are never returned or
 * logged.
 */

export const DIGEST_SUMMARY_KEYS = [
  'day',
  'calls',
  'requests',
  'hot_leads',
  'planned_visits',
  'missed_due',
  'sla_gate_open',
] as const;

export const DIGEST_DELIVERY_STATUSES = [
  'provider_accepted',
  'not_configured',
  'failed',
] as const;

export type DigestDeliveryStatus = (typeof DIGEST_DELIVERY_STATUSES)[number];

export interface DigestSummary {
  day: string;
  calls: number;
  requests: number;
  hot_leads: number;
  planned_visits: number;
  missed_due: number;
  sla_gate_open: boolean;
}

export type DigestSettingsResult =
  | {
      ok: true;
      digest_enabled: boolean;
      digest_time: string | null;
      alert_email: string | null;
    }
  | { ok: false; error: 'store_error' };

export type DigestSummaryResult =
  | { ok: true; summary: DigestSummary }
  | { ok: false; error: 'invalid_payload' | 'store_error' };

export type DigestDeliveryResult =
  | { ok: true; notification_id: number | string }
  | { ok: false; error: 'invalid_payload' | 'store_error' };

interface SupabaseErrorCarrier {
  error?: unknown;
  data?: unknown;
}

interface SupabaseRpcClientLike {
  rpc(
    name: string,
    params?: Record<string, unknown>,
  ): Promise<SupabaseErrorCarrier | null> | SupabaseErrorCarrier | null;
}

interface SettingsMaybeSingleLike {
  maybeSingle(): Promise<SupabaseErrorCarrier | null> | SupabaseErrorCarrier | null;
}

interface SettingsSelectLike {
  eq(column: string, value: unknown): SettingsMaybeSingleLike;
}

interface SettingsTableLike {
  select(columns: string): SettingsSelectLike;
}

interface SupabaseDigestClientLike extends SupabaseRpcClientLike {
  from(table: string): SettingsTableLike;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasError(value: unknown): boolean {
  return value !== null && value !== undefined && value !== false;
}

function trimmedText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function nonNegativeInt(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return Math.trunc(value);
  }
  return null;
}

function isIsoDateText(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim());
}

function normaliseSummary(data: unknown): DigestSummary | null {
  if (!isPlainObject(data)) return null;
  const day = trimmedText(data.day);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const calls = nonNegativeInt(data.calls);
  const requests = nonNegativeInt(data.requests);
  const hotLeads = nonNegativeInt(data.hot_leads);
  const plannedVisits = nonNegativeInt(data.planned_visits);
  const missedDue = nonNegativeInt(data.missed_due);
  if (
    calls === null ||
    requests === null ||
    hotLeads === null ||
    plannedVisits === null ||
    missedDue === null ||
    typeof data.sla_gate_open !== 'boolean'
  ) {
    return null;
  }
  return {
    day,
    calls,
    requests,
    hot_leads: hotLeads,
    planned_visits: plannedVisits,
    missed_due: missedDue,
    sla_gate_open: data.sla_gate_open,
  };
}

function allowlistedSummary(summary: unknown): Record<string, unknown> | null {
  if (!isPlainObject(summary)) return null;
  const day = trimmedText(summary.day);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const calls = nonNegativeInt(summary.calls);
  const requests = nonNegativeInt(summary.requests);
  const hotLeads = nonNegativeInt(summary.hot_leads);
  const plannedVisits = nonNegativeInt(summary.planned_visits);
  const missedDue = nonNegativeInt(summary.missed_due);
  if (
    calls === null ||
    requests === null ||
    hotLeads === null ||
    plannedVisits === null ||
    missedDue === null ||
    typeof summary.sla_gate_open !== 'boolean'
  ) {
    return null;
  }
  return {
    day,
    calls,
    requests,
    hot_leads: hotLeads,
    planned_visits: plannedVisits,
    missed_due: missedDue,
    sla_gate_open: summary.sla_gate_open,
  };
}

export function createSupabaseDigestStore(client: SupabaseDigestClientLike) {
  return {
    async getDigestSettings(): Promise<DigestSettingsResult> {
      if (!client || typeof client.from !== 'function') {
        return { ok: false, error: 'store_error' };
      }
      try {
        const res = await client
          .from('settings')
          .select('digest_enabled, digest_time, alert_email')
          .eq('id', 1)
          .maybeSingle();
        if (!isPlainObject(res)) return { ok: false, error: 'store_error' };
        if (hasError(res.error)) return { ok: false, error: 'store_error' };
        const row = isPlainObject(res.data) ? res.data : {};
        const digestTimeRaw = trimmedText(row.digest_time);
        const alertEmailRaw = trimmedText(row.alert_email);
        return {
          ok: true,
          digest_enabled: row.digest_enabled === true,
          digest_time: digestTimeRaw.length > 0 ? digestTimeRaw : null,
          alert_email: alertEmailRaw.length > 0 ? alertEmailRaw : null,
        };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },

    async digestSummary(day: string): Promise<DigestSummaryResult> {
      if (!isIsoDateText(day)) return { ok: false, error: 'invalid_payload' };
      if (!client || typeof client.rpc !== 'function') {
        return { ok: false, error: 'store_error' };
      }
      let res: unknown;
      try {
        res = await client.rpc('phase8_digest_summary', { p_day: day.trim() });
      } catch {
        return { ok: false, error: 'store_error' };
      }
      if (!isPlainObject(res)) return { ok: false, error: 'store_error' };
      if (hasError(res.error)) return { ok: false, error: 'store_error' };
      const summary = normaliseSummary(res.data);
      if (summary === null) return { ok: false, error: 'store_error' };
      return { ok: true, summary };
    },

    async recordDigestDelivery(
      day: string,
      status: string,
      sent: boolean,
      summary: unknown,
    ): Promise<DigestDeliveryResult> {
      if (!isIsoDateText(day)) return { ok: false, error: 'invalid_payload' };
      if (
        typeof status !== 'string' ||
        !(DIGEST_DELIVERY_STATUSES as readonly string[]).includes(status)
      ) {
        return { ok: false, error: 'invalid_payload' };
      }
      if (typeof sent !== 'boolean') return { ok: false, error: 'invalid_payload' };
      const safeSummary = allowlistedSummary(summary);
      if (safeSummary === null) return { ok: false, error: 'invalid_payload' };
      if (!client || typeof client.rpc !== 'function') {
        return { ok: false, error: 'store_error' };
      }
      let res: unknown;
      try {
        res = await client.rpc('phase8_record_digest_delivery', {
          p_day: day.trim(),
          p_status: status,
          p_sent: sent,
          p_summary: safeSummary,
        });
      } catch {
        return { ok: false, error: 'store_error' };
      }
      if (!isPlainObject(res)) return { ok: false, error: 'store_error' };
      if (hasError(res.error)) return { ok: false, error: 'store_error' };
      const data = res.data;
      if (!isPlainObject(data) || data.ok !== true) {
        return { ok: false, error: 'store_error' };
      }
      const id = data.notification_id;
      if (
        !(typeof id === 'number' && Number.isFinite(id)) &&
        !(typeof id === 'string' && id.trim().length > 0)
      ) {
        return { ok: false, error: 'store_error' };
      }
      return { ok: true, notification_id: id };
    },
  };
}
