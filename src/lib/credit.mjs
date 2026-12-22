// Pure Phase 8 credit helpers (UI-11, WALLET-01, WALLET-03, WALLET-04).
// Dependency-free: no React, Next, Node, environment reads, console, storage
// or network imports. Every function tolerates malformed input and never
// mutates its arguments. Only client-rate ledger data is handled here.

import { formatRupees } from './format.mjs';

export const HOLD_TO_CONFIRM_MS = 1500;
export const TOAST_MS = 6000;

const INVALID_DISPLAY = '—';
const MAX_AMOUNT = 9999999;
const MAX_REFERENCE_CHARS = 120;
const MAX_NOTE_CHARS = 500;
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._:-]+$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ALERT_LEVELS = ['ok', 'low', 'one_day', 'zero', 'grace', 'unset'];
const WARNING_LEVELS = ['low', 'one_day', 'zero', 'grace'];
const IST_OFFSET_MS = 330 * 60 * 1000;
const VALID_ROLES = ['admin', 'manager', 'agent', 'viewer'];
const NO_USAGE_COPY = 'No usage history yet — there is not enough recent usage to estimate days left.';
const LESS_THAN_ONE_DAY_COPY = 'Less than 1 day of credit left at the recent spend.';
const ZERO_OR_BELOW_COPY = 'Balance is zero or below — calls continue.';

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function toFiniteNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.length === 0) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function toDateMs(value) {
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.length === 0) return null;
    let ms = Date.parse(trimmed);
    if (!Number.isFinite(ms) && /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(trimmed)) {
      ms = Date.parse(trimmed.replace(' ', 'T'));
    }
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

