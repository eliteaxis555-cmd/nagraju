/**
 * Supabase client adapter implementing the RecordingStore port used by the
 * Phase 5 recording-stream handler (PRIV-02, T-5-24, T-5-25).
 *
 * Pure injected-client wrapper: the caller supplies a supabase-js client
 * (service-role in the Edge entry, a fake client in local tests). No
 * environment reads, no direct network calls, no logging and no Node imports
 * live here.
 *
 * Read-only selects only:
 *   - calls      : id, interaction_id, agent_id, audio_state by id
 *   - agents     : sarvam_app_id by call.agent_id (only when an agent id is set)
 *   - settings   : sarvam_org_id, sarvam_workspace_id for the single row id = 1
 *
 * Errors become fixed allowlisted codes only; no raw database text, caller
 * fields or identifiers are logged or returned in errors. Non-string or blank
 * values are normalised to null so the handler decides record availability.
 */

import type { RecordingStore } from './recording-stream-handler.ts';

interface QueryResultLike {
  data?: unknown;
  error?: unknown;
}

interface SelectQueryLike {
  select(columns: string): {
    eq(column: string, value: unknown): {
      maybeSingle(): Promise<QueryResultLike | null>;
    };
  };
}

interface SupabaseRecordingClientLike {
  from(table: string): SelectQueryLike;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function normaliseText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function createSupabaseRecordingStore(
  client: SupabaseRecordingClientLike,
): RecordingStore {
  return {
    async getCallForAudio(callId: string) {
      try {
        const trimmedCallId = normaliseText(callId);
        if (trimmedCallId === null) {
          return { ok: false, error: 'call_not_found' };
        }

        const callRes = await client
          .from('calls')
          .select('id, interaction_id, agent_id, audio_state')
          .eq('id', trimmedCallId)
          .maybeSingle();
        if (callRes?.error) return { ok: false, error: 'store_error' };
        if (!callRes || !callRes.data) return { ok: false, error: 'call_not_found' };

        const row = callRes.data;
        const id = isPlainObject(row) ? normaliseText(row.id) : null;
        const interactionId = isPlainObject(row) ? normaliseText(row.interaction_id) : null;
        const agentId = isPlainObject(row) ? normaliseText(row.agent_id) : null;

        let appId: string | null = null;
        if (agentId !== null) {
          const agentRes = await client
            .from('agents')
            .select('sarvam_app_id')
            .eq('id', agentId)
            .maybeSingle();
          if (agentRes && !agentRes.error && isPlainObject(agentRes.data)) {
            appId = normaliseText(agentRes.data.sarvam_app_id);
          }
        }

        const settingsRes = await client
          .from('settings')
          .select('sarvam_org_id, sarvam_workspace_id')
          .eq('id', 1)
          .maybeSingle();
        if (settingsRes?.error) return { ok: false, error: 'store_error' };

        const settingsRow =
          settingsRes && isPlainObject(settingsRes.data) ? settingsRes.data : {};
        const orgId = normaliseText(settingsRow.sarvam_org_id);
        const workspaceId = normaliseText(settingsRow.sarvam_workspace_id);

        if (id === null) return { ok: false, error: 'store_error' };

        return {
          ok: true,
          call: { id, interaction_id: interactionId, app_id: appId },
          settings: { sarvam_org_id: orgId, sarvam_workspace_id: workspaceId },
        };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },
  };
}
