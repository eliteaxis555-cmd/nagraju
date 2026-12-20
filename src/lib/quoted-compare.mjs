// Pure browser mirror of supabase/functions/_shared/quote-check.ts.
// The comparison semantics are intentionally identical to the Phase 3 server
// check; tests import both modules and prove parity. No server import here.

const CURRENCY_AMOUNT_SOURCE =
  '(?:\\u20B9|\\b(?:rs|inr)\\.?)\\s*(\\d[\\d,]*(?:\\.\\d+)?)|(\\d[\\d,]*(?:\\.\\d+)?)\\s*(?:\\u20B9|\\b(?:rs|inr|rupees?)\\.?(?![A-Za-z]))|(?<![\\d.,])(\\d[\\d,]*\\.\\d+)(?![\\d.,])';

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function trimmedString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function numericPrice(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : null;
  }
  if (typeof value === 'string') {
    const cleaned = value.trim().replace(/,/g, '');
    if (cleaned.length === 0) return null;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

function isEligible(row) {
  if (row === null || typeof row !== 'object') return false;
  if (row.needs_confirmation !== false) return false;
  if (row.active === false) return false;
  if (numericPrice(row.price) === null) return false;
  if (trimmedString(row.price_unit).length === 0) return false;
  return true;
}

function namesOf(row) {
  const names = [];
  for (const raw of [row.brand, row.series]) {
    const name = trimmedString(raw);
    if (name.length > 0) names.push(name);
  }
  return names;
}

function extractAmounts(text) {
  const amounts = [];
  const re = new RegExp(CURRENCY_AMOUNT_SOURCE, 'gi');
  let match;
  while ((match = re.exec(text)) !== null) {
    const raw = match[1] ?? match[2] ?? match[3];
    if (typeof raw === 'string' && raw.length > 0) {
      const parsed = Number(raw.replace(/,/g, ''));
      if (Number.isFinite(parsed)) amounts.push(parsed);
    }
    if (match[0].length === 0) re.lastIndex++;
  }
  return amounts;
}

export function detectQuotedMismatchLocal(quotedItems, catalog) {
  const quote = typeof quotedItems === 'string' ? quotedItems.trim() : '';
  if (quote.length === 0) {
    return { mismatch: false, reason: null, quoted_amounts: [], matched_series: [] };
  }

  const rows = Array.isArray(catalog)
    ? catalog.filter((row) => row !== null && typeof row === 'object')
    : [];
  const quoteLower = quote.toLowerCase();
  const eligible = rows.filter((row) => isEligible(row));
  const ineligible = rows.filter((row) => !isEligible(row));

  const matchedSeries = [];
  const seenSeries = new Set();
  for (const row of eligible) {
    const series = trimmedString(row.series);
    if (series.length === 0) continue;
    const lower = series.toLowerCase();
    if (quoteLower.includes(lower) && !seenSeries.has(lower)) {
      seenSeries.add(lower);
      matchedSeries.push(series);
    }
  }

  const allKnownNames = new Set();
  for (const row of rows) {
    for (const name of namesOf(row)) allKnownNames.add(name.toLowerCase());
  }
  const mentionsKnownName = Array.from(allKnownNames).some((name) =>
    quoteLower.includes(name),
  );

  const amounts = extractAmounts(quote);
  if (amounts.length === 0 && !mentionsKnownName) {
    return {
      mismatch: false,
      reason: null,
      quoted_amounts: amounts,
      matched_series: matchedSeries,
    };
  }

  const eligibleNames = new Set();
  for (const row of eligible) {
    for (const name of namesOf(row)) eligibleNames.add(name.toLowerCase());
  }
  let unconfirmedMention = false;
  for (const row of ineligible) {
    for (const name of namesOf(row)) {
      const lower = name.toLowerCase();
      if (!eligibleNames.has(lower) && quoteLower.includes(lower)) {
        unconfirmedMention = true;
      }
    }
  }
  if (unconfirmedMention) {
    return {
      mismatch: true,
      reason: 'quoted_item_unconfirmed_or_unitless',
      quoted_amounts: amounts,
      matched_series: matchedSeries,
    };
  }

  const eligiblePriceCents = eligible.map((row) =>
    Math.round(numericPrice(row.price) * 100),
  );
  for (const amount of amounts) {
    const cents = Math.round(amount * 100);
    if (!eligiblePriceCents.includes(cents)) {
      return {
        mismatch: true,
        reason: 'quoted_amount_not_published',
        quoted_amounts: amounts,
        matched_series: matchedSeries,
      };
    }
  }

  return {
    mismatch: false,
    reason: null,
    quoted_amounts: amounts,
    matched_series: matchedSeries,
  };
}

const MAX_RELEVANT_ROWS = 50;

export function relevantCatalogRows(call, catalogRows) {
  if (!isPlainObject(call)) return [];
  const rows = Array.isArray(catalogRows)
    ? catalogRows.filter((row) => row !== null && typeof row === 'object')
    : [];
  const brand = trimmedString(call.brand).toLowerCase();
  const series = trimmedString(call.series).toLowerCase();
  const category = trimmedString(call.product_category).toLowerCase();
  if (!brand && !series && !category) return [];

  const matched = [];
  for (const row of rows) {
    const rowBrand = trimmedString(row.brand).toLowerCase();
    const rowSeries = trimmedString(row.series).toLowerCase();
    const rowCategory = trimmedString(row.category).toLowerCase();
    const brandMatch = Boolean(brand) && rowBrand === brand;
    const seriesMatch =
      Boolean(series) &&
      (rowSeries === series || (rowSeries.length > 0 && rowSeries.includes(series)));
    const categoryMatch = Boolean(category) && rowCategory === category;
    if (brandMatch || seriesMatch || categoryMatch) {
      matched.push(row);
      if (matched.length >= MAX_RELEVANT_ROWS) break;
    }
  }
  return matched;
}

export function comparisonSummary(call, catalogRows) {
  const safeCall = isPlainObject(call) ? call : {};
  const quoted = typeof safeCall.quoted_items === 'string' ? safeCall.quoted_items.trim() : '';
  const rows = relevantCatalogRows(safeCall, catalogRows);
  const fullCatalog = Array.isArray(catalogRows) ? catalogRows : [];
  const callCatalogVersion = Number.isInteger(safeCall.catalog_version)
    ? safeCall.catalog_version
    : null;
  const reviewFlagged =
    Array.isArray(safeCall.review_flags) && safeCall.review_flags.includes('quoted_mismatch');

  if (!quoted) {
    return {
      status: 'no_quote',
      reason: null,
      quotedAmounts: [],
      matchedSeries: [],
      rows,
      callCatalogVersion,
      reviewFlagged,
    };
  }

  // Status/reason come from the FULL catalog (same scope as the server
  // detectQuotedMismatch); rows is only the filtered display list.
  const cmp = detectQuotedMismatchLocal(quoted, fullCatalog);
  return {
    status: cmp.mismatch ? 'mismatch' : 'match',
    reason: cmp.reason,
    quotedAmounts: cmp.quoted_amounts,
    matchedSeries: cmp.matched_series,
    rows,
    callCatalogVersion,
    reviewFlagged,
  };
}
