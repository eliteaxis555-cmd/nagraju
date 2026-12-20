/**
 * Phase 5 contacts-domain HTTP handlers with injected auth and store ports
 * (UI-04, UI-14, PRIV-05, CALLER-06, T-5-13..T-5-17).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports, no
 * environment reads, no direct network access and no table or database calls.
 * Only Web globals (Request, Response) are used so `node --test` runs this
 * module today and Deno runs it unchanged in the Edge entries.
 *
 * Pipeline per handler (fixed order):
 *   - non-POST -> 405 with Allow: POST before any auth or body work;
 *   - authenticateDashboardRequest checks the Authorization Bearer token and
 *     active profile/role allowlist before any body read or store call;
 *   - readJsonBody enforces the 64 KiB cap and a plain JSON object;
 *   - strict validators reject unknown keys and invalid types with 400
 *     invalid_request and zero store calls;
 *   - exactly one injected store call runs with the verified profile id as
 *     actor (never a client-supplied identity);
 *   - known store failures map through mapStoreFailure; success passes the
 *     RPC data only when it is a plain object with ok === true; every throw
 *     becomes a fixed 500 internal_error without echoing tokens or bodies.
 */

import type { DashboardAuthAdapter, DashboardRole } from './dashboard-auth.ts';
import {
  authenticateDashboardRequest,
  jsonResponse,
  mapStoreFailure,
  methodNotAllowed,
  preflightResponse,
  readJsonBody,
} from './dashboard-auth.ts';

export type ContactsStoreResult =
  | { ok: true; data: unknown }
  | { ok: false; error: string };

export interface ContactsStore {
  updateContact(
    actor: string,
    contactId: string,
    patch: Record<string, unknown>,
  ): Promise<ContactsStoreResult>;
  setContactBlock(
    actor: string,
    contactId: string,
    blocked: boolean,
    reason: string | null,
  ): Promise<ContactsStoreResult>;
  addContactNote(
    actor: string,
    contactId: string,
    body: string,
  ): Promise<ContactsStoreResult>;
  overrideLeadScore(
    actor: string,
    contactId: string,
    action: 'lock' | 'unlock',
    reason: string,
  ): Promise<ContactsStoreResult>;
  eraseContact(actor: string, contactId: string, reason: string): Promise<ContactsStoreResult>;
}

interface HandlerDeps {
  auth: DashboardAuthAdapter;
  store: ContactsStore;
}

type ValidationResult<T> = { ok: true; value: T } | { ok: false };
type Executor<T> = (profile: { id: string }, value: T) => Promise<ContactsStoreResult>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const CONTACT_UPDATE_KEYS = ['contact_id', 'patch'];
const CONTACT_PATCH_KEYS = ['name', 'email', 'language', 'aliases', 'tags', 'is_vip'];
const CONTACT_BLOCK_KEYS = ['contact_id', 'blocked', 'reason'];
const CONTACT_NOTE_KEYS = ['contact_id', 'body'];
const LEAD_SCORE_OVERRIDE_KEYS = ['contact_id', 'action', 'reason'];
const CONTACT_ERASE_KEYS = ['contact_id', 'reason'];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: string[]): boolean {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) return false;
  }
  return true;
}

function hasOwn(value: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function isUuidString(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

function isValidEmail(value: string): boolean {
  return EMAIL_RE.test(value);
}

function normaliseStringArray(
  value: unknown,
  maxItems: number = 50,
  maxLen: number = 80,
): string[] | null {
  if (!Array.isArray(value)) return null;
  if (value.length > maxItems) return null;
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') return null;
    const trimmed = item.trim();
    if (trimmed.length > maxLen) return null;
    if (trimmed.length === 0) continue;
    if (!out.includes(trimmed)) out.push(trimmed);
  }
  return out;
}

function readNullableTrimmedString(
  value: unknown,
  maxLen: number,
): { ok: true; value: string | null } | { ok: false } {
  if (value === null) return { ok: true, value: null };
  if (typeof value !== 'string') return { ok: false };
  const trimmed = value.trim();
  if (trimmed.length === 0) return { ok: true, value: null };
  if (trimmed.length > maxLen) return { ok: false };
  return { ok: true, value: trimmed };
}

function readStringArray(value: unknown): { ok: true; value: string[] } | { ok: false } {
  if (value === null) return { ok: true, value: [] };
  const normalised = normaliseStringArray(value);
  if (normalised === null) return { ok: false };
  return { ok: true, value: normalised };
}

function readRequiredText(value: unknown, maxLen: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxLen) return null;
  return trimmed;
}

