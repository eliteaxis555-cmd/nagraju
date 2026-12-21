/**
 * Injected-client transfer-sync store adapter (FOLLOW-02, PIPE-03, T-7-19,
 * T-7-20).
 *
 * Pure injected-client wrapper: the caller supplies a supabase-js client
 * (service-role in the Edge entry, a fake client in local tests). No
 * environment reads, no direct network calls, no logging, no Node imports and
 * no direct table writes live here. Reads select only allowlisted settings,
 * agents and calls columns; updates call the migration 016
 * `apply_transfer_enrichment` RPC exactly once. Missing config reports field
 * names only (never values), and unknown/raw RPC error text never leaks.
 */

interface SupabaseErrorLike {
  code?: string;
  message?: string;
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
  gte(column: string, value: unknown): SupabaseQuery;
  lte(column: string, value: unknown): SupabaseQuery;
  order(column: string, options?: Record<string, unknown>): SupabaseQuery;
  limit(count: number): SupabaseQuery;
  maybeSingle(): Promise<SupabaseQueryResult>;
}

interface SupabaseTransferSyncClientLike {
  rpc(
    name: string,
    params?: Record<string, unknown>,
  ): Promise<SupabaseRpcResponseLike> | SupabaseRpcResponseLike;
  from(table: string): SupabaseQuery;
}

export type SyncConfigResult =
  | { ok: true; configured: true; orgId: string; workspaceId: string; appId: string }
  | { ok: true; configured: false; missing: string[] }
  | { ok: false; error: 'store_error' };

export interface TransferredCallRef {
  id: string;
  interaction_id: string | null;
}

export type TransferredCallsResult =
  | { ok: true; calls: TransferredCallRef[] }
  | { ok: false; error: 'store_error' };

export type ApplyTransferEnrichmentResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string };

const SETTINGS_COLUMNS = 'sarvam_org_id,sarvam_workspace_id';
const AGENT_COLUMNS = 'sarvam_app_id';
const CALL_COLUMNS = 'id,interaction_id';
const TRANSFERRED_CALLS_LIMIT = 500;

const KNOWN_ERROR_CODES: string[] = [
  'forbidden_actor',
  'call_not_found',
  'call_not_transferred',
  'invalid_payload',
  'store_error',
];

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

function mapErrorCode(error: unknown): string {
  let message = '';
  if (typeof error === 'string') {
    message = error;
  } else if (error !== null && typeof error === 'object') {
    const raw = (error as { message?: unknown }).message;
    if (typeof raw === 'string') message = raw;
  }
  for (const code of KNOWN_ERROR_CODES) {
    if (message === code || message.startsWith(code) || message.includes(code)) {
      return code;
    }
  }
  return 'rpc_error';
}

export function createSupabaseTransferSyncStore(client: SupabaseTransferSyncClientLike) {
  return {
    async getSyncConfig(): Promise<SyncConfigResult> {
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
        const appId = trimmedText(agent.sarvam_app_id);

        const missing: string[] = [];
        if (orgId.length === 0) missing.push('orgId');
        if (workspaceId.length === 0) missing.push('workspaceId');
        if (appId.length === 0) missing.push('appId');
        if (missing.length > 0) {
          return { ok: true, configured: false, missing };
        }
        return { ok: true, configured: true, orgId, workspaceId, appId };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },

    async listTransferredCallsInWindow(
      fromIso: string,
      toIso: string,
    ): Promise<TransferredCallsResult> {
      try {
        const res = await client
          .from('calls')
          .select(CALL_COLUMNS)
          .eq('transferred', true)
          .gte('started_at', fromIso)
          .lte('started_at', toIso)
          .order('started_at', { ascending: true })
          .limit(TRANSFERRED_CALLS_LIMIT);
        if (isReadError(res)) return { ok: false, error: 'store_error' };
        const data = readData(res);
        if (!Array.isArray(data)) return { ok: false, error: 'store_error' };
        const calls: TransferredCallRef[] = [];
        for (const row of data) {
          if (!isPlainObject(row)) continue;
          const id = trimmedText(row.id);
          if (id.length === 0) continue;
          const interactionId = trimmedText(row.interaction_id);
          calls.push({
            id,
            interaction_id: interactionId.length > 0 ? interactionId : null,
          });
        }
        return { ok: true, calls };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },

    async applyTransferEnrichment(
      callId: string,
      answered: boolean,
      status: string,
      source: string,
    ): Promise<ApplyTransferEnrichmentResult> {
      try {
        const res = await client.rpc('apply_transfer_enrichment', {
          p_call_id: callId,
          p_transfer_answered: answered,
          p_transfer_status: status,
          p_source: source,
        });
        if (res === null || typeof res !== 'object') {
          return { ok: false, error: 'invalid_rpc_response' };
        }
        const err = (res as SupabaseRpcResponseLike).error;
        if (err !== null && err !== undefined && err !== false) {
          return { ok: false, error: mapErrorCode(err) };
        }
        const data = (res as SupabaseRpcResponseLike).data;
        if (!isPlainObject(data)) {
          return { ok: false, error: 'invalid_rpc_response' };
        }
        if (data.ok !== true) {
          if (data.error !== undefined && data.error !== null) {
            return { ok: false, error: mapErrorCode(data.error) };
          }
          return { ok: false, error: 'invalid_rpc_response' };
        }
        return { ok: true, data };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },
  };
}
