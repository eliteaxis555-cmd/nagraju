// Pure browser-side Phase 6 editor helpers: catalog CSV parsing, form
// validation, hours/holiday/staff/settings bounds, change-field detection and
// the out-of-date banner rule. No imports, no environment reads, no network,
// no storage and no logging. Server handlers and SQL remain authoritative;
// these helpers only mirror bounds to improve the editing experience.

export const CATALOG_CATEGORIES = Object.freeze([
  'wires',
  'switches',
  'lighting',
  'sanitary_plumbing',
  'fans_appliances',
  'jaguar',
  'other',
]);

export const DAY_LABELS = Object.freeze([
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
]);

export const SCORING_WEIGHT_KEYS = Object.freeze([
  'house_construction',
  'purchase_visit',
  'price_or_product_with_series',
  'price_or_product_without_series',
  'branch_info',
  'estimate_required',
  'visit_time_given',
  'quantity_given',
  'talk_time_ge_60s',
  'repeat_caller_7d',
]);

export const SCORING_WEIGHT_LABELS = Object.freeze({
  house_construction: 'House construction',
  purchase_visit: 'Purchase visit',
  price_or_product_with_series: 'Price or product enquiry with series',
  price_or_product_without_series: 'Price or product enquiry without series',
  branch_info: 'Branch information',
  estimate_required: 'Estimate required',
  visit_time_given: 'Visit time given',
  quantity_given: 'Quantity given',
  talk_time_ge_60s: 'Talk time 60 seconds or more',
  repeat_caller_7d: 'Repeat caller within 7 days',
});

export const SCORING_BAND_KEYS = Object.freeze([
  'closed',
  'cold_min',
  'warm_min',
  'hot_min',
]);

export const SCORING_BAND_LABELS = Object.freeze({
  closed: 'Closed (below cold minimum)',
  cold_min: 'Cold minimum',
  warm_min: 'Warm minimum',
  hot_min: 'Hot minimum',
});

export const SCORING_SEED_WEIGHTS = Object.freeze({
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
});

export const SCORING_SEED_BANDS = Object.freeze({
  hot_min: 70,
  warm_min: 40,
  cold_min: 1,
  closed: 0,
});

export const SLA_PRIORITY_KEYS = Object.freeze(['urgent', 'high', 'normal', 'low']);

export const SLA_PRIORITY_LABELS = Object.freeze({
  urgent: 'Urgent',
  high: 'High',
  normal: 'Normal',
  low: 'Low',
});

export const OUT_OF_DATE_MESSAGE = 'Agent knowledge is out of date';

const CSV_FIELDS = Object.freeze([
  'category',
  'brand',
  'series',
  'price',
  'price_unit',
  'price_approx',
  'pack_sizes',
  'recommended',
  'on_request',
  'notes',
  'needs_confirmation',
]);

const CSV_REQUIRED_FIELDS = Object.freeze(['category', 'brand']);

const CATALOG_ALLOWED_FIELDS = Object.freeze([
  'category',
  'brand',
  'series',
  'price',
  'price_unit',
  'price_approx',
  'pack_sizes',
  'recommended',
  'on_request',
  'notes',
  'needs_confirmation',
  'active',
]);

const CATALOG_CHANGE_FIELDS = Object.freeze([
  'category',
  'brand',
  'series',
  'price',
  'price_unit',
  'price_approx',
  'pack_sizes',
  'recommended',
  'on_request',
  'notes',
  'needs_confirmation',
  'active',
]);

const BRANCH_ALLOWED_FIELDS = Object.freeze([
  'code',
  'name',
  'sells',
  'phone_e164',
  'address',
  'landmark',
  'hours',
  'is_head_office',
  'needs_confirmation',
  'active',
  'sort',
]);

const STAFF_ALLOWED_FIELDS = Object.freeze([
  'name',
  'department',
  'phone_e164',
  'days',
  'from_time',
  'to_time',
  'rank',
  'active',
]);

const E164_RE = /^\+[1-9]\d{7,14}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TIME_RE = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasKey(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

function parseFiniteNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const text = value.trim();
    if (text === '') return null;
    const parsed = Number(text);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function parseIntegerStrict(value) {
  const parsed = parseFiniteNumber(value);
  if (parsed === null || !Number.isInteger(parsed)) return null;
  return parsed;
}

function parseTimeHoursMinutes(value) {
  if (typeof value !== 'string') return null;
  const match = TIME_RE.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = match[3] === undefined ? 0 : Number(match[3]);
  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(minutes) ||
    !Number.isFinite(seconds) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59 ||
    seconds < 0 ||
    seconds > 59
  ) {
    return null;
  }
  return { hours, minutes, seconds };
}

function normaliseTimeString(value) {
  const parts = parseTimeHoursMinutes(value);
  if (parts === null) return null;
  return `${pad2(parts.hours)}:${pad2(parts.minutes)}`;
}

function parseCsvBoolean(value) {
  if (typeof value === 'boolean') return value;
  if (typeof value !== 'string') return null;
  const text = value.trim().toLowerCase();
  if (text === 'true' || text === 'yes' || text === '1') return true;
  if (text === 'false' || text === 'no' || text === '0') return false;
  return null;
}

function parseFormBoolean(value, fallback) {
  if (value === undefined || value === null) return fallback;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (value === 1) return true;
    if (value === 0) return false;
    return null;
  }
  if (typeof value === 'string') {
    const text = value.trim().toLowerCase();
    if (text === 'true' || text === '1' || text === 'on' || text === 'yes') return true;
    if (text === 'false' || text === '0' || text === 'off' || text === 'no') return false;
    return null;
  }
  return null;
}

