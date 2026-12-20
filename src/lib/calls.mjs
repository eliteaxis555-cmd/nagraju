// Pure call list/review helpers. No React, Node, framework or env imports.
// Filters map to PostgREST predicates for v_calls_masked; IST date bounds
// come from ist.mjs. Nothing here reads or masks caller data in the browser.

import { istDayRangeUtc, isIstDateString } from './ist.mjs';

export const PAGE_SIZE = 50;

export const CALL_INTENTS = [
  'price_enquiry',
  'product_enquiry',
  'branch_info',
  'house_construction',
  'purchase_visit',
  'callback_request',
  'complaint',
  'other',
];

export const CALL_OUTCOMES = [
  'info_given',
  'ticket_created',
  'callback_requested',
  'visit_planned',
  'transferred',
  'message_taken',
  'abandoned',
  'spam',
  'other',
];

export const CALL_SENTIMENTS = ['positive', 'neutral', 'negative'];

export const CALL_PRODUCT_CATEGORIES = [
  'wires',
  'switches',
  'lighting',
  'sanitary_plumbing',
  'fans_appliances',
  'jaguar',
  'other',
  'none',
];

export const CALL_SITE_IN_VIZAG = ['yes', 'no', 'unknown'];

export const CALL_ANSWER_FIELDS = [
  { key: 'intent', label: 'Intent' },
  { key: 'outcome', label: 'Outcome' },
  { key: 'sentiment', label: 'Sentiment' },
  { key: 'urgency', label: 'Urgency' },
  { key: 'language', label: 'Language' },
  { key: 'product_category', label: 'Product category' },
  { key: 'brand', label: 'Brand' },
  { key: 'series', label: 'Series' },
  { key: 'quantity_text', label: 'Quantity' },
  { key: 'site_in_vizag', label: 'In Vizag' },
  { key: 'estimate_required', label: 'Estimate required' },
  { key: 'quoted_items', label: 'Quoted items' },
  { key: 'visit_branch', label: 'Visit branch' },
  { key: 'visit_time_text', label: 'Visit time' },
  { key: 'unanswered_question', label: 'Unanswered question' },
  { key: 'summary', label: 'Summary' },
];

export const EMPTY_CALL_FILTERS = Object.freeze({
  intent: '',
  outcome: '',
  product_category: '',
  brand: '',
  site_in_vizag: '',
  sentiment: '',
  language: '',
  date: '',
  transferred: null,
  flagged: null,
});

// Fixed lightweight list columns. Never add transcript or variables here.
export const CALL_LIST_COLUMNS = [
  'id',
  'interaction_id',
  'contact_id',
  'started_at',
  'duration_sec',
  'charge',
  'phone_e164',
  'intent',
  'outcome',
  'product_category',
  'brand',
  'series',
  'sentiment',
  'language',
  'site_in_vizag',
  'transferred',
  'transfer_answered',
  'review_state',
  'review_flags',
  'starred_for_archive',
  'summary',
  'ticket_id',
];

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function cappedString(value) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, 100);
}

function parseBooleanFilter(value) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const lower = value.trim().toLowerCase();
    if (lower === 'true' || lower === 'yes' || lower === '1') return true;
    if (lower === 'false' || lower === 'no' || lower === '0') return false;
  }
  return null;
}

export function normaliseCallFilters(raw) {
  if (!isPlainObject(raw)) {
    return { ...EMPTY_CALL_FILTERS };
  }

  const intent = cappedString(raw.intent);
  const outcome = cappedString(raw.outcome);
  const productCategory = cappedString(raw.product_category);
  const brand = cappedString(raw.brand);
  const siteInVizag = cappedString(raw.site_in_vizag);
  const sentiment = cappedString(raw.sentiment);
  const language = cappedString(raw.language);
  const date = cappedString(raw.date);

  return {
    intent: CALL_INTENTS.includes(intent) ? intent : '',
    outcome: CALL_OUTCOMES.includes(outcome) ? outcome : '',
    product_category: CALL_PRODUCT_CATEGORIES.includes(productCategory) ? productCategory : '',
    brand,
    site_in_vizag: CALL_SITE_IN_VIZAG.includes(siteInVizag) ? siteInVizag : '',
    sentiment: CALL_SENTIMENTS.includes(sentiment) ? sentiment : '',
    language,
    date: isIstDateString(date) ? date : '',
    transferred: parseBooleanFilter(raw.transferred),
    flagged: parseBooleanFilter(raw.flagged),
  };
}

