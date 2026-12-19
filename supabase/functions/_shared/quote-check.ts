/**
 * Quoted-price safety comparison (Phase 3, PIPE-09/PIPE-15, T-3-05).
 *
 * Compares the extracted `quoted_items` free text with the confirmed,
 * active, priced, unit-bearing catalog rows. Published amounts must match
 * an eligible row to 2 decimals; a brand/series that exists only in
 * unconfirmed/inactive/unitless rows flags as unconfirmed. Missing catalog
 * rows mean any quoted amount mismatches (nothing is invented).
 *
 * Erasable TypeScript only (no Node imports, no env reads, no I/O).
 */

export interface CatalogRowForQuote {
  category?: string | null;
  brand?: string | null;
  series?: string | null;
  price?: number | string | null;
  price_approx?: boolean | null;
  price_unit?: string | null;
  needs_confirmation?: boolean | null;
  active?: boolean | null;
}

export interface QuoteCheckResult {
  mismatch: boolean;
  reason: string | null;
  quoted_amounts: number[];
  matched_series: string[];
}

const CURRENCY_AMOUNT_SOURCE =
  '(?:\\u20B9|\\b(?:rs|inr)\\.?)\\s*(\\d[\\d,]*(?:\\.\\d+)?)|(\\d[\\d,]*(?:\\.\\d+)?)\\s*(?:\\u20B9|\\b(?:rs|inr|rupees?)\\.?(?![A-Za-z]))|(?<![\\d.,])(\\d[\\d,]*\\.\\d+)(?![\\d.,])';

function trimmedString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function numericPrice(value: unknown): number | null {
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

function isEligible(row: CatalogRowForQuote): boolean {
  if (row === null || typeof row !== 'object') return false;
  if (row.needs_confirmation !== false) return false;
  if (row.active === false) return false;
  if (numericPrice(row.price) === null) return false;
  if (trimmedString(row.price_unit).length === 0) return false;
  return true;
}

function namesOf(row: CatalogRowForQuote): string[] {
  const names: string[] = [];
  for (const raw of [row.brand, row.series]) {
    const name = trimmedString(raw);
    if (name.length > 0) names.push(name);
  }
  return names;
}

function extractAmounts(text: string): number[] {
  const amounts: number[] = [];
  const re = new RegExp(CURRENCY_AMOUNT_SOURCE, 'gi');
  let match: RegExpExecArray | null;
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

/** Compare quoted text against the published catalog deterministically. */
export function detectQuotedMismatch(
  quotedItems: string | null | undefined,
  catalog: CatalogRowForQuote[] | null | undefined,
): QuoteCheckResult {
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

  const matchedSeries: string[] = [];
  const seenSeries = new Set<string>();
  for (const row of eligible) {
    const series = trimmedString(row.series);
    if (series.length === 0) continue;
    const lower = series.toLowerCase();
    if (quoteLower.includes(lower) && !seenSeries.has(lower)) {
      seenSeries.add(lower);
      matchedSeries.push(series);
    }
  }

  const allKnownNames = new Set<string>();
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

  const eligibleNames = new Set<string>();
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
    Math.round((numericPrice(row.price) as number) * 100),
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
