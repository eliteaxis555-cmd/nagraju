'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useDashboardSession } from '../../lib/session-context.jsx';
import { formatIst, istDayRangeUtc } from '../../lib/ist.mjs';
import { fetchAllRows } from '../../lib/paging.mjs';
import {
  DATE_PRESETS,
  resolveDateSelection,
  summariseCalls,
  formatDateLabel,
} from '../../lib/insights.mjs';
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

function rowTime(row) {
  const parsed = Date.parse(row && row.started_at ? row.started_at : '');
  return Number.isFinite(parsed) ? parsed : NaN;
}

function rowHasContent(row) {
  if (!row) return false;
  const hasPhone = typeof row.phone_e164 === 'string' && row.phone_e164.trim() !== '';
  const hasIntent = typeof row.intent === 'string' && row.intent.trim() !== '';
  const hasOutcome = typeof row.outcome === 'string' && row.outcome.trim() !== '';
  const hasProduct = Boolean(
    (typeof row.product_category === 'string' && row.product_category.trim() !== '') ||
      (typeof row.brand === 'string' && row.brand.trim() !== '') ||
      (typeof row.series === 'string' && row.series.trim() !== ''),
  );
  const hasDuration =
    row.duration_sec !== null &&
    row.duration_sec !== undefined &&
    Number.isFinite(Number(row.duration_sec));
  const hasCost =
    row.charge !== null &&
    row.charge !== undefined &&
    Number.isFinite(Number(row.charge));
  return hasPhone || hasIntent || hasOutcome || hasProduct || hasDuration || hasCost || row.transferred === true;
}

function costLabel(value) {
  if (value === null || value === undefined) return '—';
  const numeric = Number(value);
  return Number.isFinite(numeric) ? formatCurrencyINR(numeric) : '—';
}

function currentPresetDate(preset) {
  return resolveDateSelection({ preset }).date || '';
}

