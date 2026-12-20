/**
 * Phase 6 settings-update and agent-modes HTTP handler factories with injected
 * auth and store ports (UI-13, UI-10, OPS-01, OPS-02, T-6-21..T-6-23).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports, no
 * environment reads, no direct network access and no table or database calls.
 * Only Web globals (Request, Response) are used so `node --test` runs this
 * module today and Deno runs it unchanged in the Edge entries.
 *
 * Pipeline per handler (fixed order):
 *   - OPTIONS -> 204 CORS preflight response before any auth, body or store work;
 *   - non-POST -> 405 with Allow: POST before any auth, body or store work;
 *   - authenticateDashboardRequest checks the Authorization Bearer token and
 *     active profile/role allowlist (admin/manager only) before reading the body;
 *   - readJsonBody enforces the 64 KiB cap and a plain JSON object;
 *   - strict validators reject unknown keys and invalid types/bounds with 400
 *     invalid_request and zero store calls;
 *   - exactly one injected store call runs with the verified profile id as
 *     actor (never a client-supplied identity);
 *   - known store failures map through mapAdminStoreFailure; success passes the
 *     RPC data only when it is a plain object with ok === true; every throw
 *     becomes a fixed 500 internal_error without echoing tokens, bodies or values.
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
  mapAdminStoreFailure,
  validateAgentModesInput,
  validateSettingsPatch,
} from './editor-rules.ts';

export type SettingsStoreResult =
  | { ok: true; data: unknown }
  | { ok: false; error: string };

export interface SettingsStore {
  updateSettings(
    actor: string,
    patch: Record<string, unknown>,
  ): Promise<SettingsStoreResult>;
  updateAgentModes(
    actor: string,
    startHookMode: string,
    ticketToolMode: string,
  ): Promise<SettingsStoreResult>;
}

interface SettingsHandlerDeps {
  auth: DashboardAuthAdapter;
  store: SettingsStore;
}

type ValidationResult<T> = { ok: true; value: T } | { ok: false };
type Executor<T> = (profile: { id: string }, value: T) => Promise<SettingsStoreResult>;

const SETTINGS_UPDATE_KEYS = ['patch'];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: string[]): boolean {
  for (const key of Object.keys(value)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') return false;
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

interface SettingsUpdateValue {
  patch: Record<string, unknown>;
}

function validateSettingsUpdate(
  body: Record<string, unknown>,
): ValidationResult<SettingsUpdateValue> {
  if (!isPlainObject(body)) return { ok: false };
  if (!hasOnlyKeys(body, SETTINGS_UPDATE_KEYS)) return { ok: false };
  if (!hasOwn(body, 'patch')) return { ok: false };
  if (!isPlainObject(body.patch)) return { ok: false };
  const validated = validateSettingsPatch(body.patch);
  if (validated.ok !== true) return { ok: false };
  if (!isPlainObject(validated.value)) return { ok: false };
  return { ok: true, value: { patch: validated.value } };
}

interface AgentModesValue {
  start_hook_mode: string;
  ticket_tool_mode: string;
}

function validateAgentModes(
  body: Record<string, unknown>,
): ValidationResult<AgentModesValue> {
  const validated = validateAgentModesInput(body);
  if (validated.ok !== true || !isPlainObject(validated.value)) {
    return { ok: false };
  }
  const value = validated.value;
  if (
    typeof value.start_hook_mode !== 'string' ||
    typeof value.ticket_tool_mode !== 'string'
  ) {
    return { ok: false };
  }
  return {
    ok: true,
    value: {
      start_hook_mode: value.start_hook_mode,
      ticket_tool_mode: value.ticket_tool_mode,
    },
  };
}

async function runPipeline<T>(
  request: Request,
  deps: SettingsHandlerDeps,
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
    const result: unknown = await execute(authResult.profile, validated.value);
    if (!isPlainObject(result)) {
      return jsonResponse(500, { ok: false, error: 'invalid_response' });
    }
    if (result.ok === true) {
      const data = result.data;
      if (!isPlainObject(data) || data.ok !== true) {
        return jsonResponse(500, { ok: false, error: 'invalid_response' });
      }
      return jsonResponse(200, data);
    }
    if (result.ok === false) {
      return mapAdminStoreFailure(result.error);
    }
    return jsonResponse(500, { ok: false, error: 'internal_error' });
  } catch {
    return jsonResponse(500, { ok: false, error: 'internal_error' });
  }
}

export function createSettingsUpdateHandler(
  deps: SettingsHandlerDeps,
): (request: Request) => Promise<Response> {
  return (request: Request) =>
    runPipeline(
      request,
      deps,
      ['admin', 'manager'],
      validateSettingsUpdate,
      (profile: { id: string }, value: SettingsUpdateValue) =>
        deps.store.updateSettings(verifiedActorId(profile), value.patch),
    );
}

export function createAgentModesHandler(
  deps: SettingsHandlerDeps,
): (request: Request) => Promise<Response> {
  return (request: Request) =>
    runPipeline(
      request,
      deps,
      ['admin', 'manager'],
      validateAgentModes,
      (profile: { id: string }, value: AgentModesValue) =>
        deps.store.updateAgentModes(
          verifiedActorId(profile),
          value.start_hook_mode,
          value.ticket_tool_mode,
        ),
    );
}
