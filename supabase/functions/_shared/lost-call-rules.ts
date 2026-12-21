/**
 * Phase 8 lost-call correlation rules (PIPE-14, PRIV-04, T-8-20, T-8-21).
 *
 * Pure erasable TypeScript only: no enums, no namespaces, no Node/Deno
 * imports, no environment reads, no network calls, no logging and no table
 * access. Phone normalisation reuses the shared `normalisePhoneE164` helper
 * so Vobiz CDR rows, CSV fallback rows and stored calls agree on E.164.
 *
 * Responsibilities:
 *   - RFC 4180 CSV parsing (quoted fields, escaped quotes, embedded commas
 *     and newlines) with the documented Vobiz header alias map:
 *       source key: uuid / call_id
 *       caller:     caller / from / from_number
 *       destination: destination / to / to_number
 *       started_at: start_time / started_at
 *       duration:   duration / duration_sec / billsec
 *       direction:  call_direction / direction
 *   - row validation and normalisation: valid normalised phone, parseable
 *     start time, source key from the provider uuid/call_id or a deterministic
 *     pure-string hash of phone + started_at + business number, inbound to
 *     the configured business number (destination filter; explicit
 *     non-inbound direction rejected), optional numeric duration_sec;
 *   - duplicate source-key detection (the first valid occurrence is kept; the
 *     rest are counted as duplicates_skipped);
 *   - max 5000 data rows for the CSV fallback; over that the file is rejected
 *     as invalid_file before any RPC call;
 *   - safe count-only response builders and count merging. No raw CSV text,
 *     phone numbers, names or provider auth ever appears in returned counts.
 */

import { normalisePhoneE164 } from './phone.ts';

export const LOST_CALL_MAX_CSV_ROWS = 5000;
export const LOST_CALL_MAX_SOURCE_KEY_LENGTH = 200;
export const LOST_CALL_CDR_NOTE = 'Missed call from call records';
export const LOST_CALL_CSV_NOTE = 'Missed call from CSV upload';

export const LOST_CALL_HEADER_ALIASES = Object.freeze({
  source_key: Object.freeze(['uuid', 'call_id']),
  phone: Object.freeze(['caller', 'from', 'from_number']),
  destination: Object.freeze(['destination', 'to', 'to_number']),
  started_at: Object.freeze(['start_time', 'started_at']),
  duration_sec: Object.freeze(['duration', 'duration_sec', 'billsec']),
  call_direction: Object.freeze(['call_direction', 'direction']),
});

export interface LostCallRpcRow {
  phone: string;
  started_at: string;
  source_key: string;
  duration_sec?: number;
}

export interface LostCallBatchResult {
  rows: LostCallRpcRow[];
  totalRows: number;
  invalidRows: number;
  duplicateRows: number;
}

export type LostCallCsvResult =
  | ({ ok: true } & LostCallBatchResult)
  | { ok: false; error: 'invalid_file' | 'parse_failed' };

export interface LostCallCounts {
  rows_received: number;
  matched_existing_calls: number;
  missed_calls_created: number;
  followups_created: number;
  duplicates_skipped: number;
  invalid_rows: number;
}

export interface LostCallRowOptions {
  businessNumber?: unknown;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function trimmedString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function daysInMonth(year: number, month: number): number {
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const lengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return lengths[month - 1] ?? 0;
}

const START_RE =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?(?:\s*(Z|[+-]\d{2}:?\d{2}))?$/;

/**
 * Validate a provider start timestamp string without throwing. Accepts
 * `YYYY-MM-DD[T ]HH:MM[:SS[.ffffff]][Z|±HH[:]MM]` and returns the trimmed
 * input unchanged (passed to PostgreSQL timestamptz) or null.
 */
export function normaliseLostCallStart(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 64) return null;
  const match = START_RE.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] === undefined ? 0 : Number(match[6]);
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;
  if (hour < 0 || hour > 23) return null;
  if (minute < 0 || minute > 59) return null;
  if (second < 0 || second > 59) return null;
  const offset = match[8];
  if (offset && offset !== 'Z') {
    const digits = offset.replace(':', '');
    const offHours = Number(digits.slice(1, 3));
    const offMinutes = Number(digits.slice(3, 5));
    if (!Number.isFinite(offHours) || offHours > 23) return null;
    if (!Number.isFinite(offMinutes) || offMinutes > 59) return null;
  }
  return trimmed;
}

