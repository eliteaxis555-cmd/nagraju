/**
 * Supabase client adapter implementing the dashboard RPC store used by Phase
 * 5 user-facing Edge Functions (UI-01, UI-14, CALLER-06, PRIV-05, TICKET-05,
 * TICKET-08, T-5-07, T-5-09, T-5-10).
 *
 * Pure injected-client wrapper: the caller supplies a supabase-js client
 * (service-role in the Edge entry, a fake client in local tests). No
 * environment reads, no direct network calls, no logging and no Node imports
 * live here. Only the seven migration 013 service-role RPCs are called:
 *   - update_contact        - set_contact_block
 *   - add_contact_note      - override_lead_score
 *   - erase_contact         - review_call
 *   - update_ticket
 * Results pass through only when the RPC returned a plain object with ok ===
 * true. Known migration 013 error codes are mapped to fixed allowlisted codes;
 * unknown errors become rpc_error without echoing raw database text, and
 * thrown transport errors become store_error.
 */

interface SupabaseErrorLike {
  code?: string;
  message?: string;
}

interface SupabaseRpcResponseLike {
  data?: unknown;
  error?: SupabaseErrorLike | null;
}

interface SupabaseRpcClientLike {
  rpc(name: string, params?: Record<string, unknown>): Promise<SupabaseRpcResponseLike>;
}

export type DashboardStoreResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string };

const KNOWN_ERROR_CODES = [
  'forbidden_actor',
  'contact_not_found',
  'call_not_found',
  'ticket_not_found',
  'invalid_payload',
  'invalid_action',
  'invalid_reason',
  'invalid_note',
  'invalid_outcome',
  'invalid_status',
  'invalid_ticket_transition',
  'invalid_ticket_close',
  'call_not_transferred',
];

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

function parseResult(res: unknown): DashboardStoreResult {
  if (res !== null && typeof res === 'object') {
    const record = res as { error?: unknown; data?: unknown };
    const err = record.error;
    if (err !== null && err !== undefined && err !== false) {
      return { ok: false, error: mapErrorCode(err) };
    }
    const data = record.data;
    if (isPlainObject(data) && data.ok === true) {
      return { ok: true, data };
    }
  }
  return { ok: false, error: 'invalid_rpc_response' };
}

async function runRpc(
  client: SupabaseRpcClientLike,
  name: string,
  params: Record<string, unknown>,
): Promise<DashboardStoreResult> {
  try {
    const res = await client.rpc(name, params);
    return parseResult(res);
  } catch {
    return { ok: false, error: 'store_error' };
  }
}

import { createContactEraseCleanupStore } from './contact-erase-cleanup.ts';

export interface DashboardReviewCallInput {
  action: string;
  outcome?: string | null;
  transfer_answered?: boolean | null;
  reason?: string | null;
}

export function createSupabaseDashboardStore(client: SupabaseRpcClientLike) {
  return createContactEraseCleanupStore(client, {
    async updateContact(
      actor: string,
      contactId: string,
      patch: Record<string, unknown>,
    ): Promise<DashboardStoreResult> {
      return runRpc(client, 'update_contact', {
        p_contact_id: contactId,
        p_actor: actor,
        p_patch: patch,
      });
    },

    async setContactBlock(
      actor: string,
      contactId: string,
      blocked: boolean,
      reason: string | null,
    ): Promise<DashboardStoreResult> {
      return runRpc(client, 'set_contact_block', {
        p_contact_id: contactId,
        p_actor: actor,
        p_blocked: blocked,
        p_reason: reason,
      });
    },

    async addContactNote(
      actor: string,
      contactId: string,
      body: string,
    ): Promise<DashboardStoreResult> {
      return runRpc(client, 'add_contact_note', {
        p_contact_id: contactId,
        p_actor: actor,
        p_body: body,
      });
    },

    async overrideLeadScore(
      actor: string,
      contactId: string,
      action: string,
      reason: string,
    ): Promise<DashboardStoreResult> {
      return runRpc(client, 'override_lead_score', {
        p_contact_id: contactId,
        p_actor: actor,
        p_action: action,
        p_reason: reason,
      });
    },

    async eraseContact(
      actor: string,
      contactId: string,
      reason: string,
    ): Promise<DashboardStoreResult> {
      return runRpc(client, 'erase_contact', {
        p_contact_id: contactId,
        p_actor: actor,
        p_reason: reason,
      });
    },

    async reviewCall(
      actor: string,
      callId: string,
      input: DashboardReviewCallInput,
    ): Promise<DashboardStoreResult> {
      return runRpc(client, 'review_call', {
        p_call_id: callId,
        p_actor: actor,
        p_action: input.action,
        p_outcome: input.outcome ?? null,
        p_transfer_answered: input.transfer_answered ?? null,
        p_reason: input.reason ?? null,
      });
    },

    async updateTicket(
      actor: string,
      ticketId: string,
      patch: Record<string, unknown>,
    ): Promise<DashboardStoreResult> {
      return runRpc(client, 'update_ticket', {
        p_ticket_id: ticketId,
        p_actor: actor,
        p_patch: patch,
      });
    },
  });
}
