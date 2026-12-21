/**
 * Phase 6 catalog-domain HTTP handlers with injected auth and store ports
 * (UI-07, KNOW-01, T-6-13..T-6-16).
 *
 * Erasable TypeScript only: no environment reads, no direct network access,
 * no logging and no direct table or RPC calls. Only Web Request/Response
 * globals are used so the module runs unchanged under the local test runner
 * and the Edge runtime.
 *
 * Pipeline per handler (fixed order):
 *   - OPTIONS preflight -> 204 CORS response with zero auth/body/store work;
 *   - non-POST -> 405 with Allow: POST before any auth or body work;
 *   - authenticateDashboardRequest checks the Authorization Bearer token and
 *     active profile/role allowlist (admin, manager) before any body read or
 *     store call;
 *   - readJsonBody enforces the body cap after authentication and a plain JSON
 *     object (catalog-import: 4 MiB for up to 500 bounded rows;
 *     catalog-update keeps the 64 KiB default);
 *   - strict body allowlists plus editor-rules validators reject unknown keys
 *     and invalid values with 400 and zero store calls;
 *   - exactly one injected store call runs with the verified profile id as
 *     actor (never a client-supplied identity);
 *   - known store failures map through mapAdminStoreFailure; success passes
 *     the store data only when it is a plain object with ok === true; every
 *     throw becomes a fixed 500 internal_error without echoing tokens/bodies.
 */

import type { DashboardAuthAdapter, DashboardRole } from './dashboard-auth.ts';
import {
  authenticateDashboardRequest,
  jsonResponse,
  methodNotAllowed,
  preflightResponse,
  readJsonBody,
} from './dashboard-auth.ts';
import {
  isPlainObject,
  isUuid,
  mapAdminStoreFailure,
  validateCatalogImportRows,
  validateCatalogItemInput,
} from './editor-rules.ts';

export type CatalogStoreResult =
  | { ok: true; data: unknown }
  | { ok: false; error: string };

export interface CatalogStore {
  saveCatalogItem(
    actor: string,
    itemId: string | null,
    item: Record<string, unknown>,
  ): Promise<CatalogStoreResult>;
  importCatalogItems(
    actor: string,
    rows: Record<string, unknown>[],
  ): Promise<CatalogStoreResult>;
}

interface CatalogHandlerDeps {
  auth: DashboardAuthAdapter;
  store: CatalogStore;
}

type ValidationResult<T> = { ok: true; value: T } | { ok: false; response: Response };
type Executor<T> = (profile: { id: string }, value: T) => Promise<CatalogStoreResult>;

const CATALOG_UPDATE_KEYS = ['item_id', 'item'];
const CATALOG_IMPORT_KEYS = ['rows'];
const CATALOG_IMPORT_MAX_BODY_BYTES = 4 * 1024 * 1024;

function hasOnlyKeys(value: Record<string, unknown>, allowed: string[]): boolean {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) return false;
  }
  return true;
}

function hasOwn(value: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function invalidRequest(): ValidationResult<never> {
  return {
    ok: false,
    response: jsonResponse(400, { ok: false, error: 'invalid_request' }),
  };
}

function invalidImport(errors: { row: number; error: string }[]): ValidationResult<never> {
  return {
    ok: false,
    response: jsonResponse(400, { ok: false, error: 'invalid_import', errors }),
  };
}

interface CatalogUpdateValue {
  item_id: string | null;
  item: Record<string, unknown>;
}

function validateCatalogUpdate(
  body: Record<string, unknown>,
): ValidationResult<CatalogUpdateValue> {
  if (!isPlainObject(body)) return invalidRequest();
  if (!hasOnlyKeys(body, CATALOG_UPDATE_KEYS)) return invalidRequest();
  if (!hasOwn(body, 'item_id') || !hasOwn(body, 'item')) return invalidRequest();

  const itemId = body.item_id;
  if (itemId !== null && !isUuid(itemId)) return invalidRequest();

  const item = body.item;
  if (!isPlainObject(item)) return invalidRequest();

  const result = validateCatalogItemInput(item, { isCreate: itemId === null });
  if (!result.ok) return invalidRequest();
  if (!isPlainObject(result.value)) return invalidRequest();

  return {
    ok: true,
    value: {
      item_id: itemId === null ? null : (itemId as string),
      item: result.value,
    },
  };
}

function validateCatalogImport(
  body: Record<string, unknown>,
): ValidationResult<Record<string, unknown>[]> {
  if (!isPlainObject(body)) {
    return invalidImport([{ row: 0, error: 'invalid_payload' }]);
  }
  if (!hasOnlyKeys(body, CATALOG_IMPORT_KEYS)) {
    return invalidImport([{ row: 0, error: 'invalid_payload' }]);
  }

  const rawRows = hasOwn(body, 'rows') ? body.rows : undefined;
  const result = validateCatalogImportRows(rawRows);
  if (!result.ok) return invalidImport(result.errors);
  return { ok: true, value: result.rows };
}

async function runPipeline<T>(
  request: Request,
  deps: CatalogHandlerDeps,
  roles: DashboardRole[],
  validate: (body: Record<string, unknown>) => ValidationResult<T>,
  execute: Executor<T>,
  maxBodyBytes?: number,
): Promise<Response> {
  if (request && request.method === 'OPTIONS') {
    return preflightResponse(['POST']);
  }
  if (!request || request.method !== 'POST') {
    return methodNotAllowed(['POST']);
  }

  try {
    const authResult = await authenticateDashboardRequest(request, { auth: deps.auth, roles });
    if (!authResult.ok) return authResult.response;

    const bodyResult = await readJsonBody(request, maxBodyBytes);
    if (!bodyResult.ok) return bodyResult.response;

    const validated = validate(bodyResult.body);
    if (!validated.ok) return validated.response;

    const result = await execute(authResult.profile, validated.value);
    if (!isPlainObject(result)) {
      return jsonResponse(500, { ok: false, error: 'invalid_response' });
    }
    if (result.ok === true) {
      if (!isPlainObject(result.data) || result.data.ok !== true) {
        return jsonResponse(500, { ok: false, error: 'invalid_response' });
      }
      return jsonResponse(200, result.data);
    }
    if (result.ok === false) {
      return mapAdminStoreFailure(result.error);
    }
    return jsonResponse(500, { ok: false, error: 'internal_error' });
  } catch {
    return jsonResponse(500, { ok: false, error: 'internal_error' });
  }
}

export function createCatalogUpdateHandler(
  deps: CatalogHandlerDeps,
): (request: Request) => Promise<Response> {
  return (request: Request) =>
    runPipeline(
      request,
      deps,
      ['admin', 'manager'],
      validateCatalogUpdate,
      (profile: { id: string }, value: CatalogUpdateValue) =>
        deps.store.saveCatalogItem(profile.id, value.item_id, value.item),
    );
}

export function createCatalogImportHandler(
  deps: CatalogHandlerDeps,
): (request: Request) => Promise<Response> {
  return (request: Request) =>
    runPipeline(
      request,
      deps,
      ['admin', 'manager'],
      validateCatalogImport,
      (profile: { id: string }, value: Record<string, unknown>[]) =>
        deps.store.importCatalogItems(profile.id, value),
      CATALOG_IMPORT_MAX_BODY_BYTES,
    );
}