function isRealDateString(value) {
  if (typeof value !== 'string') return false;
  const match = DATE_RE.exec(value.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const probe = new Date(Date.UTC(2000, month - 1, day));
  probe.setUTCFullYear(year);
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

function splitTextList(value) {
  if (Array.isArray(value)) {
    const items = [];
    for (const item of value) {
      if (typeof item === 'string') {
        const text = item.trim();
        if (text !== '') items.push(text);
      } else if (typeof item === 'number' && Number.isFinite(item)) {
        items.push(String(item));
      } else {
        return null;
      }
    }
    return items;
  }
  if (typeof value === 'string') {
    return value
      .split(/[\n,;]+/)
      .map((item) => item.trim())
      .filter((item) => item !== '');
  }
  return null;
}

function failure(errors) {
  const list = Array.isArray(errors) && errors.length > 0 ? errors : ['Invalid input'];
  return { ok: false, error: list[0], errors: list };
}

function rejectUnknownFields(object, allowed, errors) {
  for (const key of Object.keys(object)) {
    if (!allowed.includes(key)) errors.push(`Unknown field: ${key}`);
  }
}

function parseOptionalString(value, label, errors, maxLength) {
  if (value === undefined || value === null) return { ok: true, value: null };
  if (typeof value !== 'string') {
    errors.push(`${label} must be text`);
    return { ok: false, value: null };
  }
  const text = value.trim();
  if (text === '') return { ok: true, value: null };
  if (typeof maxLength === 'number' && text.length > maxLength) {
    errors.push(`${label} must be ${maxLength} characters or fewer`);
    return { ok: false, value: null };
  }
  return { ok: true, value: text };
}

function parseBooleanField(object, key, isCreate, createDefault, errors, label) {
  if (!hasKey(object, key)) {
    return isCreate ? { include: true, value: createDefault } : { include: false, value: undefined };
  }
  const raw = object[key];
  if (raw === undefined || raw === null) {
    return isCreate ? { include: true, value: createDefault } : { include: false, value: undefined };
  }
  if (typeof raw !== 'boolean') {
    errors.push(`${label} must be true or false`);
    return { include: false, value: undefined };
  }
  return { include: true, value: raw };
}

function parseVersionNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const text = value.trim();
    if (text === '') return null;
    const parsed = Number(text);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Catalog CSV parsing
// ---------------------------------------------------------------------------

function parseCsvRecords(text) {
  const records = [];
  const errors = [];
  let record = [];
  let field = '';
  let inQuotes = false;
  let quoteClosed = false;
  let fieldStarted = false;
  let index = 0;
  const length = text.length;

  const pushField = () => {
    record.push(field);
    field = '';
    quoteClosed = false;
    fieldStarted = false;
  };
  const pushRecord = () => {
    pushField();
    records.push(record);
    record = [];
  };

  while (index < length) {
    const ch = text[index];
    if (inQuotes) {
      if (ch === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 2;
          continue;
        }
        inQuotes = false;
        quoteClosed = true;
        index += 1;
        continue;
      }
      field += ch;
      index += 1;
      continue;
    }
    if (quoteClosed) {
      if (ch === ',') {
        pushField();
        index += 1;
        continue;
      }
      if (ch === '\r') {
        index += text[index + 1] === '\n' ? 2 : 1;
        pushRecord();
        continue;
      }
      if (ch === '\n') {
        index += 1;
        pushRecord();
        continue;
      }
      if (ch === ' ' || ch === '\t') {
        index += 1;
        continue;
      }
      errors.push({ row: records.length + 1, error: 'Unexpected character after closing quote' });
      field += ch;
      quoteClosed = false;
      index += 1;
      continue;
    }
    if (ch === '"') {
      if (!fieldStarted && field.length === 0) {
        inQuotes = true;
        fieldStarted = true;
        index += 1;
        continue;
      }
      field += ch;
      index += 1;
      continue;
    }
    if (ch === ',') {
      pushField();
      index += 1;
      continue;
    }
    if (ch === '\r') {
      index += text[index + 1] === '\n' ? 2 : 1;
      pushRecord();
      continue;
    }
    if (ch === '\n') {
      index += 1;
      pushRecord();
      continue;
    }
    field += ch;
    fieldStarted = true;
    index += 1;
  }

  if (inQuotes) {
    errors.push({ row: records.length + 1, error: 'Unterminated quoted field' });
  }
  if (field.length > 0 || record.length > 0 || fieldStarted || quoteClosed) {
    pushRecord();
  }
  return { records, errors };
}

export function parseCatalogCsv(text, options = {}) {
  const opts = isPlainObject(options) ? options : {};
  let maxRows = 500;
  if (hasKey(opts, 'maxRows') && opts.maxRows !== undefined) {
    const parsedLimit = parseIntegerStrict(opts.maxRows);
    if (parsedLimit !== null && parsedLimit >= 1) maxRows = parsedLimit;
  }

  if (typeof text !== 'string') {
    return { ok: false, errors: [{ row: 0, error: 'CSV text must be a string' }] };
  }

  const errors = [];
  const addError = (row, error) => {
    if (errors.length < 20) errors.push({ row, error });
  };

  const cleaned = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const parsed = parseCsvRecords(cleaned);
  for (const issue of parsed.errors) addError(issue.row, issue.error);

  const records = parsed.records.filter((cells) =>
    cells.some((cell) => typeof cell === 'string' && cell.trim() !== ''),
  );

  if (records.length === 0) {
    if (errors.length === 0) addError(0, 'CSV is empty');
    return { ok: false, errors: errors.slice(0, 20) };
  }

  const headerRow = records[0];
  const headerMap = new Map();
  for (let column = 0; column < headerRow.length; column += 1) {
    const name = headerRow[column].trim().toLowerCase();
    if (name === '') {
      addError(1, 'Empty column header');
      continue;
    }
    if (!CSV_FIELDS.includes(name)) {
      addError(1, `Unknown column: ${name}`);
      continue;
    }
    if (headerMap.has(name)) {
      addError(1, `Duplicate column: ${name}`);
      continue;
    }
    headerMap.set(name, column);
  }
  for (const required of CSV_REQUIRED_FIELDS) {
    if (!headerMap.has(required)) addError(1, `Missing required header: ${required}`);
  }
  if (errors.length > 0) return { ok: false, errors: errors.slice(0, 20) };

  const dataRecords = records.slice(1);
  if (dataRecords.length === 0) {
    return { ok: false, errors: [{ row: 1, error: 'CSV has a header but no data rows' }] };
  }
  if (dataRecords.length > maxRows) {
    return {
      ok: false,
      errors: [{ row: 0, error: `Too many rows: maximum is ${maxRows}` }],
    };
  }

  const rows = [];
  for (let rowIndex = 0; rowIndex < dataRecords.length; rowIndex += 1) {
    if (errors.length >= 20) break;
    const record = dataRecords[rowIndex];
    const recordRow = rowIndex + 2;
    const rowErrors = [];

    if (record.length > headerRow.length) {
      addError(recordRow, 'Too many columns');
      continue;
    }

    const cell = (fieldName) => {
      const column = headerMap.get(fieldName);
      if (column === undefined) return '';
      const raw = record[column];
      return typeof raw === 'string' ? raw.trim() : '';
    };

    const category = cell('category');
    if (!CATALOG_CATEGORIES.includes(category)) rowErrors.push('Invalid category');

    const brand = cell('brand');
    if (brand === '') rowErrors.push('Brand is required');

    const seriesRaw = cell('series');
    const series = seriesRaw === '' ? null : seriesRaw;

    const priceRaw = cell('price');
    let price = null;
    if (priceRaw !== '') {
      const parsedPrice = parseFiniteNumber(priceRaw);
      if (
        parsedPrice === null ||
        parsedPrice < 0 ||
        parsedPrice > 9999999
      ) {
        rowErrors.push('Price must be a number between 0 and 9999999');
      } else {
        price = parsedPrice;
      }
    }

    const unitRaw = cell('price_unit');
    const priceUnit = unitRaw === '' ? null : unitRaw;
    if (priceUnit !== null && priceUnit.length > 40) {
      rowErrors.push('Price unit must be 40 characters or fewer');
    }

    let priceApprox = false;
    const approxRaw = cell('price_approx');
    if (approxRaw !== '') {
      const parsedBool = parseCsvBoolean(approxRaw);
      if (parsedBool === null) rowErrors.push('Price approximate must be true or false');
      else priceApprox = parsedBool;
    }

    const packRaw = cell('pack_sizes');
    let packSizes = null;
    if (packRaw !== '') {
      const items = packRaw
        .split(';')
        .map((item) => item.trim())
        .filter((item) => item !== '');
      if (items.length > 20) {
        rowErrors.push('Pack sizes must have at most 20 entries');
      } else if (items.some((item) => item.length > 20)) {
        rowErrors.push('Each pack size must be 20 characters or fewer');
      } else if (items.length > 0) {
        packSizes = items;
      }
    }

    let recommended = false;
    const recommendedRaw = cell('recommended');
    if (recommendedRaw !== '') {
      const parsedBool = parseCsvBoolean(recommendedRaw);
      if (parsedBool === null) rowErrors.push('Recommended must be true or false');
      else recommended = parsedBool;
    }

    let onRequest = false;
    const onRequestRaw = cell('on_request');
    if (onRequestRaw !== '') {
      const parsedBool = parseCsvBoolean(onRequestRaw);
      if (parsedBool === null) rowErrors.push('On request must be true or false');
      else onRequest = parsedBool;
    }

    const notesRaw = cell('notes');
    const notes = notesRaw === '' ? null : notesRaw;
    if (notes !== null && notes.length > 1000) {
      rowErrors.push('Notes must be 1000 characters or fewer');
    }

    let needsConfirmation = true;
    const confirmRaw = cell('needs_confirmation');
    if (confirmRaw !== '') {
      const parsedBool = parseCsvBoolean(confirmRaw);
      if (parsedBool === null) rowErrors.push('Needs confirmation must be true or false');
      else needsConfirmation = parsedBool;
    }

    if (rowErrors.length > 0) {
      for (const error of rowErrors) addError(recordRow, error);
      continue;
    }

    rows.push({
      category,
      brand,
      series,
      price,
      price_unit: priceUnit,
      price_approx: priceApprox,
      pack_sizes: packSizes,
      recommended,
      on_request: onRequest,
      notes,
      needs_confirmation: needsConfirmation,
      active: true,
    });
  }

  if (errors.length > 0) return { ok: false, errors: errors.slice(0, 20) };
  return { ok: true, rows };
}

// ---------------------------------------------------------------------------
// Form validators
// ---------------------------------------------------------------------------

export function validateCatalogForm(item, options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const isCreate = opts.isCreate === true;
  if (!isPlainObject(item)) return failure(['Catalog item must be an object']);
  const errors = [];
  rejectUnknownFields(item, CATALOG_ALLOWED_FIELDS, errors);
  const out = {};

  if (hasKey(item, 'category') && item.category !== undefined) {
    if (typeof item.category !== 'string') {
      errors.push('Select a valid category');
    } else {
      const category = item.category.trim();
      if (!CATALOG_CATEGORIES.includes(category)) errors.push('Select a valid category');
      else out.category = category;
    }
  } else if (isCreate) {
    errors.push('Category is required');
  }

  if (hasKey(item, 'brand') && item.brand !== undefined) {
    if (typeof item.brand !== 'string') {
      errors.push('Brand is required');
    } else {
      const brand = item.brand.trim();
      if (brand === '') errors.push('Brand is required');
      else out.brand = brand;
    }
  } else if (isCreate) {
    errors.push('Brand is required');
  }

  if (hasKey(item, 'series')) {
    const parsed = parseOptionalString(item.series, 'Series', errors);
    if (parsed.ok) out.series = parsed.value;
  }

  if (hasKey(item, 'price')) {
    const raw = item.price;
    if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) {
      out.price = null;
    } else {
      const price = parseFiniteNumber(raw);
      if (price === null || price < 0 || price > 9999999) {
        errors.push('Price must be a number between 0 and 9999999');
      } else {
        out.price = price;
      }
    }
  }

  if (hasKey(item, 'price_unit')) {
    const parsed = parseOptionalString(item.price_unit, 'Price unit', errors, 40);
    if (parsed.ok) out.price_unit = parsed.value;
  }

  if (hasKey(item, 'pack_sizes')) {
    const raw = item.pack_sizes;
    if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) {
      out.pack_sizes = null;
    } else {
      const items = splitTextList(raw);
      if (items === null) {
        errors.push('Pack sizes must be text');
      } else if (items.length > 20) {
        errors.push('Pack sizes must have at most 20 entries');
      } else if (items.some((entry) => entry.length > 20)) {
        errors.push('Each pack size must be 20 characters or fewer');
      } else {
        out.pack_sizes = items.length > 0 ? items : null;
      }
    }
  }

  if (hasKey(item, 'notes')) {
    const parsed = parseOptionalString(item.notes, 'Notes', errors, 1000);
    if (parsed.ok) out.notes = parsed.value;
  }

  const booleanFields = [
    ['price_approx', false, 'Price approximate'],
    ['recommended', false, 'Recommended'],
    ['on_request', false, 'On request'],
    ['needs_confirmation', true, 'Needs confirmation'],
    ['active', true, 'Active'],
  ];
  for (const [key, createDefault, label] of booleanFields) {
    const parsed = parseBooleanField(item, key, isCreate, createDefault, errors, label);
    if (parsed.include) out[key] = parsed.value;
  }

  if (!isCreate && Object.keys(out).length === 0) errors.push('No fields to save');
  if (errors.length > 0) return failure(errors);
  return { ok: true, value: out };
}

