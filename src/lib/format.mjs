// Pure en-IN display helpers for Phase 8 screens (Credit, Reports).
// Dependency-free: no React, Next, Node, environment reads, console, storage
// or network imports. Inputs are never mutated.

export const IST_TIME_ZONE = 'Asia/Kolkata';

const IST_OFFSET_MS = 330 * 60 * 1000;
const INVALID_DISPLAY = '—';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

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

function toDateValue(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.length === 0) return null;
    let ms = Date.parse(trimmed);
    if (!Number.isFinite(ms) && /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(trimmed)) {
      ms = Date.parse(trimmed.replace(' ', 'T'));
    }
    if (!Number.isFinite(ms)) return null;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

function groupIndian(wholeDigits) {
  if (typeof wholeDigits !== 'string' || wholeDigits.length === 0) return '0';
  if (wholeDigits.length <= 3) return wholeDigits;
  const lastThree = wholeDigits.slice(-3);
  let rest = wholeDigits.slice(0, -3);
  const parts = [];
  while (rest.length > 2) {
    parts.unshift(rest.slice(-2));
    rest = rest.slice(0, -2);
  }
  if (rest.length > 0) parts.unshift(rest);
  return `${parts.join(',')},${lastThree}`;
}

/**
 * en-IN rupee amount: ₹1,04,000; up to two decimals only when paise are
 * non-zero (₹1,234.50); negative values use the warning-form minus sign
 * (−₹1,200). Invalid values render an em dash.
 */
export function formatRupees(value) {
  const n = toFiniteNumber(value);
  if (n === null) return INVALID_DISPLAY;
  const absCents = Math.round(Math.abs(n) * 100);
  if (absCents === 0) return '₹0';
  const negative = n < 0;
  const whole = Math.floor(absCents / 100);
  const paise = absCents % 100;
  const decimalPart = paise === 0 ? '' : `.${String(paise).padStart(2, '0')}`;
  return `${negative ? '−' : ''}₹${groupIndian(String(whole))}${decimalPart}`;
}

function istParts(ms) {
  const shifted = new Date(ms + IST_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  };
}

/** IST date and time: `21 Dec 2026, 4:10 PM`. Invalid → em dash. */
export function formatDateTime(value) {
  const date = toDateValue(value);
  if (!date) return INVALID_DISPLAY;
  const parts = istParts(date.getTime());
  const hour12 = parts.hour % 12 === 0 ? 12 : parts.hour % 12;
  const suffix = parts.hour < 12 ? 'AM' : 'PM';
  return `${parts.day} ${MONTHS[parts.month - 1]} ${parts.year}, ${hour12}:${String(parts.minute).padStart(2, '0')} ${suffix}`;
}

/**
 * Relative time with deterministic `now` injection: `12 min ago`, `just now`,
 * `2 hr ago`, `3 days ago`. Invalid values render an em dash.
 */
export function formatRelativeTime(value, now) {
  const valueDate = toDateValue(value);
  if (!valueDate) return INVALID_DISPLAY;
  const nowDate = now === undefined || now === null ? new Date() : toDateValue(now);
  if (!nowDate) return INVALID_DISPLAY;
  const diffMs = nowDate.getTime() - valueDate.getTime();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 'just now';
  const totalSeconds = Math.floor(diffMs / 1000);
  if (totalSeconds < 60) return 'just now';
  const minutes = Math.floor(totalSeconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? 'day' : 'days'} ago`;
}

/** Duration: `3 min 05 s`, `0 min 45 s`. Invalid or negative → em dash. */
export function formatDuration(value) {
  const n = toFiniteNumber(value);
  if (n === null || n < 0) return INVALID_DISPLAY;
  const totalSeconds = Math.round(n);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes} min ${String(seconds).padStart(2, '0')} s`;
}

/** Request number: `T-0042` (minimum 4 digits). Invalid → em dash. */
export function formatRequestNumber(value) {
  let digits = null;
  if (typeof value === 'number') {
    if (Number.isInteger(value) && value >= 0) digits = String(value);
  } else if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) digits = trimmed;
    else {
      const prefixed = /^T-?(\d+)$/i.exec(trimmed);
      if (prefixed) digits = prefixed[1];
    }
  }
  if (digits === null) return INVALID_DISPLAY;
  const normalised = digits.replace(/^0+(?=\d)/, '');
  return `T-${normalised.padStart(4, '0')}`;
}

/** Share percentage with one decimal: `25.0%`; em dash when total is zero. */
export function formatShare(count, total) {
  const c = toFiniteNumber(count);
  const t = toFiniteNumber(total);
  if (c === null || t === null || c < 0 || t <= 0) return INVALID_DISPLAY;
  const pct = (c / t) * 100;
  if (!Number.isFinite(pct)) return INVALID_DISPLAY;
  return `${pct.toFixed(1)}%`;
}

function pluralUnitSingular(unit) {
  return typeof unit === 'string' ? unit : '';
}

/**
 * Pluralised count: formatCount(1, 'call') → `1 call`; formatCount(3, 'call')
 * → `3 calls`; formatCount(2.4, 'day') → `2.4 days`.
 */
export function formatCount(count, singular, plural) {
  const n = toFiniteNumber(count);
  if (n === null) return INVALID_DISPLAY;
  const rawUnit = pluralUnitSingular(singular);
  if (rawUnit.length === 0) return String(n);
  let pluralUnit;
  if (typeof plural === 'string' && plural.length > 0) {
    pluralUnit = plural;
  } else if (/[^aeiou]y$/i.test(rawUnit)) {
    pluralUnit = `${rawUnit.slice(0, -1)}ies`;
  } else {
    pluralUnit = `${rawUnit}s`;
  }
  const unit = n === 1 ? rawUnit : pluralUnit;
  return `${String(n)} ${unit}`;
}
