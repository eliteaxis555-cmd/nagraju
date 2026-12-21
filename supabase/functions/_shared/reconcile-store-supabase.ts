/**
 * Supabase service-role store adapter for the Phase 8 reconcile job
 * (PIPE-13, PIPE-15, PRIV-04, T-8-20, T-8-21, T-8-24).
 *
 * Pure injected-client wrapper: the caller supplies a supabase-js client
 * (service-role in the Edge entry, a fake client in local tests). No
 * environment reads, no network calls, no logging, no Node imports and no
 * direct table writes live here. All writes go through the migration 020
 * RPCs:
 *   - phase8_apply_reconciled_result(p_interaction_id, p_result)
 *   - phase8_quote_mismatch_backfill(p_limit, p_days)
 *   - phase8_claim_job_alerts(p_now)
 *   - phase8_sync_job_dispatches()
 *   - phase8_claim_notifications(p_limit)
 *   - phase8_finish_notification(p_id, p_status, p_sent)
 *
 * Reads select only allowlisted columns:
 *   settings: sarvam_org_id, sarvam_workspace_id, deployment_id,
 *             business_number, alert_email, mask_pii, scoring, languages
 *   agents:   sarvam_app_id (newest app_version desc nulls last)
 *   rates:    effective_from, client_rate_per_min, increment_sec
 *   catalog_items: category, brand, series, price, price_approx, price_unit,
 *                  needs_confirmation, active
 *   contacts: id, last_call_at
 *   calls:    interaction_id
 *
 * Missing provider config reports field names only (never values); raw
 * database error text is never returned or logged.
 */

interface SupabaseErrorLike {
  code?: unknown;
  message?: unknown;
}

interface SupabaseRpcResponseLike {
  data?: unknown;
  error?: SupabaseErrorLike | null;
}

interface SupabaseQueryResult {
  data?: unknown;
  error?: unknown;
}

interface SupabaseQuery extends PromiseLike<SupabaseQueryResult> {
  select(columns: string, options?: Record<string, unknown>): SupabaseQuery;
  eq(column: string, value: unknown): SupabaseQuery;
  in(column: string, values: unknown[]): SupabaseQuery;
  order(column: string, options?: Record<string, unknown>): SupabaseQuery;
  limit(count: number): SupabaseQuery;
  maybeSingle(): Promise<SupabaseQueryResult>;
}

interface SupabaseReconcileClientLike {
  rpc(
    name: string,
    params?: Record<string, unknown>,
  ): Promise<SupabaseRpcResponseLike> | SupabaseRpcResponseLike;
  from(table: string): SupabaseQuery;
}

export interface ProviderConfigResult {
  ok: true;
  configured: boolean;
  orgId?: string;
  workspaceId?: string;
  deploymentId?: string;
  appId?: string;
  businessNumber?: string;
  alertEmail?: string;
  missing?: string[];
}

export type StoreRpcResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: 'store_error' | 'invalid_payload' };

export type ApplyReconciledResult =
  | { ok: true; processed: true; skipped: false }
  | { ok: true; processed: false; skipped: true }
  | { ok: false; error: 'store_error' | 'invalid_payload' | 'apply_failed' };

const SETTINGS_PROVIDER_COLUMNS =
  'sarvam_org_id,sarvam_workspace_id,deployment_id,business_number,alert_email';
const SETTINGS_NORMALISE_COLUMNS = 'mask_pii,scoring,languages';
const AGENT_COLUMNS = 'sarvam_app_id';
const RATES_COLUMNS = 'effective_from,client_rate_per_min,increment_sec';
const CATALOG_COLUMNS =
  'category,brand,series,price,price_approx,price_unit,needs_confirmation,active';
const CONTACT_COLUMNS = 'id,last_call_at';
const CALL_COLUMNS = 'interaction_id';
const MAX_NOTIFICATION_BATCH = 50;
const MAX_INTERACTION_LOOKUP = 1000;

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