export function validateBranchForm(branch, options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const isCreate = opts.isCreate === true;
  if (!isPlainObject(branch)) return failure(['Branch must be an object']);
  const errors = [];
  rejectUnknownFields(branch, BRANCH_ALLOWED_FIELDS, errors);
  const out = {};

  if (hasKey(branch, 'code')) {
    if (!isCreate) {
      errors.push('Branch code cannot be changed');
    } else if (typeof branch.code !== 'string') {
      errors.push('Branch code is required');
    } else {
      const code = branch.code.trim();
      if (!SLUG_RE.test(code)) errors.push('Branch code must be a lowercase slug of 1 to 40 characters');
      else out.code = code;
    }
  } else if (isCreate) {
    errors.push('Branch code is required');
  }

  if (hasKey(branch, 'name') && branch.name !== undefined) {
    if (typeof branch.name !== 'string') {
      errors.push('Branch name is required');
    } else {
      const name = branch.name.trim();
      if (name === '') errors.push('Branch name is required');
      else if (name.length > 120) errors.push('Branch name must be 120 characters or fewer');
      else out.name = name;
    }
  } else if (isCreate) {
    errors.push('Branch name is required');
  }

  if (hasKey(branch, 'sells')) {
    const raw = branch.sells;
    if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) {
      out.sells = [];
    } else {
      const items = splitTextList(raw);
      if (items === null) {
        errors.push('Sells must be a list of text values');
      } else if (items.length > 20) {
        errors.push('Sells must have at most 20 entries');
      } else if (items.some((entry) => entry.length > 80)) {
        errors.push('Each sells entry must be 80 characters or fewer');
      } else {
        out.sells = items;
      }
    }
  }

  if (hasKey(branch, 'phone_e164')) {
    const raw = branch.phone_e164;
    if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) {
      out.phone_e164 = null;
    } else if (typeof raw !== 'string') {
      errors.push('Phone must be in E.164 format starting with +');
    } else {
      const phone = raw.trim();
      if (!E164_RE.test(phone)) errors.push('Phone must be in E.164 format starting with +');
      else out.phone_e164 = phone;
    }
  }

  if (hasKey(branch, 'address')) {
    const parsed = parseOptionalString(branch.address, 'Address', errors, 300);
    if (parsed.ok) out.address = parsed.value;
  }
  if (hasKey(branch, 'landmark')) {
    const parsed = parseOptionalString(branch.landmark, 'Landmark', errors, 300);
    if (parsed.ok) out.landmark = parsed.value;
  }

  if (hasKey(branch, 'hours')) {
    const raw = branch.hours;
    if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) {
      out.hours = null;
    } else if (typeof raw !== 'string') {
      errors.push('Hours must be text');
    } else {
      const text = raw.trim();
      if (text.length > 500) errors.push('Hours must be 500 characters or fewer');
      else out.hours = text;
    }
  }

  const booleanFields = [
    ['is_head_office', false, 'Head office'],
    ['needs_confirmation', true, 'Needs confirmation'],
    ['active', true, 'Active'],
  ];
  for (const [key, createDefault, label] of booleanFields) {
    const parsed = parseBooleanField(branch, key, isCreate, createDefault, errors, label);
    if (parsed.include) out[key] = parsed.value;
  }

  if (hasKey(branch, 'sort')) {
    const raw = branch.sort;
    if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) {
      if (isCreate) out.sort = 0;
      else errors.push('Sort must be a whole number between -1000 and 1000');
    } else {
      const sort = parseIntegerStrict(raw);
      if (sort === null || sort < -1000 || sort > 1000) {
        errors.push('Sort must be a whole number between -1000 and 1000');
      } else {
        out.sort = sort;
      }
    }
  } else if (isCreate) {
    out.sort = 0;
  }

  if (!isCreate && Object.keys(out).length === 0) errors.push('No fields to save');
  if (errors.length > 0) return failure(errors);
  return { ok: true, value: out };
}