function parseOptionalDuration(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : undefined;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.length === 0) return undefined;
    if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return undefined;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
  }
  return undefined;
}

/** Deterministic 64-bit-ish pure-string hash rendered as hex. */
function hashStringHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ code, 0x85ebca6b) >>> 0;
  }
  h1 = Math.imul(h1 ^ (input.length & 0xff), 0xc2b2ae35) >>> 0;
  h2 = Math.imul(h2 ^ (h1 >>> 16), 0x27d4eb2f) >>> 0;
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

/** Deterministic fallback source key when a provider row has no uuid. */
export function fallbackLostCallSourceKey(
  phone: string,
  startedAt: string,
  businessNumber: string,
): string {
  return 'lostcall_' + hashStringHex([phone, startedAt, businessNumber].join('|'));
}

function pickAliasValue(record: Record<string, unknown>, aliases: readonly string[]): unknown {
  for (const alias of aliases) {
    if (!Object.prototype.hasOwnProperty.call(record, alias)) continue;
    const value = record[alias];
    if (value === null || value === undefined) continue;
    if (typeof value === 'string' && value.trim().length === 0) continue;
    return value;
  }
  return '';
}

/**
 * Normalise one Vobiz/CSV record into an RPC row. Returns {ok:false} for
 * rows outside the business number, not inbound, missing a valid phone or
 * start, or carrying an oversized provider source key.
 */
export function normaliseLostCallRecord(
  record: unknown,
  options?: LostCallRowOptions,
): { ok: true; row: LostCallRpcRow } | { ok: false } {
  if (!isPlainObject(record)) return { ok: false };
  const opts = isPlainObject(options) ? (options as Record<string, unknown>) : {};
  const businessRaw =
    typeof opts.businessNumber === 'string' || typeof opts.businessNumber === 'number'
      ? opts.businessNumber
      : '';
  const businessNumber = normalisePhoneE164(businessRaw);
  if (businessNumber === null) return { ok: false };

  const direction = trimmedString(pickAliasValue(record, LOST_CALL_HEADER_ALIASES.call_direction)).toLowerCase();
  if (direction.length > 0 && direction !== 'inbound') return { ok: false };

  const destinationRaw = pickAliasValue(record, LOST_CALL_HEADER_ALIASES.destination);
  const destination = normalisePhoneE164(destinationRaw);
  if (destination === null || destination !== businessNumber) return { ok: false };

  const callerRaw = pickAliasValue(record, LOST_CALL_HEADER_ALIASES.phone);
  const phone = normalisePhoneE164(callerRaw);
  if (phone === null) return { ok: false };

  const startedAt = normaliseLostCallStart(
    pickAliasValue(record, LOST_CALL_HEADER_ALIASES.started_at),
  );
  if (startedAt === null) return { ok: false };

  const uuidRaw = trimmedString(pickAliasValue(record, LOST_CALL_HEADER_ALIASES.source_key));
  let sourceKey: string;
  if (uuidRaw.length > 0) {
    if (uuidRaw.length > LOST_CALL_MAX_SOURCE_KEY_LENGTH) return { ok: false };
    sourceKey = uuidRaw;
  } else {
    sourceKey = fallbackLostCallSourceKey(phone, startedAt, businessNumber);
  }
  if (sourceKey.length === 0 || sourceKey.length > LOST_CALL_MAX_SOURCE_KEY_LENGTH) {
    return { ok: false };
  }

  const row: LostCallRpcRow = {
    phone,
    started_at: startedAt,
    source_key: sourceKey,
  };
  const duration = parseOptionalDuration(
    pickAliasValue(record, LOST_CALL_HEADER_ALIASES.duration_sec),
  );
  if (duration !== undefined) row.duration_sec = duration;
  return { ok: true, row };
}