function verifiedActorId(profile: { id?: unknown }): string {
  const id = profile && typeof profile === 'object' ? profile.id : undefined;
  if (typeof id !== 'string' || id.trim().length === 0) {
    throw new Error('invalid_actor');
  }
  return id;
}

interface ContactUpdateValue {
  contact_id: string;
  patch: Record<string, unknown>;
}

function validateContactsUpdate(
  body: Record<string, unknown>,
): ValidationResult<ContactUpdateValue> {
  if (!isPlainObject(body)) return { ok: false };
  if (!hasOnlyKeys(body, CONTACT_UPDATE_KEYS)) return { ok: false };
  if (!hasOwn(body, 'contact_id') || !hasOwn(body, 'patch')) return { ok: false };
  const contactId = body.contact_id;
  if (!isUuidString(contactId)) return { ok: false };
  const patch = body.patch;
  if (!isPlainObject(patch)) return { ok: false };
  if (!hasOnlyKeys(patch, CONTACT_PATCH_KEYS)) return { ok: false };
  if (Object.keys(patch).length === 0) return { ok: false };

  const out: Record<string, unknown> = {};

  if (hasOwn(patch, 'name')) {
    const result = readNullableTrimmedString(patch.name, 200);
    if (!result.ok) return { ok: false };
    out.name = result.value;
  }

  if (hasOwn(patch, 'email')) {
    const result = readNullableTrimmedString(patch.email, 320);
    if (!result.ok) return { ok: false };
    if (result.value !== null && !isValidEmail(result.value)) return { ok: false };
    out.email = result.value;
  }

  if (hasOwn(patch, 'language')) {
    const result = readNullableTrimmedString(patch.language, 40);
    if (!result.ok) return { ok: false };
    out.language = result.value;
  }

  if (hasOwn(patch, 'aliases')) {
    const result = readStringArray(patch.aliases);
    if (!result.ok) return { ok: false };
    out.aliases = result.value;
  }

  if (hasOwn(patch, 'tags')) {
    const result = readStringArray(patch.tags);
    if (!result.ok) return { ok: false };
    out.tags = result.value;
  }

  if (hasOwn(patch, 'is_vip')) {
    if (typeof patch.is_vip !== 'boolean') return { ok: false };
    out.is_vip = patch.is_vip;
  }

  return { ok: true, value: { contact_id: contactId, patch: out } };
}

interface ContactBlockValue {
  contact_id: string;
  blocked: boolean;
  reason: string | null;
}

function validateContactBlock(body: Record<string, unknown>): ValidationResult<ContactBlockValue> {
  if (!isPlainObject(body)) return { ok: false };
  if (!hasOnlyKeys(body, CONTACT_BLOCK_KEYS)) return { ok: false };
  if (!hasOwn(body, 'contact_id') || !hasOwn(body, 'blocked')) return { ok: false };
  const contactId = body.contact_id;
  if (!isUuidString(contactId)) return { ok: false };
  const blocked = body.blocked;
  if (typeof blocked !== 'boolean') return { ok: false };

  let reasonText = '';
  if (hasOwn(body, 'reason')) {
    if (body.reason !== null && typeof body.reason !== 'string') return { ok: false };
    reasonText = typeof body.reason === 'string' ? body.reason.trim() : '';
  }

  if (blocked) {
    if (reasonText.length === 0 || reasonText.length > 500) return { ok: false };
    return {
      ok: true,
      value: { contact_id: contactId, blocked: true, reason: reasonText },
    };
  }

  return {
    ok: true,
    value: { contact_id: contactId, blocked: false, reason: null },
  };
}

interface ContactNoteValue {
  contact_id: string;
  body: string;
}

function validateContactNote(body: Record<string, unknown>): ValidationResult<ContactNoteValue> {
  if (!isPlainObject(body)) return { ok: false };
  if (!hasOnlyKeys(body, CONTACT_NOTE_KEYS)) return { ok: false };
  if (!hasOwn(body, 'contact_id') || !hasOwn(body, 'body')) return { ok: false };
  const contactId = body.contact_id;
  if (!isUuidString(contactId)) return { ok: false };
  if (typeof body.body !== 'string') return { ok: false };
  const trimmed = body.body.trim();
  if (trimmed.length === 0 || trimmed.length > 2000) return { ok: false };
  return { ok: true, value: { contact_id: contactId, body: trimmed } };
}