function sanitizeDisplayText(value) {
  if (value === null || value === undefined) return '';
  const raw = String(value);
  return raw
    .replace(
      /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();
}

export function branchHoursText(value) {
  const seen = new WeakSet();
  const walk = (current) => {
    if (current === null || current === undefined) return '';
    if (
      typeof current === 'string' ||
      typeof current === 'number' ||
      typeof current === 'boolean'
    ) {
      return sanitizeDisplayText(current);
    }
    if (typeof current !== 'object') return '';
    if (seen.has(current)) return '';
    seen.add(current);
    if (Array.isArray(current)) {
      return current
        .map((item) => walk(item))
        .filter((item) => item !== '')
        .join(', ');
    }
    const parts = [];
    for (const [key, item] of Object.entries(current)) {
      const cleanKey = sanitizeDisplayText(key);
      const cleanValue = walk(item);
      if (cleanKey && cleanValue) parts.push(`${cleanKey}: ${cleanValue}`);
      else if (cleanKey) parts.push(cleanKey);
      else if (cleanValue) parts.push(cleanValue);
    }
    return parts.join('; ');
  };
  return walk(value);
}

export function validateHoursForm(rows) {
  if (!Array.isArray(rows)) return failure(['Hours rows must be a list']);
  if (rows.length > 7) return failure(['At most seven day rows are allowed']);
  const errors = [];
  const out = [];
  const seenDays = new Set();
  const allowed = ['day_of_week', 'open_time', 'close_time', 'closed'];

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    if (!isPlainObject(row)) {
      errors.push(`Row ${index + 1} must be an object`);
      continue;
    }
    rejectUnknownFields(row, allowed, errors);
    const day = parseIntegerStrict(row.day_of_week);
    if (day === null || day < 0 || day > 6) {
      errors.push(`Row ${index + 1}: day of week must be a whole number from 0 to 6`);
      continue;
    }
    if (seenDays.has(day)) {
      errors.push(`Row ${index + 1}: duplicate day of week`);
      continue;
    }
    seenDays.add(day);

    let closed = false;
    if (row.closed !== undefined && row.closed !== null) {
      if (typeof row.closed !== 'boolean') {
        errors.push(`Row ${index + 1}: closed must be true or false`);
        continue;
      }
      closed = row.closed;
    }

    if (closed) {
      out.push({ day_of_week: day, open_time: null, close_time: null, closed: true });
      continue;
    }

    const open = normaliseTimeString(row.open_time);
    const close = normaliseTimeString(row.close_time);
    if (open === null) errors.push(`${DAY_LABELS[day]}: opening time must be a valid time`);
    if (close === null) errors.push(`${DAY_LABELS[day]}: closing time must be a valid time`);
    if (open === null || close === null) continue;
    out.push({ day_of_week: day, open_time: open, close_time: close, closed: false });
  }

  if (errors.length > 0) return failure(errors);
  return { ok: true, value: out };
}

