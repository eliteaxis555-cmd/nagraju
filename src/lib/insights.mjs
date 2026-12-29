// Pure date-range + call-analytics helpers for Overview and Calls.
// No React, Node, framework or env imports.
import { isIstDateString, istDayRangeUtc, toIstDateString } from './ist.mjs';

export const DATE_PRESETS = Object.freeze(['Today', 'Yesterday', 'All', 'Custom']);

const DAY_MS = 24 * 60 * 60 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function parseYmd(value) {
  if (!isIstDateString(value)) return null;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(ms) ? ms : null;
}

function ymdFromMs(ms) {
  if (!Number.isFinite(ms)) return '';
  return new Date(ms).toISOString().slice(0, 10);
}

export function istDayKey(now = new Date(), offsetDays = 0) {
  const today = toIstDateString(now);
  const todayMs = parseYmd(today);
  if (todayMs === null) return '';
  return ymdFromMs(todayMs - offsetDays * DAY_MS);
}

export function formatDateLabel(ymd) {
  if (typeof ymd !== 'string') return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!match) return ymd;
  const month = MONTHS[Number(match[2]) - 1] || '';
  return `${Number(match[3])} ${month} ${match[1]}`.trim();
}

export function formatShortDate(ymd) {
  if (typeof ymd !== 'string') return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!match) return ymd;
  const month = MONTHS[Number(match[2]) - 1] || '';
  return `${Number(match[3])} ${month}`.trim();
}

export function formatWeekday(ymd) {
  const ms = parseYmd(ymd);
  if (ms === null) return '';
  return WEEKDAYS[new Date(ms).getUTCDay()] || '';
}

// Resolves a UI preset into an IST calendar date (YYYY-MM-DD) and UTC bounds.
// `date` is empty for All. Custom requires a valid YYYY-MM-DD date.
export function resolveDateSelection(input = {}) {
  const source = input && typeof input === 'object' ? input : {};
  const now = source.now === undefined || source.now === null ? new Date() : source.now;
  const today = istDayKey(now, 0);
  const requested = typeof source.preset === 'string' ? source.preset.trim() : '';
  const preset = DATE_PRESETS.includes(requested) ? requested : 'Today';

  if (preset === 'All') {
    return {
      ok: true,
      error: '',
      preset: 'All',
      date: '',
      label: 'All time',
      shortLabel: 'All',
      range: null,
    };
  }

  let date = today;
  let label = 'Today';
  let shortLabel = 'Today';
  if (preset === 'Yesterday') {
    date = istDayKey(now, 1);
    label = 'Yesterday';
    shortLabel = 'Yesterday';
  } else if (preset === 'Custom') {
    const custom = typeof source.date === 'string' ? source.date.trim() : '';
    if (!isIstDateString(custom)) {
      return {
        ok: false,
        error: 'Choose a valid date.',
        preset: 'Custom',
        date: '',
        label: 'Custom date',
        shortLabel: 'Custom',
        range: null,
      };
    }
    date = custom;
    label = formatDateLabel(custom);
    shortLabel = formatShortDate(custom);
  }

  const range = istDayRangeUtc(date);
  return {
    ok: Boolean(date && range),
    error: date && range ? '' : 'Choose a valid date.',
    preset,
    date,
    label,
    shortLabel,
    range,
  };
}

export function callDateKey(row) {
  if (!row || typeof row !== 'object') return '';
  const key = toIstDateString(row.started_at);
  return key || '';
}

export function filterInboundCallsForSelection(rows, selection) {
  const list = Array.isArray(rows) ? rows : [];
  const inbound = list.filter((row) => row && typeof row === 'object' && row.direction !== 'outbound');
  if (!selection || !selection.date) return inbound;
  return inbound.filter((row) => callDateKey(row) === selection.date);
}

export function isTransferredCall(row) {
  if (!row || typeof row !== 'object') return false;
  return row.transferred === true || row.outcome === 'transferred';
}

export function isMissedCall(row) {
  if (!row || typeof row !== 'object') return false;
  return row.outcome === 'abandoned';
}

export function isProductCall(row) {
  if (!row || typeof row !== 'object') return false;
  const category = typeof row.product_category === 'string' ? row.product_category.trim() : '';
  if (category && category !== 'none') return true;
  const intent = typeof row.intent === 'string' ? row.intent.trim() : '';
  return intent === 'product_enquiry' || intent === 'price_enquiry' || intent === 'house_construction';
}