export function buildCallListQuerySpec(rawFilters) {
  const filters = normaliseCallFilters(rawFilters);
  const columns = [...CALL_LIST_COLUMNS];
  const predicates = [];

  if (filters.intent) {
    predicates.push({ column: 'intent', op: 'eq', value: filters.intent });
  }
  if (filters.outcome) {
    predicates.push({ column: 'outcome', op: 'eq', value: filters.outcome });
  }
  if (filters.product_category) {
    predicates.push({ column: 'product_category', op: 'eq', value: filters.product_category });
  }
  if (filters.brand) {
    predicates.push({ column: 'brand', op: 'ilike', value: '%' + filters.brand + '%' });
  }
  if (filters.site_in_vizag) {
    predicates.push({ column: 'site_in_vizag', op: 'eq', value: filters.site_in_vizag });
  }
  if (filters.sentiment) {
    predicates.push({ column: 'sentiment', op: 'eq', value: filters.sentiment });
  }
  if (filters.language) {
    predicates.push({ column: 'language', op: 'eq', value: filters.language });
  }
  if (filters.transferred !== null) {
    predicates.push({ column: 'transferred', op: 'eq', value: filters.transferred });
  }
  if (filters.flagged === true) {
    predicates.push({ column: 'review_state', op: 'eq', value: 'flagged' });
  } else if (filters.flagged === false) {
    predicates.push({ column: 'review_state', op: 'neq', value: 'flagged' });
  }

  const dateRange = filters.date ? istDayRangeUtc(filters.date) : null;
  if (dateRange) {
    predicates.push({ column: 'started_at', op: 'gte', value: dateRange.fromUtc });
    predicates.push({ column: 'started_at', op: 'lt', value: dateRange.toUtc });
  }

  return {
    columns,
    columnList: columns.join(', '),
    order: { column: 'started_at', ascending: false },
    pageSize: PAGE_SIZE,
    predicates,
    dateRange,
  };
}

export function formatExtractedAnswers(call) {
  const source = isPlainObject(call) ? call : {};
  return CALL_ANSWER_FIELDS.map(({ key, label }) => {
    const raw = source[key];
    const value = raw !== null && raw !== undefined ? String(raw).trim() : '';
    return { key, label, value: value === '' ? '—' : value };
  });
}

function trimmedText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

export function formatTranscriptTurns(transcript) {
  if (!Array.isArray(transcript)) return [];
  const turns = [];
  for (const entry of transcript) {
    if (!isPlainObject(entry)) continue;
    const role = trimmedText(entry.role);
    const en = trimmedText(entry.en_text);
    const indic = trimmedText(entry.indic_text);
    const fallback = trimmedText(entry.text);
    const displayText = en || indic || fallback;
    if (!displayText) continue;
    const secondaryText = en && indic && indic !== en ? indic : '';
    turns.push({
      role: role || 'unknown',
      displayText,
      secondaryText,
    });
  }
  return turns;
}

const INR_FORMATTER = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

export function formatCurrencyINR(value) {
  let numeric = null;
  if (typeof value === 'number') {
    numeric = value;
  } else if (typeof value === 'string' && value.trim() !== '') {
    numeric = Number(value.trim());
  }
  if (numeric === null || !Number.isFinite(numeric)) return '—';
  return INR_FORMATTER.format(numeric);
}

export function buildRecordingRequest(input) {
  if (!isPlainObject(input)) {
    throw new Error('invalid_request');
  }
  const supabaseUrl = trimmedText(input.supabaseUrl);
  const publishableKey = trimmedText(input.publishableKey);
  const accessToken = trimmedText(input.accessToken);
  const callId = trimmedText(input.callId);
  if (!supabaseUrl || !publishableKey || !accessToken || !callId) {
    throw new Error('invalid_request');
  }
  const base = supabaseUrl.replace(/\/+$/, '');
  if (!base) {
    throw new Error('invalid_request');
  }
  return {
    url: base + '/functions/v1/recording-stream?call_id=' + encodeURIComponent(callId),
    headers: {
      apikey: publishableKey,
      Authorization: 'Bearer ' + accessToken,
    },
  };
}
