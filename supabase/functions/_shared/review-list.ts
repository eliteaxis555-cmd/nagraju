/**
 * CALLER-04 review-list block-suggestion helper (Phase 4).
 *
 * Pure erasable TypeScript (no Node imports, no environment reads, no I/O,
 * no logging) so `node --test` runs it today and the dashboard/Edge layers
 * can import the same rule later.
 *
 * Mirrors the migration 012 v_review_block_suggestions view: count inbound
 * calls with a non-empty phone per caller per Asia/Kolkata calendar day and
 * suggest blocking only when the count is STRICTLY greater than 10 (an exact
 * 10 calls in a day is not suggested). IST date bucketing reuses the shared
 * wallet helper istDateFromTimestamp so the helper and the SQL view agree on
 * the calendar day boundary. Outbound calls, withheld/null/blank phones and
 * invalid started_at values are never counted.
 *
 * The view (security_invoker, SELECT only to authenticated, anon revoked)
 * returns the stored phone_e164 to authenticated non-viewers; viewers receive
 * zero rows through base calls RLS. Phase 5 role-aware rendering owns any UI
 * masking of the phone; no policy or view change is made here.
 */

import { istDateFromTimestamp } from './wallet.ts';

export const REVIEW_BLOCK_THRESHOLD = 10;

export interface CallFrequencyRow {
  phone_e164?: string | null;
  direction?: string | null;
  started_at?: string | null;
}

export interface FrequentCallerRow {
  phone_e164: string;
  call_date: string;
  call_count: number;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Return deterministic `{ phone_e164, call_date, call_count }` rows for
 * callers with more inbound calls than the threshold on one Asia/Kolkata
 * calendar day, sorted by call_date then phone_e164 ascending. Never mutates
 * the input; non-array input yields [].
 */
export function findFrequentCallers(
  calls: unknown,
  options?: { threshold?: number },
): FrequentCallerRow[] {
  if (!Array.isArray(calls)) return [];

  const requestedThreshold =
    options && typeof options.threshold === 'number' ? options.threshold : NaN;
  const threshold =
    Number.isFinite(requestedThreshold) && requestedThreshold >= 0
      ? Math.trunc(requestedThreshold)
      : REVIEW_BLOCK_THRESHOLD;

  const counts = new Map<string, FrequentCallerRow>();
  for (const row of calls) {
    if (!isPlainObject(row)) continue;
    const direction =
      typeof row.direction === 'string' ? row.direction.trim().toLowerCase() : '';
    if (direction !== 'inbound') continue;

    const phone = typeof row.phone_e164 === 'string' ? row.phone_e164.trim() : '';
    if (phone.length === 0) continue;

    const startedAt = typeof row.started_at === 'string' ? row.started_at : null;
    const callDate = istDateFromTimestamp(startedAt);
    if (callDate === null) continue;

    const key = phone + '\u0000' + callDate;
    const existing = counts.get(key);
    if (existing) {
      existing.call_count += 1;
    } else {
      counts.set(key, { phone_e164: phone, call_date: callDate, call_count: 1 });
    }
  }

  const frequent: FrequentCallerRow[] = [];
  for (const entry of counts.values()) {
    if (entry.call_count > threshold) {
      frequent.push({
        phone_e164: entry.phone_e164,
        call_date: entry.call_date,
        call_count: entry.call_count,
      });
    }
  }

  frequent.sort((a, b) => {
    if (a.call_date < b.call_date) return -1;
    if (a.call_date > b.call_date) return 1;
    if (a.phone_e164 < b.phone_e164) return -1;
    if (a.phone_e164 > b.phone_e164) return 1;
    return a.call_count - b.call_count;
  });
  return frequent;
}
