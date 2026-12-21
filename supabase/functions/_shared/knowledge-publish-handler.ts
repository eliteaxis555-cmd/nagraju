/**
 * Phase 6 knowledge-publish HTTP handler with injected auth and store ports
 * (KNOW-02, KNOW-03, UI-07, T-6-26..T-6-29).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports, no
 * environment reads, no network access, no logging and no direct table or RPC
 * access. Only Web globals (Request, Response) are used so `node --test` runs
 * this module today and Deno runs it unchanged in the Edge entry.
 *
 * Pipeline per request (fixed order):
 *   - OPTIONS -> 204 CORS preflight response with zero auth, body or store work;
 *   - non-POST -> 405 with Allow: POST before any auth or body work;
 *   - authenticateDashboardRequest checks the Authorization Bearer token and
 *     active profile/role allowlist (admin, manager only) before any body read
 *     or store call;
 *   - readJsonBody enforces the 64 KiB cap and a plain JSON object;
 *   - validateKnowledgePublishRequest rejects unknown keys, unknown actions
 *     and invalid fields with a fixed 400 response and zero store calls;
 *   - preview and publish load the dataset from getKnowledgeDataset(), build
 *     the confirmed-only block solely with buildKnowledgeBlock (an optional
 *     injected transferStore supplies the transfer config; absent or failing
 *     store keeps transfer null so the generator renders TRANSFER_OFF), and
 *     return included/excluded/warnings verbatim;
 *   - publish rejects a stale catalog_version before any write, then records
 *     the exact generated block and text with the verified profile id actor;
 *   - record_applied records only a developer-reported manual-assisted paste or
 *     MCP applied version (no provider call, no fabricated version); an omitted
 *     app_id is resolved once from getAgentAppId() and is required (400);
 *   - mark_staging_tested records the staging verification for a publication;
 *   - any store/read failure maps through mapAdminStoreFailure; write success
 *     requires a plain object data payload with ok === true; thrown errors
 *     become a fixed 500 internal_error without echoing tokens, bodies or raw
 *     database text.
 */

import type { DashboardAuthAdapter, DashboardProfile } from './dashboard-auth.ts';
import {
  authenticateDashboardRequest,
  jsonResponse,
  methodNotAllowed,
  preflightResponse,
  readJsonBody,
} from './dashboard-auth.ts';
import {
  isOutOfDate,
  mapAdminStoreFailure,
  validateKnowledgePublishRequest,
} from './editor-rules.ts';
import { buildKnowledgeBlock } from './knowledge-block.ts';
import type {
  KnowledgeBlockResult,
  KnowledgeDataset,
  KnowledgeSettings,
} from './knowledge-block.ts';

export type KnowledgePublishStoreResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string };

export type KnowledgeDatasetReadResult =
  | {
      ok: true;
      dataset: {
        branches: unknown[];
        catalog_items: unknown[];
        business_hours: unknown[];
        holidays: unknown[];
        settings: Record<string, unknown>;
      };
    }
  | { ok: false; error: string };

export type AgentAppIdReadResult =
  | { ok: true; app_id: string | null }
  | { ok: false; error: string };

export interface KnowledgePublishStore {
  getKnowledgeDataset(): Promise<KnowledgeDatasetReadResult>;
  publishKnowledgeBlock(
    actor: string,
    input: Record<string, unknown>,
  ): Promise<KnowledgePublishStoreResult>;
  recordKnowledgeApplied(
    actor: string,
    input: Record<string, unknown>,
  ): Promise<KnowledgePublishStoreResult>;
  markKnowledgeStagingTested(
    actor: string,
    input: Record<string, unknown>,
  ): Promise<KnowledgePublishStoreResult>;
  getAgentAppId(): Promise<AgentAppIdReadResult>;
}

export type KnowledgeTransferConfigResult =
  | { ok: true; transfer: { enabled: boolean; number: string; hours: string } }
  | { ok: false; error: string };

export interface KnowledgeTransferStore {
  getTransferConfig(): Promise<KnowledgeTransferConfigResult>;
}

interface HandlerDeps {
  auth: DashboardAuthAdapter;
  store: KnowledgePublishStore;
  transferStore?: KnowledgeTransferStore;
}

