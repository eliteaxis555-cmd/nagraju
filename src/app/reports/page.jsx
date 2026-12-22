'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useDashboardSession } from '../../lib/session-context.jsx';
import { invokeDashboardFunction } from '../../lib/edge-client.mjs';
import {
  DEFAULT_REPORT_RANGE,
  REPORT_RANGE_PRESETS,
  resolveReportRange,
  reportAccessFor,
  humanizeEnum,
  OUTCOME_LABELS,
} from '../../lib/reports.mjs';
import { fetchAllRows } from '../../lib/paging.mjs';
import { formatIstTime, istDayRangeUtc, toIstDateString } from '../../lib/ist.mjs';
import Icon from '../../components/Icon.jsx';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_MS = 24 * 60 * 60 * 1000;
const RANGE_ERROR_COPY = 'Choose a valid date range with From on or before To.';

function formatDateLabel(ymd) {
  if (typeof ymd !== 'string') return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!match) return ymd;
  const month = MONTHS[Number(match[2]) - 1] || '';
  return `${Number(match[3])} ${month} ${match[1]}`.trim();
}

function formatShortDate(ymd) {
  if (typeof ymd !== 'string') return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!match) return ymd;
  const month = MONTHS[Number(match[2]) - 1] || '';
  return `${Number(match[3])} ${month}`.trim();
}