export function validateHolidaysForm(rows) {
  if (!Array.isArray(rows)) return failure(['Holiday rows must be a list']);
  if (rows.length > 200) return failure(['At most 200 holidays are allowed']);
  const errors = [];
  const out = [];
  const seenDays = new Set();
  const allowed = ['day', 'name'];

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    if (!isPlainObject(row)) {
      errors.push(`Row ${index + 1} must be an object`);
      continue;
    }
    rejectUnknownFields(row, allowed, errors);
    if (row.day === null || row.day === undefined || typeof row.day !== 'string') {
      errors.push(`Row ${index + 1}: a date in YYYY-MM-DD format is required`);
      continue;
    }
    const day = row.day.trim();
    if (!isRealDateString(day)) {
      errors.push(`Row ${index + 1}: enter a real calendar date in YYYY-MM-DD format`);
      continue;
    }
    if (seenDays.has(day)) {
      errors.push(`Row ${index + 1}: duplicate holiday date`);
      continue;
    }
    seenDays.add(day);

    let name = null;
    if (row.name !== undefined && row.name !== null) {
      if (typeof row.name !== 'string') {
        errors.push(`Row ${index + 1}: holiday name must be text`);
        continue;
      }
      const trimmed = row.name.trim();
      if (trimmed.length > 120) {
        errors.push(`Row ${index + 1}: holiday name must be 120 characters or fewer`);
        continue;
      }
      name = trimmed === '' ? null : trimmed;
    }
    out.push({ day, name });
  }

  if (errors.length > 0) return failure(errors);
  return { ok: true, value: out };
}

export function validateStaffForm(member, options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const isCreate = opts.isCreate === true;
  if (!isPlainObject(member)) return failure(['Staff member must be an object']);
  const errors = [];
  rejectUnknownFields(member, STAFF_ALLOWED_FIELDS, errors);
  const out = {};

  if (hasKey(member, 'name') && member.name !== undefined) {
    if (typeof member.name !== 'string') {
      errors.push('Staff name is required');
    } else {
      const name = member.name.trim();
      if (name === '') errors.push('Staff name is required');
      else if (name.length > 120) errors.push('Staff name must be 120 characters or fewer');
      else out.name = name;
    }
  } else if (isCreate) {
    errors.push('Staff name is required');
  }

  if (hasKey(member, 'department')) {
    const parsed = parseOptionalString(member.department, 'Department', errors, 80);
    if (parsed.ok) out.department = parsed.value;
  }

  if (hasKey(member, 'phone_e164') && member.phone_e164 !== undefined) {
    const raw = member.phone_e164;
    if (typeof raw !== 'string' || raw.trim() === '') {
      errors.push('Staff phone is required in E.164 format starting with +');
    } else {
      const phone = raw.trim();
      if (!E164_RE.test(phone)) errors.push('Staff phone must be in E.164 format starting with +');
      else out.phone_e164 = phone;
    }
  } else if (isCreate) {
    errors.push('Staff phone is required in E.164 format starting with +');
  }

  let fromTime = null;
  let toTime = null;
  if (hasKey(member, 'from_time') && member.from_time !== undefined && member.from_time !== null) {
    fromTime = normaliseTimeString(member.from_time);
    if (fromTime === null) errors.push('Start time must be a valid time');
    else out.from_time = fromTime;
  } else if (isCreate) {
    errors.push('Start time is required');
  }
  if (hasKey(member, 'to_time') && member.to_time !== undefined && member.to_time !== null) {
    toTime = normaliseTimeString(member.to_time);
    if (toTime === null) errors.push('End time must be a valid time');
    else out.to_time = toTime;
  } else if (isCreate) {
    errors.push('End time is required');
  }
  if (fromTime !== null && toTime !== null && fromTime === toTime) {
    errors.push('Start and end times must be different');
  }

  if (hasKey(member, 'days') && member.days !== undefined) {
    let rawDays = member.days;
    if (typeof rawDays === 'string') {
      rawDays = rawDays
        .split(/[\s,]+/)
        .map((item) => item.trim())
        .filter((item) => item !== '');
    } else if (rawDays !== null && !Array.isArray(rawDays)) {
      rawDays = null;
    }
    if (!Array.isArray(rawDays)) {
      errors.push('Select at least one rota day');
    } else {
      const parsedDays = [];
      const seen = new Set();
      let valid = true;
      for (const rawDay of rawDays) {
        const day = parseIntegerStrict(rawDay);
        if (day === null || day < 0 || day > 6) {
          errors.push('Rota days must be whole numbers from 0 to 6');
          valid = false;
          break;
        }
        if (seen.has(day)) {
          errors.push('Rota days must not repeat');
          valid = false;
          break;
        }
        seen.add(day);
        parsedDays.push(day);
      }
      if (valid && parsedDays.length === 0) {
        errors.push('Select at least one rota day');
      } else if (valid) {
        parsedDays.sort((a, b) => a - b);
        out.days = parsedDays;
      }
    }
  } else if (isCreate) {
    errors.push('Select at least one rota day');
  }

  if (hasKey(member, 'rank')) {
    const raw = member.rank;
    if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) {
      if (isCreate) out.rank = 1;
      else errors.push('Rank must be a whole number from 1 to 99');
    } else {
      const rank = parseIntegerStrict(raw);
      if (rank === null || rank < 1 || rank > 99) {
        errors.push('Rank must be a whole number from 1 to 99');
      } else {
        out.rank = rank;
      }
    }
  } else if (isCreate) {
    out.rank = 1;
  }

  const active = parseBooleanField(member, 'active', isCreate, true, errors, 'Active');
  if (active.include) out.active = active.value;

  if (!isCreate && Object.keys(out).length === 0) errors.push('No fields to save');
  if (errors.length > 0) return failure(errors);
  return { ok: true, value: out };
}

// ---------------------------------------------------------------------------
// Catalog change detection and out-of-date banner
// ---------------------------------------------------------------------------