function presetForDate(dateValue) {
  if (!dateValue) return 'All';
  if (dateValue === currentPresetDate('Today')) return 'Today';
  if (dateValue === currentPresetDate('Yesterday')) return 'Yesterday';
  return 'Custom';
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
  const [datePreset, setDatePreset] = useState(() => presetForDate(initialFilters.date));
  const [customDate, setCustomDate] = useState(
    () => initialFilters.date || currentPresetDate('Today'),
  );
  const [periodSummary, setPeriodSummary] = useState(null);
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
        query = query.eq('direction', 'inbound');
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

  const loadSummary = useCallback(async () => {
    if (!client || status !== 'active') return;
    try {
      const range = applied.date ? istDayRangeUtc(applied.date) : null;
      const result = await fetchAllRows(() => {
        let query = client
          .from('v_calls_masked')
          .select('started_at, intent, outcome, product_category, transferred, summary')
          .eq('direction', 'inbound');
        if (range) {
          query = query.gte('started_at', range.fromUtc).lt('started_at', range.toUtc);
        }
        return query.order('started_at', { ascending: false });
      });
      if (result?.error) {
        setPeriodSummary(null);
        return;
      }
      setPeriodSummary(summariseCalls(Array.isArray(result?.data) ? result.data : []));
    } catch {
      setPeriodSummary(null);
    }
  }, [client, status, applied.date]);

  useEffect(() => {
    if (status === 'active' && client) {
      load(page, applied);
    }
  }, [status, client, page, applied, profile?.id, load]);

  useEffect(() => {
    if (status === 'active' && client) {
      loadSummary();
    }
  }, [status, client, loadSummary]);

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

  useLiveRefresh(client, ['calls'], () => {
    load(page, applied, { background: true });
    loadSummary();
  });

  const handleDraftChange = (event) => {
    const { name, value } = event.target;
    setDraft((current) => ({ ...current, [name]: value }));
  };

  const handleApply = (event) => {
    event.preventDefault();
    const next = normaliseCallFilters(draft);
    setApplied(next);
    setDatePreset(presetForDate(next.date));
    if (next.date) setCustomDate(next.date);
    setPage(0);
    setNotice('Filters applied.');
    setFiltersOpen(false);
  };

  const handleClear = () => {
    setDraft({ ...EMPTY_CALL_FILTERS });
    setApplied({ ...EMPTY_CALL_FILTERS });
    setDatePreset('All');
    setCustomDate(currentPresetDate('Today'));
    setPage(0);
    setNotice('Filters cleared.');
  };

  const handleRemoveFilter = (key) => {
    const next = normaliseCallFilters({ ...applied, [key]: EMPTY_CALL_FILTERS[key] });
    setDraft(next);
    setApplied(next);
    if (key === 'date') setDatePreset('All');
    setPage(0);
    setNotice('Filter removed.');
  };

  const handleDatePreset = (label) => {
    if (label === 'Custom') {
      setDatePreset('Custom');
      setCustomDate(applied.date || currentPresetDate('Today'));
      return;
    }
    const nextDate =
      label === 'Today'
        ? currentPresetDate('Today')
        : label === 'Yesterday'
          ? currentPresetDate('Yesterday')
          : '';
    const next = normaliseCallFilters({ ...applied, date: nextDate });
    setDatePreset(label);
    setDraft(next);
    setApplied(next);
    if (nextDate) setCustomDate(nextDate);
    setPage(0);
    setNotice(
      label === 'All' ? 'Showing all dates.' : `Showing ${label.toLowerCase()} calls.`,
    );
  };

  const handleCustomDate = (event) => {
    const value = event.target.value;
    if (!value) return;
    setCustomDate(value);
    setDatePreset('Custom');
    const next = normaliseCallFilters({ ...applied, date: value });
    setDraft(next);
    setApplied(next);
    setPage(0);
    setNotice('Showing selected date.');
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
  const orderedRows = rows
    .filter((row) => rowHasContent(row) && Number.isFinite(rowTime(row)))
    .slice()
    .sort((a, b) => rowTime(b) - rowTime(a));
  const visibleRows = trimmedQuery
    ? orderedRows.filter((row) =>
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
    : orderedRows;

  const handleExport = () => {
    if (typeof window === 'undefined') return;
    const header = [
      'Started (IST)',
      'Caller',
      'Intent',
      'Outcome',
      'Product',
      'Transfer',
      'Duration (sec)',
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
          row.transferred
            ? `Yes · Answered: ${
                row.transfer_answered === true
                  ? 'Yes'
                  : row.transfer_answered === false
                    ? 'No'
                    : 'Unknown'
              }`
            : 'No',
          row.duration_sec ?? '',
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
    <main className="page calls-page">
      <header className="page-head">
        <div>
          <h1>Calls</h1>
          <p className="page-subtitle">
            Inbound calls handled by your AI receptionist, newest first.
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

      <section className="rp-range calls-range" aria-label="Calls date range">
        <div className="rp-range__top">
          <span className="rp-range__title">Date</span>
          <span className="rp-range__span">
            {applied.date
              ? `${datePreset === 'Today' ? 'Today · ' : datePreset === 'Yesterday' ? 'Yesterday · ' : ''}${formatDateLabel(applied.date)} · IST`
              : 'All calls · IST'}
          </span>
        </div>
        <div className="rp-chips" role="group" aria-label="Date presets">
          {DATE_PRESETS.map((label) => (
            <button
              key={label}
              type="button"
              className="rp-chip"
              aria-pressed={datePreset === label}
              onClick={() => handleDatePreset(label)}
            >
              {label}
            </button>
          ))}
        </div>
        {datePreset === 'Custom' ? (
          <div className="rp-custom">
            <div className="field">
              <label className="label" htmlFor="calls-custom-date">
                Date (IST)
              </label>
              <input
                id="calls-custom-date"
                type="date"
                className="input"
                value={customDate}
                max={currentPresetDate('Today')}
                onChange={handleCustomDate}
              />
            </div>
          </div>
        ) : null}
        {periodSummary ? (
          <div className="nr-mini-stats" aria-label="Selected period summary">
            <span>
              <b className="numeric">{periodSummary.total}</b> calls
            </span>
            <span>
              <b className="numeric">{periodSummary.transferred}</b> transfers
            </span>
            <span>
              <b className="numeric">{periodSummary.personal}</b> personal
            </span>
            <span>
              <b className="numeric">{periodSummary.product}</b> product
            </span>
            <span>
              <b className="numeric">{periodSummary.missed}</b> missed
            </span>
          </div>
        ) : null}
      </section>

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

                  <h2 className="filter-group-title">Other</h2>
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
              <p className="card__sub">Tap any call to open it · newest on top · 50 per page</p>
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
                  <th scope="col">Transfer</th>
                  <th scope="col" className="right">
                    Duration
                  </th>
                  <th scope="col" className="right">
                    Cost
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row) => (
                  <tr
                    key={row.id}
                    className="call-row is-clickable"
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
                    <td className="right mono">
                      {Number.isFinite(Number(row.duration_sec))
                        ? `${Math.floor(Number(row.duration_sec) / 60)}:${String(
                            Math.round(Number(row.duration_sec)) % 60,
                          ).padStart(2, '0')}`
                        : '—'}
                    </td>
                    <td className="right mono">{costLabel(row.charge)}</td>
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
                  <span className="m-card__cost">{costLabel(row.charge)}</span>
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
