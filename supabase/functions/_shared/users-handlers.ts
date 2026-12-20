/**
 * Phase 6 admin-only users-admin HTTP handler with injected auth, profile-save
 * and Supabase Auth admin ports (UI-13, T-6-21..T-6-25).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports, no
 * environment reads, no direct network access and no table or database calls.
 * Only Web globals (Request, Response) are used so `node --test` runs this
 * module today and Deno runs it unchanged in the Edge entry.
 *
 * Pipeline (fixed order):
 *   - OPTIONS -> 204 CORS preflight response before any auth, body, profile
 *     store or users store work;
 *   - non-POST -> 405 with Allow: POST before any other work;
 *   - authenticateDashboardRequest checks the Authorization Bearer token and
 *     active profile/role allowlist (admin only) before reading the body;
 *   - readJsonBody enforces the 64 KiB cap and a plain JSON object;
 *   - strict action/body validation rejects unknown actions and keys with 400
 *     invalid_request and zero store calls;
 *   - list: usersStore.listUsers() -> sanitised users response without
 *     passwords, hashes, metadata or phone numbers;
 *   - create: validate email/full_name/role/active/password (8..72) -> one
 *     usersStore.createAuthUser({ email, password }) call -> one
 *     store.saveUserProfile(actor, createdId, { full_name, role, active }) call
 *     with the verified profile id as actor; profile save failure best-effort
 *     deletes the created auth user and maps the safe profile error; success
 *     never returns or logs the password;
 *   - update: validate user_id and patch via validateUserProfilePatch -> one
 *     store.saveUserProfile(actor, user_id, patch) call and return the RPC data;
 *   - email_exists maps to 409, auth_error to 502, the remaining profile store
 *     codes map through mapAdminStoreFailure, and every throw becomes a fixed
 *     500 internal_error without echoing tokens, bodies, passwords or raw text.
 */

import type { DashboardAuthAdapter } from './dashboard-auth.ts';
import {
  authenticateDashboardRequest,
  jsonResponse,
  methodNotAllowed,
  preflightResponse,
  readJsonBody,
} from './dashboard-auth.ts';
import {
  USER_ROLES,
  isPlainObject,
  isValidEmail,
  isUuid,
  mapAdminStoreFailure,
  validateUserProfilePatch,
} from './editor-rules.ts';

export type UsersStoreResult =
  | { ok: true; data: unknown }
  | { ok: false; error: string };

export interface UsersStore {
  saveUserProfile(
    actor: string,
    userId: string,
    patch: Record<string, unknown>,
  ): Promise<UsersStoreResult>;
}

export interface UsersAuthUser {
  id: string;
  email: string;
  full_name: string | null;
  role: string;
  active: boolean;
  created_at: string | null;
}

export type UsersAuthListResult =
  | { ok: true; users: UsersAuthUser[] }
  | { ok: false; error: string };

export type UsersAuthCreateResult =
  | { ok: true; user: { id: string; email: string } }
  | { ok: false; error: string };

export type UsersAuthDeleteResult = { ok: true } | { ok: false; error: string };

export interface UsersAuthStore {
  listUsers(): Promise<UsersAuthListResult>;
  createAuthUser(input: { email: string; password: string }): Promise<UsersAuthCreateResult>;
  deleteAuthUser(userId: string): Promise<UsersAuthDeleteResult>;
}

interface UsersHandlerDeps {
  auth: DashboardAuthAdapter;
  store: UsersStore;
  usersStore: UsersAuthStore;
}

type ValidationResult<T> = { ok: true; value: T } | { ok: false };

interface ListActionValue {
  action: 'list';
}

interface CreateActionValue {
  action: 'create';
  email: string;
  full_name: string;
  role: string;
  active: boolean;
  password: string;
}

interface UpdateActionValue {
  action: 'update';
  user_id: string;
  patch: Record<string, unknown>;
}

type UsersActionValue = ListActionValue | CreateActionValue | UpdateActionValue;

const LIST_KEYS = ['action'];
const CREATE_KEYS = ['action', 'email', 'full_name', 'role', 'active', 'password'];
const UPDATE_KEYS = ['action', 'user_id', 'patch'];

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

function readRequiredTrimmedText(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxLength) return null;
  return trimmed;
}