/** Parse raw CSV text into non-empty rows of string cells (RFC 4180). */
export function parseCsvRows(
  csvText: string,
): { ok: true; rows: string[][] } | { ok: false; error: 'parse_failed' } {
  if (typeof csvText !== 'string') return { ok: false, error: 'parse_failed' };
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let index = 0;

  const pushField = () => {
    row.push(field);
    field = '';
  };
  const pushRow = () => {
    row.push(field);
    field = '';
    if (row.some((cell) => cell.trim().length > 0)) rows.push(row);
    row = [];
  };

  while (index < csvText.length) {
    const ch = csvText[index];
    if (inQuotes) {
      if (ch === '"') {
        if (csvText[index + 1] === '"') {
          field += '"';
          index += 2;
          continue;
        }
        inQuotes = false;
        index += 1;
        continue;
      }
      field += ch;
      index += 1;
      continue;
    }
    if (ch === '"' && field.length === 0) {
      inQuotes = true;
      index += 1;
      continue;
    }
    if (ch === ',') {
      pushField();
      index += 1;
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && csvText[index + 1] === '\n') index += 1;
      pushRow();
      index += 1;
      continue;
    }
    field += ch;
    index += 1;
  }
  if (inQuotes) return { ok: false, error: 'parse_failed' };
  if (field.length > 0 || row.length > 0) pushRow();
  return { ok: true, rows };
}

function normaliseHeaderName(value: unknown): string {
  return typeof value === 'string'
    ? value.replace(/^\uFEFF/, '').trim().toLowerCase()
    : '';
}

function resolveHeaderIndexes(headerRow: string[]): Record<string, number> {
  const normalized = headerRow.map(normaliseHeaderName);
  const indexes: Record<string, number> = {};
  for (const [canonical, aliases] of Object.entries(LOST_CALL_HEADER_ALIASES)) {
    let found = -1;
    for (const alias of aliases) {
      const idx = normalized.indexOf(alias);
      if (idx >= 0) {
        found = idx;
        break;
      }
    }
    indexes[canonical] = found;
  }
  return indexes;
}

function cellAt(cells: string[], index: number): string {
  if (index < 0 || index >= cells.length) return '';
  const value = cells[index];
  return typeof value === 'string' ? value : '';
}

function buildBatch(
  records: unknown[],
  options: LostCallRowOptions | undefined,
): LostCallBatchResult {
  const rows: LostCallRpcRow[] = [];
  const seenKeys = new Set<string>();
  let invalidRows = 0;
  let duplicateRows = 0;

  for (const record of records) {
    const normalised = normaliseLostCallRecord(record, options);
    if (!normalised.ok) {
      invalidRows += 1;
      continue;
    }
    const key = normalised.row.source_key;
    if (seenKeys.has(key)) {
      duplicateRows += 1;
      continue;
    }
    seenKeys.add(key);
    rows.push(normalised.row);
  }

  return {
    rows,
    totalRows: records.length,
    invalidRows,
    duplicateRows,
  };
}

/**
 * Parse the Vobiz CSV fallback report, filter inbound rows to the configured
 * business number, normalise phones/timestamps/source keys and dedupe source
 * keys. Max 5000 data rows.
 */
export function parseLostCallCsv(
  csvText: string,
  options?: LostCallRowOptions,
): LostCallCsvResult {
  if (typeof csvText !== 'string' || csvText.trim().length === 0) {
    return { ok: false, error: 'invalid_file' };
  }
  const parsed = parseCsvRows(csvText);
  if (!parsed.ok) return { ok: false, error: 'parse_failed' };
  if (parsed.rows.length === 0) return { ok: false, error: 'invalid_file' };

  const headerRow = parsed.rows[0];
  const indexes = resolveHeaderIndexes(headerRow);
  if (
    indexes.phone < 0 ||
    indexes.destination < 0 ||
    indexes.started_at < 0
  ) {
    return { ok: false, error: 'invalid_file' };
  }

  const dataRows = parsed.rows.slice(1);
  if (dataRows.length > LOST_CALL_MAX_CSV_ROWS) {
    return { ok: false, error: 'invalid_file' };
  }

  const records: Record<string, unknown>[] = [];
  for (const cells of dataRows) {
    records.push({
      uuid: cellAt(cells, indexes.source_key),
      caller: cellAt(cells, indexes.phone),
      destination: cellAt(cells, indexes.destination),
      started_at: cellAt(cells, indexes.started_at),
      duration_sec: cellAt(cells, indexes.duration_sec),
      call_direction: cellAt(cells, indexes.call_direction),
    });
  }

  const batch = buildBatch(records, options);
  return { ok: true, ...batch };
}