function toCount(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function formatHourRange(hour) {
  const h = Number(hour);
  if (!Number.isInteger(h) || h < 0 || h > 23) return '';
  const next = (h + 1) % 24;
  const pad = (value) => String(value).padStart(2, '0');
  return `${pad(h)}:00–${pad(next)}:00`;
}

function buildHourBuckets(rows) {
  const counts = new Array(24).fill(0);
  for (const row of rows) {
    if (!row || !row.started_at) continue;
    const hour = Number(formatIstTime(row.started_at).slice(0, 2));
    if (Number.isInteger(hour) && hour >= 0 && hour <= 23) counts[hour] += 1;
  }
  return counts.map((count, hour) => {
    const label =
      hour === 0 ? '12a' : hour < 12 ? `${hour}a` : hour === 12 ? '12p' : `${hour - 12}p`;
    return {
      key: `hour-${hour}`,
      label,
      showLabel: hour % 3 === 0,
      count,
      title: `${formatHourRange(hour)} IST: ${count} call${count === 1 ? '' : 's'}`,
    };
  });
}

function buildDayBuckets(rows, from, to) {
  const counts = new Map();
  for (const row of rows) {
    if (!row || !row.started_at) continue;
    const key = toIstDateString(row.started_at);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const startMs = Date.parse(`${from}T00:00:00Z`);
  const endMs = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return [];
  const totalDays = Math.round((endMs - startMs) / DAY_MS) + 1;
  const step = totalDays <= 10 ? 1 : Math.ceil(totalDays / 6);
  const buckets = [];
  for (let index = 0; index < totalDays; index += 1) {
    const key = new Date(startMs + index * DAY_MS).toISOString().slice(0, 10);
    const count = counts.get(key) || 0;
    buckets.push({
      key,
      label: formatShortDate(key),
      showLabel:
        totalDays <= 10 || index === 0 || index === totalDays - 1 || index % step === 0,
      count,
      title: `${formatDateLabel(key)}: ${count} call${count === 1 ? '' : 's'}`,
    });
  }
  return buckets;
}

function estimateTotal(products) {
  const estimates = products && products.estimates;
  if (!estimates || typeof estimates !== 'object') return 0;
  return Object.values(estimates).reduce((sum, value) => sum + toCount(value), 0);
}

function visitTotal(products) {
  const visits = Array.isArray(products && products.visits) ? products.visits : [];
  return visits.reduce((sum, row) => sum + toCount(row && row.count), 0);
}

function ReportsSkeleton() {
  return (
    <div className="rp-skeleton" role="status" aria-live="polite">
      <span className="skeleton" style={{ width: '100%', height: 286 }} />
      <div className="nr-tiles">
        <span className="skeleton" style={{ height: 136 }} />
        <span className="skeleton" style={{ height: 136 }} />
        <span className="skeleton" style={{ height: 136 }} />
        <span className="skeleton" style={{ height: 136 }} />
      </div>
      <span className="skeleton" style={{ width: '100%', height: 220 }} />
      <span className="sr-only">Loading reports…</span>
    </div>
  );
}

export default function ReportsPage() {
  const { client, profile, status } = useDashboardSession();
  const role = profile?.role;
  const access = reportAccessFor(role);
  const hasAccess = access.full || access.limited;

  const initialRange = resolveReportRange({ preset: DEFAULT_REPORT_RANGE, now: new Date() });
  const [preset, setPreset] = useState(DEFAULT_REPORT_RANGE);
  const [customFrom, setCustomFrom] = useState(initialRange.ok ? initialRange.from : '');
  const [customTo, setCustomTo] = useState(initialRange.ok ? initialRange.to : '');
  const [appliedRange, setAppliedRange] = useState(
    initialRange.ok
      ? { from: initialRange.from, to: initialRange.to, preset: DEFAULT_REPORT_RANGE }
      : null,
  );
  const [rangeError, setRangeError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [data, setData] = useState({
    volume: null,
    intents: null,
    outcomes: null,
    products: null,
    unanswered: null,
  });
  const [chartRows, setChartRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [online, setOnline] = useState(true);
  const loadedRangeRef = useRef('');

  useEffect(() => {
    const updateOnline = () => {
      setOnline(typeof navigator === 'undefined' || navigator.onLine !== false);
    };
    updateOnline();
    window.addEventListener('online', updateOnline);
    window.addEventListener('offline', updateOnline);
    return () => {
      window.removeEventListener('online', updateOnline);
      window.removeEventListener('offline', updateOnline);
    };
  }, []);

  useEffect(() => {
    if (status !== 'active' || !client || !hasAccess || !appliedRange) return undefined;
    let cancelled = false;
    const from = appliedRange.from;
    const to = appliedRange.to;
    const nextRangeKey = `${from}|${to}`;
    const rangeChanged = loadedRangeRef.current !== nextRangeKey;
    if (rangeChanged) {
      setLoading(true);
      setError('');
      setChartRows([]);
      setData({
        volume: null,
        intents: null,
        outcomes: null,
        products: null,
        unanswered: null,
      });
    } else {
      setRefreshing(true);
      setError('');
    }

    (async () => {
      const body = { from, to };
      const fromDay = istDayRangeUtc(from);
      const toDay = istDayRangeUtc(to);
      const chartPromise =
        fromDay && toDay
          ? fetchAllRows(() =>
              client
                .from('v_calls_masked')
                .select('started_at')
                .eq('direction', 'inbound')
                .gte('started_at', fromDay.fromUtc)
                .lt('started_at', toDay.toUtc)
                .order('started_at', { ascending: true }),
            )
          : Promise.resolve({ data: [], error: null });
      const [volume, intents, outcomes, products, unanswered, chartRes] = await Promise.all([
        invokeDashboardFunction(client, 'report-volume', body),
        invokeDashboardFunction(client, 'report-intents', body),
        invokeDashboardFunction(client, 'report-outcomes', body),
        invokeDashboardFunction(client, 'report-products', body),
        invokeDashboardFunction(client, 'report-unanswered', body),
        chartPromise,
      ]);
      if (cancelled) return;
      const anyOk = [volume, intents, outcomes, products, unanswered].some((res) => res && res.ok);
      if (!anyOk) {
        setError('Could not load reports. Please try again.');
      }
      setChartRows(
        chartRes && !chartRes.error && Array.isArray(chartRes.data) ? chartRes.data : [],
      );
      setData({
        volume: volume && volume.ok ? volume.data : null,
        intents: intents && intents.ok ? intents.data : null,
        outcomes: outcomes && outcomes.ok ? outcomes.data : null,
        products: products && products.ok ? products.data : null,
        unanswered: unanswered && unanswered.ok ? unanswered.data : null,
      });
      loadedRangeRef.current = nextRangeKey;
      setLoading(false);
      setRefreshing(false);
    })().catch(() => {
      if (cancelled) return;
      setError('Could not load reports. Please try again.');
      setLoading(false);
      setRefreshing(false);
    });

    return () => {
      cancelled = true;
    };
  }, [client, status, hasAccess, appliedRange, reloadKey]);

  const handlePreset = (label) => {
    if (label === 'Custom') {
      setPreset('Custom');
      setRangeError('');
      return;
    }
    const resolved = resolveReportRange({ preset: label, now: new Date() });
    if (!resolved.ok) {
      setRangeError(RANGE_ERROR_COPY);
      return;
    }
    setPreset(label);
    setRangeError('');
    setAppliedRange({ from: resolved.from, to: resolved.to, preset: label });
  };

  const handleApplyCustom = () => {
    const resolved = resolveReportRange({
      preset: 'Custom',
      from: customFrom,
      to: customTo,
      now: new Date(),
    });
    if (!resolved.ok) {
      setRangeError(RANGE_ERROR_COPY);
      return;
    }
    setRangeError('');
    setAppliedRange({ from: resolved.from, to: resolved.to, preset: 'Custom' });
  };

  if (status !== 'active') {
    return (
      <main className="page rp-page">
        <p role="status" aria-live="polite">
          Checking session…
        </p>
      </main>
    );
  }

  if (!hasAccess) {
    return (
      <main className="page rp-page">
        <header className="rp-head">
          <div>
            <h1>Reports</h1>
            <p>Calls, enquiries and outcomes at a glance.</p>
          </div>
        </header>
        <div className="nr-notice nr-notice--error" role="alert">
          You don&apos;t have permission to view this page. Ask an administrator for access.
        </div>
      </main>
    );
  }

  const volume = data.volume;
  const totalCalls = toCount(volume && volume.total_calls);
  const busiest = volume && volume.busiest && typeof volume.busiest === 'object' ? volume.busiest : null;

  const rangeDays = appliedRange
    ? Math.round(
        (Date.parse(`${appliedRange.to}T00:00:00Z`) -
          Date.parse(`${appliedRange.from}T00:00:00Z`)) /
          DAY_MS,
      ) + 1
    : 0;
  const chartBuckets =
    appliedRange && rangeDays === 1
      ? buildHourBuckets(chartRows)
      : appliedRange
        ? buildDayBuckets(chartRows, appliedRange.from, appliedRange.to)
        : [];
  const maxChart = Math.max(1, ...chartBuckets.map((bucket) => bucket.count));
  const chartDense = chartBuckets.length > 10;

  const intentRows = Array.isArray(data.intents && data.intents.intents)
    ? data.intents.intents
        .map((row) => ({
          intent: row && row.intent,
          label: humanizeEnum(row && row.intent, 'intent'),
          count: toCount(row && row.count),
        }))
        .filter((row) => row.count > 0)
        .sort((a, b) => b.count - a.count)
    : [];
  const topIntent = intentRows[0] || null;
  const maxIntent = Math.max(1, ...intentRows.map((row) => row.count));

  const outcomeRows = Array.isArray(data.outcomes && data.outcomes.outcomes)
    ? data.outcomes.outcomes
        .map((row) => ({
          outcome: row && row.outcome,
          label:
            OUTCOME_LABELS[row && row.outcome] ||
            humanizeEnum(row && row.outcome, 'outcome') ||
            'Not recorded',
          count: toCount(row && row.count),
        }))
        .filter((row) => row.count > 0)
        .sort((a, b) => b.count - a.count)
    : [];
  const maxOutcome = Math.max(1, ...outcomeRows.map((row) => row.count));

  const estimates = estimateTotal(data.products);
  const visits = visitTotal(data.products);
  const unansweredTotal = toCount(data.unanswered && data.unanswered.total);
  const unansweredGroups = Array.isArray(data.unanswered && data.unanswered.groups)
    ? data.unanswered.groups.slice(0, 5)
    : [];

  const rangeChipLabel =
    preset === 'Today'
      ? 'Today'
      : preset === '7 days'
        ? 'Last 7 days'
        : preset === '30 days'
          ? 'Last 30 days'
          : 'Custom range';

  const tiles = [
    {
      key: 'intent',
      label: 'Top caller intent',
      value: topIntent ? topIntent.label : '—',
      text: true,
      icon: 'message-circle-question',
    },
    {
      key: 'estimates',
      label: 'Estimate requests',
      value: estimates,
      icon: 'file-text',
    },
    {
      key: 'visits',
      label: 'Planned visits',
      value: visits,
      icon: 'store',
    },
    {
      key: 'unanswered',
      label: 'Unanswered questions',
      value: unansweredTotal,
      icon: 'inbox',
    },
  ];

  return (
    <main className="page rp-page">
      <header className="rp-head">
        <div>
          <h1>Reports</h1>
          <p>Calls, enquiries and outcomes at a glance.</p>
        </div>
        <button
          type="button"
          className="btn"
          onClick={() => setReloadKey((value) => value + 1)}
          disabled={loading || refreshing}
        >
          <Icon name="refresh" size={15} /> {refreshing ? 'Refreshing…' : 'Refresh'}
        </button>
      </header>

      {!online ? (
        <div className="nr-notice" role="status">
          Connection lost. Showing the last loaded data.
        </div>
      ) : null}

      <section className="rp-range" aria-label="Date range">
        <div className="rp-range__top">
          <span className="rp-range__title">Date range</span>
          {appliedRange ? (
            <span className="rp-range__span">
              {formatDateLabel(appliedRange.from)} – {formatDateLabel(appliedRange.to)} · IST
            </span>
          ) : null}
        </div>
        <div className="rp-chips" role="group" aria-label="Date range presets">
          {REPORT_RANGE_PRESETS.map((label) => (
            <button
              key={label}
              type="button"
              className="rp-chip"
              aria-pressed={preset === label}
              onClick={() => handlePreset(label)}
              disabled={refreshing}
            >
              {label}
            </button>
          ))}
        </div>
        {preset === 'Custom' ? (
          <div className="rp-custom">
            <div className="field">
              <label className="label" htmlFor="report-date-from">
                From
              </label>
              <input
                id="report-date-from"
                className="input"
                type="date"
                value={customFrom}
                onChange={(event) => setCustomFrom(event.target.value)}
                disabled={refreshing}
              />
            </div>
            <div className="field">
              <label className="label" htmlFor="report-date-to">
                To
              </label>
              <input
                id="report-date-to"
                className="input"
                type="date"
                value={customTo}
                onChange={(event) => setCustomTo(event.target.value)}
                disabled={refreshing}
              />
            </div>
            <button
              type="button"
              className="btn btn--primary"
              onClick={handleApplyCustom}
              disabled={refreshing}
            >
              Apply
            </button>
          </div>
        ) : null}
        {rangeError ? (
          <p className="nr-notice nr-notice--error" role="alert">
            {rangeError}
          </p>
        ) : null}
      </section>

      {loading ? (
        <ReportsSkeleton />
      ) : error ? (
        <div className="nr-notice nr-notice--error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => setReloadKey((value) => value + 1)}
          >
            Retry
          </button>
        </div>
      ) : (
        <>
          <section className="nr-hero" aria-labelledby="rp-hero-title">
            <div className="nr-hero__top">
              <span className="nr-hero__label" id="rp-hero-title">
                Inbound calls
              </span>
              <span className="nr-hero__chip">
                <Icon name="calendar" size={13} /> {rangeChipLabel}
              </span>
            </div>
            <div className="nr-hero__value">
              <strong className="numeric">{volume ? totalCalls : '—'}</strong>
            </div>
            <p className="nr-hero__sub">
              {busiest
                ? `Busiest hour ${formatHourRange(busiest.hour)} IST`
                : totalCalls > 0
                  ? rangeDays === 1
                    ? 'Calls by hour'
                    : 'Calls by date'
                  : 'No calls in this range'}
              {rangeDays > 0 ? ` · ${rangeDays} day${rangeDays === 1 ? '' : 's'}` : ''}
            </p>
            <div
              className={chartDense ? 'nr-bars nr-bars--dense' : 'nr-bars'}
              style={{
                gridTemplateColumns: `repeat(${Math.max(chartBuckets.length, 1)}, minmax(0, 1fr))`,
              }}
              aria-hidden="true"
            >
              {chartBuckets.map((bucket) => {
                const height =
                  bucket.count > 0 ? Math.max(12, Math.round((bucket.count / maxChart) * 100)) : 7;
                return (
                  <div className="nr-bar-col" key={bucket.key}>
                    <span
                      className="nr-bar"
                      style={{ height: `${height}%` }}
                      title={bucket.title}
                    />
                    <span
                      className={
                        bucket.showLabel ? 'nr-bar__label' : 'nr-bar__label is-hidden'
                      }
                    >
                      {bucket.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="nr-tiles" aria-label="Report highlights">
            {tiles.map((tile) => (
              <article className="nr-tile" key={tile.key}>
                <span className="nr-tile__icon" aria-hidden="true">
                  <Icon name={tile.icon} size={17} />
                </span>
                <div>
                  <div
                    className={tile.text ? 'nr-tile__value nr-tile__value--text' : 'nr-tile__value numeric'}
                    style={tile.text ? { fontSize: '18px', letterSpacing: '-0.3px', lineHeight: 1.25 } : undefined}
                  >
                    {tile.value}
                  </div>
                  <div className="nr-tile__label">{tile.label}</div>
                </div>
              </article>
            ))}
          </section>

          <section className="rp-section" aria-labelledby="rp-intents-title">
            <div className="rp-section__head">
              <h2 id="rp-intents-title">What callers ask</h2>
              <span>Top intents</span>
            </div>
            {intentRows.length === 0 ? (
              <p className="rp-empty">No calls in this range.</p>
            ) : (
              <ul className="rp-list">
                {intentRows.slice(0, 6).map((row) => (
                  <li className="rp-list__row" key={row.intent}>
                    <span className="rp-list__label">{row.label}</span>
                    <span className="rp-list__count">{row.count}</span>
                    <span className="rp-list__track" aria-hidden="true">
                      <span
                        className="rp-list__fill"
                        style={{ width: `${Math.max(6, Math.round((row.count / maxIntent) * 100))}%` }}
                      />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rp-section" aria-labelledby="rp-outcomes-title">
            <div className="rp-section__head">
              <h2 id="rp-outcomes-title">How calls end</h2>
              <span>Outcomes</span>
            </div>
            {outcomeRows.length === 0 ? (
              <p className="rp-empty">No outcomes recorded in this range.</p>
            ) : (
              <ul className="rp-list">
                {outcomeRows.slice(0, 6).map((row) => (
                  <li className="rp-list__row" key={row.outcome}>
                    <span className="rp-list__label">{row.label}</span>
                    <span className="rp-list__count">{row.count}</span>
                    <span className="rp-list__track" aria-hidden="true">
                      <span
                        className="rp-list__fill"
                        style={{
                          width: `${Math.max(6, Math.round((row.count / maxOutcome) * 100))}%`,
                        }}
                      />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rp-section" aria-labelledby="rp-unanswered-title">
            <div className="rp-section__head">
              <h2 id="rp-unanswered-title">Unanswered questions</h2>
              <span>{unansweredTotal} total</span>
            </div>
            {unansweredGroups.length === 0 ? (
              <p className="rp-empty">Nothing unanswered in this range.</p>
            ) : (
              <div>
                {unansweredGroups.map((group, index) => {
                  const question =
                    group && typeof group.question === 'string' ? group.question : 'Question';
                  const count = toCount(group && group.count);
                  const callId = group && group.latest_call_id;
                  const content = (
                    <>
                      <span className="rp-question__text">{question}</span>
                      <span className="rp-question__count">{count}</span>
                    </>
                  );
                  return callId ? (
                    <Link
                      className="rp-question"
                      key={`${question}-${index}`}
                      href={`/call?id=${callId}`}
                    >
                      {content}
                    </Link>
                  ) : (
                    <div className="rp-question" key={`${question}-${index}`}>
                      {content}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <p className="rp-muted">All times shown in IST.</p>
        </>
      )}
    </main>
  );
}