interface LeadScoreOverrideValue {
  contact_id: string;
  action: 'lock' | 'unlock';
  reason: string;
}

function validateLeadScoreOverride(
  body: Record<string, unknown>,
): ValidationResult<LeadScoreOverrideValue> {
  if (!isPlainObject(body)) return { ok: false };
  if (!hasOnlyKeys(body, LEAD_SCORE_OVERRIDE_KEYS)) return { ok: false };
  if (
    !hasOwn(body, 'contact_id') ||
    !hasOwn(body, 'action') ||
    !hasOwn(body, 'reason')
  ) {
    return { ok: false };
  }
  const contactId = body.contact_id;
  if (!isUuidString(contactId)) return { ok: false };
  if (typeof body.action !== 'string') return { ok: false };
  const action = body.action.trim();
  if (action !== 'lock' && action !== 'unlock') return { ok: false };
  const reason = readRequiredText(body.reason, 500);
  if (reason === null) return { ok: false };
  return {
    ok: true,
    value: { contact_id: contactId, action: action as 'lock' | 'unlock', reason },
  };
}

interface ContactEraseValue {
  contact_id: string;
  reason: string;
}

function validateContactErase(body: Record<string, unknown>): ValidationResult<ContactEraseValue> {
  if (!isPlainObject(body)) return { ok: false };
  if (!hasOnlyKeys(body, CONTACT_ERASE_KEYS)) return { ok: false };
  if (!hasOwn(body, 'contact_id') || !hasOwn(body, 'reason')) return { ok: false };
  const contactId = body.contact_id;
  if (!isUuidString(contactId)) return { ok: false };
  const reason = readRequiredText(body.reason, 500);
  if (reason === null) return { ok: false };
  return { ok: true, value: { contact_id: contactId, reason } };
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
      return mapStoreFailure(result.error);
    }
    return jsonResponse(500, { ok: false, error: 'internal_error' });
  } catch {
    return jsonResponse(500, { ok: false, error: 'internal_error' });
  }
}

export function createContactsUpdateHandler(deps: HandlerDeps): (request: Request) => Promise<Response> {
  return (request: Request) =>
    runPipeline(
      request,
      deps,
      ['admin', 'manager'],
      validateContactsUpdate,
      (profile: { id: string }, value: ContactUpdateValue) =>
        deps.store.updateContact(verifiedActorId(profile), value.contact_id, value.patch),
    );
}

export function createContactBlockHandler(deps: HandlerDeps): (request: Request) => Promise<Response> {
  return (request: Request) =>
    runPipeline(
      request,
      deps,
      ['admin', 'manager'],
      validateContactBlock,
      (profile: { id: string }, value: ContactBlockValue) =>
        deps.store.setContactBlock(
          verifiedActorId(profile),
          value.contact_id,
          value.blocked,
          value.reason,
        ),
    );
}

export function createContactNoteHandler(deps: HandlerDeps): (request: Request) => Promise<Response> {
  return (request: Request) =>
    runPipeline(
      request,
      deps,
      ['admin', 'manager', 'agent'],
      validateContactNote,
      (profile: { id: string }, value: ContactNoteValue) =>
        deps.store.addContactNote(verifiedActorId(profile), value.contact_id, value.body),
    );
}

export function createLeadScoreOverrideHandler(deps: HandlerDeps): (request: Request) => Promise<Response> {
  return (request: Request) =>
    runPipeline(
      request,
      deps,
      ['admin', 'manager'],
      validateLeadScoreOverride,
      (profile: { id: string }, value: LeadScoreOverrideValue) =>
        deps.store.overrideLeadScore(
          verifiedActorId(profile),
          value.contact_id,
          value.action,
          value.reason,
        ),
    );
}

export function createContactEraseHandler(deps: HandlerDeps): (request: Request) => Promise<Response> {
  return (request: Request) =>
    runPipeline(
      request,
      deps,
      ['admin', 'manager'],
      validateContactErase,
      (profile: { id: string }, value: ContactEraseValue) =>
        deps.store.eraseContact(verifiedActorId(profile), value.contact_id, value.reason),
    );
}