/**
 * Normalise an allowlisted array of Vobiz CDR records (from the hourly API
 * check) into RPC rows with the same destination/inbound/source-key rules.
 */
export function normaliseVobizCdrRecords(
  records: unknown,
  options?: LostCallRowOptions,
): LostCallBatchResult {
  const list = Array.isArray(records) ? records : [];
  return buildBatch(list, options);
}

/** Return duplicate source keys across a row/key sequence (first kept). */
export function findDuplicateSourceKeys(
  sourceKeys: unknown[],
): string[] {
  const seen = new Set<string>();
  const duplicates: string[] = [];
  const duplicateSet = new Set<string>();
  for (const entry of sourceKeys) {
    const key = trimmedString(entry);
    if (key.length === 0) continue;
    if (seen.has(key)) {
      if (!duplicateSet.has(key)) {
        duplicateSet.add(key);
        duplicates.push(key);
      }
      continue;
    }
    seen.add(key);
  }
  return duplicates;
}

function safeCount(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.trunc(value);
  }
  return 0;
}

export function shapeLostCallCounts(
  raw: unknown,
): { ok: true; counts: LostCallCounts } | { ok: false; error: 'store_error' } {
  if (!isPlainObject(raw)) return { ok: false, error: 'store_error' };
  if (raw.ok !== undefined && raw.ok !== true) {
    return { ok: false, error: 'store_error' };
  }
  return {
    ok: true,
    counts: {
      rows_received: safeCount(raw.rows_received),
      matched_existing_calls: safeCount(raw.matched_existing_calls),
      missed_calls_created: safeCount(raw.missed_calls_created),
      followups_created: safeCount(raw.followups_created),
      duplicates_skipped: safeCount(raw.duplicates_skipped),
      invalid_rows: safeCount(raw.invalid_rows),
    },
  };
}

export function mergeLostCallCounts(
  counts: LostCallCounts,
  extra: { totalRows: number; invalidRows: number; duplicateRows: number },
): LostCallCounts {
  return {
    rows_received: safeCount(extra.totalRows),
    matched_existing_calls: counts.matched_existing_calls,
    missed_calls_created: counts.missed_calls_created,
    followups_created: counts.followups_created,
    duplicates_skipped: counts.duplicates_skipped + safeCount(extra.duplicateRows),
    invalid_rows: counts.invalid_rows + safeCount(extra.invalidRows),
  };
}

export function buildLostCallImportResponse(counts: LostCallCounts): Record<string, unknown> {
  return {
    ok: true,
    rows_received: counts.rows_received,
    matched_existing_calls: counts.matched_existing_calls,
    missed_calls_created: counts.missed_calls_created,
    followups_created: counts.followups_created,
    duplicates_skipped: counts.duplicates_skipped,
    invalid_rows: counts.invalid_rows,
  };
}

export function buildLostCallCheckResponse(counts: LostCallCounts): Record<string, unknown> {
  return {
    ok: true,
    provider_configured: true,
    missed_created: counts.followups_created,
    missed_calls_created: counts.missed_calls_created,
    rows_received: counts.rows_received,
    matched_existing_calls: counts.matched_existing_calls,
    followups_created: counts.followups_created,
    duplicates_skipped: counts.duplicates_skipped,
    invalid_rows: counts.invalid_rows,
  };
}

export function unconfiguredLostCallCheckResponse(): Record<string, unknown> {
  return {
    ok: true,
    missed_created: 0,
    missed_calls_created: 0,
    provider_configured: false,
  };
}

export const LOST_CALL_ZERO_COUNTS: Readonly<LostCallCounts> = Object.freeze({
  rows_received: 0,
  matched_existing_calls: 0,
  missed_calls_created: 0,
  followups_created: 0,
  duplicates_skipped: 0,
  invalid_rows: 0,
});