function canonicalValue(value) {
  if (value === undefined || value === null) return null;
  if (Array.isArray(value)) return value.map((item) => canonicalValue(item));
  if (isPlainObject(value)) {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      out[key] = canonicalValue(value[key]);
    }
    return out;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : String(value);
  }
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  return String(value);
}

export function catalogChangeFields(before, after) {
  const beforeObject = isPlainObject(before) ? before : {};
  const afterObject = isPlainObject(after) ? after : {};
  const changed = [];
  for (const field of CATALOG_CHANGE_FIELDS) {
    const left = JSON.stringify(canonicalValue(beforeObject[field]));
    const right = JSON.stringify(canonicalValue(afterObject[field]));
    if (left !== right) changed.push(field);
  }
  changed.sort();
  return changed;
}

export function outOfDateBanner(catalogVersion, publishedCatalogVersion) {
  const catalog = parseVersionNumber(catalogVersion);
  const published = parseVersionNumber(publishedCatalogVersion);
  const outOfDate = catalog === null || published === null || catalog > published;
  return { outOfDate, message: outOfDate ? OUT_OF_DATE_MESSAGE : '' };
}

// ---------------------------------------------------------------------------
// Settings form helpers
// ---------------------------------------------------------------------------

function stringOrEmpty(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return '';
}

function numberToFormString(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'string') {
    const text = value.trim();
    if (text === '') return '';
    return text;
  }
  return '';
}

function timeToFormString(value) {
  if (typeof value !== 'string') return '';
  const parts = parseTimeHoursMinutes(value);
  if (parts !== null) return `${pad2(parts.hours)}:${pad2(parts.minutes)}`;
  return value.trim();
}

export function settingsFormFromRow(row) {
  const source = isPlainObject(row) ? row : {};

  const languages = Array.isArray(source.languages)
    ? source.languages
        .filter((item) => typeof item === 'string' && item.trim() !== '')
        .map((item) => item.trim())
        .join(', ')
    : typeof source.languages === 'string'
      ? source.languages.trim()
      : '';

  const days = Array.isArray(source.callback_days)
    ? Array.from(
        new Set(
          source.callback_days
            .map((item) => parseIntegerStrict(item))
            .filter((item) => item !== null && item >= 0 && item <= 6),
        ),
      ).sort((a, b) => a - b)
    : [];

  const slaSource = isPlainObject(source.sla_hours) ? source.sla_hours : {};
  const slaHours = {};
  for (const key of SLA_PRIORITY_KEYS) {
    slaHours[key] = numberToFormString(slaSource[key]);
  }

  const scoringSource = isPlainObject(source.scoring) ? source.scoring : {};
  const weightsSource = isPlainObject(scoringSource.weights) ? scoringSource.weights : {};
  const bandsSource = isPlainObject(scoringSource.bands) ? scoringSource.bands : {};
  const weights = {};
  for (const key of SCORING_WEIGHT_KEYS) {
    weights[key] = numberToFormString(weightsSource[key]);
  }
  const bands = {};
  for (const key of SCORING_BAND_KEYS) {
    bands[key] = numberToFormString(bandsSource[key]);
  }

  const maskPii =
    source.mask_pii === null || source.mask_pii === undefined
      ? true
      : Boolean(source.mask_pii);

  return {
    languages,
    callback_auto_enabled: Boolean(source.callback_auto_enabled),
    callback_start: timeToFormString(source.callback_start),
    callback_end: timeToFormString(source.callback_end),
    callback_days: days,
    callback_max_attempts: numberToFormString(source.callback_max_attempts),
    callback_gap_minutes: numberToFormString(source.callback_gap_minutes),
    callback_max_days_ahead: numberToFormString(source.callback_max_days_ahead),
    callback_default_time: timeToFormString(source.callback_default_time),
    sla_hours: slaHours,
    merge_tickets_hours: numberToFormString(source.merge_tickets_hours),
    missed_call_task: Boolean(source.missed_call_task),
    scoring: { weights, bands },
    audio_mode: stringOrEmpty(source.audio_mode),
    audio_archive_cap_mb: numberToFormString(source.audio_archive_cap_mb),
    digest_enabled: Boolean(source.digest_enabled),
    digest_time: timeToFormString(source.digest_time),
    alert_email: stringOrEmpty(source.alert_email),
    alert_whatsapp: stringOrEmpty(source.alert_whatsapp),
    low_balance_amount: numberToFormString(source.low_balance_amount),
    negative_grace: numberToFormString(source.negative_grace),
    mask_pii: maskPii,
  };
}

function readFormBoolean(object, key, fallback) {
  if (!hasKey(object, key)) return fallback;
  return parseFormBoolean(object[key], fallback);
}

function parseOptionalNumberInput(value) {
  if (value === undefined || value === null) return { blank: true, value: null, valid: true };
  if (typeof value === 'string' && value.trim() === '') return { blank: true, value: null, valid: true };
  const parsed = parseFiniteNumber(value);
  if (parsed === null) return { blank: false, value: null, valid: false };
  return { blank: false, value: parsed, valid: true };
}

function parseOptionalIntegerInput(value) {
  if (value === undefined || value === null) return { blank: true, value: null, valid: true };
  if (typeof value === 'string' && value.trim() === '') return { blank: true, value: null, valid: true };
  const parsed = parseIntegerStrict(value);
  if (parsed === null) return { blank: false, value: null, valid: false };
  return { blank: false, value: parsed, valid: true };
}

function parseOptionalTimeInput(value) {
  if (value === undefined || value === null) return { valid: true, value: null };
  if (typeof value === 'string' && value.trim() === '') return { valid: true, value: null };
  if (typeof value !== 'string') return { valid: false, value: null };
  const normalised = normaliseTimeString(value);
  if (normalised === null) return { valid: false, value: null };
  return { valid: true, value: normalised };
}

function parseDaysInput(value) {
  if (value === undefined || value === null) return { valid: true, value: [] };
  let items = [];
  if (Array.isArray(value)) {
    items = value;
  } else if (typeof value === 'string') {
    const text = value.trim();
    if (text === '') return { valid: true, value: [] };
    items = text.split(/[\s,]+/).filter((item) => item !== '');
  } else if (isPlainObject(value)) {
    for (const key of Object.keys(value)) {
      if (value[key]) items.push(key);
    }
  } else {
    return { valid: false, value: null };
  }
  const out = [];
  const seen = new Set();
  for (const item of items) {
    const day = parseIntegerStrict(item);
    if (day === null || day < 0 || day > 6) return { valid: false, value: null };
    if (seen.has(day)) return { valid: false, value: null };
    seen.add(day);
    out.push(day);
  }
  out.sort((a, b) => a - b);
  return { valid: true, value: out };
}

