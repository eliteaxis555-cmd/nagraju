/**
 * Lead scoring (Phase 3, CALLER-05/PIPE-07, T-3-05).
 *
 * Implements plan section 6 from `settings.scoring` weights and bands,
 * falling back per key to the seeded proposal. Signals are built in a fixed
 * order; spam or do_not_call forces score 0 and band closed after summation;
 * an empty extraction leaves the lead unchanged. The full breakdown carries
 * resolved weights, signals, raw total, clamped score, band and any forced
 * closed reason.
 *
 * Erasable TypeScript only (no Node imports, no env reads, no I/O).
 */

export const DEFAULT_SCORING = {
  weights: {
    house_construction: 45,
    purchase_visit: 50,
    price_or_product_with_series: 30,
    price_or_product_without_series: 20,
    branch_info: 5,
    estimate_required: 20,
    visit_time_given: 15,
    quantity_given: 10,
    talk_time_ge_60s: 10,
    repeat_caller_7d: 10,
  },
  bands: {
    hot_min: 70,
    warm_min: 40,
    cold_min: 1,
    closed: 0,
  },
};

export interface ScoreSignal {
  name: string;
  points: number;
}

export interface LeadScoreInput {
  variables: Record<string, unknown>;
  durationSec: number | null | undefined;
  isRepeatCaller7d: boolean;
  scoring: unknown;
  emptyExtraction: boolean;
}

export interface LeadScoreBreakdown {
  weights: Record<string, number>;
  signals: ScoreSignal[];
  total: number;
  score: number;
  band: string;
  forced_closed_reason: string | null;
}

export interface LeadScoreResult {
  computed: boolean;
  score: number | null;
  band: 'hot' | 'warm' | 'cold' | 'closed' | null;
  signals: ScoreSignal[];
  breakdown: LeadScoreBreakdown | null;
  reason: string | null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function finiteNumberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function resolveWeights(scoring: unknown): Record<string, number> {
  const defaults = DEFAULT_SCORING.weights as Record<string, number>;
  const source =
    isPlainObject(scoring) && isPlainObject(scoring.weights) ? scoring.weights : {};
  const out: Record<string, number> = {};
  for (const key of Object.keys(defaults)) {
    out[key] = finiteNumberOr(source[key], defaults[key]);
  }
  return out;
}

function resolveBands(scoring: unknown): {
  hot_min: number;
  warm_min: number;
  cold_min: number;
  closed: number;
} {
  const defaults = DEFAULT_SCORING.bands;
  const source =
    isPlainObject(scoring) && isPlainObject(scoring.bands) ? scoring.bands : {};
  return {
    hot_min: finiteNumberOr(source.hot_min, defaults.hot_min),
    warm_min: finiteNumberOr(source.warm_min, defaults.warm_min),
    cold_min: finiteNumberOr(source.cold_min, defaults.cold_min),
    closed: finiteNumberOr(source.closed, defaults.closed),
  };
}

/** True only when both dates parse, previous < started, and gap <= 7 days. */
export function isRepeatCallerWithin7Days(
  previousLastCallAt: string | null | undefined,
  callStartedAt: string | null | undefined,
): boolean {
  if (typeof previousLastCallAt !== 'string' || typeof callStartedAt !== 'string') {
    return false;
  }
  const previous = Date.parse(previousLastCallAt);
  const started = Date.parse(callStartedAt);
  if (!Number.isFinite(previous) || !Number.isFinite(started)) return false;
  if (!(previous < started)) return false;
  return previous >= started - 7 * 24 * 60 * 60 * 1000;
}

/** Compute the lead score, band, signals and breakdown for one call. */
export function computeLeadScore(input: LeadScoreInput): LeadScoreResult {
  const safe = input ?? ({} as LeadScoreInput);
  const vars = isPlainObject(safe.variables) ? safe.variables : {};
  const weights = resolveWeights(safe.scoring);
  const bands = resolveBands(safe.scoring);

  const read = (name: string): string => {
    const value = vars[name];
    return typeof value === 'string' ? value.trim().toLowerCase() : '';
  };

  const spam = read('call_outcome') === 'spam';
  const dnc = read('do_not_call') === 'yes';

  if (safe.emptyExtraction === true && !spam && !dnc) {
    return {
      computed: false,
      score: null,
      band: null,
      signals: [],
      breakdown: null,
      reason: 'empty_extraction',
    };
  }

  const signals: ScoreSignal[] = [];
  const intent = read('call_intent');
  if (intent === 'house_construction') {
    signals.push({ name: 'house_construction', points: weights.house_construction });
  } else if (intent === 'purchase_visit') {
    signals.push({ name: 'purchase_visit', points: weights.purchase_visit });
  } else if (intent === 'price_enquiry' || intent === 'product_enquiry') {
    const hasSeries = read('series').length > 0;
    if (hasSeries) {
      signals.push({
        name: 'price_or_product_with_series',
        points: weights.price_or_product_with_series,
      });
    } else {
      signals.push({
        name: 'price_or_product_without_series',
        points: weights.price_or_product_without_series,
      });
    }
  } else if (intent === 'branch_info') {
    signals.push({ name: 'branch_info', points: weights.branch_info });
  }

  if (read('estimate_required') === 'yes') {
    signals.push({ name: 'estimate_required', points: weights.estimate_required });
  }
  if (read('visit_time_text').length > 0) {
    signals.push({ name: 'visit_time_given', points: weights.visit_time_given });
  }
  if (read('quantity_text').length > 0) {
    signals.push({ name: 'quantity_given', points: weights.quantity_given });
  }
  const duration =
    typeof safe.durationSec === 'number' ? safe.durationSec : Number(safe.durationSec);
  if (Number.isFinite(duration) && duration >= 60) {
    signals.push({ name: 'talk_time_ge_60s', points: weights.talk_time_ge_60s });
  }
  if (safe.isRepeatCaller7d === true) {
    signals.push({ name: 'repeat_caller_7d', points: weights.repeat_caller_7d });
  }

  const total = signals.reduce((sum, signal) => sum + signal.points, 0);
  let score: number;
  let band: 'hot' | 'warm' | 'cold' | 'closed';
  let forcedClosedReason: string | null;

  if (spam || dnc) {
    score = 0;
    band = 'closed';
    forcedClosedReason = spam ? 'spam' : 'do_not_call';
  } else {
    score = Math.max(0, Math.min(100, total));
    forcedClosedReason = null;
    if (score >= bands.hot_min) band = 'hot';
    else if (score >= bands.warm_min) band = 'warm';
    else if (score >= bands.cold_min) band = 'cold';
    else band = 'closed';
  }

  const breakdown: LeadScoreBreakdown = {
    weights: { ...weights },
    signals: signals.map((signal) => ({ ...signal })),
    total,
    score,
    band,
    forced_closed_reason: forcedClosedReason,
  };

  return {
    computed: true,
    score,
    band,
    signals: signals.map((signal) => ({ ...signal })),
    breakdown,
    reason: null,
  };
}
