/**
 * Confirmed-only agent knowledge block builder (Phase 2, AGENT-03/06/07/08/12).
 *
 * The handwritten script seed data is unconfirmed: every seeded branch and
 * catalog row carries needs_confirmation = true and every price_unit is null.
 * This module is the single gate between database rows and the words the voice
 * agent speaks. Only rows that pass the confirmation gates below enter the
 * spoken text; every other row is listed in the preview with its reason.
 *
 * Rules enforced here:
 *   - branches: included only when active !== false AND needs_confirmation === false;
 *   - wire rows: included only when active !== false AND needs_confirmation === false;
 *     an included wire row never renders a price or the rupee symbol;
 *   - non-wire rows: priced only when active !== false, needs_confirmation === false,
 *     price is present AND price_unit is non-empty; "around" is used when
 *     price_approx is true; totals are never computed;
 *   - opening hours: rendered only when business_hours rows or branch hours exist;
 *   - transfers: OFF unless explicitly enabled with a number and hours;
 *   - NOT IN THIS BLOCK: the never-guess rule for anything not in the block.
 *
 * Every dataset string field is sanitised (trim, collapse whitespace, strip
 * control characters) before rendering so a raw newline or control character
 * in a client-editable field cannot become a new instruction line.
 *
 * This module is erasable TypeScript only (interfaces/annotations, no enums or
 * namespaces), reads no environment variables, imports no Node built-ins and
 * makes no network calls, so it runs in Node tests today and Deno Edge
 * Functions later. Output is deterministic (no timestamps) so regeneration is
 * byte-identical.
 */

export interface BranchRow {
  code?: string | null;
  name?: string | null;
  sells?: string[] | null;
  phone_e164?: string | null;
  address?: string | null;
  landmark?: string | null;
  hours?: unknown;
  is_head_office?: boolean | null;
  needs_confirmation?: boolean | null;
  active?: boolean | null;
  sort?: number | null;
}

export interface CatalogRow {
  category?: string | null;
  brand?: string | null;
  series?: string | null;
  price?: number | string | null;
  price_unit?: string | null;
  price_approx?: boolean | null;
  pack_sizes?: string[] | null;
  recommended?: boolean | null;
  on_request?: boolean | null;
  notes?: string | null;
  needs_confirmation?: boolean | null;
  active?: boolean | null;
}

export interface BusinessHoursRow {
  day_of_week?: number | null;
  open_time?: string | null;
  close_time?: string | null;
  closed?: boolean | null;
}

export interface HolidayRow {
  day?: string | null;
  name?: string | null;
}

export interface TransferConfig {
  enabled?: boolean | null;
  number?: string | null;
  hours?: string | null;
}

export interface KnowledgeSettings {
  catalog_version?: number | string | null;
  languages?: string[] | null;
  transfer_enabled?: boolean | null;
  start_hook_mode?: string | null;
  timezone?: string | null;
}

export interface KnowledgeDataset {
  branches: BranchRow[];
  catalog_items: CatalogRow[];
  settings: KnowledgeSettings;
  business_hours?: BusinessHoursRow[] | null;
  holidays?: HolidayRow[] | null;
  transfer?: TransferConfig | null;
}

export interface IncludedEntry {
  type: 'branch' | 'catalog';
  ref: string;
  label: string;
  missing_fields?: string[];
}

export interface ExcludedEntry {
  type: 'branch' | 'catalog';
  ref: string;
  reason: string;
  label?: string;
  detail?: string;
}

export interface KnowledgeBlockResult {
  text: string;
  preview: string;
  included: IncludedEntry[];
  excluded: ExcludedEntry[];
  warnings: string[];
  confirmed_only: boolean;
  catalog_version: number | null;
}

const DAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

/**
 * Return the digits of a phone number separated by single spaces, for the
 * "say digit by digit" hint. Strips every non-digit character; never invents
 * or corrects a digit.
 */
export function formatPhoneSpoken(phoneE164: string): string {
  const digits = String(phoneE164 ?? '').replace(/\D/g, '');
  return digits.split('').join(' ');
}

function formatPhoneDisplay(phoneE164: string): string {
  const digits = String(phoneE164 ?? '').replace(/\D/g, '');
  if (digits.length === 0) return '';
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `${digits.slice(0, 5)} ${digits.slice(5)}`;
  }
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ').trim();
}

