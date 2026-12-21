/**
 * Injected-client outbound/dunning configuration read adapter
 * (FOLLOW-07, T-7-09, T-7-10).
 *
 * Pure injected-client wrapper: the caller supplies a supabase-js client
 * (service-role in the Edge entry, a fake client in local tests). No
 * environment reads, no direct network calls, no logging, no Node imports and
 * no table writes live here.
 *
 * Reads only allowlisted settings/agents columns. Provider cost/margin fields
 * are never selected. When a required provider field is missing, the adapter
 * fails closed with `{ok:true, configured:false, missing:[field names only]}`
 * (missing contains field names only, never ids or phone values). Query errors,
 * missing settings row or thrown failures map to `{ok:false, error:'store_error'}`
 * without returning raw error text or rows.
 */

interface SupabaseQueryResult {
  data?: unknown;
  error?: unknown;
}

interface SupabaseQuery extends PromiseLike<SupabaseQueryResult> {
  select(columns: string, options?: Record<string, unknown>): SupabaseQuery;
  eq(column: string, value: unknown): SupabaseQuery;
  order(column: string, options?: Record<string, unknown>): SupabaseQuery;
  limit(count: number): SupabaseQuery;
  maybeSingle(): Promise<SupabaseQueryResult>;
}

interface SupabaseClientLike {
  from(table: string): SupabaseQuery;
}

export interface OutboundConfig {
  orgId: string;
  workspaceId: string;
  appId: string;
  appVersion: number;
  connectionId: string;
  agentPhoneNumber: string;
  callbackAutoEnabled: boolean;
  callbackStart: string | null;
  callbackEnd: string | null;
  callbackDays: unknown[] | null;
  callbackMaxAttempts: number | null;
  callbackGapMinutes: number | null;
  callbackMaxDaysAhead: number | null;
  maxParallelInstant: number | null;
}

export type OutboundConfigResult =
  | { ok: true; configured: true; config: OutboundConfig }
  | { ok: true; configured: false; missing: string[] }
  | { ok: false; error: 'store_error' };

const SETTINGS_COLUMNS =
  'sarvam_org_id,sarvam_workspace_id,connection_id,outbound_agent_number,deployment_app_version,callback_auto_enabled,callback_start,callback_end,callback_days,callback_max_attempts,callback_gap_minutes,callback_max_days_ahead,max_parallel_instant';

const AGENT_COLUMNS = 'sarvam_app_id, app_version';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isReadError(res: unknown): boolean {
  if (res === null || typeof res !== 'object') return true;
  const error = (res as { error?: unknown }).error;
  return error !== null && error !== undefined && error !== false;
}

function readData(res: SupabaseQueryResult): unknown {
  if (res === null || typeof res !== 'object') return undefined;
  return res.data;
}

function trimmedText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function parsePositiveInt(value: unknown): number | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || !Number.isInteger(value) || value <= 0) return null;
    return value;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    if (Number.isSafeInteger(parsed) && parsed > 0) return parsed;
  }
  return null;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function daysOrNull(value: unknown): unknown[] | null {
  return Array.isArray(value) ? [...value] : null;
}

/**
 * Create the outbound-config read adapter with `getOutboundConfig()`.
 * Reads settings id=1 and the latest agents row ordered by app_version desc
 * (nulls last). appVersion resolves from agents.app_version when it is a
 * positive integer, otherwise from settings.deployment_app_version when that
 * is a positive integer; otherwise appVersion is reported missing.
 */
export function createSupabaseOutboundConfigStore(client: SupabaseClientLike) {
  return {
    async getOutboundConfig(): Promise<OutboundConfigResult> {
      try {
        const settingsRes = await client
          .from('settings')
          .select(SETTINGS_COLUMNS)
          .eq('id', 1)
          .maybeSingle();
        if (isReadError(settingsRes)) return { ok: false, error: 'store_error' };
        const settings = readData(settingsRes);
        if (!isPlainObject(settings)) return { ok: false, error: 'store_error' };

        const agentsRes = await client
          .from('agents')
          .select(AGENT_COLUMNS)
          .order('app_version', { ascending: false, nullsFirst: false })
          .limit(1)
          .maybeSingle();
        if (isReadError(agentsRes)) return { ok: false, error: 'store_error' };
        const agentData = readData(agentsRes);
        const agent = isPlainObject(agentData) ? agentData : {};

        const orgId = trimmedText(settings.sarvam_org_id);
        const workspaceId = trimmedText(settings.sarvam_workspace_id);
        const connectionId = trimmedText(settings.connection_id);
        const agentPhoneNumber = trimmedText(settings.outbound_agent_number);
        const appId = trimmedText(agent.sarvam_app_id);

        const agentVersion = parsePositiveInt(agent.app_version);
        const appVersion =
          agentVersion !== null
            ? agentVersion
            : parsePositiveInt(settings.deployment_app_version);

        const missing: string[] = [];
        if (orgId.length === 0) missing.push('orgId');
        if (workspaceId.length === 0) missing.push('workspaceId');
        if (connectionId.length === 0) missing.push('connectionId');
        if (agentPhoneNumber.length === 0) missing.push('agentPhoneNumber');
        if (appId.length === 0) missing.push('appId');
        if (appVersion === null) missing.push('appVersion');

        if (missing.length > 0) {
          return { ok: true, configured: false, missing };
        }

        return {
          ok: true,
          configured: true,
          config: {
            orgId,
            workspaceId,
            appId,
            appVersion: appVersion as number,
            connectionId,
            agentPhoneNumber,
            callbackAutoEnabled: settings.callback_auto_enabled === true,
            callbackStart: stringOrNull(settings.callback_start),
            callbackEnd: stringOrNull(settings.callback_end),
            callbackDays: daysOrNull(settings.callback_days),
            callbackMaxAttempts: numberOrNull(settings.callback_max_attempts),
            callbackGapMinutes: numberOrNull(settings.callback_gap_minutes),
            callbackMaxDaysAhead: numberOrNull(settings.callback_max_days_ahead),
            maxParallelInstant: numberOrNull(settings.max_parallel_instant),
          },
        };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },
  };
}