function clampLimit(limit: unknown): number {
  let value = MAX_NOTIFICATION_BATCH;
  if (typeof limit === 'number' && Number.isFinite(limit)) {
    value = Math.trunc(limit);
  }
  return Math.min(Math.max(value, 1), MAX_NOTIFICATION_BATCH);
}

function toSafeCount(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.trunc(value);
  }
  return 0;
}

function mapRpcErrorCode(error: unknown): 'store_error' | 'invalid_payload' {
  let message = '';
  if (typeof error === 'string') {
    message = error;
  } else if (isPlainObject(error)) {
    message = trimmedText(error.message);
  }
  if (message === 'invalid_payload' || message.includes('invalid_payload')) {
    return 'invalid_payload';
  }
  return 'store_error';
}

function readRpcData(res: unknown): { ok: true; data: unknown } | { ok: false; error: string } {
  if (!isPlainObject(res)) return { ok: false, error: 'store_error' };
  const err = res.error;
  if (hasError(err)) return { ok: false, error: mapRpcErrorCode(err) };
  return { ok: true, data: res.data };
}

export function createSupabaseReconcileStore(client: SupabaseReconcileClientLike) {
  const rpc = async (name: string, params?: Record<string, unknown>) => {
    if (!client || typeof client.rpc !== 'function') return null;
    return client.rpc(name, params);
  };

  const readSettings = async (columns: string) => {
    const query = client.from('settings').select(columns).eq('id', 1);
    const res = await query.maybeSingle();
    if (!isPlainObject(res) || hasError(res.error)) return null;
    return res.data;
  };

  return {
    async syncJobDispatches(): Promise<StoreRpcResult> {
      try {
        const res = readRpcData(await rpc('phase8_sync_job_dispatches'));
        if (!res.ok) return { ok: false, error: 'store_error' };
        if (!isPlainObject(res.data)) return { ok: true, data: {} };
        return { ok: true, data: res.data };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },

    async claimJobAlerts(nowIso: string): Promise<StoreRpcResult> {
      if (typeof nowIso !== 'string' || nowIso.trim().length === 0) {
        return { ok: false, error: 'invalid_payload' };
      }
      try {
        const res = readRpcData(
          await rpc('phase8_claim_job_alerts', { p_now: nowIso.trim() }),
        );
        if (!res.ok) return { ok: false, error: 'store_error' };
        if (!isPlainObject(res.data)) return { ok: true, data: {} };
        return { ok: true, data: res.data };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },

    async runQuoteMismatchBackfill(
      limit = 100,
      days = 30,
    ): Promise<StoreRpcResult> {
      const safeLimit =
        typeof limit === 'number' && Number.isFinite(limit) && limit > 0
          ? Math.trunc(limit)
          : 100;
      const safeDays =
        typeof days === 'number' && Number.isFinite(days) && days > 0
          ? Math.trunc(days)
          : 30;
      try {
        const res = readRpcData(
          await rpc('phase8_quote_mismatch_backfill', {
            p_limit: safeLimit,
            p_days: safeDays,
          }),
        );
        if (!res.ok) return { ok: false, error: 'store_error' };
        if (!isPlainObject(res.data)) return { ok: true, data: {} };
        return { ok: true, data: res.data };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },

    async getProviderConfig(): Promise<ProviderConfigResult> {
      try {
        const settings = await readSettings(SETTINGS_PROVIDER_COLUMNS);
        if (!isPlainObject(settings)) return { ok: false, error: 'store_error' };

        let agentsRes: unknown;
        try {
          agentsRes = await client
            .from('agents')
            .select(AGENT_COLUMNS)
            .order('app_version', { ascending: false, nullsFirst: false })
            .limit(1)
            .maybeSingle();
        } catch {
          return { ok: false, error: 'store_error' };
        }
        if (!isPlainObject(agentsRes) || hasError(agentsRes.error)) {
          return { ok: false, error: 'store_error' };
        }
        const agent = isPlainObject(agentsRes.data) ? agentsRes.data : {};

        const orgId = trimmedText(settings.sarvam_org_id);
        const workspaceId = trimmedText(settings.sarvam_workspace_id);
        const deploymentId = trimmedText(settings.deployment_id);
        const appId = trimmedText(agent.sarvam_app_id);
        const businessNumber = trimmedText(settings.business_number);
        const alertEmail = trimmedText(settings.alert_email);

        const missing: string[] = [];
        if (orgId.length === 0) missing.push('orgId');
        if (workspaceId.length === 0) missing.push('workspaceId');
        if (deploymentId.length === 0) missing.push('deploymentId');
        if (appId.length === 0) missing.push('appId');
        if (missing.length > 0) {
          return { ok: true, configured: false, missing };
        }
        return {
          ok: true,
          configured: true,
          orgId,
          workspaceId,
          deploymentId,
          appId,
          businessNumber,
          alertEmail,
        };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },

    async getNormaliseSettings(): Promise<
      | {
          ok: true;
          maskPii: boolean;
          scoring: unknown;
          languages: string[] | null;
        }
      | { ok: false; error: 'store_error' }
    > {
      try {
        const data = await readSettings(SETTINGS_NORMALISE_COLUMNS);
        if (!isPlainObject(data)) return { ok: false, error: 'store_error' };
        const languages = Array.isArray(data.languages)
          ? data.languages.filter((entry): entry is string => typeof entry === 'string')
          : null;
        return {
          ok: true,
          maskPii: data.mask_pii !== false,
          scoring: data.scoring,
          languages,
        };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },

    async getRates(): Promise<
      { ok: true; rates: unknown[] } | { ok: false; error: 'store_error' }
    > {
      try {
        const res = await client
          .from('rates')
          .select(RATES_COLUMNS)
          .order('effective_from', { ascending: true });
        if (!isPlainObject(res) || hasError(res.error)) {
          return { ok: false, error: 'store_error' };
        }
        const data = res.data;
        if (!Array.isArray(data)) return { ok: false, error: 'store_error' };
        return { ok: true, rates: data };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },

    async getCatalogItems(): Promise<
      { ok: true; items: unknown[] } | { ok: false; error: 'store_error' }
    > {
      try {
        const res = await client.from('catalog_items').select(CATALOG_COLUMNS);
        if (!isPlainObject(res) || hasError(res.error)) {
          return { ok: false, error: 'store_error' };
        }
        const data = res.data;
        if (!Array.isArray(data)) return { ok: false, error: 'store_error' };
        return { ok: true, items: data };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },

    async getContactByPhone(phoneE164: string): Promise<
      | { ok: true; contact: Record<string, unknown> | null }
      | { ok: false; error: 'store_error' | 'invalid_payload' }
    > {
      if (typeof phoneE164 !== 'string' || phoneE164.trim().length === 0) {
        return { ok: false, error: 'invalid_payload' };
      }
      try {
        const res = await client
          .from('contacts')
          .select(CONTACT_COLUMNS)
          .eq('phone_e164', phoneE164.trim())
          .limit(1)
          .maybeSingle();
        if (!isPlainObject(res) || hasError(res.error)) {
          return { ok: false, error: 'store_error' };
        }
        const data = res.data;
        return { ok: true, contact: isPlainObject(data) ? data : null };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },

    async listExistingInteractionIds(
      interactionIds: unknown,
    ): Promise<
      | { ok: true; interactionIds: string[] }
      | { ok: false; error: 'store_error' }
    > {
      try {
        if (!Array.isArray(interactionIds)) {
          return { ok: false, error: 'store_error' };
        }
        const ids: string[] = [];
        const seen = new Set<string>();
        for (const entry of interactionIds) {
          const id = trimmedText(entry);
          if (id.length === 0 || seen.has(id)) continue;
          seen.add(id);
          ids.push(id);
          if (ids.length >= MAX_INTERACTION_LOOKUP) break;
        }
        if (ids.length === 0) return { ok: true, interactionIds: [] };

        const res = await client
          .from('calls')
          .select(CALL_COLUMNS)
          .in('interaction_id', ids)
          .limit(MAX_INTERACTION_LOOKUP);
        if (!isPlainObject(res) || hasError(res.error)) {
          return { ok: false, error: 'store_error' };
        }
        const data = res.data;
        if (!Array.isArray(data)) return { ok: false, error: 'store_error' };
        const found: string[] = [];
        const foundSeen = new Set<string>();
        for (const row of data) {
          if (!isPlainObject(row)) continue;
          const id = trimmedText(row.interaction_id);
          if (id.length === 0 || foundSeen.has(id)) continue;
          foundSeen.add(id);
          found.push(id);
        }
        return { ok: true, interactionIds: found };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },

    async applyReconciledResult(
      interactionId: string,
      result: unknown,
    ): Promise<ApplyReconciledResult> {
      if (
        typeof interactionId !== 'string' ||
        interactionId.trim().length === 0 ||
        !isPlainObject(result)
      ) {
        return { ok: false, error: 'invalid_payload' };
      }
      try {
        const res = await rpc('phase8_apply_reconciled_result', {
          p_interaction_id: interactionId.trim(),
          p_result: result,
        });
        const checked = readRpcData(res);
        if (!checked.ok) {
          if (checked.error === 'invalid_payload') {
            return { ok: false, error: 'invalid_payload' };
          }
          return { ok: false, error: 'store_error' };
        }
        const data = checked.data;
        if (!isPlainObject(data)) return { ok: false, error: 'store_error' };
        if (data.ok === true) {
          if (data.processed === true) {
            return { ok: true, processed: true, skipped: false };
          }
          if (data.skipped === true) {
            return { ok: true, processed: false, skipped: true };
          }
          return { ok: false, error: 'store_error' };
        }
        if (typeof data.error === 'string') {
          if (data.error === 'apply_failed') return { ok: false, error: 'apply_failed' };
          if (data.error === 'invalid_payload') {
            return { ok: false, error: 'invalid_payload' };
          }
        }
        return { ok: false, error: 'store_error' };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },

    async claimPendingNotifications(limit: number) {
      if (!client || typeof client.rpc !== 'function') {
        return { ok: false, error: 'store_error' };
      }
      try {
        const res = await rpc('phase8_claim_notifications', {
          p_limit: clampLimit(limit),
        });
        const checked = readRpcData(res);
        if (!checked.ok) return { ok: false, error: 'store_error' };
        if (!Array.isArray(checked.data)) return { ok: false, error: 'store_error' };
        const rows: { id: number; kind: string; ref_id: string | null; body: string }[] = [];
        for (const entry of checked.data) {
          if (!isPlainObject(entry)) continue;
          const rawId = entry.id;
          let id: number | null = null;
          if (typeof rawId === 'number' && Number.isFinite(rawId)) {
            id = Math.trunc(rawId);
          } else if (typeof rawId === 'string' && /^[0-9]+$/.test(rawId.trim())) {
            const parsed = Number(rawId.trim());
            if (Number.isFinite(parsed) && parsed > 0) id = parsed;
          }
          if (id === null || id <= 0) continue;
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
      try {
        const data = await readSettings('alert_email');
        if (!isPlainObject(data)) return { ok: true, email: null };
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
      status: 'provider_accepted' | 'not_configured' | 'failed',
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
      try {
        const res = readRpcData(
          await rpc('phase8_finish_notification', {
            p_id: Math.trunc(id),
            p_status: status,
            p_sent: sent,
          }),
        );
        if (!res.ok) return { ok: false, error: 'store_error' };
        return { ok: true, changed: res.data === true };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },
  };
}

export const RECONCILE_STORE_SAFE_COUNT = toSafeCount;