interface LoadedContext {
  block: KnowledgeBlockResult;
  settings: Record<string, unknown>;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function verifiedActorId(profile: DashboardProfile): string {
  const id = profile && typeof profile === 'object' ? profile.id : undefined;
  if (typeof id !== 'string' || id.trim().length === 0) {
    throw new Error('invalid_actor');
  }
  return id;
}

function invalidResponse(): Response {
  return jsonResponse(500, { ok: false, error: 'invalid_response' });
}

/**
 * Read optional transfer config from the injected transfer store. Anything
 * absent, failing, thrown or malformed fails safe to null so the generator
 * renders TRANSFER_OFF without changing the response shape.
 */
async function readTransferConfig(
  transferStore: KnowledgeTransferStore | undefined,
): Promise<KnowledgeDataset['transfer']> {
  if (!transferStore || typeof transferStore.getTransferConfig !== 'function') {
    return null;
  }
  try {
    const result = await transferStore.getTransferConfig();
    if (isPlainObject(result) && result.ok === true && isPlainObject(result.transfer)) {
      const transfer = result.transfer;
      return {
        enabled: transfer.enabled === true,
        number: typeof transfer.number === 'string' ? transfer.number : '',
        hours: typeof transfer.hours === 'string' ? transfer.hours : '',
      };
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Load the admin store dataset and run the confirmed-only generator. The
 * dataset always comes from the pinned `dataset` key (never `data`); missing
 * table fields normalise to empty arrays and missing settings to an empty
 * object. `transfer` comes from the optional injected transfer store and is
 * null when absent/failing so the generator warns TRANSFER_OFF.
 */
async function loadContext(
  store: KnowledgePublishStore,
  transferStore?: KnowledgeTransferStore,
): Promise<{ ok: true; context: LoadedContext } | { ok: false; response: Response }> {
  const readResult = await store.getKnowledgeDataset();
  if (!isPlainObject(readResult)) {
    return { ok: false, response: invalidResponse() };
  }
  if (readResult.ok === false) {
    return { ok: false, response: mapAdminStoreFailure(readResult.error) };
  }
  if (readResult.ok !== true) {
    return { ok: false, response: invalidResponse() };
  }

  const rawDataset = isPlainObject(readResult.dataset) ? readResult.dataset : {};
  const rawSettings = isPlainObject(rawDataset.settings) ? rawDataset.settings : {};
  const branches = Array.isArray(rawDataset.branches) ? rawDataset.branches : [];
  const catalogItems = Array.isArray(rawDataset.catalog_items) ? rawDataset.catalog_items : [];
  const businessHours = Array.isArray(rawDataset.business_hours)
    ? rawDataset.business_hours
    : [];
  const holidays = Array.isArray(rawDataset.holidays) ? rawDataset.holidays : [];

  const generatorSettings: KnowledgeSettings = {
    catalog_version: rawSettings.catalog_version as KnowledgeSettings['catalog_version'],
    languages: rawSettings.languages as KnowledgeSettings['languages'],
    transfer_enabled: rawSettings.transfer_enabled as KnowledgeSettings['transfer_enabled'],
    start_hook_mode: rawSettings.start_hook_mode as KnowledgeSettings['start_hook_mode'],
    timezone: rawSettings.timezone as KnowledgeSettings['timezone'],
  };
  const transfer = await readTransferConfig(transferStore);
  const generatorDataset: KnowledgeDataset = {
    branches: branches as KnowledgeDataset['branches'],
    catalog_items: catalogItems as KnowledgeDataset['catalog_items'],
    business_hours: businessHours as KnowledgeDataset['business_hours'],
    holidays: holidays as KnowledgeDataset['holidays'],
    settings: generatorSettings,
    transfer,
  };
  const block = buildKnowledgeBlock(generatorDataset);
  return { ok: true, context: { block, settings: rawSettings } };
}

function responseFromStoreWrite(
  storeResult: unknown,
  shape: (data: Record<string, unknown>) => Record<string, unknown>,
): Response {
  if (!isPlainObject(storeResult)) return invalidResponse();
  if (storeResult.ok === false) return mapAdminStoreFailure(storeResult.error);
  if (storeResult.ok !== true) return invalidResponse();
  const data = storeResult.data;
  if (!isPlainObject(data) || data.ok !== true) return invalidResponse();
  return jsonResponse(200, shape(data));
}

async function handlePreview(
  store: KnowledgePublishStore,
  transferStore?: KnowledgeTransferStore,
): Promise<Response> {
  const loaded = await loadContext(store, transferStore);
  if (!loaded.ok) return loaded.response;
  const { block, settings } = loaded.context;
  return jsonResponse(200, {
    ok: true,
    catalog_version: block.catalog_version,
    published_catalog_version: settings.published_catalog_version ?? null,
    out_of_date: isOutOfDate(settings.catalog_version, settings.published_catalog_version),
    confirmed_only: true,
    knowledge_text: block.text,
    preview: block.preview,
    included: block.included,
    excluded: block.excluded,
    warnings: block.warnings,
  });
}

async function handlePublish(
  store: KnowledgePublishStore,
  actor: string,
  value: Record<string, unknown>,
  transferStore?: KnowledgeTransferStore,
): Promise<Response> {
  const loaded = await loadContext(store, transferStore);
  if (!loaded.ok) return loaded.response;
  const { block, settings } = loaded.context;
  if (value.catalog_version !== settings.catalog_version) {
    return jsonResponse(409, { ok: false, error: 'stale_catalog_version' });
  }

  const storeResult = await store.publishKnowledgeBlock(actor, {
    catalog_version: value.catalog_version,
    knowledge_text: block.text,
    preview: block.preview,
    included: block.included,
    excluded: block.excluded,
    warnings: block.warnings,
    note: value.note ?? null,
  });
  return responseFromStoreWrite(storeResult, (data) => ({
    ok: true,
    changed: data.changed === true,
    publication: data.publication,
    knowledge_text: block.text,
    preview: block.preview,
    included: block.included,
    excluded: block.excluded,
    warnings: block.warnings,
  }));
}

async function handleRecordApplied(
  store: KnowledgePublishStore,
  actor: string,
  value: Record<string, unknown>,
): Promise<Response> {
  let appId: string | null = null;
  if (typeof value.app_id === 'string' && value.app_id.trim().length > 0) {
    appId = value.app_id.trim();
  }
  if (appId === null) {
    const readResult = await store.getAgentAppId();
    if (!isPlainObject(readResult)) return invalidResponse();
    if (readResult.ok === false) return mapAdminStoreFailure(readResult.error);
    if (readResult.ok !== true) return invalidResponse();
    if (typeof readResult.app_id === 'string' && readResult.app_id.trim().length > 0) {
      appId = readResult.app_id.trim();
    }
  }
  if (appId === null) {
    return jsonResponse(400, { ok: false, error: 'app_id_required' });
  }

  const storeResult = await store.recordKnowledgeApplied(actor, {
    publication_id: value.publication_id,
    app_id: appId,
    agent_version: value.agent_version,
    apply_method: value.apply_method,
    note: value.note ?? null,
  });
  return responseFromStoreWrite(storeResult, (data) => data);
}

async function handleMarkStagingTested(
  store: KnowledgePublishStore,
  actor: string,
  value: Record<string, unknown>,
): Promise<Response> {
  const storeResult = await store.markKnowledgeStagingTested(actor, {
    publication_id: value.publication_id,
    note: value.note ?? null,
  });
  return responseFromStoreWrite(storeResult, (data) => data);
}

export function createKnowledgePublishHandler(
  deps: HandlerDeps,
): (request: Request) => Promise<Response> {
  const auth = deps.auth;
  const store = deps.store;
  const transferStore = deps.transferStore;
  return async function knowledgePublishHandler(request: Request): Promise<Response> {
    try {
      if (request && request.method === 'OPTIONS') {
        return preflightResponse(['POST']);
      }
      if (!request || request.method !== 'POST') {
        return methodNotAllowed(['POST']);
      }

      const authResult = await authenticateDashboardRequest(request, {
        auth,
        roles: ['admin', 'manager'],
      });
      if (!authResult.ok) return authResult.response;

      const bodyResult = await readJsonBody(request);
      if (!bodyResult.ok) return bodyResult.response;

      const validated = validateKnowledgePublishRequest(bodyResult.body);
      if (!validated.ok) {
        return jsonResponse(400, { ok: false, error: 'invalid_request' });
      }

      const actor = verifiedActorId(authResult.profile);
      const value = validated.value as Record<string, unknown>;
      const action = value.action;

      if (action === 'preview') {
        return await handlePreview(store, transferStore);
      }
      if (action === 'publish') {
        return await handlePublish(store, actor, value, transferStore);
      }
      if (action === 'record_applied') {
        return await handleRecordApplied(store, actor, value);
      }
      if (action === 'mark_staging_tested') {
        return await handleMarkStagingTested(store, actor, value);
      }
      return jsonResponse(400, { ok: false, error: 'invalid_request' });
    } catch {
      return jsonResponse(500, { ok: false, error: 'internal_error' });
    }
  };
}