function hasAtMostTwoDecimals(value) {
  if (!Number.isFinite(value)) return false;
  const scaled = value * 100;
  return Math.abs(scaled - Math.round(scaled)) < 1e-6;
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

function istDateFromMs(ms) {
  const shifted = new Date(ms + IST_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function formatIstDayLabel(ymd) {
  if (typeof ymd !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return INVALID_DISPLAY;
  const year = Number(ymd.slice(0, 4));
  const month = Number(ymd.slice(5, 7));
  const day = Number(ymd.slice(8, 10));
  if (month < 1 || month > 12 || day < 1 || day > 31) return INVALID_DISPLAY;
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

function lookup(mapValue, key) {
  if (key === null || key === undefined) return null;
  if (mapValue instanceof Map) {
    return mapValue.has(key) ? mapValue.get(key) : null;
  }
  if (isPlainObject(mapValue) && hasOwn(mapValue, key)) {
    return mapValue[key];
  }
  return null;
}

function profileName(profilesById, createdBy) {
  const profile = lookup(profilesById, createdBy);
  if (!isPlainObject(profile) || typeof profile.full_name !== 'string') return null;
  const trimmed = profile.full_name.trim();
  return trimmed.length > 0 ? trimmed : null;
}

// ---------------------------------------------------------------------------
// Role and capability helpers
// ---------------------------------------------------------------------------

export function creditViewMode(role) {
  if (typeof role !== 'string' || !VALID_ROLES.includes(role)) return null;
  return role;
}

export function canRecordTopup(role) {
  return creditViewMode(role) === 'admin';
}

export function canSeeCreditAlerts(role) {
  const mode = creditViewMode(role);
  return mode === 'admin' || mode === 'manager';
}

export function canSeeCreditGuard(role) {
  const mode = creditViewMode(role);
  return mode === 'admin' || mode === 'manager';
}

export function canSeeCreditLedger(role) {
  const mode = creditViewMode(role);
  return mode === 'admin' || mode === 'manager' || mode === 'viewer';
}

// ---------------------------------------------------------------------------
// Top-up form validation, body building, idempotency and consequence
// ---------------------------------------------------------------------------

function validateFieldInputs(input) {
  const source = isPlainObject(input) ? input : {};
  const errors = {};

  const rawAmount = source.amount;
  const amount =
    typeof rawAmount === 'number'
      ? toFiniteNumber(rawAmount)
      : typeof rawAmount === 'string'
        ? toFiniteNumber(rawAmount)
        : null;
  if (
    amount === null ||
    amount <= 0 ||
    amount > MAX_AMOUNT ||
    !hasAtMostTwoDecimals(amount)
  ) {
    errors.amount = 'Enter an amount greater than 0, up to 9,999,999, with at most 2 decimal places.';
  }

  const rawGst = source.gst_amount;
  const gst =
    typeof rawGst === 'number'
      ? toFiniteNumber(rawGst)
      : typeof rawGst === 'string'
        ? toFiniteNumber(rawGst)
        : null;
  if (
    gst === null ||
    gst < 0 ||
    !hasAtMostTwoDecimals(gst) ||
    (amount !== null && gst > amount)
  ) {
    errors.gst_amount =
      'Enter GST of 0 or more, not more than the amount, with at most 2 decimal places.';
  }

  let reference = '';
  if (typeof source.reference === 'string') {
    reference = source.reference.trim();
  }
  if (reference.length < 1 || reference.length > MAX_REFERENCE_CHARS) {
    errors.reference = 'Enter a reference up to 120 characters.';
  }

  let note = null;
  if (source.note !== undefined && source.note !== null) {
    if (typeof source.note !== 'string') {
      errors.note = 'Enter a note of 500 characters or fewer.';
    } else {
      const trimmedNote = source.note.trim();
      if (trimmedNote.length > MAX_NOTE_CHARS) {
        errors.note = 'Enter a note of 500 characters or fewer.';
      } else {
        note = trimmedNote.length > 0 ? trimmedNote : null;
      }
    }
  }

  const ok = Object.keys(errors).length === 0;
  return {
    ok,
    errors,
    value: ok
      ? {
          amount,
          gst_amount: gst,
          reference,
          note,
        }
      : null,
  };
}

export function validateTopupForm(input) {
  try {
    const result = validateFieldInputs(input);
    return {
      ok: result.ok,
      value: result.value,
      errors: result.errors,
      summary: result.ok ? '' : 'Check the amount, GST and reference and try again.',
    };
  } catch {
    return {
      ok: false,
      value: null,
      errors: { amount: 'Check the form and try again.' },
      summary: 'Check the amount, GST and reference and try again.',
    };
  }
}

function isValidIdempotencyKey(value) {
  return (
    typeof value === 'string' &&
    value.length >= 8 &&
    value.length <= 100 &&
    IDEMPOTENCY_KEY_PATTERN.test(value)
  );
}

/**
 * Build the exact strict wallet-topup body. Accepts a validated value or a
 * raw form state; returns null when any field or the idempotency key is
 * invalid. Never mutates inputs and never includes extra keys.
 */
export function buildWalletTopupBody(value, idempotencyKey) {
  try {
    const source = isPlainObject(value) && isPlainObject(value.value) ? value.value : value;
    const validated = validateFieldInputs(source);
    if (!validated.ok || !validated.value) return null;
    if (typeof idempotencyKey !== 'string') return null;
    const key = idempotencyKey.trim();
    if (!isValidIdempotencyKey(key)) return null;
    return {
      amount: validated.value.amount,
      gst_amount: validated.value.gst_amount,
      reference: validated.value.reference,
      note: validated.value.note,
      idempotency_key: key,
    };
  } catch {
    return null;
  }
}

export function generateIdempotencyKey(randomSource) {
  const tryString = (candidate) => {
    if (typeof candidate === 'string') {
      const trimmed = candidate.trim();
      if (isValidIdempotencyKey(trimmed)) return trimmed;
    }
    return null;
  };

  try {
    if (
      randomSource &&
      typeof randomSource === 'object' &&
      typeof randomSource.randomUUID === 'function'
    ) {
      const candidate = tryString(randomSource.randomUUID());
      if (candidate) return candidate;
    }
    if (typeof randomSource === 'function') {
      const first = randomSource();
      const direct = tryString(first);
      if (direct) return direct;
      if (typeof first === 'number' && Number.isFinite(first)) {
        const chunks = [];
        let current = first;
        for (let i = 0; i < 8; i += 1) {
          if (i > 0) {
            current = randomSource();
            if (typeof current !== 'number' || !Number.isFinite(current)) break;
          }
          const fraction = Math.abs(current - Math.floor(current));
          chunks.push(Math.floor(fraction * 4294967296).toString(36));
        }
        let candidate = `topup-${chunks.join('')}`.replace(/[^A-Za-z0-9._:-]/g, '');
        if (candidate.length < 8) candidate = `${candidate}00000000`;
        candidate = candidate.slice(0, 100);
        if (isValidIdempotencyKey(candidate)) return candidate;
      }
    }
  } catch {
    // Fall through to crypto/fallback sources.
  }

  try {
    if (
      typeof globalThis !== 'undefined' &&
      globalThis.crypto &&
      typeof globalThis.crypto.randomUUID === 'function'
    ) {
      const candidate = tryString(globalThis.crypto.randomUUID());
      if (candidate) return candidate;
    }
  } catch {
    // Fall through to the safe random fallback.
  }

  let fallback = `topup-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 12)}`;
  fallback = fallback.replace(/[^A-Za-z0-9._:-]/g, '').slice(0, 100);
  if (fallback.length < 8) fallback = `${fallback}00000000`.slice(0, 100);
  return fallback;
}

export function buildTopupConsequence(form, currentBalance) {
  try {
    const source = isPlainObject(form) && isPlainObject(form.value) ? form.value : form;
    if (!isPlainObject(source)) return null;
    const amount = toFiniteNumber(source.amount);
    const gst = toFiniteNumber(source.gst_amount);
    const balance = toFiniteNumber(currentBalance);
    if (amount === null || gst === null || balance === null) return null;
    if (!(amount > 0) || amount > MAX_AMOUNT || !hasAtMostTwoDecimals(amount)) return null;
    if (gst < 0 || gst > amount || !hasAtMostTwoDecimals(gst)) return null;
    const newBalance = round2(balance + amount);
    const sentence = `Record a top-up of ${formatRupees(amount)}? GST ${formatRupees(gst)} is recorded and invoiced outside the dashboard; it is not added to the credit balance. The new balance will be ${formatRupees(newBalance)}. Top-up entries cannot be edited or deleted.`;
    return { sentence, newBalance };
  } catch {
    return null;
  }
}

export function mapWalletError(code) {
  const normalised = typeof code === 'string' ? code.trim() : '';
  if (normalised === 'forbidden' || normalised === 'forbidden_actor') {
    return 'Only admins can record a top-up.';
  }
  if (
    normalised === 'invalid_payload' ||
    normalised === 'invalid_request' ||
    normalised === 'invalid_reference' ||
    normalised === 'invalid_amount'
  ) {
    return 'Check the amount, GST and reference and try again.';
  }
  if (normalised === 'network_error') {
    return 'We couldn’t save that. Check your connection and try again. Refresh the charges and top-ups before trying again so a top-up is not recorded twice. If it keeps happening, call support.';
  }
  return 'We couldn’t save that. Try again.';
}

// ---------------------------------------------------------------------------
// Alert state, days-of-credit copy and IST day grouping
// ---------------------------------------------------------------------------

export function walletAlertState(summary, settings) {
  const src = isPlainObject(summary) ? summary : {};
  const alertIn = isPlainObject(src.alert_state) ? src.alert_state : {};
  const settingsIn = isPlainObject(settings) ? settings : {};

  const balance = toFiniteNumber(src.balance);
  const days = toFiniteNumber(src.days_of_credit_left);
  const lowIn =
    alertIn.low_credit_level !== undefined && alertIn.low_credit_level !== null
      ? alertIn.low_credit_level
      : settingsIn.low_balance_amount;
  const graceIn =
    alertIn.negative_grace !== undefined && alertIn.negative_grace !== null
      ? alertIn.negative_grace
      : settingsIn.negative_grace;
  const threshold = toFiniteNumber(lowIn);
  const negativeGrace = toFiniteNumber(graceIn);

  const reached =
    typeof alertIn.reached_grace_limit === 'boolean'
      ? alertIn.reached_grace_limit
      : negativeGrace !== null && balance !== null && balance <= -1 * negativeGrace;

  let level =
    typeof alertIn.level === 'string' && ALERT_LEVELS.includes(alertIn.level)
      ? alertIn.level
      : null;
  if (level === null) {
    if (balance === null) level = 'ok';
    else if (balance <= 0) {
      level = negativeGrace !== null && balance <= -1 * negativeGrace ? 'grace' : 'zero';
    } else if (threshold !== null && balance <= threshold) level = 'low';
    else if (days !== null && days <= 1) level = 'one_day';
    else if (threshold === null) level = 'unset';
    else level = 'ok';
  }

  const balanceText = balance !== null ? formatRupees(balance) : null;
  const thresholdText = threshold !== null ? formatRupees(threshold) : null;

  const lowBase =
    balanceText !== null && thresholdText !== null
      ? `Low credit: ${balanceText} is at or below the low-credit level ${thresholdText}.`
      : 'Low credit: the balance is at or below the low-credit level.';

  let graceLine = 'No negative grace limit is set; alerts repeat while the balance is zero or negative.';
  if (negativeGrace !== null) {
    graceLine = `Negative grace allows the balance to go down to ${formatRupees(-1 * negativeGrace)}; incoming calls pause automatically at that limit.`;
    if (reached) {
      graceLine += ' The balance has reached the negative grace limit. Incoming calls are paused until credits are added.';
    }
  }
  const zeroCopy = `Balance is at or below zero. Calls continue until the negative grace limit is reached. ${graceLine}`;
  const unsetAdminCopy =
    'No low-credit level is set. Set one in Settings to turn on low-credit alerts.';
  const quietCopy = 'No credit alert at current settings.';

  const copy = {
    admin: quietCopy,
    manager: quietCopy,
    viewer: quietCopy,
    agent: quietCopy,
  };
  if (level === 'low') {
    copy.admin = `${lowBase} Add credit with Record a top-up.`;
    copy.manager = `${lowBase} Ask an admin to add credit.`;
    copy.viewer = `${lowBase} Ask an admin to add credit.`;
    copy.agent = `${lowBase} Ask an owner or admin to add credit.`;
  } else if (level === 'one_day') {
    const oneDay = 'About one day of credit left at the recent spend.';
    copy.admin = oneDay;
    copy.manager = oneDay;
    copy.viewer = oneDay;
    copy.agent = oneDay;
  } else if (level === 'zero' || level === 'grace') {
    copy.admin = zeroCopy;
    copy.manager = zeroCopy;
    copy.viewer = zeroCopy;
    copy.agent = zeroCopy;
  } else if (level === 'unset') {
    copy.admin = unsetAdminCopy;
    copy.manager = unsetAdminCopy;
    copy.viewer = quietCopy;
    copy.agent = quietCopy;
  }

  return {
    level,
    threshold,
    negative_grace: negativeGrace,
    reached_grace_limit: reached,
    tone: WARNING_LEVELS.includes(level) ? 'warning' : 'quiet',
    copy,
  };
}

export function formatDaysCredit(value, summary) {
  const src = isPlainObject(summary) ? summary : {};
  const balance = toFiniteNumber(src.balance);
  const n = toFiniteNumber(value);
  const avg = src.average_daily_usage;
  const noHistory = avg === null || (isPlainObject(avg) && toFiniteNumber(avg.amount) !== null && toFiniteNumber(avg.amount) <= 0);

  if (balance !== null && balance < 0) return ZERO_OR_BELOW_COPY;
  if (n === null) return NO_USAGE_COPY;
  if (balance !== null && balance <= 0) {
    if (balance === 0 && noHistory) return NO_USAGE_COPY;
    return ZERO_OR_BELOW_COPY;
  }
  if (n <= 0) return balance !== null && balance > 0 ? LESS_THAN_ONE_DAY_COPY : ZERO_OR_BELOW_COPY;
  if (n < 1) return LESS_THAN_ONE_DAY_COPY;
  return `About ${formatCountDays(n)} of credit left at the recent spend.`;
}

function formatCountDays(value) {
  const n = toFiniteNumber(value);
  if (n === null) return INVALID_DISPLAY;
  return `${String(n)} ${n === 1 ? 'day' : 'days'}`;
}

export function groupUsageByIstDay(usage, callsById) {
  if (!Array.isArray(usage)) return [];
  const buckets = new Map();

  usage.forEach((row, index) => {
    if (!isPlainObject(row)) return;
    if (typeof row.kind === 'string' && row.kind !== 'usage') return;
    const createdMs = toDateMs(row.created_at);
    if (createdMs === null) return;
    const rawAmount = toFiniteNumber(row.amount);
    if (rawAmount === null) return;
    const cents = Math.round(Math.abs(rawAmount) * 100);
    const charge = cents / 100;
    const date = istDateFromMs(createdMs);
    const callId =
      typeof row.call_id === 'string' && row.call_id.trim().length > 0
        ? row.call_id
        : typeof row.call_id === 'number' && Number.isFinite(row.call_id)
          ? String(row.call_id)
          : null;
    const rawCall = callId === null ? null : lookup(callsById, callId);
    let call = null;
    if (isPlainObject(rawCall)) {
      call = {
        id: rawCall.id ?? null,
        started_at: typeof rawCall.started_at === 'string' ? rawCall.started_at : null,
        duration_sec: toFiniteNumber(rawCall.duration_sec),
        billed_minutes: toFiniteNumber(rawCall.billed_minutes),
        charge: toFiniteNumber(rawCall.charge),
        direction: typeof rawCall.direction === 'string' ? rawCall.direction : null,
        outcome: typeof rawCall.outcome === 'string' ? rawCall.outcome : null,
      };
    }
    const entry = {
      id: row.id ?? null,
      kind: 'usage',
      call_id: callId,
      created_at:
        typeof row.created_at === 'string' ? row.created_at : new Date(createdMs).toISOString(),
      date,
      charge,
      amount: charge,
      started_at: call ? call.started_at : null,
      duration_sec: call ? call.duration_sec : null,
      billed_minutes: call ? call.billed_minutes : null,
      direction: call ? call.direction : null,
      outcome: call ? call.outcome : null,
      call,
      call_record_unavailable: callId === null,
      call_details_unavailable: callId !== null && call === null,
    };
    let bucket = buckets.get(date);
    if (!bucket) {
      bucket = { date, label: formatIstDayLabel(date), totalCents: 0, items: [] };
      buckets.set(date, bucket);
    }
    bucket.totalCents += cents;
    bucket.items.push({ entry, createdMs, index });
  });

  const dates = Array.from(buckets.keys()).sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
  return dates.map((date) => {
    const bucket = buckets.get(date);
    bucket.items.sort((a, b) => {
      if (a.createdMs !== b.createdMs) return b.createdMs - a.createdMs;
      return a.index - b.index;
    });
    const calls = bucket.items.map((item) => item.entry);
    return {
      date,
      label: bucket.label,
      total: bucket.totalCents / 100,
      count: calls.length,
      calls,
    };
  });
}

// ---------------------------------------------------------------------------
// Credit view model
// ---------------------------------------------------------------------------

function compareCreatedDesc(a, b) {
  const ta = toDateMs(a.created_at);
  const tb = toDateMs(b.created_at);
  if (ta !== null && tb !== null && ta !== tb) return tb - ta;
  if (ta === null && tb !== null) return 1;
  if (ta !== null && tb === null) return -1;
  const ia = toFiniteNumber(a.id);
  const ib = toFiniteNumber(b.id);
  if (ia !== null && ib !== null && ia !== ib) return ib - ia;
  const sa = String(a.id ?? '');
  const sb = String(b.id ?? '');
  if (sa !== sb) return sa < sb ? 1 : -1;
  return 0;
}

function normaliseTopupRow(row, profilesById) {
  const amount = toFiniteNumber(row.amount);
  if (amount === null) return null;
  const gstRaw = row.gst_amount === undefined || row.gst_amount === null ? 0 : toFiniteNumber(row.gst_amount);
  if (gstRaw === null) return null;
  return {
    id: row.id ?? null,
    kind: 'topup',
    amount,
    gst_amount: gstRaw,
    reference: typeof row.reference === 'string' ? row.reference.trim() : '',
    note: typeof row.note === 'string' ? row.note.trim() : '',
    call_id: row.call_id ?? null,
    created_by: row.created_by ?? null,
    created_at: typeof row.created_at === 'string' ? row.created_at : null,
    recorded_by_name: profileName(profilesById, row.created_by),
  };
}

function normaliseAdjustmentRow(row, profilesById) {
  const amount = toFiniteNumber(row.amount);
  if (amount === null) return null;
  return {
    id: row.id ?? null,
    kind: row.kind === 'refund' ? 'refund' : 'adjustment',
    amount,
    gst_amount: toFiniteNumber(row.gst_amount) ?? 0,
    reference: typeof row.reference === 'string' ? row.reference.trim() : '',
    note: typeof row.note === 'string' ? row.note.trim() : '',
    call_id: row.call_id ?? null,
    created_by: row.created_by ?? null,
    created_at: typeof row.created_at === 'string' ? row.created_at : null,
    recorded_by_name: profileName(profilesById, row.created_by),
  };
}

function normaliseSummary(summary, alert) {
  const src = isPlainObject(summary) ? summary : {};
  const rateRaw = isPlainObject(src.rate_in_force) ? src.rate_in_force : null;
  let rate = null;
  if (rateRaw) {
    const rateValue = toFiniteNumber(rateRaw.client_rate_per_min);
    const increment = toFiniteNumber(rateRaw.increment_sec);
    if (rateValue !== null && increment !== null && typeof rateRaw.effective_from === 'string') {
      rate = {
        client_rate_per_min: rateValue,
        increment_sec: increment,
        effective_from: rateRaw.effective_from,
      };
    }
  }
  const avgRaw = isPlainObject(src.average_daily_usage) ? src.average_daily_usage : null;
  let average = null;
  if (avgRaw) {
    const amount = toFiniteNumber(avgRaw.amount);
    const windowDays = toFiniteNumber(avgRaw.window_days);
    if (amount !== null && windowDays !== null) {
      average = { amount, window_days: windowDays };
    }
  }
  return {
    ok: true,
    balance: toFiniteNumber(src.balance),
    currency: 'INR',
    rate_in_force: rate,
    days_of_credit_left: toFiniteNumber(src.days_of_credit_left),
    average_daily_usage: average,
    alert_state: {
      level: alert.level,
      low_credit_level: alert.threshold,
      negative_grace: alert.negative_grace,
      reached_grace_limit: alert.reached_grace_limit,
    },
  };
}

function emptyViewModel() {
  return {
    role: null,
    summary: normaliseSummary({}, walletAlertState({}, null)),
    alert: walletAlertState({}, null),
    charges_by_day: [],
    per_call_charges: [],
    topups: [],
    adjustments: [],
    has_adjustments: false,
    counts: { days: 0, usage: 0, topups: 0, adjustments: 0 },
    capabilities: {
      record_topup: false,
      see_alerts: false,
      see_guard: false,
      see_ledger: false,
    },
    can_record_topup: false,
    can_see_alerts: false,
    can_see_guard: false,
    can_see_ledger: false,
  };
}

export function buildCreditViewModel(input) {
  try {
    const source = isPlainObject(input) ? input : {};
    const hasRole = typeof source.role === 'string';
    const mode = hasRole ? creditViewMode(source.role) : null;
    const ledgerAllowed = !hasRole || (mode !== null && canSeeCreditLedger(mode));
    const alertsAllowed = !hasRole || (mode !== null && canSeeCreditAlerts(mode));
    const settings = alertsAllowed && isPlainObject(source.settings) ? source.settings : null;
    const summarySource = isPlainObject(source.summary) ? source.summary : {};
    const alert = walletAlertState(summarySource, settings);
    const summary = normaliseSummary(summarySource, alert);

    const entries = Array.isArray(source.entries) ? source.entries : [];
    const usageRows = [];
    const topups = [];
    const adjustments = [];
    if (ledgerAllowed) {
      for (const row of entries) {
        if (!isPlainObject(row)) continue;
        const kind = typeof row.kind === 'string' ? row.kind : '';
        if (kind === 'usage') usageRows.push(row);
        else if (kind === 'topup') {
          const normalised = normaliseTopupRow(row, source.profilesById);
          if (normalised) topups.push(normalised);
        } else if (kind === 'adjustment' || kind === 'refund') {
          const normalised = normaliseAdjustmentRow(row, source.profilesById);
          if (normalised) adjustments.push(normalised);
        }
      }
    }

    const chargesByDay = ledgerAllowed ? groupUsageByIstDay(usageRows, source.callsById) : [];
    const flatUsage = [];
    for (const day of chargesByDay) {
      for (const call of day.calls) flatUsage.push(call);
    }
    flatUsage.sort(compareCreatedDesc);
    const perCallCharges = flatUsage.slice(0, 50);
    topups.sort(compareCreatedDesc);
    const topupRows = topups.slice(0, 50);
    adjustments.sort(compareCreatedDesc);
    const adjustmentRows = adjustments.slice(0, 20);

    const capabilities = {
      record_topup: canRecordTopup(mode),
      see_alerts: canSeeCreditAlerts(mode),
      see_guard: canSeeCreditGuard(mode),
      see_ledger: hasRole ? canSeeCreditLedger(mode) : ledgerAllowed,
    };

    return {
      role: hasRole ? mode : null,
      summary,
      alert,
      charges_by_day: chargesByDay,
      per_call_charges: perCallCharges,
      topups: topupRows,
      adjustments: adjustmentRows,
      has_adjustments: adjustmentRows.length > 0,
      counts: {
        days: chargesByDay.length,
        usage: flatUsage.length,
        topups: topupRows.length,
        adjustments: adjustmentRows.length,
      },
      capabilities,
      can_record_topup: capabilities.record_topup,
      can_see_alerts: capabilities.see_alerts,
      can_see_guard: capabilities.see_guard,
      can_see_ledger: capabilities.see_ledger,
    };
  } catch {
    return emptyViewModel();
  }
}
