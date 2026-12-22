// Pure Phase 8 Reports helpers (UI-12, PIPE-14/15, OPS-03, PRIV-03/06, TICKET-04).
// Dependency-free: no React, Next, Node, environment reads, console, storage
// or network imports. Every export tolerates malformed input and never mutates
// its arguments. Only client-rate aggregate data is handled here.

export const REPORT_CAPACITY_THRESHOLD_PERCENT = 70;
export const LOST_CALL_MAX_BYTES = 5 * 1024 * 1024;
export const TOAST_MS = 6000;

const INVALID_DISPLAY = '—';
const IST_OFFSET_MS = 330 * 60 * 1000;
const VALID_ROLES = ['admin', 'manager', 'agent', 'viewer'];
const REPORT_RANGE_PRESETS_LIST = ['Today', '7 days', '30 days', 'Custom'];
const REPORT_FUNCTION_NAMES = [
  'report-volume',
  'report-intents',
  'report-products',
  'report-outcomes',
  'report-unanswered',
  'report-capacity',
];

export const REPORT_RANGE_PRESETS = Object.freeze([...REPORT_RANGE_PRESETS_LIST]);
export const DEFAULT_REPORT_RANGE = '7 days';

const ACCESS_FULL_ADMIN = Object.freeze({
  full: true,
  limited: false,
  cost: true,
  capacity: true,
  safetyNet: true,
  export: true,
});
const ACCESS_FULL_VIEWER = Object.freeze({
  full: true,
  limited: false,
  cost: true,
  capacity: true,
  safetyNet: false,
  export: true,
});
const ACCESS_LIMITED_AGENT = Object.freeze({
  full: false,
  limited: true,
  cost: false,
  capacity: false,
  safetyNet: false,
  export: true,
});
const ACCESS_NONE = Object.freeze({
  full: false,
  limited: false,
  cost: false,
  capacity: false,
  safetyNet: false,
  export: false,
});

export const REPORT_ACCESS = Object.freeze({
  admin: ACCESS_FULL_ADMIN,
  manager: ACCESS_FULL_ADMIN,
  viewer: ACCESS_FULL_VIEWER,
  agent: ACCESS_LIMITED_AGENT,
});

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