function verifiedActorId(profile: { id?: unknown }): string {
  const id = profile && typeof profile === 'object' ? profile.id : undefined;
  if (typeof id !== 'string' || id.trim().length === 0) {
    throw new Error('invalid_actor');
  }
  return id;
}

function validateUsersRequest(
  body: Record<string, unknown>,
): ValidationResult<UsersActionValue> {
  if (!isPlainObject(body)) return { ok: false };
  if (typeof body.action !== 'string') return { ok: false };
  const action = body.action;

  if (action === 'list') {
    if (!hasOnlyKeys(body, LIST_KEYS)) return { ok: false };
    return { ok: true, value: { action: 'list' } };
  }

  if (action === 'create') {
    if (!hasOnlyKeys(body, CREATE_KEYS)) return { ok: false };
    if (
      !hasOwn(body, 'email') ||
      !hasOwn(body, 'full_name') ||
      !hasOwn(body, 'role') ||
      !hasOwn(body, 'password')
    ) {
      return { ok: false };
    }
    if (typeof body.email !== 'string' || !isValidEmail(body.email)) return { ok: false };
    const email = body.email.trim();
    const fullName = readRequiredTrimmedText(body.full_name, 200);
    if (fullName === null) return { ok: false };
    if (typeof body.role !== 'string' || !USER_ROLES.includes(body.role)) {
      return { ok: false };
    }
    let active = true;
    if (hasOwn(body, 'active')) {
      if (typeof body.active !== 'boolean') return { ok: false };
      active = body.active;
    }
    if (typeof body.password !== 'string') return { ok: false };
    if (body.password.length < 8 || body.password.length > 72) return { ok: false };
    return {
      ok: true,
      value: {
        action: 'create',
        email,
        full_name: fullName,
        role: body.role,
        active,
        password: body.password,
      },
    };
  }

  if (action === 'update') {
    if (!hasOnlyKeys(body, UPDATE_KEYS)) return { ok: false };
    if (!hasOwn(body, 'user_id') || !hasOwn(body, 'patch')) return { ok: false };
    if (!isUuid(body.user_id)) return { ok: false };
    if (!isPlainObject(body.patch)) return { ok: false };
    const validated = validateUserProfilePatch(body.patch);
    if (validated.ok !== true || !isPlainObject(validated.value)) return { ok: false };
    return {
      ok: true,
      value: {
        action: 'update',
        user_id: body.user_id,
        patch: validated.value,
      },
    };
  }

  return { ok: false };
}

function errorCodeOf(error: unknown): string {
  try {
    if (typeof error === 'string') return error.trim();
    if (error !== null && typeof error === 'object') {
      const message = (error as { message?: unknown }).message;
      if (typeof message === 'string') return message.trim();
    }
  } catch {
    return '';
  }
  return '';
}

function mapUsersFailure(error: unknown): Response {
  const code = errorCodeOf(error);
  if (code === 'email_exists') {
    return jsonResponse(409, { ok: false, error: 'email_exists' });
  }
  if (code === 'auth_error') {
    return jsonResponse(502, { ok: false, error: 'auth_error' });
  }
  return mapAdminStoreFailure(error);
}

function sanitiseUsers(rows: unknown): UsersAuthUser[] | null {
  if (!Array.isArray(rows)) return null;
  const out: UsersAuthUser[] = [];
  for (const row of rows) {
    if (!isPlainObject(row)) return null;
    const id = row.id;
    if (typeof id !== 'string' || id.trim().length === 0) return null;
    out.push({
      id,
      email: typeof row.email === 'string' ? row.email : '',
      full_name: typeof row.full_name === 'string' ? row.full_name : null,
      role: typeof row.role === 'string' ? row.role : '',
      active: row.active === true,
      created_at: typeof row.created_at === 'string' ? row.created_at : null,
    });
  }
  return out;
}

async function cleanupAuthUser(usersStore: UsersAuthStore, userId: string): Promise<void> {
  try {
    await usersStore.deleteAuthUser(userId);
  } catch {
    // Best-effort cleanup only; never masks the original failure or logs.
  }
}

async function handleList(deps: UsersHandlerDeps): Promise<Response> {
  const result: unknown = await deps.usersStore.listUsers();
  if (!isPlainObject(result)) {
    return jsonResponse(500, { ok: false, error: 'invalid_response' });
  }
  if (result.ok === false) {
    return mapUsersFailure(result.error);
  }
  if (result.ok !== true) {
    return jsonResponse(500, { ok: false, error: 'internal_error' });
  }
  const users = sanitiseUsers(result.users);
  if (users === null) {
    return jsonResponse(500, { ok: false, error: 'invalid_response' });
  }
  return jsonResponse(200, { ok: true, users });
}

