/**
 * Supabase client adapter implementing the LiveCallStore port used by the
 * Phase 4 live-call handler (LIVE-01, LIVE-02, LIVE-04, T-4-03/T-4-05).
 *
 * Pure injected-client wrapper: the caller supplies a supabase-js client
 * (service-role in the Edge entry, a fake client in local tests). No
 * environment reads, no direct network calls, no logging and no direct table
 * access live here - only two service-role RPCs:
 *   - apply_ticket_tool      (atomic create_ticket transaction)
 *   - caller_context_bundle  (start-hook caller context bundle)
 * RPC results are restricted to allowlisted response fields and error text is
 * routed through redactPii and capped at 500 chars.
 */

import { redactPii } from './log.ts';
import type { LiveCallStore } from './live-tool-handler.ts';

interface SupabaseErrorLike {
  code?: string;
  message?: string;
}

interface SupabaseResponseLike {
  data?: unknown;
  error?: SupabaseErrorLike | null;
}

interface SupabaseLike {
  from?: unknown;
  rpc(
    name: string,
    params?: Record<string, unknown>,
  ): Promise<SupabaseResponseLike>;
}

function sanitise(value: unknown): string {
  let raw: unknown;
  if (typeof value === 'string') {
    raw = value;
  } else if (value !== null && typeof value === 'object') {
    raw = (value as { message?: unknown }).message ?? 'unknown';
  } else {
    raw = 'unknown';
  }
  let text: string;
  try {
    text = String(redactPii(typeof raw === 'string' ? raw : String(raw))).slice(0, 500);
  } catch {
    text = 'unknown';
  }
  return text.trim().length > 0 ? text : 'unknown';
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function createSupabaseLiveStore(client: SupabaseLike): LiveCallStore {
  return {
    async applyTicketTool(input) {
      try {
        const res = await client.rpc('apply_ticket_tool', {
          p_tool: input.tool,
          p_interaction_id: input.interaction_id,
          p_args: input.args,
          p_args_digest: input.argsDigest,
        });
        if (res?.error) {
          return { ok: false, error: sanitise(res.error.message) };
        }
        const data = res?.data;
        if (!isPlainObject(data)) {
          return { ok: false, error: 'invalid_rpc_response' };
        }
        if (data.ok !== true) {
          return {
            ok: false,
            error: typeof data.error === 'string' && data.error.length > 0
              ? sanitise(data.error)
              : 'unknown',
          };
        }
        return {
          ok: true,
          ticket_id: data.ticket_id,
          ticket_number: data.ticket_number,
          reply: data.reply,
          duplicate: data.duplicate === true,
        };
      } catch (err) {
        return { ok: false, error: sanitise(err) };
      }
    },

    async getCallerContextBundle(phone_e164) {
      const pPhone =
        phone_e164 === null || phone_e164 === undefined ? null : phone_e164;
      const res = await client.rpc('caller_context_bundle', {
        p_phone_e164: pPhone,
      });
      if (res?.error) {
        throw new Error(sanitise(res.error.message));
      }
      return res?.data ?? null;
    },
  };
}