/**
 * Sanitise a client-editable string before it enters the prompt text: strip
 * control characters, collapse internal whitespace and trim. Newlines never
 * survive as instruction line breaks.
 */
function sanitizeText(value: unknown): string {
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

function sanitizeList(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const out: string[] = [];
  for (const item of values) {
    const text = sanitizeText(item);
    if (text.length > 0) out.push(text);
  }
  return out;
}

function flattenHours(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return sanitizeText(value);
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => flattenHours(item))
      .filter((item) => item.length > 0)
      .join(', ');
  }
  if (typeof value === 'object') {
    const parts: string[] = [];
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      const cleanKey = sanitizeText(key);
      const cleanValue = flattenHours(item);
      if (cleanKey && cleanValue) parts.push(`${cleanKey}: ${cleanValue}`);
      else if (cleanKey) parts.push(cleanKey);
      else if (cleanValue) parts.push(cleanValue);
    }
    return parts.join('; ');
  }
  return '';
}

function parsePrice(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const num = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(num)) return null;
  return num;
}

function formatPrice(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  if (Number.isInteger(rounded)) return String(rounded);
  return rounded.toFixed(2);
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function branchSortValue(branch: BranchRow): number {
  const num = Number(branch.sort);
  return Number.isFinite(num) ? num : 0;
}

function compareBranches(a: BranchRow, b: BranchRow): number {
  const bySort = branchSortValue(a) - branchSortValue(b);
  if (bySort !== 0) return bySort;
  return compareStrings(sanitizeText(a.code), sanitizeText(b.code));
}

function compareCatalog(a: CatalogRow, b: CatalogRow): number {
  const byCategory = compareStrings(sanitizeText(a.category), sanitizeText(b.category));
  if (byCategory !== 0) return byCategory;
  const byBrand = compareStrings(sanitizeText(a.brand), sanitizeText(b.brand));
  if (byBrand !== 0) return byBrand;
  const seriesA = sanitizeText(a.series);
  const seriesB = sanitizeText(b.series);
  if (seriesA === '' && seriesB === '') return 0;
  if (seriesA === '') return 1;
  if (seriesB === '') return -1;
  return compareStrings(seriesA, seriesB);
}

function branchRef(branch: BranchRow, index: number): string {
  const code = sanitizeText(branch.code);
  return `branch:${code || `row-${index + 1}`}`;
}

function catalogRef(row: CatalogRow, index: number): string {
  const category = sanitizeText(row.category) || 'uncategorised';
  const brand = sanitizeText(row.brand) || 'unknown';
  const series = sanitizeText(row.series);
  if (series) return `catalog:${category}:${brand}:${series}`;
  const key = `${category}:${brand}`;
  return `catalog:${key}:row-${index + 1}`;
}

function catalogLabel(row: CatalogRow): string {
  const brand = sanitizeText(row.brand);
  const series = sanitizeText(row.series);
  return [brand, series].filter((part) => part.length > 0).join(' ') || 'Unnamed catalog row';
}

function resolveCatalogVersion(settings: KnowledgeSettings | undefined | null): number | null {
  const raw = settings ? settings.catalog_version : null;
  if (raw === null || raw === undefined || String(raw).trim() === '') return null;
  const num = typeof raw === 'number' ? raw : Number(String(raw).trim());
  return Number.isFinite(num) ? num : null;
}

function resolveEnabled(settings: KnowledgeSettings | undefined | null, dataset: KnowledgeDataset): boolean {
  const transfer = dataset.transfer || null;
  if (!settings || settings.transfer_enabled !== true) return false;
  if (!transfer || transfer.enabled !== true) return false;
  return sanitizeText(transfer.number).length > 0 && sanitizeText(transfer.hours).length > 0;
}

function renderWireLine(row: CatalogRow): string {
  const brand = sanitizeText(row.brand) || 'Unknown brand';
  const series = sanitizeText(row.series);
  const head = series ? `${brand} ${series}` : brand;
  const parts: string[] = [];
  const packSizes = sanitizeList(row.pack_sizes);
  if (packSizes.length > 0) {
    parts.push(`Coil lengths: ${packSizes.join(', ')} metres.`);
  }
  if (row.recommended === true) parts.push('Recommended.');
  if (row.on_request === true) parts.push('Available on request.');
  const notes = sanitizeText(row.notes);
  if (notes) parts.push(`Notes: ${notes}`);
  return `- ${head}${parts.length > 0 ? ` — ${parts.join(' ')}` : ''}`;
}

export function buildKnowledgeBlock(dataset: KnowledgeDataset): KnowledgeBlockResult {
  const settings = dataset ? dataset.settings : undefined;
  const catalogVersion = resolveCatalogVersion(settings);
  const transferOn = resolveEnabled(settings, dataset);

  const included: IncludedEntry[] = [];
  const excluded: ExcludedEntry[] = [];
  const warnings: string[] = [];

  const branches = Array.isArray(dataset?.branches) ? [...dataset.branches] : [];
  const catalog = Array.isArray(dataset?.catalog_items) ? [...dataset.catalog_items] : [];
  branches.sort(compareBranches);
  catalog.sort(compareCatalog);

  // --- BRANCHES -----------------------------------------------------------
  const branchLines: string[] = [];
  branches.forEach((branch, index) => {
    const ref = branchRef(branch, index);
    const label = sanitizeText(branch.name) || sanitizeText(branch.code) || 'Unnamed branch';
    if (branch.needs_confirmation !== false) {
      excluded.push({ type: 'branch', ref, label, reason: 'needs_confirmation' });
      return;
    }
    if (branch.active === false) {
      excluded.push({ type: 'branch', ref, label, reason: 'inactive' });
      return;
    }
    const parts: string[] = [];
    const missingFields: string[] = [];
    const sells = sanitizeList(branch.sells).join(', ');
    if (sells) parts.push(`Sells: ${sells}.`);
    else missingFields.push('sells');
    const phone = sanitizeText(branch.phone_e164);
    if (phone) {
      parts.push(
        `Phone: ${formatPhoneDisplay(phone)} (Say digit by digit: ${formatPhoneSpoken(phone)}).`,
      );
    } else {
      missingFields.push('phone_e164');
    }
    const address = sanitizeText(branch.address);
    if (address) parts.push(`Address: ${address}.`);
    else missingFields.push('address');
    const landmark = sanitizeText(branch.landmark);
    if (landmark) parts.push(`Landmark: ${landmark}.`);
    else missingFields.push('landmark');
    const hours = flattenHours(branch.hours);
    if (hours) parts.push(`Hours: ${hours}.`);
    else missingFields.push('hours');
    if (missingFields.length > 0) {
      included.push({ type: 'branch', ref, label, missing_fields: missingFields });
    } else {
      included.push({ type: 'branch', ref, label });
    }
    branchLines.push(`- ${label}${parts.length > 0 ? ` — ${parts.join(' ')}` : ''}`);
  });

  // --- CATALOG ------------------------------------------------------------
  const pricedLines: string[] = [];
  const teamConfirmLines: string[] = [];
  const wireLines: string[] = [];

  catalog.forEach((row, index) => {
    const ref = catalogRef(row, index);
    const label = catalogLabel(row);
    const category = sanitizeText(row.category);
    const isWire = category === 'wires';

    if (row.needs_confirmation !== false) {
      excluded.push({ type: 'catalog', ref, label, reason: 'needs_confirmation' });
      return;
    }
    if (row.active === false) {
      excluded.push({ type: 'catalog', ref, label, reason: 'inactive' });
      return;
    }

    if (isWire) {
      included.push({ type: 'catalog', ref, label });
      wireLines.push(renderWireLine(row));
      if (parsePrice(row.price) !== null || sanitizeText(row.price_unit) !== '') {
        excluded.push({
          type: 'catalog',
          ref,
          label,
          reason: 'wire_never_priced',
          detail: 'wire prices are never quoted',
        });
      }
      return;
    }

    const price = parsePrice(row.price);
    const unit = sanitizeText(row.price_unit);
    const brand = sanitizeText(row.brand) || 'Unknown brand';
    const series = sanitizeText(row.series);
    const head = series ? `${brand} ${series}` : brand;
    if (price === null || unit === '') {
      teamConfirmLines.push(head);
      if (price === null) {
        excluded.push({ type: 'catalog', ref, label, reason: 'price_missing' });
      } else {
        excluded.push({ type: 'catalog', ref, label, reason: 'price_unit_missing' });
      }
      return;
    }

    included.push({ type: 'catalog', ref, label });
    const approx = row.price_approx === true;
    const priceText = `${approx ? 'around ' : ''}₹${formatPrice(price)} ${unit}${approx ? ' (approximate)' : ''}`;
    pricedLines.push(`- ${head}: ${priceText}`);
  });

  // --- WARNINGS (fixed deterministic order) -------------------------------
  if (catalogVersion === null) warnings.push('CATALOG_VERSION_MISSING');
  if (branchLines.length === 0) warnings.push('NO_CONFIRMED_BRANCHES');
  if (pricedLines.length === 0) warnings.push('NO_CONFIRMED_PRICES');
  if (wireLines.length === 0) warnings.push('NO_WIRE_NOTES_CONFIRMED');

  // --- OPENING HOURS ------------------------------------------------------
  const hourLines: string[] = [];
  const hoursRows = Array.isArray(dataset?.business_hours) ? [...dataset.business_hours] : [];
  hoursRows.sort((a, b) => {
    const da = Number(a.day_of_week);
    const db = Number(b.day_of_week);
    return (Number.isFinite(da) ? da : 99) - (Number.isFinite(db) ? db : 99);
  });
  for (const row of hoursRows) {
    const day = Number(row.day_of_week);
    if (!Number.isInteger(day) || day < 0 || day > 6) continue;
    if (row.closed === true) {
      hourLines.push(`${DAY_NAMES[day]}: Closed`);
      continue;
    }
    const open = sanitizeText(row.open_time);
    const close = sanitizeText(row.close_time);
    if (open && close) hourLines.push(`${DAY_NAMES[day]}: ${open} to ${close}`);
  }
  const branchHourLines: string[] = [];
  branches.forEach((branch) => {
    if (branch.needs_confirmation !== false || branch.active === false) return;
    const hours = flattenHours(branch.hours);
    if (!hours) return;
    const name = sanitizeText(branch.name) || sanitizeText(branch.code) || 'Unnamed branch';
    branchHourLines.push(`${name}: ${hours}`);
  });
  const holidayLines: string[] = [];
  const holidayRows = Array.isArray(dataset?.holidays) ? [...dataset.holidays] : [];
  holidayRows.sort((a, b) => compareStrings(sanitizeText(a.day), sanitizeText(b.day)));
  for (const holiday of holidayRows) {
    const day = sanitizeText(holiday.day);
    const name = sanitizeText(holiday.name);
    if (!day && !name) continue;
    if (day && name) holidayLines.push(`${day} (${name})`);
    else holidayLines.push(day || name);
  }
  const weeklyHoursEntered = hourLines.length > 0 || branchHourLines.length > 0;
  const hoursEntered = weeklyHoursEntered || holidayLines.length > 0;
  if (!hoursEntered) warnings.push('HOURS_NOT_ENTERED');

  // --- TRANSFER -----------------------------------------------------------
  if (!transferOn) warnings.push('TRANSFER_OFF');

  // --- TEXT ---------------------------------------------------------------
  const lines: string[] = [];
  lines.push('# Agent Knowledge Block');
  lines.push('');
  lines.push(
    `Knowledge version (catalog_version): ${catalogVersion === null ? 'not set' : String(catalogVersion)}`,
  );
  lines.push('This block contains confirmed rows only. Never state anything that is not in this block.');
  lines.push('');
  lines.push('## BRANCHES');
  if (branchLines.length === 0) {
    lines.push(
      'No confirmed branch details are in this block. Do not state any branch name, address, landmark, phone number or hours that is not in this block.',
    );
  } else {
    for (const line of branchLines) lines.push(line);
  }
  lines.push('');
  lines.push('## SWITCHES AND PRICES');
  if (pricedLines.length === 0) {
    lines.push(
      'No confirmed prices with a confirmed unit are in this block. Do not quote any price or unit that is not in this block; say the team will confirm.',
    );
  } else {
    for (const line of pricedLines) lines.push(line);
  }
  if (teamConfirmLines.length > 0) {
    lines.push('');
    lines.push('TEAM WILL CONFIRM');
    for (const line of teamConfirmLines) {
      lines.push(`- ${line}: price to be confirmed by the team.`);
    }
  }
  lines.push('');
  lines.push('## WIRES');
  if (wireLines.length === 0) {
    lines.push(
      'No confirmed wire details are in this block. Never quote a wire price. Follow the fixed wire policy in your instructions; for anything not covered by that policy, say the team will confirm.',
    );
  } else {
    for (const line of wireLines) lines.push(line);
    lines.push('Never quote a wire price. For anything not covered here, say the team will confirm.');
  }
  lines.push('');
  lines.push('## OPENING HOURS');
  if (!hoursEntered) {
    lines.push(
      'Opening hours have not been entered. Never state or guess opening hours. If a caller asks about opening hours, give the confirmed branch phone number from the BRANCHES section when one is in the block.',
    );
  } else {
    for (const line of hourLines) lines.push(`- ${line}`);
    for (const line of branchHourLines) lines.push(`- ${line}`);
    for (const line of holidayLines) lines.push(`- Holiday closure: ${line}`);
    if (!weeklyHoursEntered) {
      lines.push(
        'Regular weekly opening hours have not been entered; only the holiday closures listed above are known. Never state or guess any other opening hours. If a caller asks about opening hours, give the confirmed branch phone number from the BRANCHES section when one is in the block.',
      );
    }
    lines.push('Only the opening hours listed here may be stated. Never state any other hours.');
  }
  lines.push('');
  lines.push('## TRANSFER');
  if (transferOn) {
    const transfer = dataset.transfer as TransferConfig;
    const number = sanitizeText(transfer.number);
    const hours = sanitizeText(transfer.hours);
    lines.push(
      `Transfers are ON. Transfer hours: ${hours}. Transfer number: ${formatPhoneDisplay(number)} (Say digit by digit: ${formatPhoneSpoken(number)}).`,
    );
    lines.push(
      'Transfer only as the transfer table in your instructions says, and only during the transfer hours above. Say one short line first.',
    );
  } else {
    lines.push(
      'Transfers are OFF. Never transfer. Take a message, note a ticket, and promise no time.',
    );
  }
  lines.push('');
  lines.push('## NOT IN THIS BLOCK');
  lines.push(
    'For any brand, series, size, price or unit that is not in this block: never guess. Collect the details, say the team will confirm, and mark a product_followup ticket intent. Quote only unit prices from this block; never add prices into totals or multiply by quantity.',
  );
  lines.push('');

  // --- PREVIEW ------------------------------------------------------------
  const previewLines: string[] = [];
  previewLines.push('# Knowledge Block Preview');
  previewLines.push('');
  previewLines.push(
    `Knowledge version (catalog_version): ${catalogVersion === null ? 'not set' : String(catalogVersion)}`,
  );
  previewLines.push('Confirmed only: yes');
  previewLines.push('');
  previewLines.push('## Included');
  previewLines.push('');
  if (included.length === 0) {
    previewLines.push('- None');
  } else {
    for (const entry of included) {
      const missing = entry.missing_fields && entry.missing_fields.length > 0
        ? ` (field-missing: ${entry.missing_fields.join(', ')})`
        : '';
      previewLines.push(`- ${entry.ref} — ${entry.label}${missing}`);
    }
  }
  previewLines.push('');
  previewLines.push('## Excluded');
  previewLines.push('');
  if (excluded.length === 0) {
    previewLines.push('- None');
  } else {
    for (const entry of excluded) {
      const label = entry.label ? ` (${entry.label})` : '';
      const detail = entry.detail ? ` — ${entry.detail}` : '';
      previewLines.push(`- ${entry.ref}${label} — ${entry.reason}${detail}`);
    }
  }
  previewLines.push('');
  previewLines.push('## Warnings');
  previewLines.push('');
  if (warnings.length === 0) {
    previewLines.push('- None');
  } else {
    for (const warning of warnings) previewLines.push(`- ${warning}`);
  }
  previewLines.push('');

  return {
    text: lines.join('\n'),
    preview: previewLines.join('\n'),
    included,
    excluded,
    warnings,
    confirmed_only: true,
    catalog_version: catalogVersion,
  };
}
