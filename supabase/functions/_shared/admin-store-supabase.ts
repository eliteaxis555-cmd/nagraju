/**
 * Supabase client adapter implementing the Phase 6 admin/editor store used by
 * Phase 6 Edge handler factories (KNOW-01, KNOW-03, KNOW-04, OPS-01, OPS-02,
 * T-6-07, T-6-08).
 *
 * Pure injected-client wrapper: the caller supplies a supabase-js client
 * (service-role in the Edge entry, a fake client in local tests). No
 * environment reads, no direct network calls, no logging, no Node imports and
 * no direct table writes live here. Only the thirteen migration 014
 * service-role RPCs are called:
 *   - save_catalog_item          - import_catalog_items
 *   - save_branch                - save_business_hours
 *   - save_holidays              - save_staff_member
 *   - update_settings            - update_agent_modes
 *   - publish_knowledge_block    - record_knowledge_applied
 *   - mark_knowledge_staging_tested - apply_deployment_step
 *   - save_user_profile
 * RPC results pass through only when the RPC returned a plain object with
 * ok === true. Known migration 014 error codes are mapped to fixed allowlisted
 * codes; unknown errors become rpc_error without echoing raw database text, a
 * non-object payload becomes invalid_rpc_response, and a thrown transport
 * error becomes store_error.
 *
 * Read helpers perform read-only allowlisted selects and return pinned result
 * shapes (never throwing): getKnowledgeDataset -> {ok:true,dataset},
 * getReleaseSettings -> {ok:true,settings}, getCurrentCallCount ->
 * {ok:true,count}, getAgentVersion -> {ok:true,version}, hasStagingTest ->
 * {ok:true,tested}, getAgentAppId -> {ok:true,app_id}. Any query failure or
 * thrown error returns {ok:false,error:'store_error'}.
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
  count?: unknown;
}

interface SupabaseQuery extends PromiseLike<SupabaseQueryResult> {
  select(columns: string, options?: Record<string, unknown>): SupabaseQuery;
  eq(column: string, value: unknown): SupabaseQuery;
  or(filter: string): SupabaseQuery;
  not(column: string, operator: string, value: unknown): SupabaseQuery;
  order(column: string, options?: Record<string, unknown>): SupabaseQuery;
  limit(count: number): SupabaseQuery;
  maybeSingle(): Promise<SupabaseQueryResult>;
}

interface SupabaseAdminClientLike {
  rpc(name: string, params?: Record<string, unknown>): Promise<SupabaseRpcResponseLike> | SupabaseRpcResponseLike;
  from(table: string): SupabaseQuery;
}

export type AdminStoreResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string };

export type AdminReadResult =
  | { ok: true; dataset: Record<string, unknown> }
  | { ok: true; settings: Record<string, unknown> }
  | { ok: true; count: number }
  | { ok: true; version: Record<string, unknown> | null }
  | { ok: true; tested: boolean }
  | { ok: true; app_id: string | null }
  | { ok: false; error: string };

const KNOWN_ERROR_CODES: string[] = [
  'forbidden_actor',
  'invalid_payload',
  'invalid_action',
  'invalid_reason',
  'invalid_import',
  'item_not_found',
  'branch_not_found',
  'staff_not_found',
  'publication_not_found',
  'user_not_found',
  'stale_catalog_version',
  'last_admin_required',
  'self_change_forbidden',
  'already_on_version',
];

const BRANCH_COLUMNS =
  'code,name,sells,phone_e164,address,landmark,hours,is_head_office,needs_confirmation,active,sort';
const CATALOG_COLUMNS =
  'category,brand,series,price,price_unit,price_approx,pack_sizes,recommended,on_request,notes,needs_confirmation,active';
const BUSINESS_HOURS_COLUMNS = 'day_of_week,open_time,close_time,closed';
const HOLIDAY_COLUMNS = 'day,name';
const DATASET_SETTINGS_COLUMNS =
  'catalog_version,published_catalog_version,languages,transfer_enabled,start_hook_mode,timezone';
const RELEASE_SETTINGS_COLUMNS =
  'sarvam_org_id,sarvam_workspace_id,deployment_id,deployment_status,deployment_app_version,deployment_synced_at,active_version_patch_verified,catalog_version,published_catalog_version,start_hook_mode,ticket_tool_mode';
const AGENT_VERSION_COLUMNS =
  'id,agent_id,app_version,catalog_version,hook_mode,note,changed_by,created_at';
const STAGING_TEST_COLUMNS = 'id,staging_tested_at,applied_agent_version';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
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

async function runRpc(
  client: SupabaseAdminClientLike,
  name: string,
  params: Record<string, unknown>,
): Promise<AdminStoreResult> {
  try {
    const res = await client.rpc(name, params);
    if (res !== null && typeof res === 'object') {
      const err = (res as SupabaseRpcResponseLike).error;
      if (err !== null && err !== undefined && err !== false) {
        return { ok: false, error: mapErrorCode(err) };
      }
      const data = (res as SupabaseRpcResponseLike).data;
      if (!isPlainObject(data)) {
        return { ok: false, error: 'invalid_rpc_response' };
      }
      if (data.ok !== true) {
        return { ok: false, error: mapErrorCode(data.error) };
      }
      return { ok: true, data };
    }
    return { ok: false, error: 'invalid_rpc_response' };
  } catch {
    return { ok: false, error: 'store_error' };
  }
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

export function createSupabaseAdminStore(client: SupabaseAdminClientLike) {
  return {
    // ------------------------------------------------------------------
    // Phase 6 RPC wrappers (exactly one client.rpc call each via runRpc)
    // ------------------------------------------------------------------

    async saveCatalogItem(
      actor: string,
      itemId: string | null,
      item: Record<string, unknown>,
    ): Promise<AdminStoreResult> {
      return runRpc(client, 'save_catalog_item', {
        p_actor: actor,
        p_item_id: itemId,
        p_item: item,
      });
    },

    async importCatalogItems(
      actor: string,
      rows: Record<string, unknown>[],
    ): Promise<AdminStoreResult> {
      return runRpc(client, 'import_catalog_items', {
        p_actor: actor,
        p_items: rows,
      });
    },

    async saveBranch(
      actor: string,
      branchId: string | null,
      branch: Record<string, unknown>,
    ): Promise<AdminStoreResult> {
      return runRpc(client, 'save_branch', {
        p_actor: actor,
        p_branch_id: branchId,
        p_branch: branch,
      });
    },

    async saveBusinessHours(
      actor: string,
      rows: Record<string, unknown>[],
    ): Promise<AdminStoreResult> {
      return runRpc(client, 'save_business_hours', {
        p_actor: actor,
        p_hours: rows,
      });
    },

    async saveHolidays(
      actor: string,
      rows: Record<string, unknown>[],
    ): Promise<AdminStoreResult> {
      return runRpc(client, 'save_holidays', {
        p_actor: actor,
        p_holidays: rows,
      });
    },

    async saveStaffMember(
      actor: string,
      staffId: string | null,
      member: Record<string, unknown>,
    ): Promise<AdminStoreResult> {
      return runRpc(client, 'save_staff_member', {
        p_actor: actor,
        p_staff_id: staffId,
        p_member: member,
      });
    },

    async updateSettings(
      actor: string,
      patch: Record<string, unknown>,
    ): Promise<AdminStoreResult> {
      return runRpc(client, 'update_settings', {
        p_actor: actor,
        p_patch: patch,
      });
    },

    async updateAgentModes(
      actor: string,
      startHookMode: string,
      ticketToolMode: string,
    ): Promise<AdminStoreResult> {
      return runRpc(client, 'update_agent_modes', {
        p_actor: actor,
        p_start_hook_mode: startHookMode,
        p_ticket_tool_mode: ticketToolMode,
      });
    },

    async publishKnowledgeBlock(
      actor: string,
      input: Record<string, unknown>,
    ): Promise<AdminStoreResult> {
      const safe = isPlainObject(input) ? input : {};
      return runRpc(client, 'publish_knowledge_block', {
        p_actor: actor,
        p_catalog_version: safe.catalog_version,
        p_knowledge_text: safe.knowledge_text,
        p_preview: safe.preview,
        p_included: safe.included,
        p_excluded: safe.excluded,
        p_warnings: safe.warnings,
        p_note: safe.note ?? null,
      });
    },

    async recordKnowledgeApplied(
      actor: string,
      input: Record<string, unknown>,
    ): Promise<AdminStoreResult> {
      const safe = isPlainObject(input) ? input : {};
      return runRpc(client, 'record_knowledge_applied', {
        p_actor: actor,
        p_publication_id: safe.publication_id,
        p_app_id: safe.app_id ?? null,
        p_agent_version: safe.agent_version,
        p_apply_method: safe.apply_method,
        p_note: safe.note ?? null,
      });
    },

    async markKnowledgeStagingTested(
      actor: string,
      input: Record<string, unknown>,
    ): Promise<AdminStoreResult> {
      const safe = isPlainObject(input) ? input : {};
      return runRpc(client, 'mark_knowledge_staging_tested', {
        p_actor: actor,
        p_publication_id: safe.publication_id,
        p_note: safe.note ?? null,
      });
    },

    async applyDeploymentStep(
      actor: string,
      step: Record<string, unknown>,
    ): Promise<AdminStoreResult> {
      return runRpc(client, 'apply_deployment_step', {
        p_actor: actor,
        p_step: step,
      });
    },

    async saveUserProfile(
      actor: string,
      userId: string,
      patch: Record<string, unknown>,
    ): Promise<AdminStoreResult> {
      return runRpc(client, 'save_user_profile', {
        p_actor: actor,
        p_user_id: userId,
        p_patch: patch,
      });
    },

    // ------------------------------------------------------------------
    // Read-only allowlisted helpers (pinned result shapes, never throw)
    // ------------------------------------------------------------------

    async getKnowledgeDataset(): Promise<
      | { ok: true; dataset: { branches: unknown[]; catalog_items: unknown[]; business_hours: unknown[]; holidays: unknown[]; settings: Record<string, unknown> } }
      | { ok: false; error: string }
    > {
      try {
        const branchesRes = await client.from('branches').select(BRANCH_COLUMNS);
        if (isReadError(branchesRes)) return { ok: false, error: 'store_error' };
        const catalogRes = await client.from('catalog_items').select(CATALOG_COLUMNS);
        if (isReadError(catalogRes)) return { ok: false, error: 'store_error' };
        const hoursRes = await client.from('business_hours').select(BUSINESS_HOURS_COLUMNS);
        if (isReadError(hoursRes)) return { ok: false, error: 'store_error' };
        const holidaysRes = await client.from('holidays').select(HOLIDAY_COLUMNS);
        if (isReadError(holidaysRes)) return { ok: false, error: 'store_error' };
        const settingsRes = await client
          .from('settings')
          .select(DATASET_SETTINGS_COLUMNS)
          .eq('id', 1)
          .maybeSingle();
        if (isReadError(settingsRes)) return { ok: false, error: 'store_error' };

        const branches = readData(branchesRes);
        const catalogItems = readData(catalogRes);
        const businessHours = readData(hoursRes);
        const holidays = readData(holidaysRes);
        const settings = readData(settingsRes);
        return {
          ok: true,
          dataset: {
            branches: Array.isArray(branches) ? branches : [],
            catalog_items: Array.isArray(catalogItems) ? catalogItems : [],
            business_hours: Array.isArray(businessHours) ? businessHours : [],
            holidays: Array.isArray(holidays) ? holidays : [],
            settings: isPlainObject(settings) ? settings : {},
          },
        };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },

    async getReleaseSettings(): Promise<
      { ok: true; settings: Record<string, unknown> } | { ok: false; error: string }
    > {
      try {
        const res = await client
          .from('settings')
          .select(RELEASE_SETTINGS_COLUMNS)
          .eq('id', 1)
          .maybeSingle();
        if (isReadError(res)) return { ok: false, error: 'store_error' };
        const data = readData(res);
        if (!isPlainObject(data)) return { ok: false, error: 'store_error' };
        return { ok: true, settings: data };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },

    async getCurrentCallCount(
      nowMs: number,
    ): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
      try {
        if (typeof nowMs !== 'number' || !Number.isFinite(nowMs)) {
          return { ok: false, error: 'store_error' };
        }
        const sinceIso = new Date(nowMs - 15 * 60 * 1000).toISOString();
        const res = await client
          .from('calls')
          .select('id', { count: 'exact', head: true })
          .or('started_at.gte.' + sinceIso + ',ended_at.is.null');
        if (isReadError(res)) return { ok: false, error: 'store_error' };
        const count = (res as { count?: unknown }).count;
        if (typeof count !== 'number' || !Number.isFinite(count) || count < 0) {
          return { ok: false, error: 'store_error' };
        }
        return { ok: true, count };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },

    async getAgentVersion(
      appVersion: number,
    ): Promise<
      { ok: true; version: Record<string, unknown> | null } | { ok: false; error: string }
    > {
      try {
        const res = await client
          .from('agent_versions')
          .select(AGENT_VERSION_COLUMNS)
          .eq('app_version', appVersion)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (isReadError(res)) return { ok: false, error: 'store_error' };
        const data = readData(res);
        if (data === null || data === undefined) return { ok: true, version: null };
        if (!isPlainObject(data)) return { ok: false, error: 'store_error' };
        return { ok: true, version: data };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },

    async hasStagingTest(
      appVersion: number,
    ): Promise<{ ok: true; tested: boolean } | { ok: false; error: string }> {
      try {
        const res = await client
          .from('knowledge_publications')
          .select(STAGING_TEST_COLUMNS)
          .eq('applied_agent_version', appVersion)
          .not('staging_tested_at', 'is', null)
          .limit(1)
          .maybeSingle();
        if (isReadError(res)) return { ok: false, error: 'store_error' };
        const data = readData(res);
        if (data === null || data === undefined) return { ok: true, tested: false };
        if (!isPlainObject(data)) return { ok: false, error: 'store_error' };
        const testedAt = data.staging_tested_at;
        const tested = testedAt !== null && testedAt !== undefined && testedAt !== '';
        return { ok: true, tested };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },

    async getAgentAppId(): Promise<
      { ok: true; app_id: string | null } | { ok: false; error: string }
    > {
      try {
        const res = await client.from('agents').select('sarvam_app_id').limit(1).maybeSingle();
        if (isReadError(res)) return { ok: false, error: 'store_error' };
        const data = readData(res);
        if (data === null || data === undefined) return { ok: true, app_id: null };
        if (!isPlainObject(data)) return { ok: false, error: 'store_error' };
        const raw = data.sarvam_app_id;
        if (typeof raw !== 'string') return { ok: true, app_id: null };
        const trimmed = raw.trim();
        return { ok: true, app_id: trimmed.length > 0 ? trimmed : null };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },
  };
}