export function isPersonalCall(row) {
  if (!row || typeof row !== 'object') return false;
  const category = typeof row.product_category === 'string' ? row.product_category.trim() : '';
  const hasProductCategory = Boolean(category && category !== 'none');
  const transferred = isTransferredCall(row);
  // A transferred product/business call belongs to transfers, not personal calls.
  if (transferred && hasProductCategory) return false;
  const summary = typeof row.summary === 'string' ? row.summary : '';
  const lower = summary.toLowerCase();
  if (/whatsapp\s*call|whatsapp\s+call|personal\s+(matter|call|enquiry)|friend|relative/.test(lower)) {
    return true;
  }
  const intent = typeof row.intent === 'string' ? row.intent.trim() : '';
  if (
    !transferred &&
    intent === 'callback_request' &&
    !hasProductCategory &&
    /(nagaraj|nataraj|manager|person|human)/.test(lower)
  ) {
    return true;
  }
  return false;
}

export function summariseCalls(rows) {
  const list = Array.isArray(rows)
    ? rows.filter((row) => row && typeof row === 'object' && row.direction !== 'outbound')
    : [];
  const summary = {
    total: list.length,
    transferred: 0,
    personal: 0,
    product: 0,
    missed: 0,
    other: 0,
    avgDurationSec: 0,
  };
  let durationSum = 0;
  let durationCount = 0;
  for (const row of list) {
    const transferred = isTransferredCall(row);
    const personal = isPersonalCall(row);
    const product = isProductCall(row);
    const missed = isMissedCall(row);
    if (transferred) summary.transferred += 1;
    if (personal) summary.personal += 1;
    if (product) summary.product += 1;
    if (missed) summary.missed += 1;
    if (!transferred && !personal && !product && !missed) summary.other += 1;
    const duration = Number(row.duration_sec);
    if (Number.isFinite(duration) && duration >= 0) {
      durationSum += duration;
      durationCount += 1;
    }
  }
  summary.avgDurationSec = durationCount > 0 ? Math.round(durationSum / durationCount) : 0;
  return summary;
}

function daySummaryRow(dateKey, rows) {
  const summary = summariseCalls(rows);
  return {
    key: dateKey,
    date: dateKey,
    label: formatDateLabel(dateKey),
    shortLabel: formatShortDate(dateKey),
    weekday: formatWeekday(dateKey),
    total: summary.total,
    transferred: summary.transferred,
    personal: summary.personal,
    product: summary.product,
    missed: summary.missed,
    other: summary.other,
  };
}

// Daily breakdown:
// - All: every date that has calls, newest first (capped at maxDays).
// - single date: `days` calendar days ending on that date, oldest to newest.
export function buildDailyBreakdown(rows, options = {}) {
  const source = options && typeof options === 'object' ? options : {};
  const list = Array.isArray(rows)
    ? rows.filter((row) => row && typeof row === 'object' && row.direction !== 'outbound')
    : [];
  const anchor = isIstDateString(source.date) ? source.date : '';
  const maxDays = Number.isInteger(source.maxDays) && source.maxDays > 0 ? source.maxDays : 30;
  const days = Number.isInteger(source.days) && source.days > 0 ? source.days : 7;
  const byDay = new Map();
  for (const row of list) {
    const key = callDateKey(row);
    if (!key) continue;
    if (!byDay.has(key)) byDay.set(key, []);
    byDay.get(key).push(row);
  }
  if (!anchor) {
    return Array.from(byDay.keys())
      .sort((a, b) => (a < b ? 1 : a > b ? -1 : 0))
      .slice(0, maxDays)
      .map((key) => daySummaryRow(key, byDay.get(key) || []));
  }
  const anchorMs = parseYmd(anchor);
  if (anchorMs === null) return [];
  const result = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const key = ymdFromMs(anchorMs - offset * DAY_MS);
    result.push(daySummaryRow(key, byDay.get(key) || []));
  }
  return result;
}

export function previousDayCount(rows, dateKey) {
  const dateMs = parseYmd(dateKey);
  if (dateMs === null) return 0;
  const previousKey = ymdFromMs(dateMs - DAY_MS);
  return filterInboundCallsForSelection(rows, { date: previousKey }).length;
}