function validateLanguagesSection(form) {
  const raw = form.languages;
  let items = [];
  if (raw === undefined || raw === null) {
    items = [];
  } else if (Array.isArray(raw)) {
    for (const value of raw) {
      if (typeof value !== 'string') return { ok: false, error: 'Languages must be text' };
      const text = value.trim();
      if (text !== '') items.push(text);
    }
  } else if (typeof raw === 'string') {
    items = raw
      .split(/[\n,]+/)
      .map((item) => item.trim())
      .filter((item) => item !== '');
  } else {
    return { ok: false, error: 'Languages must be text' };
  }
  const unique = [];
  const seen = new Set();
  for (const item of items) {
    if (item.length > 40) {
      return { ok: false, error: 'Each language must be 40 characters or fewer' };
    }
    if (!seen.has(item)) {
      seen.add(item);
      unique.push(item);
    }
  }
  if (unique.length > 20) {
    return { ok: false, error: 'At most 20 languages are allowed' };
  }
  return { ok: true, patch: { languages: unique.length > 0 ? unique : null } };
}

function validateCallbackSection(form) {
  const auto = readFormBoolean(form, 'callback_auto_enabled', false);
  if (auto === null) return { ok: false, error: 'Callback auto setting must be true or false' };
  const missedCallTask = readFormBoolean(form, 'missed_call_task', false);
  if (missedCallTask === null) {
    return { ok: false, error: 'Missed call task setting must be true or false' };
  }

  const start = parseOptionalTimeInput(form.callback_start);
  if (!start.valid) return { ok: false, error: 'Callback start time must be a valid time' };
  const end = parseOptionalTimeInput(form.callback_end);
  if (!end.valid) return { ok: false, error: 'Callback end time must be a valid time' };
  const defaultTime = parseOptionalTimeInput(form.callback_default_time);
  if (!defaultTime.valid) {
    return { ok: false, error: 'Callback default time must be a valid time' };
  }

  const days = parseDaysInput(form.callback_days);
  if (!days.valid) return { ok: false, error: 'Callback days must be unique whole numbers from 0 to 6' };

  const attempts = parseOptionalIntegerInput(form.callback_max_attempts);
  if (!attempts.valid || (!attempts.blank && (attempts.value < 1 || attempts.value > 10))) {
    return { ok: false, error: 'Callback maximum attempts must be a whole number from 1 to 10' };
  }
  const gap = parseOptionalIntegerInput(form.callback_gap_minutes);
  if (!gap.valid || (!gap.blank && (gap.value < 1 || gap.value > 1440))) {
    return { ok: false, error: 'Callback gap minutes must be a whole number from 1 to 1440' };
  }
  const maxDaysAhead = parseOptionalIntegerInput(form.callback_max_days_ahead);
  if (!maxDaysAhead.valid || (!maxDaysAhead.blank && (maxDaysAhead.value < 1 || maxDaysAhead.value > 60))) {
    return { ok: false, error: 'Callback maximum days ahead must be a whole number from 1 to 60' };
  }

  if (auto === true) {
    if (start.value === null) return { ok: false, error: 'Callback auto requires a start time' };
    if (end.value === null) return { ok: false, error: 'Callback auto requires an end time' };
    if (days.value.length === 0) return { ok: false, error: 'Callback auto requires at least one day' };
    if (attempts.value === null) return { ok: false, error: 'Callback auto requires maximum attempts' };
    if (gap.value === null) return { ok: false, error: 'Callback auto requires a gap in minutes' };
    if (maxDaysAhead.value === null) {
      return { ok: false, error: 'Callback auto requires maximum days ahead' };
    }
  }

  const patch = {
    callback_auto_enabled: auto,
    callback_start: start.value,
    callback_end: end.value,
    callback_days: days.value.length > 0 ? days.value : null,
    callback_default_time: defaultTime.value,
    missed_call_task: missedCallTask,
  };
  if (attempts.value !== null) patch.callback_max_attempts = attempts.value;
  if (gap.value !== null) patch.callback_gap_minutes = gap.value;
  if (maxDaysAhead.value !== null) patch.callback_max_days_ahead = maxDaysAhead.value;
  return { ok: true, patch };
}

function validateSlaSection(form) {
  let source;
  if (isPlainObject(form.sla_hours)) {
    source = form.sla_hours;
    for (const key of Object.keys(source)) {
      if (!SLA_PRIORITY_KEYS.includes(key)) {
        return { ok: false, error: `Unknown SLA priority: ${key}` };
      }
    }
  } else {
    source = {};
    for (const key of SLA_PRIORITY_KEYS) {
      if (hasKey(form, key)) source[key] = form[key];
    }
  }

  const out = {};
  let anySet = false;
  for (const key of SLA_PRIORITY_KEYS) {
    const raw = source[key];
    const parsed = parseOptionalNumberInput(raw);
    if (!parsed.valid) {
      return { ok: false, error: `${SLA_PRIORITY_LABELS[key]} due time must be blank or a number of hours` };
    }
    if (parsed.blank || parsed.value === null) {
      out[key] = null;
      continue;
    }
    if (parsed.value <= 0 || parsed.value > 720) {
      return { ok: false, error: `${SLA_PRIORITY_LABELS[key]} due time must be greater than 0 and at most 720 hours` };
    }
    out[key] = parsed.value;
    anySet = true;
  }
  return { ok: true, patch: { sla_hours: anySet ? out : null } };
}

function validateMergeSection(form) {
  const parsed = parseOptionalIntegerInput(form.merge_tickets_hours);
  if (!parsed.valid || (!parsed.blank && (parsed.value < 1 || parsed.value > 720))) {
    return { ok: false, error: 'Merge window must be blank or a whole number from 1 to 720' };
  }
  return { ok: true, patch: { merge_tickets_hours: parsed.value } };
}

