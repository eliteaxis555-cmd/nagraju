/**
 * Phase 6 organisation-editor HTTP handlers with injected auth and store ports
 * (UI-08, UI-09, OPS-01, KNOW-01, T-6-17..T-6-20).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports, no
 * environment reads, no direct network access and no table or database calls.
 * Only Web globals (Request, Response) are used so `node --test` runs this
 * module today and Deno runs it unchanged in the Edge entries.
 *
 * Pipeline per handler (fixed order):
 *   - OPTIONS -> 204 CORS preflight via preflightResponse(['POST']) before any
 *     auth, body or store work (browser invokeDashboardFunction sends custom
 *     Authorization/apikey/content-type headers cross-origin);
 *   - non-POST -> 405 with Allow: POST before any auth or body work;
 *   - authenticateDashboardRequest checks the Authorization Bearer token and
 *     active profile/role allowlist (admin/manager only) before any body read
 *     or store call; agent/viewer receive 403;
 *   - readJsonBody enforces the 64 KiB cap and a plain JSON object;
 *   - exact-key body allowlists plus the shared editor-rules validators reject
 *     unknown keys/actions and invalid values with 400 invalid_request and zero
 *     store calls;
 *   - exactly one injected store call runs with the verified profile id as
 *     actor (never a client-supplied identity), passing normalised values;
 *   - known store failures map through mapAdminStoreFailure; success passes the
 *     RPC data only when it is a plain object with ok === true; every throw
 *     becomes a fixed 500 internal_error without echoing tokens or bodies.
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
  validateBranchInput,
  validateBusinessHoursInput,
  validateHolidaysInput,
  validateStaffInput,
} from './editor-rules.ts';

export type OrgStoreResult =
  | { ok: true; data: unknown }
  | { ok: false; error: string };

export interface OrgStore {
  saveBranch(
    actor: string,
    branchId: string | null,
    branch: Record<string, unknown>,
  ): Promise<OrgStoreResult>;
  saveBusinessHours(
    actor: string,
    rows: Record<string, unknown>[],
  ): Promise<OrgStoreResult>;
  saveHolidays(
    actor: string,
    rows: Record<string, unknown>[],
  ): Promise<OrgStoreResult>;
  saveStaffMember(
    actor: string,
    staffId: string | null,
    member: Record<string, unknown>,
  ): Promise<OrgStoreResult>;
}

interface HandlerDeps {
  auth: DashboardAuthAdapter;
  store: OrgStore;
}

type ValidationResult<T> = { ok: true; value: T } | { ok: false };
type Executor<T> = (profile: { id: string }, value: T) => Promise<OrgStoreResult>;

const BRANCH_UPDATE_KEYS = ['branch_id', 'branch'];
const HOURS_UPDATE_KEYS = ['action', 'rows'];
const STAFF_UPDATE_KEYS = ['staff_id', 'member'];

function hasOnlyKeys(value: Record<string, unknown>, allowed: string[]): boolean {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) return false;
  }
  return true;
}

function hasOwn(value: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function verifiedActorId(profile: { id?: unknown }): string {
  const id = profile && typeof profile === 'object' ? profile.id : undefined;
  if (typeof id !== 'string' || id.trim().length === 0) {
    throw new Error('invalid_actor');
  }
  return id;
}

interface BranchUpdateValue {
  branch_id: string | null;
  branch: Record<string, unknown>;
}

function validateBranchesUpdateBody(body: unknown): ValidationResult<BranchUpdateValue> {
  try {
    if (!isPlainObject(body)) return { ok: false };
    if (!hasOnlyKeys(body, BRANCH_UPDATE_KEYS)) return { ok: false };
    if (!hasOwn(body, 'branch_id') || !hasOwn(body, 'branch')) return { ok: false };

    const rawBranchId = body.branch_id;
    if (rawBranchId !== null && typeof rawBranchId !== 'string') return { ok: false };
    if (typeof rawBranchId === 'string' && !isUuid(rawBranchId)) return { ok: false };
    const branchId: string | null = rawBranchId;

    const branch = body.branch;
    if (!isPlainObject(branch)) return { ok: false };

    const validated = validateBranchInput(branch, { isCreate: branchId === null });
    if (!validated.ok) return { ok: false };
    if (!isPlainObject(validated.value)) return { ok: false };

    return {
      ok: true,
      value: { branch_id: branchId, branch: validated.value },
    };
  } catch {
    return { ok: false };
  }
}

interface HoursUpdateValue {
  action: 'hours' | 'holidays';
  rows: Record<string, unknown>[];
}

function validateHoursUpdateBody(body: unknown): ValidationResult<HoursUpdateValue> {
  try {
    if (!isPlainObject(body)) return { ok: false };
    if (!hasOnlyKeys(body, HOURS_UPDATE_KEYS)) return { ok: false };
    if (!hasOwn(body, 'action') || !hasOwn(body, 'rows')) return { ok: false };

    const action = body.action;
    if (action !== 'hours' && action !== 'holidays') return { ok: false };

    const rows = body.rows;
    if (!Array.isArray(rows)) return { ok: false };

    const validated =
      action === 'hours' ? validateBusinessHoursInput(rows) : validateHolidaysInput(rows);
    if (!validated.ok) return { ok: false };
    if (!Array.isArray(validated.value)) return { ok: false };
    for (const row of validated.value) {
      if (!isPlainObject(row)) return { ok: false };
    }

    return {
      ok: true,
      value: { action, rows: validated.value as Record<string, unknown>[] },
    };
  } catch {
    return { ok: false };
  }
}

interface StaffUpdateValue {
  staff_id: string | null;
  member: Record<string, unknown>;
}

function validateStaffUpdateBody(body: unknown): ValidationResult<StaffUpdateValue> {
  try {
    if (!isPlainObject(body)) return { ok: false };
    if (!hasOnlyKeys(body, STAFF_UPDATE_KEYS)) return { ok: false };
    if (!hasOwn(body, 'staff_id') || !hasOwn(body, 'member')) return { ok: false };

    const rawStaffId = body.staff_id;
    if (rawStaffId !== null && typeof rawStaffId !== 'string') return { ok: false };
    if (typeof rawStaffId === 'string' && !isUuid(rawStaffId)) return { ok: false };
    const staffId: string | null = rawStaffId;

    const member = body.member;
    if (!isPlainObject(member)) return { ok: false };

    const validated = validateStaffInput(member, { isCreate: staffId === null });
    if (!validated.ok) return { ok: false };
    if (!isPlainObject(validated.value)) return { ok: false };

    return {
      ok: true,
      value: { staff_id: staffId, member: validated.value },
    };
  } catch {
    return { ok: false };
  }
}

async function runPipeline<T>(
  request: Request,
  deps: HandlerDeps,
  roles: DashboardRole[],
  validate: (body: Record<string, unknown>) => ValidationResult<T>,
  execute: Executor<T>,
): Promise<Response> {
  if (request && request.method === 'OPTIONS') {
    return preflightResponse(['POST']);
  }
  if (!request || request.method !== 'POST') {
    return methodNotAllowed(['POST']);
  }

  const authResult = await authenticateDashboardRequest(request, { auth: deps.auth, roles });
  if (!authResult.ok) return authResult.response;

  const bodyResult = await readJsonBody(request);
  if (!bodyResult.ok) return bodyResult.response;

  const validated = validate(bodyResult.body);
  if (!validated.ok) {
    return jsonResponse(400, { ok: false, error: 'invalid_request' });
  }

  try {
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

export function createBranchesUpdateHandler(
  deps: HandlerDeps,
): (request: Request) => Promise<Response> {
  return (request: Request) =>
    runPipeline(
      request,
      deps,
      ['admin', 'manager'],
      validateBranchesUpdateBody,
      (profile: { id: string }, value: BranchUpdateValue) =>
        deps.store.saveBranch(
          verifiedActorId(profile),
          value.branch_id,
          value.branch,
        ),
    );
}

export function createHoursUpdateHandler(
  deps: HandlerDeps,
): (request: Request) => Promise<Response> {
  return (request: Request) =>
    runPipeline(
      request,
      deps,
      ['admin', 'manager'],
      validateHoursUpdateBody,
      (profile: { id: string }, value: HoursUpdateValue) => {
        const actor = verifiedActorId(profile);
        if (value.action === 'hours') {
          return deps.store.saveBusinessHours(actor, value.rows);
        }
        return deps.store.saveHolidays(actor, value.rows);
      },
    );
}

export function createStaffUpdateHandler(
  deps: HandlerDeps,
): (request: Request) => Promise<Response> {
  return (request: Request) =>
    runPipeline(
      request,
      deps,
      ['admin', 'manager'],
      validateStaffUpdateBody,
      (profile: { id: string }, value: StaffUpdateValue) =>
        deps.store.saveStaffMember(
          verifiedActorId(profile),
          value.staff_id,
          value.member,
        ),
    );
}
