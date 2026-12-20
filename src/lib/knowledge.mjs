// Pure browser-side Phase 6 knowledge publish helpers: out-of-date state,
// excluded/included preview formatting, publish summary counts and plain
// request-body builders for the knowledge-publish actions. No imports, no
// environment reads, no network, no storage and no logging. The server
// generates the confirmed-only knowledge block; these helpers never do.

export const OUT_OF_DATE_MESSAGE = 'Agent knowledge is out of date';

export const EXCLUDED_REASON_LABELS = Object.freeze({
  needs_confirmation: 'Needs confirmation',
  inactive: 'Inactive',
  price_missing: 'Price missing',
  price_unit_missing: 'Price unit missing',
  wire_never_priced: 'Wire price not quoted',
});

export const APPLY_METHOD_LABELS = Object.freeze({
  paste: 'Paste (manual)',
  mcp: 'MCP session',
});

const EXCLUDED_REASON_ORDER = Object.freeze([
  'needs_confirmation',
  'inactive',
  'price_missing',
  'price_unit_missing',
  'wire_never_priced',
]);

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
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

function toPositiveIntegerOrNull(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) && Number.isInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === 'string') {
    const text = value.trim();
    if (/^\d+$/.test(text)) {
      const parsed = Number(text);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    }
  }
  return null;
}

function normaliseIdentifier(value) {
  const parsed = toPositiveIntegerOrNull(value);
  if (parsed !== null) return parsed;
  return value === undefined ? null : value;
}

export function outOfDateState(catalogVersion, publishedCatalogVersion) {
  const catalog = parseVersionNumber(catalogVersion);
  const published = parseVersionNumber(publishedCatalogVersion);
  const outOfDate = catalog === null || published === null || catalog > published;
  return {
    outOfDate,
    catalogVersion: catalog,
    publishedCatalogVersion: published,
    message: outOfDate ? OUT_OF_DATE_MESSAGE : '',
  };
}

export function formatExcludedReason(reason) {
  if (typeof reason !== 'string') return 'Unknown reason';
  const text = reason.trim();
  if (text === '') return 'Unknown reason';
  if (Object.prototype.hasOwnProperty.call(EXCLUDED_REASON_LABELS, text)) {
    return EXCLUDED_REASON_LABELS[text];
  }
  const humanised = text.replace(/_/g, ' ').trim();
  if (humanised === '') return 'Unknown reason';
  return humanised.charAt(0).toUpperCase() + humanised.slice(1);
}

export function formatIncludedEntry(entry) {
  if (!isPlainObject(entry)) return '';
  const typeLabel =
    entry.type === 'branch' ? 'Branch' : entry.type === 'catalog' ? 'Catalog' : 'Entry';
  const label = typeof entry.label === 'string' ? entry.label.trim() : '';
  const ref = typeof entry.ref === 'string' ? entry.ref.trim() : '';
  const name = label !== '' ? label : ref !== '' ? ref : 'Unnamed';
  const missing = Array.isArray(entry.missing_fields)
    ? entry.missing_fields
        .filter((item) => typeof item === 'string' && item.trim() !== '')
        .map((item) => item.trim())
    : [];
  const suffix = missing.length > 0 ? ` (missing: ${missing.join(', ')})` : '';
  return `${typeLabel}: ${name}${suffix}`;
}

export function summarisePublishResult(result) {
  const safe = isPlainObject(result) ? result : {};
  const included = Array.isArray(safe.included)
    ? safe.included.filter((entry) => isPlainObject(entry))
    : [];
  const excluded = Array.isArray(safe.excluded) ? safe.excluded : [];
  const warnings = Array.isArray(safe.warnings)
    ? safe.warnings
        .filter((warning) => typeof warning === 'string' && warning.trim() !== '')
        .map((warning) => warning.trim())
    : [];
  const includedBranches = included.filter((entry) => entry.type === 'branch').length;
  const includedCatalog = included.filter((entry) => entry.type === 'catalog').length;
  return {
    includedBranches,
    includedCatalog,
    includedTotal: included.length,
    excludedCount: excluded.length,
    warnings,
  };
}

export function buildPublishBody(catalogVersion, note) {
  const parsed = parseVersionNumber(catalogVersion);
  const body = {
    action: 'publish',
    catalog_version: parsed !== null ? parsed : catalogVersion === undefined ? null : catalogVersion,
  };
  if (typeof note === 'string') {
    const trimmed = note.trim();
    if (trimmed !== '') body.note = trimmed;
  }
  return body;
}

export function buildRecordAppliedBody(input) {
  const safe = isPlainObject(input) ? input : {};
  const body = {
    action: 'record_applied',
    publication_id: normaliseIdentifier(safe.publicationId),
  };
  if (safe.appId !== undefined && safe.appId !== null) {
    const appId = typeof safe.appId === 'string' ? safe.appId.trim() : safe.appId;
    if (appId !== '') body.app_id = appId;
  }
  body.agent_version = normaliseIdentifier(safe.agentVersion);
  if (safe.applyMethod !== undefined && safe.applyMethod !== null) {
    body.apply_method =
      typeof safe.applyMethod === 'string' ? safe.applyMethod.trim() : safe.applyMethod;
  }
  if (typeof safe.note === 'string') {
    const trimmed = safe.note.trim();
    if (trimmed !== '') body.note = trimmed;
  }
  return body;
}

export function buildStagingTestedBody(input) {
  const safe = isPlainObject(input) ? input : {};
  const body = {
    action: 'mark_staging_tested',
    publication_id: normaliseIdentifier(safe.publicationId),
  };
  if (typeof safe.note === 'string') {
    const trimmed = safe.note.trim();
    if (trimmed !== '') body.note = trimmed;
  }
  return body;
}

export function isStagingTested(publication) {
  if (!isPlainObject(publication)) return false;
  const value = publication.staging_tested_at;
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim() !== '';
  return true;
}

export function applyMethodLabel(method) {
  if (typeof method !== 'string') return 'Not recorded';
  const key = method.trim().toLowerCase();
  if (key === '') return 'Not recorded';
  if (Object.prototype.hasOwnProperty.call(APPLY_METHOD_LABELS, key)) {
    return APPLY_METHOD_LABELS[key];
  }
  return method.trim();
}

export function stagingReady(publication) {
  if (!isPlainObject(publication)) return false;
  return toPositiveIntegerOrNull(publication.applied_agent_version) !== null;
}

export { EXCLUDED_REASON_ORDER, EXCLUDED_REASON_ORDER as EXCLUDED_REASONS };
