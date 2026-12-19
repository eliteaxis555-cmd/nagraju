/**
 * Per-call wallet arithmetic (Phase 3, WALLET-02, T-3-05).
 *
 * Billed minutes are ceil(duration_sec / increment_sec) (increment default
 * 60 s). The rate is the client rate row with the greatest effective_from on
 * or before the call's calendar date in IST (UTC+05:30, no daylight saving).
 * Only the client rate is handled here; zero/negative durations, missing
 * rates and unconnected outbound callbacks are not charged.
 *
 * Erasable TypeScript only (no Node imports, no env reads, no I/O).
 */

export interface RateRow {
  effective_from: string;
  client_rate_per_min: number | string;
  increment_sec?: number | null;
}

export interface CallChargeInput {
  durationSec: number | null | undefined;
  direction: 'inbound' | 'outbound' | string;
  purpose?: string | null;
  outcome?: string | null;
  startedAt: string | null | undefined;
  rates: RateRow[] | null | undefined;
}

export interface CallChargeResult {
  billable: boolean;
  billed_minutes: number;
  charge: number | null;
  rate_effective_from: string | null;
  skip_reason: string | null;
}

const IST_OFFSET_MS = 330 * 60 * 1000;
const OUTBOUND_NOT_CONNECTED = ['not_connected', 'no_answer', 'busy', 'failed', 'unanswered'];

/** Billed minutes: ceil(duration / increment), 0 for non-positive durations. */
export function computeBilledMinutes(
  durationSec: number | null | undefined,
  incrementSec: number | null | undefined = 60,
): number {
  const duration = typeof durationSec === 'number' ? durationSec : Number(durationSec);
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  const incrementRaw =
    typeof incrementSec === 'number' ? incrementSec : Number(incrementSec);
  const increment =
    Number.isFinite(incrementRaw) && incrementRaw > 0 ? incrementRaw : 60;
  return Math.ceil(duration / increment);
}

/** Asia/Kolkata calendar date (YYYY-MM-DD) for an ISO timestamp, or null. */
export function istDateFromTimestamp(iso: string | null | undefined): string | null {
  if (typeof iso !== 'string' || iso.trim().length === 0) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const ist = new Date(ms + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const month = ist.getUTCMonth() + 1;
  const day = ist.getUTCDate();
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) {
    return null;
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function isValidYmd(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

/** Select the rate row with the greatest effective_from <= callDateIst. */
export function selectRateForCallDate(
  rates: RateRow[] | null | undefined,
  callDateIst: string | null | undefined,
): RateRow | null {
  if (!Array.isArray(rates) || rates.length === 0) return null;
  if (!isValidYmd(callDateIst)) return null;
  let best: RateRow | null = null;
  for (const row of rates) {
    if (row === null || typeof row !== 'object') continue;
    const effectiveFrom = row.effective_from;
    if (!isValidYmd(effectiveFrom)) continue;
    if (effectiveFrom <= callDateIst) {
      if (best === null || effectiveFrom > best.effective_from) {
        best = row;
      }
    }
  }
  return best;
}

/** Compute one call's billable flag, billed minutes and client charge. */
export function computeCallCharge(input: CallChargeInput): CallChargeResult {
  const safe = input ?? ({} as CallChargeInput);
  const duration =
    typeof safe.durationSec === 'number' ? safe.durationSec : Number(safe.durationSec);
  if (!Number.isFinite(duration) || duration <= 0) {
    return {
      billable: false,
      billed_minutes: 0,
      charge: null,
      rate_effective_from: null,
      skip_reason: 'no_duration',
    };
  }

  const direction =
    typeof safe.direction === 'string' ? safe.direction.trim().toLowerCase() : '';
  const outcome =
    typeof safe.outcome === 'string' ? safe.outcome.trim().toLowerCase() : '';
  if (
    direction === 'outbound' &&
    OUTBOUND_NOT_CONNECTED.includes(outcome)
  ) {
    return {
      billable: false,
      billed_minutes: 0,
      charge: null,
      rate_effective_from: null,
      skip_reason: 'outbound_not_connected',
    };
  }

  const callDate = istDateFromTimestamp(safe.startedAt);
  if (callDate === null) {
    return {
      billable: false,
      billed_minutes: computeBilledMinutes(duration, 60),
      charge: null,
      rate_effective_from: null,
      skip_reason: 'invalid_started_at',
    };
  }

  const rate = selectRateForCallDate(safe.rates, callDate);
  if (rate === null) {
    return {
      billable: false,
      billed_minutes: computeBilledMinutes(duration, 60),
      charge: null,
      rate_effective_from: null,
      skip_reason: 'no_rate',
    };
  }

  const rateNumber =
    typeof rate.client_rate_per_min === 'number'
      ? rate.client_rate_per_min
      : Number(rate.client_rate_per_min);
  if (!Number.isFinite(rateNumber)) {
    return {
      billable: false,
      billed_minutes: computeBilledMinutes(duration, 60),
      charge: null,
      rate_effective_from: null,
      skip_reason: 'no_rate',
    };
  }

  const billed = computeBilledMinutes(duration, rate.increment_sec ?? 60);
  const charge = Math.round(billed * rateNumber * 100) / 100;
  return {
    billable: true,
    billed_minutes: billed,
    charge,
    rate_effective_from: rate.effective_from,
    skip_reason: null,
  };
}
