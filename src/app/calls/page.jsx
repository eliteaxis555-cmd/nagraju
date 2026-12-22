'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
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
import Icon from '../../components/Icon.jsx';

const CALL_TABS = [
  { key: 'all', label: 'All calls' },
  { key: 'inbound', label: 'Inbound' },
  { key: 'outbound', label: 'Outbound' },
  { key: 'flagged', label: 'Flagged' },
  { key: 'archived', label: 'Archived' },
];

const FILTER_LABELS = {
  intent: 'Intent',
  outcome: 'Outcome',
  product_category: 'Product category',
  brand: 'Brand',
  site_in_vizag: 'In Vizag',
  sentiment: 'Sentiment',
  language: 'Language',
  date: 'Date (IST)',
  transferred: 'Transferred',
  flagged: 'Flagged',
};

function booleanSelectValue(value) {
  if (value === true || value === 'yes') return 'yes';
  if (value === false || value === 'no') return 'no';
  return '';
}

function filterChipText(key, value) {
  if (key === 'transferred' || key === 'flagged') {
    return `${FILTER_LABELS[key]}: ${value === true ? 'Yes' : 'No'}`;
  }
  return `${FILTER_LABELS[key]}: ${value}`;
}

function csvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

function CallsView() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { client, profile, status } = useDashboardSession();

  const initialFilters = useMemo(() => {
    const entries = searchParams ? Array.from(searchParams.entries()) : [];
    return normaliseCallFilters(Object.fromEntries(entries));
  }, [searchParams]);

  const [draft, setDraft] = useState(() => ({ ...initialFilters }));
  const [applied, setApplied] = useState(() => ({ ...initialFilters }));
  const [tab, setTab] = useState('all');
  const [query, setQuery] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [online, setOnline] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const requestSeqRef = useRef(0);
  const filterButtonRef = useRef(null);
  const filterDrawerRef = useRef(null);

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
        if (tab === 'inbound') {
          query = query.eq('direction', 'inbound');
        } else if (tab === 'outbound') {
          query = query.eq('direction', 'outbound');
        } else if (tab === 'flagged') {
          query = query.eq('review_state', 'flagged');
        } else if (tab === 'archived') {
          query = query.eq('starred_for_archive', true);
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
    [client, status, tab],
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

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    if (typeof navigator !== 'undefined' && navigator.onLine === false) setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  useEffect(() => {
    if (!filtersOpen) return undefined;
    const timer = setTimeout(() => {
      const first = filterDrawerRef.current?.querySelector(
        'select:not([disabled]), input:not([disabled]), button:not([disabled])',
      );
      if (first && typeof first.focus === 'function') first.focus();
    }, 20);
    return () => clearTimeout(timer);
  }, [filtersOpen]);

  const closeFilters = () => {
    setFiltersOpen(false);
    const opener = filterButtonRef.current;
    if (opener && typeof opener.focus === 'function') opener.focus();
  };

  const trapFilterFocus = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeFilters();
      return;
    }
    if (event.key !== 'Tab') return;
    const root = event.currentTarget;
    const nodes = Array.from(
      root.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    );
    if (nodes.length === 0) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (event.shiftKey && event.target === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && event.target === last) {
      event.preventDefault();
      first.focus();
    }
  };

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
    setFiltersOpen(false);
  };

  const handleClear = () => {
    setDraft({ ...EMPTY_CALL_FILTERS });
    setApplied({ ...EMPTY_CALL_FILTERS });
    setPage(0);
    setNotice('Filters cleared.');
  };

  const handleRemoveFilter = (key) => {
    const next = normaliseCallFilters({ ...applied, [key]: EMPTY_CALL_FILTERS[key] });
    setDraft(next);
    setApplied(next);
    setPage(0);
    setNotice('Filter removed.');
  };

  const handleTab = (nextTab) => {
    setTab(nextTab);
    setPage(0);
  };

  const handleRowClick = (event, callId) => {
    const target = event?.target;
    if (target && typeof target.closest === 'function') {
      if (target.closest('a, button, input, select, textarea, summary, details')) return;
    }
    router.push(`/call?id=${callId}`);
  };

  const handleRowKeyDown = (event, callId) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      router.push(`/call?id=${callId}`);
    }
  };

  const activeFilterKeys = Object.keys(FILTER_LABELS).filter((key) => {
    const value = applied[key];
    if (key === 'transferred' || key === 'flagged') return value === true || value === false;
    return typeof value === 'string' && value.trim() !== '';
  });

  const trimmedQuery = query.trim().toLowerCase();
  const visibleRows = trimmedQuery
    ? rows.filter((row) =>
        [
          row.phone_e164,
          row.intent,
          row.outcome,
          row.product_category,
          row.brand,
          row.series,
          row.sentiment,
          row.language,
          row.summary,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(trimmedQuery),
      )
    : rows;

  const handleExport = () => {
    if (typeof window === 'undefined') return;
    const header = [
      'Started (IST)',
      'Caller',
      'Intent',
      'Outcome',
      'Product',
      'Sentiment',
      'Language',
      'Transfer',
      'Starred',
      'Flags',
      'Summary',
      'Charge',
    ];
    const lines = [header.map(csvCell).join(',')];
    for (const row of visibleRows) {
      lines.push(
        [
          formatIst(row.started_at),
          row.phone_e164 || '—',
          row.intent || '',
          row.outcome || '',
          [row.product_category, row.brand, row.series].filter(Boolean).join(' · '),
          row.sentiment || '',
          row.language || '',
          row.transferred
            ? `Yes · Answered: ${
                row.transfer_answered === true
                  ? 'Yes'
                  : row.transfer_answered === false
                    ? 'No'
                    : 'Unknown'
              }`
            : 'No',
          row.starred_for_archive ? 'Yes' : 'No',
          row.review_state === 'flagged'
            ? Array.isArray(row.review_flags)
              ? row.review_flags.join('; ')
              : ''
            : '',
          row.summary || '',
          formatCurrencyINR(row.charge),
        ]
          .map(csvCell)
          .join(','),
      );
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = window.URL.createObjectURL(blob);
    const link = window.document.createElement('a');
    link.href = url;
    link.download = 'calls.csv';
    link.click();
    window.URL.revokeObjectURL(url);
  };

  return (
    <main className="page">
      <header className="page-head">
        <div>
          <h1>Calls</h1>
          <p className="page-subtitle">
            Explore conversations handled by your AI receptionist.
          </p>
          <p className="muted small">
            Times shown in IST.{' '}
            {profile?.role === 'viewer' ? 'Phone numbers are masked for viewer accounts.' : ''}
          </p>
        </div>
        <div className="page-actions">
          <span className="role-badge">
            {profile?.role === 'viewer' ? 'Viewer · read-only' : profile?.role || 'Staff'}
          </span>
          <button type="button" className="btn" onClick={handleExport}>
            <Icon name="download" size={16} /> Export CSV
          </button>
        </div>
      </header>

      {!online ? (
        <div className="notice notice-warn online-notice" role="status">
          <div>
            <strong>Live updates are temporarily unavailable.</strong> Showing the last loaded
            information. The phone agent is not affected by this dashboard connection issue.
          </div>
          <button type="button" className="btn btn--sm" onClick={() => load(page, applied)}>
            Retry
          </button>
        </div>
      ) : null}

      <div className="tabs-row" role="tablist" aria-label="Call views">
        {CALL_TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            className={tab === item.key ? 'tab-btn is-active' : 'tab-btn'}
            onClick={() => handleTab(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="toolbar">
        <div className="search-input">
          <Icon name="search" size={16} />
          <input
            className="input"
            type="text"
            placeholder="Search calls..."
            aria-label="Search calls"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <button
          ref={filterButtonRef}
          type="button"
          className="btn"
          aria-expanded={filtersOpen}
          aria-haspopup="dialog"
          onClick={() => setFiltersOpen(true)}
        >
          <Icon name="filter" size={16} /> Filters
          {activeFilterKeys.length > 0 ? (
            <span className="count-badge">{activeFilterKeys.length}</span>
          ) : null}
        </button>
        {notice ? (
          <span className="muted small" role="status" aria-live="polite">
            {notice}
          </span>
        ) : null}
      </div>

      {activeFilterKeys.length > 0 ? (
        <div className="filter-chips">
          {activeFilterKeys.map((key) => (
            <span className="chip" key={key}>
              {filterChipText(key, applied[key])}
              <button
                type="button"
                aria-label={`Remove ${FILTER_LABELS[key]} filter`}
                onClick={() => handleRemoveFilter(key)}
              >
                <Icon name="x" size={11} />
              </button>
            </span>
          ))}
          <button type="button" className="btn btn--link" onClick={handleClear}>
            Clear all
          </button>
        </div>
      ) : null}

      {filtersOpen ? (
        <div
          className="drawer-backdrop filter-drawer-backdrop"
          role="presentation"
          onClick={closeFilters}
        >
          <aside
            ref={filterDrawerRef}
            className="drawer drawer--narrow filter-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Filters"
            onClick={(event) => event.stopPropagation()}
            onKeyDown={trapFilterFocus}
          >
            <div className="drawer__head">
              <div>
                <h2 className="drawer__title">Filters</h2>
                <div className="drawer__sub">Narrow the list without losing your place.</div>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="Close filters"
                onClick={closeFilters}
              >
                <Icon name="x" />
              </button>
            </div>
            <form className="filter-drawer__form" onSubmit={handleApply}>
              <div className="drawer__body">
                <div className="filter-grid filter-grid--drawer">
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
              </div>
              <div className="drawer__foot">
                <button type="button" className="btn" onClick={handleClear}>
                  Clear
                </button>
                <button type="button" className="btn" onClick={closeFilters}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Apply
                </button>
              </div>
            </form>
          </aside>
        </div>
      ) : null}

      {loading ? (
        <div className="card card--pad stack" role="status" aria-live="polite">
          <span className="skeleton" style={{ width: '30%', height: 18 }} />
          <span className="skeleton" style={{ width: '100%', height: 180 }} />
          <span className="sr-only">Loading calls…</span>
        </div>
      ) : error ? (
        <div className="notice notice-error" role="alert">
          <p>{error}</p>
          <button type="button" className="btn" onClick={() => load(page, applied)}>
            Retry
          </button>
        </div>
      ) : visibleRows.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state__icon">
            <Icon name="phone-incoming" size={20} />
          </div>
          <strong className="empty-state-title">No calls match these filters.</strong>
          <span className="empty-state__text">
            Adjust or clear the filters to review more calls.
          </span>
          {activeFilterKeys.length > 0 || query ? (
            <button
              type="button"
              className="btn btn--sm mt-2"
              onClick={() => {
                setQuery('');
                handleClear();
              }}
            >
              Clear filters
            </button>
          ) : null}
        </div>
      ) : (
        <div className="card card--flush table-card has-mobile-cards">
          <div className="card__head card__head--border">
            <div>
              <h2 className="card__title">Call log</h2>
              <p className="card__sub">Tap any call to open it · 50 calls per page · newest first</p>
            </div>
            <span className="badge badge--green">Live updates on</span>
          </div>
          <div className="table-wrap" tabIndex={0} aria-label="Scrollable calls table">
            <table className="table data-table">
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
                {visibleRows.map((row) => (
                  <tr
                    key={row.id}
                    className={`${
                      row.review_state === 'flagged' ? 'call-row call-row-flagged' : 'call-row'
                    } is-clickable`}
                    tabIndex={0}
                    aria-label={`Open call from ${row.phone_e164 || 'caller'}`}
                    onClick={(event) => handleRowClick(event, row.id)}
                    onKeyDown={(event) => handleRowKeyDown(event, row.id)}
                  >
                    <td className="mono">{formatIst(row.started_at)}</td>
                    <td className="mono">{row.phone_e164 || '—'}</td>
                    <td>
                      <div className="cell-main">{row.intent || '—'}</div>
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
                      <div className="clip-2" title={row.summary || undefined}>
                        {row.summary || '—'}
                      </div>
                      {row.charge !== null && row.charge !== undefined ? (
                        <div className="muted">{formatCurrencyINR(row.charge)}</div>
                      ) : null}
                    </td>
                    <td>
                      <div className="row row-tight">
                        <Link className="row-open-link" href={`/call?id=${row.id}`}>
                          Open call <Icon name="chevron-right" size={12} />
                        </Link>
                        {row.contact_id ? (
                          <Link
                            href={`/contacts?id=${row.contact_id}`}
                            onClick={(event) => event.stopPropagation()}
                          >
                            Contact
                          </Link>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mobile-cards">
            {visibleRows.map((row) => (
              <Link
                key={row.id}
                className="m-card m-card--call"
                href={`/call?id=${row.id}`}
                aria-label={`Open call from ${row.phone_e164 || 'caller'}`}
              >
                <div className="m-card__top">
                  <span className="m-card__title">{row.phone_e164 || '—'}</span>
                  <span className="m-card__time">{formatIst(row.started_at)}</span>
                </div>
                <div className="m-card__sub">
                  {row.intent || '—'} · {row.outcome || '—'}
                </div>
                <div className="m-card__meta">
                  {row.review_state === 'flagged' ? (
                    <span className="pill pill-warm">Flagged</span>
                  ) : null}
                  {row.language ? <span className="pill">{row.language}</span> : null}
                  {row.charge !== null && row.charge !== undefined ? (
                    <span className="muted small">{formatCurrencyINR(row.charge)}</span>
                  ) : null}
                  <span className="m-card__open">
                    Open <Icon name="chevron-right" size={13} />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}

      {!loading && !error ? (
        <div className="table-foot">
          <span className="muted">
            {visibleRows.length} shown on this page · Times shown in IST
          </span>
          <div className="pager">
            <button
              type="button"
              className="btn"
              disabled={page === 0 || loading}
              onClick={() => setPage((current) => Math.max(0, current - 1))}
            >
              Previous
            </button>
            <span className="muted numeric">Page {page + 1}</span>
            <button
              type="button"
              className="btn"
              disabled={!hasMore || loading}
              onClick={() => setPage((current) => current + 1)}
            >
              Next
            </button>
          </div>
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