async function handleCreate(
  deps: UsersHandlerDeps,
  actor: string,
  value: CreateActionValue,
): Promise<Response> {
  const created: unknown = await deps.usersStore.createAuthUser({
    email: value.email,
    password: value.password,
  });
  if (!isPlainObject(created)) {
    return jsonResponse(500, { ok: false, error: 'invalid_response' });
  }
  if (created.ok === false) {
    return mapUsersFailure(created.error);
  }
  if (created.ok !== true) {
    return jsonResponse(500, { ok: false, error: 'internal_error' });
  }
  const createdUser = created.user;
  if (!isPlainObject(createdUser)) {
    return jsonResponse(500, { ok: false, error: 'invalid_response' });
  }
  const createdId = createdUser.id;
  if (typeof createdId !== 'string' || createdId.trim().length === 0) {
    return jsonResponse(500, { ok: false, error: 'invalid_response' });
  }

  let saved: unknown;
  try {
    saved = await deps.store.saveUserProfile(actor, createdId, {
      full_name: value.full_name,
      role: value.role,
      active: value.active,
    });
  } catch {
    await cleanupAuthUser(deps.usersStore, createdId);
    return jsonResponse(500, { ok: false, error: 'internal_error' });
  }

  if (!isPlainObject(saved)) {
    await cleanupAuthUser(deps.usersStore, createdId);
    return jsonResponse(500, { ok: false, error: 'internal_error' });
  }
  if (saved.ok === false) {
    await cleanupAuthUser(deps.usersStore, createdId);
    return mapAdminStoreFailure(saved.error);
  }
  if (saved.ok !== true) {
    await cleanupAuthUser(deps.usersStore, createdId);
    return jsonResponse(500, { ok: false, error: 'internal_error' });
  }
  const savedData = saved.data;
  if (!isPlainObject(savedData) || savedData.ok !== true) {
    await cleanupAuthUser(deps.usersStore, createdId);
    return jsonResponse(500, { ok: false, error: 'invalid_response' });
  }

  return jsonResponse(200, {
    ok: true,
    user: {
      id: createdId,
      email: value.email,
      full_name: value.full_name,
      role: value.role,
      active: value.active,
    },
  });
}

async function handleUpdate(
  deps: UsersHandlerDeps,
  actor: string,
  value: UpdateActionValue,
): Promise<Response> {
  const result: unknown = await deps.store.saveUserProfile(actor, value.user_id, value.patch);
  if (!isPlainObject(result)) {
    return jsonResponse(500, { ok: false, error: 'invalid_response' });
  }
  if (result.ok === false) {
    return mapAdminStoreFailure(result.error);
  }
  if (result.ok !== true) {
    return jsonResponse(500, { ok: false, error: 'internal_error' });
  }
  const data = result.data;
  if (!isPlainObject(data) || data.ok !== true) {
    return jsonResponse(500, { ok: false, error: 'invalid_response' });
  }
  return jsonResponse(200, data);
}

export function createUsersAdminHandler(
  deps: UsersHandlerDeps,
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    if (request && request.method === 'OPTIONS') {
      return preflightResponse(['POST']);
    }
    if (!request || request.method !== 'POST') {
      return methodNotAllowed(['POST']);
    }

    const authResult = await authenticateDashboardRequest(request, {
      auth: deps.auth,
      roles: ['admin'],
    });
    if (!authResult.ok) return authResult.response;

    const bodyResult = await readJsonBody(request);
    if (!bodyResult.ok) return bodyResult.response;

    const validated = validateUsersRequest(bodyResult.body);
    if (!validated.ok) {
      return jsonResponse(400, { ok: false, error: 'invalid_request' });
    }

    try {
      const actor = verifiedActorId(authResult.profile);
      if (validated.value.action === 'list') {
        return await handleList(deps);
      }
      if (validated.value.action === 'create') {
        return await handleCreate(deps, actor, validated.value);
      }
      return await handleUpdate(deps, actor, validated.value);
    } catch {
      return jsonResponse(500, { ok: false, error: 'internal_error' });
    }
  };
}
