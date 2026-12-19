/**
 * Supabase client adapter implementing the WebhookStore port used by the
 * Phase 3 webhook and retry processors (PIPE-01/02/03/09/11, T-3-17).
 *
 * Pure injected-client wrapper: the caller supplies a supabase-js client
 * (service-role in the Edge entries, a fake client in local tests). No
 * environment reads, no direct network calls and no logging live here.
 *
 * Direct table access is limited to inserting raw deliveries into
 * webhook_events and column-allowlisted context reads (settings, contacts,
 * rates, catalog_items). All pipeline writes go through the three
 * service-role RPCs:
 *   - apply_inbound_result           (atomic apply)
 *   - mark_webhook_event_failed      (failure bookkeeping)
 *   - mark_webhook_event_ignored     (unknown-deployment ignore)
 * Error text is routed through redactPii and capped before it can reach
 * webhook_events.error; secrets and content are never logged.
 */

import { redactPii } from './log.ts';
import { MAX_EVENT_TRIES, STALE_RECEIVED_SECONDS } from './webhook-processor.ts';
import type { WebhookStore } from './webhook-processor.ts';

interface SupabaseErrorLike {
  code?: string;
  message?: string;
}

interface SupabaseResponseLike {
  data?: unknown;
  error?: SupabaseErrorLike | null;
}

interface SupabaseLike {
  from(table: string): any;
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

export function createSupabaseWebhookStore(
  client: SupabaseLike,
  options?: { now?: () => number },
): WebhookStore {
  const nowFn =
    options && typeof options.now === 'function' ? options.now : () => Date.now();

  return {
    async insertRawEvent(input) {
      try {
        const res = await client
          .from('webhook_events')
          .insert({
            source: input.source,
            interaction_id: input.interaction_id,
            payload: input.payload,
            signature_ok: true,
            state: 'received',
          })
          .select('id')
          .single();
        if (res?.error) {
          if (res.error.code === '23505') return { duplicate: true };
          return { error: sanitise(res.error.message) };
        }
        const id = Number(res?.data?.id);
        if (!Number.isFinite(id)) return { error: 'invalid_event_id' };
        return { id };
      } catch (err) {
        return { error: sanitise(err) };
      }
    },

    async getSettings() {
      const res = await client
        .from('settings')
        .select('deployment_id, mask_pii, scoring, languages, published_catalog_version')
        .eq('id', 1)
        .limit(1)
        .maybeSingle();
      if (res?.error) throw new Error(sanitise(res.error.message));
      return res?.data ?? null;
    },

    async getContactByPhone(phone) {
      const res = await client
        .from('contacts')
        .select('id, last_call_at')
        .eq('phone_e164', phone)
        .limit(1)
        .maybeSingle();
      if (res?.error) throw new Error(sanitise(res.error.message));
      return res?.data ?? null;
    },

    async getRates() {
      const res = await client
        .from('rates')
        .select('effective_from, client_rate_per_min, increment_sec')
        .order('effective_from', { ascending: true });
      if (res?.error) throw new Error(sanitise(res.error.message));
      return Array.isArray(res?.data) ? res.data : [];
    },

    async getConfirmedCatalog() {
      // Retained port name for compatibility: returns ALL catalog_items rows
      // (including unconfirmed/inactive/unitless ones) so quote-check can
      // detect name mentions of ineligible items; its isEligible filter
      // decides which rows contribute published prices.
      const res = await client
        .from('catalog_items')
        .select(
          'category, brand, series, price, price_approx, price_unit, needs_confirmation, active',
        );
      if (res?.error) throw new Error(sanitise(res.error.message));
      return Array.isArray(res?.data) ? res.data : [];
    },

    async applyEvent(eventId, normalised) {
      try {
        const res = await client.rpc('apply_inbound_result', {
          p_event_id: eventId,
          p_result: normalised,
        });
        if (res?.error) return { ok: false, error: sanitise(res.error.message) };
        return { ok: true, summary: res?.data };
      } catch (err) {
        return { ok: false, error: sanitise(err) };
      }
    },

    async markEventFailed(eventId, errorMessage) {
      try {
        const res = await client.rpc('mark_webhook_event_failed', {
          p_event_id: eventId,
          p_error: sanitise(errorMessage),
        });
        if (res?.error) return {};
        return typeof res?.data === 'number' ? { tries: res.data } : {};
      } catch {
        return {};
      }
    },

    async markEventIgnored(eventId, reason) {
      try {
        await client.rpc('mark_webhook_event_ignored', {
          p_event_id: eventId,
          p_reason: sanitise(reason).slice(0, 200),
        });
      } catch {
        // Ignored-event bookkeeping is best-effort; never throw or log content.
      }
    },

    async listRetryCandidates(limit) {
      const staleBefore = new Date(
        nowFn() - STALE_RECEIVED_SECONDS * 1000,
      ).toISOString();

      const failedRes = await client
        .from('webhook_events')
        .select('id, interaction_id, payload, tries, state')
        .eq('state', 'failed')
        .or('tries.is.null,tries.lt.' + MAX_EVENT_TRIES)
        .order('id', { ascending: true })
        .limit(limit);
      if (failedRes?.error) throw new Error(sanitise(failedRes.error.message));

      const staleRes = await client
        .from('webhook_events')
        .select('id, interaction_id, payload, tries, state')
        .eq('state', 'received')
        .or('tries.is.null,tries.lt.' + MAX_EVENT_TRIES)
        .lt('received_at', staleBefore)
        .order('id', { ascending: true })
        .limit(limit);
      if (staleRes?.error) throw new Error(sanitise(staleRes.error.message));

      const byId = new Map<unknown, {
        id: number;
        interaction_id: string;
        payload: unknown;
        tries: number | null;
        state: string;
      }>();
      for (const source of [failedRes?.data, staleRes?.data]) {
        if (!Array.isArray(source)) continue;
        for (const row of source) {
          if (row === null || typeof row !== 'object') continue;
          const record = row as Record<string, unknown>;
          const rawId = record.id;
          if (rawId === null || rawId === undefined || byId.has(rawId)) continue;
          byId.set(rawId, {
            id: Number(rawId),
            interaction_id: record.interaction_id as string,
            payload: record.payload,
            tries: (record.tries ?? null) as number | null,
            state: record.state as string,
          });
        }
      }
      return Array.from(byId.values())
        .sort((a, b) => a.id - b.id)
        .slice(0, limit);
    },
  };
}