function istDateFromMs(ms) {
  const shifted = new Date(ms + IST_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function parseCalendarDate(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;
  if (month < 1 || month > 12) return null;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const monthLengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day < 1 || day > monthLengths[month - 1]) return null;
  const ms = Date.UTC(year, month - 1, day);
  if (!Number.isFinite(ms)) return null;
  return { text: trimmed, dayNumber: Math.round(ms / 86400000) };
}

function dayNumberToYmd(dayNumber) {
  const date = new Date(dayNumber * 86400000);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Role access helpers
// ---------------------------------------------------------------------------

export function reportAccessFor(role) {
  if (typeof role !== 'string' || !VALID_ROLES.includes(role)) {
    return { ...ACCESS_NONE };
  }
  const entry = REPORT_ACCESS[role];
  return entry ? { ...entry } : { ...ACCESS_NONE };
}

export function canViewReportSection(role, sectionKey) {
  const access = reportAccessFor(role);
  if (!access.full && !access.limited) return false;
  if (typeof sectionKey !== 'string') return false;
  const key = sectionKey.trim();
  if (key.length === 0) return false;
  if (key === 'report-cost' || key === 'cost') return access.cost;
  if (key === 'report-limit' || key === 'report-capacity' || key === 'capacity') {
    return access.capacity;
  }
  if (key === 'safety-net' || key === 'safetyNet' || key.startsWith('safety-')) {
    return access.safetyNet;
  }
  const knownCard =
    REPORT_CHART_CARDS.some((card) => card.id === key) ||
    REPORT_SUPPLEMENTARY_CARDS.some((card) => card.id === key);
  return knownCard;
}

export function canExportReport(role) {
  return reportAccessFor(role).export === true;
}

// ---------------------------------------------------------------------------
// IST calendar-day range helpers
// ---------------------------------------------------------------------------

export function validateReportDateRange(from, to) {
  const fromDate = parseCalendarDate(from);
  const toDate = parseCalendarDate(to);
  if (fromDate === null || toDate === null) {
    return { ok: false, error: 'invalid_date', value: null };
  }
  if (fromDate.dayNumber > toDate.dayNumber) {
    return { ok: false, error: 'from_after_to', value: null };
  }
  return {
    ok: true,
    error: '',
    value: { from: fromDate.text, to: toDate.text },
  };
}

export function resolveReportRange(input) {
  try {
    const source = isPlainObject(input) ? input : {};
    const preset = typeof source.preset === 'string' ? source.preset.trim() : '';
    if (!REPORT_RANGE_PRESETS.includes(preset)) {
      return { ok: false, error: 'invalid_preset', preset, from: null, to: null };
    }
    if (preset === 'Custom') {
      const validated = validateReportDateRange(source.from, source.to);
      if (!validated.ok) {
        return { ok: false, error: validated.error, preset, from: null, to: null };
      }
      return {
        ok: true,
        error: '',
        preset,
        from: validated.value.from,
        to: validated.value.to,
      };
    }
    const rawNow =
      source.now === undefined || source.now === null ? Date.now() : source.now;
    const nowMs = toDateMs(rawNow);
    if (nowMs === null) {
      return { ok: false, error: 'invalid_now', preset, from: null, to: null };
    }
    const today = parseCalendarDate(istDateFromMs(nowMs));
    if (today === null) {
      return { ok: false, error: 'invalid_now', preset, from: null, to: null };
    }
    const offset = preset === 'Today' ? 0 : preset === '7 days' ? 6 : 29;
    return {
      ok: true,
      error: '',
      preset,
      from: dayNumberToYmd(today.dayNumber - offset),
      to: today.text,
    };
  } catch {
    return { ok: false, error: 'invalid_payload', preset: '', from: null, to: null };
  }
}

export function buildReportRequestBodies(from, to) {
  const validated = validateReportDateRange(from, to);
  if (!validated.ok || !validated.value) return null;
  const bodies = {};
  for (const name of REPORT_FUNCTION_NAMES) {
    bodies[name] = { from: validated.value.from, to: validated.value.to };
  }
  return bodies;
}

// ---------------------------------------------------------------------------
// Report card definitions (PDF section 12, exact order)
// ---------------------------------------------------------------------------

export const REPORT_CHART_CARDS = Object.freeze([
  Object.freeze({
    id: 'report-when',
    question: 'When do people call?',
    chartType: 'bars',
    roleGate: 'all',
    requires: null,
    dataSource: 'report-volume',
    hasChartToggle: true,
    toggleLabels: Object.freeze(['Chart', 'Table']),
    tableColumns: Object.freeze(['Hour (IST)', 'Calls']),
    tables: Object.freeze([
      Object.freeze({ key: 'hour', columns: Object.freeze(['Hour (IST)', 'Calls']) }),
      Object.freeze({ key: 'weekday', columns: Object.freeze(['Weekday (IST)', 'Calls']) }),
    ]),
  }),
  Object.freeze({
    id: 'report-intents',
    question: 'What do callers want?',
    chartType: 'bars',
    roleGate: 'all',
    requires: null,
    dataSource: 'report-intents',
    hasChartToggle: true,
    toggleLabels: Object.freeze(['Chart', 'Table']),
    tableColumns: Object.freeze(['Intent', 'Calls', 'Share']),
    tables: Object.freeze([
      Object.freeze({ key: 'intent', columns: Object.freeze(['Intent', 'Calls', 'Share']) }),
    ]),
  }),
  Object.freeze({
    id: 'report-ending',
    question: 'How are calls ending?',
    chartType: 'bars',
    roleGate: 'all',
    requires: null,
    dataSource: 'report-outcomes',
    hasChartToggle: true,
    toggleLabels: Object.freeze(['Chart', 'Table']),
    tableColumns: Object.freeze(['Date', 'Handled by AI', 'Request', 'Handed over to a person', 'Cut off']),
    tables: Object.freeze([
      Object.freeze({
        key: 'day',
        columns: Object.freeze(['Date', 'Handled by AI', 'Request', 'Handed over to a person', 'Cut off']),
      }),
      Object.freeze({ key: 'outcome', columns: Object.freeze(['Outcome', 'Calls', 'Share']) }),
    ]),
  }),
  Object.freeze({
    id: 'report-brands',
    question: 'Which brands and series do callers ask about?',
    chartType: 'table',
    roleGate: 'all',
    requires: null,
    dataSource: 'report-products',
    hasChartToggle: false,
    toggleLabels: Object.freeze(['With bars', 'Plain table']),
    tableColumns: Object.freeze(['Brand', 'Series', 'Product category', 'Calls']),
    tables: Object.freeze([
      Object.freeze({
        key: 'brands',
        columns: Object.freeze(['Brand', 'Series', 'Product category', 'Calls']),
      }),
    ]),
  }),
  Object.freeze({
    id: 'report-estimates',
    question: 'How many estimate requests, in and outside Vizag?',
    chartType: 'number',
    roleGate: 'all',
    requires: null,
    dataSource: 'report-products',
    hasChartToggle: false,
    toggleLabels: Object.freeze(['Numbers', 'Table']),
    tableColumns: Object.freeze(['Site location', 'Calls']),
    tables: Object.freeze([
      Object.freeze({ key: 'location', columns: Object.freeze(['Site location', 'Calls']) }),
    ]),
  }),
  Object.freeze({
    id: 'report-visits',
    question: 'Where do buyers plan to visit?',
    chartType: 'bars',
    roleGate: 'all',
    requires: null,
    dataSource: 'report-products',
    hasChartToggle: true,
    toggleLabels: Object.freeze(['Chart', 'Table']),
    tableColumns: Object.freeze(['Branch', 'Planned visits', 'Share']),
    tables: Object.freeze([
      Object.freeze({ key: 'visit', columns: Object.freeze(['Branch', 'Planned visits', 'Share']) }),
    ]),
  }),
  Object.freeze({
    id: 'report-unanswered',
    question: 'What could the agent not answer?',
    chartType: 'table',
    roleGate: 'all',
    requires: null,
    dataSource: 'report-unanswered',
    hasChartToggle: false,
    toggleLabels: Object.freeze([]),
    tableColumns: Object.freeze(['Question', 'Count', 'Last seen', 'Action']),
    tables: Object.freeze([
      Object.freeze({
        key: 'unanswered',
        columns: Object.freeze(['Question', 'Count', 'Last seen', 'Action']),
      }),
    ]),
  }),
  Object.freeze({
    id: 'report-cost',
    question: 'What does the line cost?',
    chartType: 'line',
    roleGate: 'cost',
    requires: 'cost',
    dataSource: 'report-outcomes',
    hasChartToggle: true,
    toggleLabels: Object.freeze(['Chart', 'Table']),
    tableColumns: Object.freeze(['Date', 'Daily spend (₹)', 'Billed calls', 'Average cost per call (₹)']),
    tables: Object.freeze([
      Object.freeze({
        key: 'cost',
        columns: Object.freeze([
          'Date',
          'Daily spend (₹)',
          'Billed calls',
          'Average cost per call (₹)',
        ]),
      }),
    ]),
  }),
  Object.freeze({
    id: 'report-limit',
    question: 'Are we near the call limit?',
    chartType: 'line',
    roleGate: 'capacity',
    requires: 'capacity',
    dataSource: 'report-capacity',
    hasChartToggle: true,
    toggleLabels: Object.freeze(['Chart', 'Table']),
    tableColumns: Object.freeze(['Date', 'Peak simultaneous calls']),
    tables: Object.freeze([
      Object.freeze({
        key: 'daily_peaks',
        columns: Object.freeze(['Date', 'Peak simultaneous calls']),
      }),
      Object.freeze({
        key: 'weeks',
        columns: Object.freeze([
          'Week (IST)',
          'Peak concurrent',
          'Peak time',
          'Share of limit',
          'Status',
        ]),
      }),
    ]),
  }),
]);

export const REPORT_SUPPLEMENTARY_CARDS = Object.freeze([
  Object.freeze({
    id: 'report-quotes',
    title: 'Quoted prices',
    question: 'What did the agent quote, and did it match the price list?',
    chartType: 'table',
    roleGate: 'all',
    requires: null,
    dataSource: 'report-products',
    tableColumns: Object.freeze([
      'Call',
      'Brand / series',
      'What was quoted',
      'Price list version on call',
      'Review reason',
    ]),
  }),
  Object.freeze({
    id: 'report-aht',
    title: 'Average handling time (AHT)',
    question: 'What is the average handling time?',
    chartType: 'number',
    roleGate: 'all',
    requires: null,
    dataSource: 'report-outcomes',
    tableColumns: Object.freeze(['Metric', 'Value']),
  }),
  Object.freeze({
    id: 'report-sentiment',
    title: 'Sentiment',
    question: 'How did callers feel?',
    chartType: 'table',
    roleGate: 'all',
    requires: null,
    dataSource: 'report-outcomes',
    tableColumns: Object.freeze(['Sentiment', 'Calls', 'Share']),
  }),
  Object.freeze({
    id: 'report-repeat',
    title: 'Repeat callers',
    question: 'How many callers called more than once?',
    chartType: 'number',
    roleGate: 'all',
    requires: null,
    dataSource: 'report-outcomes',
    tableColumns: Object.freeze(['Metric', 'Value']),
  }),
]);

// ---------------------------------------------------------------------------
// Outcome groups, labels and enum humanisation
// ---------------------------------------------------------------------------

export const OUTCOME_GROUP_MAP = Object.freeze({
  info_given: 'handled_by_ai',
  callback_requested: 'handled_by_ai',
  visit_planned: 'handled_by_ai',
  other: 'handled_by_ai',
  unspecified: 'handled_by_ai',
  '': 'handled_by_ai',
  ticket_created: 'request',
  message_taken: 'request',
  transferred: 'handed_over',
  abandoned: 'cut_off',
  spam: 'cut_off',
});

export const OUTCOME_GROUP_LABELS = Object.freeze({
  handled_by_ai: 'Handled by AI',
  request: 'Request',
  handed_over: 'Handed over to a person',
  cut_off: 'Cut off',
});

export const OUTCOME_LABELS = Object.freeze({
  info_given: 'Info given',
  ticket_created: 'Request created',
  callback_requested: 'Callback requested',
  visit_planned: 'Visit planned',
  transferred: 'Handed over to a person',
  message_taken: 'Message taken',
  abandoned: 'Cut off',
  spam: 'Spam',
  other: 'Other',
  unspecified: 'Not recorded',
  '': 'Not recorded',
});

const INTENT_LABELS = Object.freeze({
  branch_info: 'Branch information',
  product_enquiry: 'Product enquiry',
  price_enquiry: 'Price enquiry',
  house_construction: 'House construction',
  purchase_visit: 'Purchase / visit',
  callback_request: 'Callback request',
  complaint: 'Complaint',
  other: 'Other',
  unspecified: 'Not recorded',
  '': 'Not recorded',
});

const VISIT_LABELS = Object.freeze({
  head_office: 'Head office',
  lighting: 'Lighting',
  sanitary_fans_appliances: 'Sanitary, fans & appliances',
  jaguar: 'Jaguar',
  unsure: 'Unsure',
  none: 'Not specified',
  not_specified: 'Not specified',
  unspecified: 'Not specified',
  '': 'Not specified',
});

const SENTIMENT_LABELS = Object.freeze({
  positive: 'Positive',
  neutral: 'Neutral',
  negative: 'Negative',
  unspecified: 'Not recorded',
  '': 'Not recorded',
});

const PRODUCT_CATEGORY_LABELS = Object.freeze({
  wires: 'Wires',
  switches: 'Switches',
  lighting: 'Lighting',
  sanitary_plumbing: 'Sanitary & plumbing',
  fans_appliances: 'Fans & appliances',
  jaguar: 'Jaguar',
  other: 'Other',
  none: 'Not specified',
  unspecified: 'Not specified',
  '': 'Not specified',
});

export function outcomeGroupFor(outcome) {
  const key = typeof outcome === 'string' ? outcome.trim() : '';
  if (hasOwn(OUTCOME_GROUP_MAP, key)) return OUTCOME_GROUP_MAP[key];
  return 'handled_by_ai';
}

function humanizeFallback(raw, kind) {
  if (kind === 'visit') return raw;
  const spaced = raw.replace(/[_-]+/g, ' ').trim();
  if (spaced.length === 0) return raw;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function humanizeEnum(value, kind) {
  if (typeof value !== 'string') return '';
  const raw = value.trim();
  const normalisedKind = typeof kind === 'string' ? kind.trim().toLowerCase() : '';
  const maps = {
    intent: INTENT_LABELS,
    visit: VISIT_LABELS,
    outcome: OUTCOME_LABELS,
    sentiment: SENTIMENT_LABELS,
    product: PRODUCT_CATEGORY_LABELS,
    category: PRODUCT_CATEGORY_LABELS,
  };
  if (raw.length === 0) {
    if (normalisedKind === 'visit' || normalisedKind === 'product' || normalisedKind === 'category') {
      return 'Not specified';
    }
    if (normalisedKind === 'intent' || normalisedKind === 'outcome' || normalisedKind === 'sentiment') {
      return 'Not recorded';
    }
    return '';
  }
  const direct = maps[normalisedKind];
  if (direct) {
    return hasOwn(direct, raw) ? direct[raw] : humanizeFallback(raw, normalisedKind);
  }
  for (const key of ['outcome', 'intent', 'visit', 'sentiment', 'product']) {
    const table = maps[key];
    if (hasOwn(table, raw)) return table[raw];
  }
  return humanizeFallback(raw, '');
}

// ---------------------------------------------------------------------------
// Capacity status and AHT
// ---------------------------------------------------------------------------

export function capacityStatus(peak, limit) {
  const thresholdPercent = REPORT_CAPACITY_THRESHOLD_PERCENT;
  const limitValue = toFiniteNumber(limit);
  const peakValueRaw = toFiniteNumber(peak);
  if (limitValue === null || limitValue <= 0) {
    return {
      status: 'unconfigured',
      label: 'Limit not configured',
      tone: 'neutral',
      thresholdPercent,
      threshold_percent: thresholdPercent,
      thresholdValue: null,
      threshold: null,
    };
  }
  const thresholdValue = Math.round(limitValue * 0.7 * 100) / 100;
  const peakValue = peakValueRaw === null || peakValueRaw < 0 ? 0 : peakValueRaw;
  if (peakValue >= limitValue - 1e-9) {
    return {
      status: 'at_limit',
      label: 'Reached call limit',
      tone: 'danger',
      thresholdPercent,
      threshold_percent: thresholdPercent,
      thresholdValue,
      threshold: thresholdValue,
    };
  }
  if (peakValue >= thresholdValue - 1e-9) {
    return {
      status: 'near',
      label: 'At or above 70% of limit',
      tone: 'warning',
      thresholdPercent,
      threshold_percent: thresholdPercent,
      thresholdValue,
      threshold: thresholdValue,
    };
  }
  return {
    status: 'within',
    label: 'Within threshold',
    tone: 'success',
    thresholdPercent,
    threshold_percent: thresholdPercent,
    thresholdValue,
    threshold: thresholdValue,
  };
}

export function formatAht(sec) {
  const n = toFiniteNumber(sec);
  if (n === null || n < 0) return INVALID_DISPLAY;
  const totalSeconds = Math.round(n);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes} min ${String(seconds).padStart(2, '0')} s`;
}

// ---------------------------------------------------------------------------
// CSV building and client-side export (RFC 4180 + formula-injection guard)
// ---------------------------------------------------------------------------

export function csvCell(value) {
  let raw;
  if (value === null || value === undefined) raw = '';
  else if (typeof value === 'string') raw = value;
  else if (typeof value === 'number') raw = Number.isFinite(value) ? String(value) : '';
  else if (typeof value === 'boolean') raw = value ? 'true' : 'false';
  else raw = '';
  const trimmed = raw.trim();
  let guarded = raw;
  if (trimmed.length > 0 && /^[=+\-@]/.test(trimmed)) guarded = `'${raw}`;
  if (/[",\r\n]/.test(guarded)) return `"${guarded.replace(/"/g, '""')}"`;
  return guarded;
}

function normaliseColumn(column, index) {
  if (typeof column === 'string') {
    return { key: column, label: column, index, value: null };
  }
  if (isPlainObject(column)) {
    const key = typeof column.key === 'string' ? column.key : '';
    const label = typeof column.label === 'string' ? column.label : key;
    return {
      key,
      label,
      index,
      value: typeof column.value === 'function' ? column.value : null,
    };
  }
  return { key: '', label: '', index, value: null };
}

export function buildCsv(columns, rows) {
  if (!Array.isArray(columns)) return '';
  const specs = columns.map(normaliseColumn);
  const lines = [specs.map((spec) => csvCell(spec.label)).join(',')];
  const rowList = Array.isArray(rows) ? rows : [];
  for (const row of rowList) {
    const cells = specs.map((spec) => {
      let value = '';
      if (spec.value) {
        try {
          value = spec.value(row);
        } catch {
          value = '';
        }
      } else if (Array.isArray(row)) {
        value = row[spec.index];
      } else if (isPlainObject(row) && spec.key && hasOwn(row, spec.key)) {
        value = row[spec.key];
      } else {
        value = '';
      }
      return csvCell(value);
    });
    lines.push(cells.join(','));
  }
  return lines.join('\r\n');
}

export function exportCsv(filename, columns, rows, env) {
  try {
    const csv = buildCsv(columns, rows);
    const source = isPlainObject(env) ? env : {};
    const BlobCtor =
      typeof source.Blob === 'function'
        ? source.Blob
        : typeof globalThis !== 'undefined'
          ? globalThis.Blob
          : undefined;
    const URLObj =
      source.URL && typeof source.URL.createObjectURL === 'function'
        ? source.URL
        : typeof globalThis !== 'undefined'
          ? globalThis.URL
          : undefined;
    const doc =
      source.document && typeof source.document.createElement === 'function'
        ? source.document
        : typeof globalThis !== 'undefined'
          ? globalThis.document
          : undefined;
    if (typeof BlobCtor !== 'function' || !URLObj || !doc) return false;
    const name =
      typeof filename === 'string' && filename.trim().length > 0
        ? filename.trim()
        : 'report.csv';
    const blob = new BlobCtor([csv], { type: 'text/csv;charset=utf-8' });
    const url = URLObj.createObjectURL(blob);
    if (typeof url !== 'string' || url.length === 0) return false;
    let revoked = false;
    const revoke = () => {
      if (!revoked && typeof URLObj.revokeObjectURL === 'function') {
        revoked = true;
        URLObj.revokeObjectURL(url);
      }
    };
    try {
      const anchor = doc.createElement('a');
      if (!anchor) {
        revoke();
        return false;
      }
      if ('href' in anchor) anchor.href = url;
      else if (typeof anchor.setAttribute === 'function') anchor.setAttribute('href', url);
      if ('download' in anchor) anchor.download = name;
      else if (typeof anchor.setAttribute === 'function') anchor.setAttribute('download', name);
      if (anchor.style) anchor.style.display = 'none';
      const body = doc.body;
      if (body && typeof body.appendChild === 'function') body.appendChild(anchor);
      if (typeof anchor.click !== 'function') {
        revoke();
        return false;
      }
      anchor.click();
      if (body && typeof body.removeChild === 'function') {
        try {
          body.removeChild(anchor);
        } catch {
          // Removal after the click is best-effort only.
        }
      }
      return true;
    } finally {
      revoke();
    }
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Lost-call fallback upload helpers
// ---------------------------------------------------------------------------

const LOST_CALL_FILE_ERROR = 'Choose a non-empty CSV file up to 5 MB.';

function utf8ByteLength(text) {
  let bytes = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      const next = index + 1 < text.length ? text.charCodeAt(index + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        index += 1;
      } else {
        bytes += 3;
      }
    } else bytes += 3;
  }
  return bytes;
}

export function validateLostCallFile(file) {
  if (file === null || typeof file !== 'object') {
    return { ok: false, error: LOST_CALL_FILE_ERROR };
  }
  const name = typeof file.name === 'string' ? file.name.trim() : '';
  const type =
    typeof file.type === 'string' ? file.type.trim().toLowerCase() : '';
  const size = file.size;
  const hasCsvName = name.length > 0 && name.toLowerCase().endsWith('.csv');
  const hasCsvType = type === 'text/csv' || type.startsWith('text/csv;');
  if (name.length === 0 || (!hasCsvName && !hasCsvType)) {
    return { ok: false, error: LOST_CALL_FILE_ERROR };
  }
  if (typeof size !== 'number' || !Number.isFinite(size) || size <= 0 || size > LOST_CALL_MAX_BYTES) {
    return { ok: false, error: LOST_CALL_FILE_ERROR };
  }
  return { ok: true, error: '' };
}

export function buildLostCallImportBody(csvText) {
  if (typeof csvText !== 'string') return null;
  const trimmed = csvText.trim();
  if (trimmed.length === 0) return null;
  if (utf8ByteLength(trimmed) > LOST_CALL_MAX_BYTES) return null;
  return { csv_text: trimmed };
}

export function lostCallImportResultCopy(result) {
  const source = isPlainObject(result) ? result : {};
  const count = (value) => {
    const n = toFiniteNumber(value);
    if (n === null || n < 0) return 0;
    return Math.trunc(n);
  };
  const rows_received = count(source.rows_received);
  const matched_existing_calls = count(source.matched_existing_calls);
  const missed_calls_created = count(source.missed_calls_created);
  const followups_created = count(source.followups_created);
  const duplicates_skipped = count(source.duplicates_skipped);
  const invalid_rows = count(source.invalid_rows);
  const warning = invalid_rows > 0 || followups_created === 0;
  const base = `Lost-call report processed: ${rows_received} rows received, ${matched_existing_calls} matched existing calls, ${missed_calls_created} missed calls created, ${followups_created} missed-call callbacks created, ${duplicates_skipped} duplicates skipped, ${invalid_rows} invalid rows ignored.`;
  const warningLine =
    "Check the report covers the phone line's number and the intended week.";
  const text = warning ? `${base} ${warningLine}` : base;
  return {
    tone: warning ? 'warning' : 'success',
    warning,
    text,
    message: text,
  };
}

export function buildManualExportBody() {
  return { action: 'manual' };
}

export function canEditPriceList(role) {
  return role === 'admin' || role === 'manager';
}

// ---------------------------------------------------------------------------
// Safe error mapping
// ---------------------------------------------------------------------------

export function reportErrorMessage(code) {
  const normalised = typeof code === 'string' ? code.trim() : '';
  if (normalised === 'forbidden' || normalised === 'forbidden_actor') {
    return 'You don’t have permission to view this report.';
  }
  if (normalised === 'invalid_range') {
    return 'Choose a valid date range with From on or before To.';
  }
  return 'We couldn’t load this. Check your connection and try again.';
}

export function mapLostCallError(code) {
  const normalised = typeof code === 'string' ? code.trim() : '';
  if (normalised === 'invalid_file' || normalised === 'too_large') {
    return LOST_CALL_FILE_ERROR;
  }
  if (normalised === 'parse_failed' || normalised === 'invalid_payload') {
    return "Couldn’t process that report. Check it is the provider's CSV call report and try again.";
  }
  if (normalised === 'forbidden' || normalised === 'forbidden_actor') {
    return 'You don’t have permission to upload call reports.';
  }
  return 'We couldn’t save that. Check your connection and try again. If it keeps happening, call support.';
}

export function mapBackupError(code) {
  const normalised = typeof code === 'string' ? code.trim() : '';
  if (normalised === 'forbidden' || normalised === 'forbidden_actor') {
    return 'You don’t have permission to create backups.';
  }
  if (normalised === 'not_configured') {
    return 'Backup storage is not configured.';
  }
  if (normalised === 'email_not_configured') {
    return 'The backup was not created because the email sender is not configured.';
  }
  return 'We couldn’t save that. Check your connection and try again. If it keeps happening, call support.';
}

export function mismatchReasonLabel(reason) {
  const normalised = typeof reason === 'string' ? reason.trim() : '';
  if (normalised === 'quoted_amount_not_published') {
    return 'Quoted amount not in the price list';
  }
  if (normalised === 'quoted_item_unconfirmed_or_unitless') {
    return 'Quoted item unconfirmed or has no unit';
  }
  return 'Quoted price needs review';
}