function validateScoringSection(form) {
  let source;
  let strictSource = false;
  if (isPlainObject(form.scoring)) {
    source = form.scoring;
    strictSource = true;
  } else {
    source = {};
    if (isPlainObject(form.weights)) source.weights = form.weights;
    if (isPlainObject(form.bands)) source.bands = form.bands;
  }
  if (strictSource) {
    for (const key of Object.keys(source)) {
      if (key !== 'weights' && key !== 'bands') {
        return { ok: false, error: `Unknown scoring field: ${key}` };
      }
    }
  }

  const weightsOut = {};
  if (source.weights !== undefined) {
    if (!isPlainObject(source.weights)) return { ok: false, error: 'Scoring weights must be an object' };
    for (const key of Object.keys(source.weights)) {
      if (!SCORING_WEIGHT_KEYS.includes(key)) {
        return { ok: false, error: `Unknown scoring weight: ${key}` };
      }
      const parsed = parseFiniteNumber(source.weights[key]);
      if (parsed === null || parsed < 0 || parsed > 100) {
        return { ok: false, error: `Weight ${key} must be a number from 0 to 100` };
      }
      weightsOut[key] = parsed;
    }
  }

  const bandsOut = {};
  if (source.bands !== undefined) {
    if (!isPlainObject(source.bands)) return { ok: false, error: 'Scoring bands must be an object' };
    for (const key of Object.keys(source.bands)) {
      if (!SCORING_BAND_KEYS.includes(key)) {
        return { ok: false, error: `Unknown scoring band: ${key}` };
      }
      const parsed = parseFiniteNumber(source.bands[key]);
      if (parsed === null || parsed < 0 || parsed > 100) {
        return { ok: false, error: `Band ${key} must be a number from 0 to 100` };
      }
      bandsOut[key] = parsed;
    }
    const ordered = ['closed', 'cold_min', 'warm_min', 'hot_min'];
    for (let i = 0; i < ordered.length; i += 1) {
      for (let j = i + 1; j < ordered.length; j += 1) {
        const leftKey = ordered[i];
        const rightKey = ordered[j];
        if (hasKey(bandsOut, leftKey) && hasKey(bandsOut, rightKey) && bandsOut[leftKey] > bandsOut[rightKey]) {
          return { ok: false, error: 'Bands must be ordered closed <= cold minimum <= warm minimum <= hot minimum' };
        }
      }
    }
  }

  if (Object.keys(weightsOut).length === 0 && Object.keys(bandsOut).length === 0) {
    return { ok: false, error: 'Enter at least one scoring weight or band' };
  }

  const scoring = {};
  if (Object.keys(weightsOut).length > 0) scoring.weights = weightsOut;
  if (Object.keys(bandsOut).length > 0) scoring.bands = bandsOut;
  return { ok: true, patch: { scoring } };
}

function validateAudioSection(form) {
  const modes = ['on_demand', 'flagged_only', 'all'];
  const rawMode = form.audio_mode;
  if (typeof rawMode !== 'string' || !modes.includes(rawMode.trim())) {
    return { ok: false, error: 'Audio mode must be on_demand, flagged_only or all' };
  }
  const cap = parseOptionalIntegerInput(form.audio_archive_cap_mb);
  if (!cap.valid || cap.blank || cap.value < 50 || cap.value > 1024) {
    return { ok: false, error: 'Audio archive cap must be a whole number from 50 to 1024 MB' };
  }
  return {
    ok: true,
    patch: { audio_mode: rawMode.trim(), audio_archive_cap_mb: cap.value },
  };
}

function validateNotificationsSection(form) {
  const digestEnabled = readFormBoolean(form, 'digest_enabled', false);
  if (digestEnabled === null) return { ok: false, error: 'Digest setting must be true or false' };
  const digestTime = parseOptionalTimeInput(form.digest_time);
  if (!digestTime.valid) return { ok: false, error: 'Digest time must be a valid time' };

  let alertEmail = null;
  if (form.alert_email !== undefined && form.alert_email !== null) {
    if (typeof form.alert_email !== 'string') return { ok: false, error: 'Alert email must be text' };
    const trimmed = form.alert_email.trim();
    if (trimmed !== '') {
      if (trimmed.length > 320 || !EMAIL_RE.test(trimmed)) {
        return { ok: false, error: 'Alert email must be a valid email address' };
      }
      alertEmail = trimmed;
    }
  }

  let alertWhatsapp = null;
  if (form.alert_whatsapp !== undefined && form.alert_whatsapp !== null) {
    if (typeof form.alert_whatsapp !== 'string') {
      return { ok: false, error: 'Alert WhatsApp value must be text' };
    }
    const trimmed = form.alert_whatsapp.trim();
    if (trimmed !== '') {
      if (trimmed.length > 40) {
        return { ok: false, error: 'Alert WhatsApp value must be 40 characters or fewer' };
      }
      alertWhatsapp = trimmed;
    }
  }

  const lowBalance = parseOptionalNumberInput(form.low_balance_amount);
  if (!lowBalance.valid || (!lowBalance.blank && (lowBalance.value < 0 || lowBalance.value > 9999999))) {
    return { ok: false, error: 'Low balance amount must be blank or a number from 0 to 9999999' };
  }
  const negativeGrace = parseOptionalNumberInput(form.negative_grace);
  if (!negativeGrace.valid || (!negativeGrace.blank && (negativeGrace.value < 0 || negativeGrace.value > 9999999))) {
    return { ok: false, error: 'Negative grace amount must be blank or a number from 0 to 9999999' };
  }

  return {
    ok: true,
    patch: {
      digest_enabled: digestEnabled,
      digest_time: digestTime.value,
      alert_email: alertEmail,
      alert_whatsapp: alertWhatsapp,
      low_balance_amount: lowBalance.value,
      negative_grace: negativeGrace.value,
    },
  };
}

function validatePiiSection(form) {
  const maskPii = readFormBoolean(form, 'mask_pii', true);
  if (maskPii === null) return { ok: false, error: 'PII masking setting must be true or false' };
  return { ok: true, patch: { mask_pii: maskPii } };
}

export function validateSettingsForm(section, form) {
  if (typeof section !== 'string') return { ok: false, error: 'Unknown settings section' };
  if (!isPlainObject(form)) return { ok: false, error: 'Settings form must be an object' };
  switch (section) {
    case 'languages':
      return validateLanguagesSection(form);
    case 'callback':
      return validateCallbackSection(form);
    case 'sla':
      return validateSlaSection(form);
    case 'merge':
      return validateMergeSection(form);
    case 'scoring':
      return validateScoringSection(form);
    case 'audio':
      return validateAudioSection(form);
    case 'notifications':
      return validateNotificationsSection(form);
    case 'pii':
      return validatePiiSection(form);
    default:
      return { ok: false, error: 'Unknown settings section' };
  }
}
