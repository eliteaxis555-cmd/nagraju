// Pure range-paging helper for complete PostgREST reads on the static
// dashboard (Phase 5, UI-02, UI-03, UI-05). No framework, Node, env or
// network imports; the caller supplies a query-builder factory and each loop
// iteration requests a fresh range from the server until a short page ends
// the read. A high safety bound prevents an infinite loop if a server keeps
// returning full pages, and reports an error instead of silently truncating.

export const DEFAULT_PAGE_SIZE = 500;
export const MAX_PAGES = 1000;

function normalisePositiveInteger(value, fallback) {
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

/**
 * @param {() => { range: (from: number, to: number) => Promise<{ data?: unknown[], error?: unknown }> }} buildQuery
 * @param {{ pageSize?: number, maxPages?: number }} [options]
 * @returns {Promise<{ data: unknown[], error: unknown }>}
 */
export async function fetchAllRows(buildQuery, options = {}) {
  if (typeof buildQuery !== 'function') {
    return { data: [], error: 'invalid_query' };
  }
  const opts = options && typeof options === 'object' ? options : {};
  const pageSize = normalisePositiveInteger(opts.pageSize, DEFAULT_PAGE_SIZE);
  const maxPages = normalisePositiveInteger(opts.maxPages, MAX_PAGES);
  const rows = [];
  let from = 0;

  for (let page = 0; page < maxPages; page += 1) {
    let query;
    try {
      query = buildQuery();
    } catch {
      return { data: [], error: 'invalid_query' };
    }
    if (!query || typeof query.range !== 'function') {
      return { data: [], error: 'invalid_query' };
    }

    let result;
    try {
      result = await query.range(from, from + pageSize - 1);
    } catch {
      return { data: [], error: 'query_failed' };
    }
    if (result && result.error) {
      return { data: [], error: result.error };
    }
    const pageRows = result && Array.isArray(result.data) ? result.data : [];
    for (const row of pageRows) {
      rows.push(row);
    }
    if (pageRows.length < pageSize) {
      return { data: rows, error: null };
    }
    from += pageSize;
  }

  return { data: [], error: 'pagination_limit_exceeded' };
}
