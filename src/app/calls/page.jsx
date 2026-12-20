'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useDashboardSession } from '../../lib/session-context.jsx';
import { formatIst } from '../../lib/ist.mjs';
import {
  CALL_INTENTS,
  CALL_OUTCOMES,
  CALL_SENTIMENTS,
  CALL_PRODUCT_CATEGORIES,
  CALL_SITE_IN_VIZAG,
  EMPTY_CALL_FILTERS,
  normaliseCallFilters,
  buildCallListQuerySpec,
  formatCurrencyINR,
  PAGE_SIZE,
} from '../../lib/calls.mjs';
import { useLiveRefresh } from '../../lib/use-live-refresh.mjs';

function booleanSelectValue(value) {
  if (value === true || value === 'yes') return 'yes';
  if (value === false || value === 'no') return 'no';
  return '';
}

function CallsView() {
  const searchParams = useSearchParams();
  const { client, profile, status } = useDashboardSession();

  const initialFilters = useMemo(() => {
    const entries = searchParams ? Array.from(searchParams.entries()) : [];
    return normaliseCallFilters(Object.fromEntries(entries));
  }, [searchParams]);

  const [draft, setDraft] = useState(() => ({ ...initialFilters }));
  const [applied, setApplied] = useState(() => ({ ...initialFilters }));
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const requestSeqRef = useRef(0);

  const load = useCallback(
    async (pageIndex, filters, options = {}) => {
      if (!client || status !== 'active') return;
      const seq = requestSeqRef.current + 1;
      requestSeqRef.current = seq;
      const background = Boolean(options && options.background === true);
      if (!background) {
        setLoading(true);
        setError('');
      }
      try {
        const spec = buildCallListQuerySpec(filters);
        let query = client.from('v_calls_masked').select(spec.columnList);
        for (const predicate of spec.predicates) {
          if (predicate.op === 'eq') {
            query = query.eq(predicate.column, predicate.value);
          } else if (predicate.op === 'neq') {
            query = query.neq(predicate.column, predicate.value);
          } else if (predicate.op === 'ilike') {
            query = query.ilike(predicate.column, predicate.value);
          } else if (predicate.op === 'gte') {
            query = query.gte(predicate.column, predicate.value);
          } else if (predicate.op === 'lt') {
            query = query.lt(predicate.column, predicate.value);
          }
        }
        const from = pageIndex * PAGE_SIZE;
        const result = await query
          .order(spec.order.column, { ascending: spec.order.ascending })
          .range(from, from + PAGE_SIZE);
        if (seq !== requestSeqRef.current) return;
        if (result?.error) throw new Error('load_failed');
        const fetched = Array.isArray(result?.data) ? result.data : [];
        setRows(fetched.slice(0, PAGE_SIZE));
        setHasMore(fetched.length > PAGE_SIZE);
        setError('');
        setLoading(false);
      } catch {
        if (seq !== requestSeqRef.current) return;
        if (!background) {
          setRows([]);
          setHasMore(false);
          setLoading(false);
          setError('Could not load calls. Try again.');
        }
      }
    },
    [client, status],
  );

  useEffect(() => {
    if (status === 'active' && client) {
      load(page, applied);
    }
  }, [status, client, page, applied, profile?.id, load]);

  useEffect(() => {
    return () => {
      requestSeqRef.current += 1;
    };
  }, []);

  useLiveRefresh(client, ['calls'], () => load(page, applied, { background: true }));

  const handleDraftChange = (event) => {
    const { name, value } = event.target;
    setDraft((current) => ({ ...current, [name]: value }));
  };

  const handleApply = (event) => {
    event.preventDefault();
    setApplied(normaliseCallFilters(draft));
    setPage(0);
    setNotice('Filters applied.');
  };

  const handleClear = () => {
    setDraft({ ...EMPTY_CALL_FILTERS });
    setApplied({ ...EMPTY_CALL_FILTERS });
    setPage(0);
    setNotice('Filters cleared.');
  };

  return (
    <main className="page">
      <header className="page-head">
        <div className="page-head-row">
          <div>
            <h1>Calls</h1>
            <p className="page-subtitle">Filter the call log and open a call to review its conversation, quote, and follow-up.</p>
          </div>
          <span className="role-badge">{profile?.role === 'viewer' ? 'Viewer · read-only' : profile?.role || 'Staff'}</span>
        </div>
        <p className="muted small">
          Times shown in IST.{' '}
          {profile?.role === 'viewer' ? 'Phone numbers are masked for viewer accounts.' : ''}
        </p>
      </header>

      <form className="filter-toolbar" onSubmit={handleApply}>
        <div className="filter-grid">
          <h2 className="filter-group-title">Call details</h2>
          <div className="field">
            <label className="label" htmlFor="calls-filter-intent">
              Intent
            </label>
            <select
              id="calls-filter-intent"
              name="intent"
              className="select"
              value={draft.intent}
              onChange={handleDraftChange}
            >
              <option value="">All intents</option>
              {CALL_INTENTS.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label className="label" htmlFor="calls-filter-outcome">
              Outcome
            </label>
            <select
              id="calls-filter-outcome"
              name="outcome"
              className="select"
              value={draft.outcome}
              onChange={handleDraftChange}
            >
              <option value="">All outcomes</option>
              {CALL_OUTCOMES.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label className="label" htmlFor="calls-filter-product-category">
              Product category
            </label>
            <select
              id="calls-filter-product-category"
              name="product_category"
              className="select"
              value={draft.product_category}
              onChange={handleDraftChange}
            >
              <option value="">All categories</option>
              {CALL_PRODUCT_CATEGORIES.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label className="label" htmlFor="calls-filter-brand">
              Brand
            </label>
            <input
              id="calls-filter-brand"
              name="brand"
              type="text"
              className="input"
              value={draft.brand}
              onChange={handleDraftChange}
            />
          </div>

          <div className="field">
            <label className="label" htmlFor="calls-filter-site-in-vizag">
              In Vizag
            </label>
            <select
              id="calls-filter-site-in-vizag"
              name="site_in_vizag"
              className="select"
              value={draft.site_in_vizag}
              onChange={handleDraftChange}
            >
              <option value="">Any</option>
              {CALL_SITE_IN_VIZAG.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label className="label" htmlFor="calls-filter-sentiment">
              Sentiment
            </label>
            <select
              id="calls-filter-sentiment"
              name="sentiment"
              className="select"
              value={draft.sentiment}
              onChange={handleDraftChange}
            >
              <option value="">Any</option>
              {CALL_SENTIMENTS.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label className="label" htmlFor="calls-filter-language">
              Language
            </label>
            <input
              id="calls-filter-language"
              name="language"
              type="text"
              className="input"
              value={draft.language}
              onChange={handleDraftChange}
            />
          </div>

          <div className="field">
            <label className="label" htmlFor="calls-filter-date">
              Date (IST)
            </label>
            <input
              id="calls-filter-date"
              name="date"
              type="date"
              className="input"
              aria-label="Date (IST)"
              value={draft.date}
              onChange={handleDraftChange}
            />
          </div>

          <h2 className="filter-group-title">Review</h2>
          <div className="field">
            <label className="label" htmlFor="calls-filter-transferred">
              Transferred
            </label>
            <select
              id="calls-filter-transferred"
              name="transferred"
              className="select"
              value={booleanSelectValue(draft.transferred)}
              onChange={handleDraftChange}
            >
              <option value="">Any</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </select>
          </div>

          <div className="field">
            <label className="label" htmlFor="calls-filter-flagged">
              Flagged
            </label>
            <select
              id="calls-filter-flagged"
              name="flagged"
              className="select"
              value={booleanSelectValue(draft.flagged)}
              onChange={handleDraftChange}
            >
              <option value="">Any</option>
              <option value="yes">Flagged</option>
              <option value="no">Not flagged</option>
            </select>
          </div>
        </div>

        <div className="toolbar">
          <div className="row">
            {notice ? (
              <span className="muted" role="status" aria-live="polite">
                {notice}
              </span>
            ) : null}
          </div>
          <div className="row">
          <button type="submit" className="btn btn-primary">
            Apply
          </button>
          <button type="button" className="btn" onClick={handleClear}>
            Clear
          </button>
          </div>
        </div>
      </form>

      {loading ? (
        <p role="status" aria-live="polite">
          Loading calls…
        </p>
      ) : error ? (
        <div className="notice notice-error" role="alert">
          <p>{error}</p>
          <button type="button" className="btn" onClick={() => load(page, applied)}>
            Retry
          </button>
        </div>
      ) : rows.length === 0 ? (
        <div className="empty-state">
          <strong className="empty-state-title">No calls match these filters.</strong>
          <span>Adjust or clear the filters to review more calls.</span>
        </div>
      ) : (
        <div className="card">
          <div className="card-head">
            <div><h2>Call log</h2><p className="muted small">50 calls per page · newest first</p></div>
            <span className="pill pill-cold">Live updates on</span>
          </div>
          <div className="table-wrap" tabIndex={0} aria-label="Scrollable calls table">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Started (IST)</th>
                <th scope="col">Caller</th>
                <th scope="col">Intent / Outcome</th>
                <th scope="col">Product</th>
                <th scope="col">Sentiment</th>
                <th scope="col">Language</th>
                <th scope="col">Transfer</th>
                <th scope="col">Star</th>
                <th scope="col">Flags</th>
                <th scope="col">Summary</th>
                <th scope="col">Links</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.id}
                  className={row.review_state === 'flagged' ? 'call-row call-row-flagged' : 'call-row'}
                >
                  <td className="mono">{formatIst(row.started_at)}</td>
                  <td className="mono">{row.phone_e164 || '—'}</td>
                  <td>
                    <div>{row.intent || '—'}</div>
                    <div className="muted">{row.outcome || '—'}</div>
                  </td>
                  <td>
                    {[row.product_category, row.brand, row.series].filter(Boolean).join(' · ') ||
                      '—'}
                  </td>
                  <td>{row.sentiment || '—'}</td>
                  <td>{row.language || '—'}</td>
                  <td>
                    {row.transferred
                      ? 'Yes · Answered: ' +
                        (row.transfer_answered === true
                          ? 'Yes'
                          : row.transfer_answered === false
                            ? 'No'
                            : 'Unknown')
                      : 'No'}
                  </td>
                  <td>{row.starred_for_archive ? '★' : '—'}</td>
                  <td>
                    {row.review_state === 'flagged' ? (
                      <span className="pill pill-warm">
                        {'Flagged' +
                          (Array.isArray(row.review_flags) && row.review_flags.length > 0
                            ? ' (' + row.review_flags.join(', ') + ')'
                            : '')}
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>
                          <div className="clip-2" title={row.summary || undefined}>{row.summary || '—'}</div>
                    {row.charge !== null && row.charge !== undefined ? (
                      <div className="muted">{formatCurrencyINR(row.charge)}</div>
                    ) : null}
                  </td>
                  <td>
                    <div className="row">
                      <Link href={`/call?id=${row.id}`}>Open call</Link>
                      {row.contact_id ? (
                        <Link href={`/contacts?id=${row.contact_id}`}>Contact</Link>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
      )}

      {!loading && !error ? (
        <div className="pagination">
          <button
            type="button"
            className="btn"
            disabled={page === 0 || loading}
            onClick={() => setPage((current) => Math.max(0, current - 1))}
          >
            Previous
          </button>
          <span className="muted">Page {page + 1}</span>
          <button
            type="button"
            className="btn"
            disabled={!hasMore || loading}
            onClick={() => setPage((current) => current + 1)}
          >
            Next
          </button>
        </div>
      ) : null}
    </main>
  );
}

export default function CallsPage() {
  return (
    <Suspense fallback={<p role="status" aria-live="polite">Loading calls…</p>}>
      <CallsView />
    </Suspense>
  );
}
