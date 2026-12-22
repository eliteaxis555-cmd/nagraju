'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useDashboardSession } from '../../lib/session-context.jsx';
import { formatIst, formatIstDate, toIstDateString } from '../../lib/ist.mjs';
import { formatCurrencyINR } from '../../lib/calls.mjs';
import { useLiveRefresh } from '../../lib/use-live-refresh.mjs';
import Icon from '../../components/Icon.jsx';

const REPORT_TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'calls', label: 'Calls' },
  { key: 'products', label: 'Products' },
  { key: 'enquiries', label: 'Enquiries' },
  { key: 'quality', label: 'AI quality' },
  { key: 'costs', label: 'Costs' },
];

function countBy(rows, pick) {
  const map = new Map();
  for (const row of rows) {
    const key = pick(row);
    if (!key) continue;
    map.set(key, (map.get(key) || 0) + 1);
  }
  return [...map.entries()]
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
}

function seriesByDay(rows, days) {
  const today = new Date();
  const buckets = [];
  for (let index = days - 1; index >= 0; index -= 1) {
    const date = new Date(today.getTime() - index * 24 * 60 * 60 * 1000);
    buckets.push({ key: toIstDateString(date), label: formatIstDate(date), value: 0, spend: 0 });
  }
  const map = new Map(buckets.map((bucket) => [bucket.key, bucket]));
  for (const row of rows) {
    const key = toIstDateString(row.started_at);
    const bucket = key ? map.get(key) : null;
    if (!bucket) continue;
    bucket.value += 1;
    bucket.spend += Number.isFinite(Number(row.charge)) ? Number(row.charge) : 0;
  }
  return buckets;
}

function BarList({ items, emptyText }) {
  if (!items.length) {
    return (
      <div className="empty-state empty-state--compact">
        <div className="empty-state__icon" aria-hidden="true">
          <Icon name="chart" size={18} />
        </div>
        <p className="empty-state__text">{emptyText}</p>
      </div>
    );
  }
  const max = Math.max(...items.map((item) => item.value), 1);
  return (
    <div className="bar-list">
      {items.map((item) => (
        <div className="bar-item" key={item.label}>
          <div className="bar-item__head">
            <span className="secondary">{String(item.label).replace(/_/g, ' ')}</span>
            <strong className="numeric">{item.value}</strong>
          </div>
          <div className="progress">
            <span style={{ width: `${Math.max(3, Math.round((item.value / max) * 100))}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function ColumnChart({ buckets, valueKey, formatValue }) {
  const values = buckets.map((bucket) => bucket[valueKey] || 0);
  const max = Math.max(...values, 1);
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total <= 0) {
    return (
      <div className="empty-state empty-state--compact">
        <div className="empty-state__icon" aria-hidden="true">
          <Icon name="chart" size={18} />
        </div>
        <p className="empty-state__text">No activity recorded in this period.</p>
      </div>
    );
  }
  return (
    <div>
      <div className="chart-bars" role="img" aria-label="Daily chart">
        {buckets.map((bucket) => {
          const value = bucket[valueKey] || 0;
          return (
            <div
              className={value === max && value > 0 ? 'chart-bar is-peak' : 'chart-bar'}
              key={bucket.key}
              title={`${bucket.label}: ${formatValue ? formatValue(value) : value}`}
            >
              <span className="chart-bar__val">{value}</span>
              <span
                className="chart-bar__fill"
                style={{ height: `${Math.max(2, Math.round((value / max) * 100))}%` }}
              />
            </div>
          );
        })}
      </div>
      <div className="line-labels">
        <span>{buckets[0]?.label.slice(5) || ''}</span>
        <span>{buckets[Math.floor(buckets.length / 2)]?.label.slice(5) || ''}</span>
        <span>{buckets[buckets.length - 1]?.label.slice(5) || ''}</span>
      </div>
      <details className="chart-table">
        <summary>View as table</summary>
        <table className="price-table mt-2">
          <thead>
            <tr>
              <th>Date</th>
              <th className="right">Value</th>
            </tr>
          </thead>
          <tbody>
            {buckets.map((bucket) => (
              <tr key={bucket.key}>
                <td>{bucket.label}</td>
                <td className="right numeric">
                  {formatValue ? formatValue(bucket[valueKey] || 0) : bucket[valueKey] || 0}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

function LineChart({ buckets, valueKey = 'value', gradientId = 'reportVolumeGradient' }) {
  const values = buckets.map((bucket) => bucket[valueKey] || 0);
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total <= 0) {
    return (
      <div className="empty-state empty-state--compact report-chart-empty">
        <div className="empty-state__icon" aria-hidden="true">
          <Icon name="chart" size={18} />
        </div>
        <div className="empty-state__title">No activity in this period</div>
        <p className="empty-state__text">
          Call volume will appear here from real recorded conversations.
        </p>
      </div>
    );
  }
  const W = 640;
  const H = 220;
  const padL = 34;
  const padR = 14;
  const padT = 14;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const rawMax = Math.max(1, ...values);
  const maxValue = rawMax <= 2 ? 2 : rawMax;
  const count = values.length;
  const xFor = (index) =>
    count <= 1 ? padL + plotW / 2 : padL + (index * plotW) / (count - 1);
  const yFor = (value) => padT + plotH - (value / maxValue) * plotH;
  let line = '';
  if (count > 0) {
    line = `M ${xFor(0).toFixed(1)} ${yFor(values[0]).toFixed(1)}`;
    for (let index = 1; index < count; index += 1) {
      const x0 = xFor(index - 1);
      const y0 = yFor(values[index - 1]);
      const x1 = xFor(index);
      const y1 = yFor(values[index]);
      const midX = (x0 + x1) / 2;
      line += ` C ${midX.toFixed(1)} ${y0.toFixed(1)}, ${midX.toFixed(1)} ${y1.toFixed(1)}, ${x1.toFixed(1)} ${y1.toFixed(1)}`;
    }
  }
  const baseline = padT + plotH;
  const area = `${line} L ${xFor(count - 1).toFixed(1)} ${baseline} L ${xFor(0).toFixed(1)} ${baseline} Z`;
  const ticks = [1, 0.5, 0].map((fraction) => ({
    value: Math.round(maxValue * fraction),
    y: yFor(maxValue * fraction),
  }));
  const axisIndexes =
    count <= 7
      ? values.map((_, index) => index)
      : [0, Math.floor((count - 1) / 2), count - 1];
  return (
    <div>
      <svg
        className="report-line-svg"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Line chart with ${total} total`}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="rgba(79, 70, 229, 0.16)" />
            <stop offset="100%" stopColor="rgba(79, 70, 229, 0)" />
          </linearGradient>
        </defs>
        {ticks.map((tick) => (
          <g key={`tick-${tick.value}-${tick.y}`}>
            <line
              x1={padL}
              x2={W - padR}
              y1={tick.y}
              y2={tick.y}
              stroke="#eeeef3"
              strokeWidth="1"
            />
            <text
              x={padL - 8}
              y={tick.y + 4}
              textAnchor="end"
              fontSize="11"
              fill="#71717a"
              fontFamily="Geist"
            >
              {tick.value}
            </text>
          </g>
        ))}
        <path d={area} fill={`url(#${gradientId})`} />
        <path
          d={line}
          fill="none"
          stroke="#4f46e5"
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {axisIndexes.map((index) => (
          <text
            key={`axis-${buckets[index]?.key || index}`}
            x={xFor(index)}
            y={H - 8}
            textAnchor="middle"
            fontSize="11"
            fill="#71717a"
            fontFamily="Geist"
          >
            {buckets[index]?.label?.slice(5) || ''}
          </text>
        ))}
      </svg>
      <details className="chart-table">
        <summary>View as table</summary>
        <table className="price-table mt-2">
          <thead>
            <tr>
              <th>Date</th>
              <th className="right">Value</th>
            </tr>
          </thead>
          <tbody>
            {buckets.map((bucket) => (
              <tr key={bucket.key}>
                <td>{bucket.label}</td>
                <td className="right numeric">{bucket[valueKey] || 0}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

export default function ReportsPage() {
  const { client, profile, status } = useDashboardSession();
  const [tab, setTab] = useState('overview');
  const [range, setRange] = useState('30');
  const [calls, setCalls] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const requestSeqRef = useRef(0);
  const loadedRef = useRef(false);

  const load = useCallback(async () => {
    if (!client || status !== 'active') return;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    const initial = !loadedRef.current;
    if (initial) setLoading(true);
    setError('');
    try {
      const days = Number(range);
      const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
      const [callsRes, ticketsRes] = await Promise.all([
        client
          .from('v_calls_masked')
          .select(
            'id, contact_id, started_at, duration_sec, charge, billed_minutes, intent, outcome, transferred, visit_planned, visit_branch, product_category, brand, series, sentiment, language, review_state, review_flags, unanswered_question',
          )
          .gte('started_at', cutoff)
          .order('started_at', { ascending: false })
          .limit(2000),
        client
          .from('tickets')
          .select('id, type, status, priority, created_at, resolved_at, outcome, details')
          .gte('created_at', cutoff)
          .order('created_at', { ascending: false })
          .limit(2000),
      ]);
      if (seq !== requestSeqRef.current) return;
      if (callsRes?.error || ticketsRes?.error) throw new Error('load_failed');
      setCalls(Array.isArray(callsRes?.data) ? callsRes.data : []);
      setTickets(Array.isArray(ticketsRes?.data) ? ticketsRes.data : []);
      loadedRef.current = true;
      setLoading(false);
    } catch {
      if (seq !== requestSeqRef.current) return;
      if (!loadedRef.current) {
        setLoading(false);
        setError('Could not load reports. Try again.');
      }
    }
  }, [client, status, range]);

  useEffect(() => {
    if (status === 'active' && client) {
      load();
    }
  }, [status, client, load]);

  useEffect(() => {
    return () => {
      requestSeqRef.current += 1;
    };
  }, []);

  useLiveRefresh(client, ['calls', 'tickets'], load);

  const days = Number(range);
  const buckets = seriesByDay(calls, Math.min(days, 30));
  const totalCalls = calls.length;
  const uniqueCallers = new Set(calls.map((row) => row.contact_id).filter(Boolean)).size;
  const durations = calls
    .map((row) => Number(row.duration_sec))
    .filter((value) => Number.isFinite(value) && value > 0);
  const avgDuration = durations.length
    ? Math.round(durations.reduce((sum, value) => sum + value, 0) / durations.length)
    : null;
  const estimateTickets = tickets.filter((row) => row.type === 'estimate_request');
  const plannedVisits = calls.filter((row) => row.visit_planned === true);
  const outcomes = countBy(calls, (row) => row.outcome || 'Not recorded');
  const intents = countBy(calls, (row) => row.intent || 'Not recorded');
  const categories = countBy(calls, (row) => row.product_category || 'Not recorded');
  const brands = countBy(calls, (row) => row.brand || 'Not recorded');
  const languages = countBy(calls, (row) => row.language || 'Not recorded');
  const visitBranches = countBy(plannedVisits, (row) => row.visit_branch || 'Branch not specified');
  const flagged = calls.filter((row) => row.review_state === 'flagged');
  const unanswered = countBy(calls, (row) =>
    typeof row.unanswered_question === 'string' ? row.unanswered_question.trim() : '',
  ).slice(0, 8);
  const totalCharge = calls.reduce(
    (sum, row) => sum + (Number.isFinite(Number(row.charge)) ? Number(row.charge) : 0),
    0,
  );
  const billedMinutes = calls.reduce(
    (sum, row) => sum + (Number.isFinite(Number(row.billed_minutes)) ? Number(row.billed_minutes) : 0),
    0,
  );
  const transferredCount = calls.filter((row) => row.transferred === true).length;
  const abandonedCount = calls.filter((row) => row.outcome === 'abandoned').length;
  const unansweredCount = calls.filter((row) => row.unanswered_question).length;
  const won = estimateTickets.filter((row) => row.outcome === 'won').length;
  const lost = estimateTickets.filter((row) => row.outcome === 'lost').length;
  const noResponse = estimateTickets.filter((row) => row.outcome === 'no_response').length;
  const openEstimates = estimateTickets.filter(
    (row) => !['resolved', 'closed'].includes(row.status),
  ).length;
  const insideVizag = estimateTickets.filter((row) => row.details?.site_in_vizag === 'yes').length;
  const outsideVizag = estimateTickets.filter((row) => row.details?.site_in_vizag === 'no').length;

  const metricItems = [
    {
      key: 'calls',
      icon: 'audio-lines',
      label: 'Total conversations',
      value: totalCalls,
      sub: `Last ${days} days`,
    },
    {
      key: 'estimates',
      icon: 'file-text',
      label: 'Estimate requests',
      value: estimateTickets.length,
      sub: 'Recorded in period',
    },
    {
      key: 'visits',
      icon: 'store',
      label: 'Planned visits',
      value: plannedVisits.length,
      sub: 'Customer intentions',
    },
    {
      key: 'duration',
      icon: 'clock-3',
      label: 'Average duration',
      value: avgDuration !== null ? `${avgDuration}s` : '—',
      sub: 'Across completed calls',
    },
  ];

  return (
    <main className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Analytics</h1>
          <p className="page-sub">
            Understand call demand, customer intent and AI performance.
          </p>
        </div>
        <div className="page-actions">
          <span className="role-badge">
            {profile?.role === 'viewer' ? 'Viewer · read-only' : profile?.role || 'Staff'}
          </span>
          <select
            className="select report-range"
            aria-label="Date range"
            value={range}
            onChange={(event) => setRange(event.target.value)}
          >
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
          </select>
        </div>
      </header>

      <div className="card metrics report-metrics" aria-label="Analytics summary">
        {metricItems.map((metric) => (
          <div className="metric" key={metric.key}>
            <div className="metric-label">
              <Icon name={metric.icon} size={16} /> {metric.label}
            </div>
            <div className="metric-data">
              <div className="metric-number">{metric.value}</div>
            </div>
            <div className="metric-sub">{metric.sub}</div>
          </div>
        ))}
      </div>

      <div className="card panel report-tabs-card">
        <div className="report-tabs" role="tablist" aria-label="Reports">
          {REPORT_TABS.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={tab === item.key}
              className={tab === item.key ? 'tab-btn is-active' : 'tab-btn'}
              onClick={() => setTab(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <p className="muted small report-note">
          Times shown in IST. Data loads live from your workspace.
        </p>
      </div>

      {loading ? (
        <div className="card card--pad stack" role="status" aria-live="polite">
          <span className="skeleton" style={{ width: '30%', height: 18 }} />
          <span className="skeleton" style={{ width: '100%', height: 120 }} />
          <span className="sr-only">Loading reports…</span>
        </div>
      ) : error ? (
        <div className="notice notice-error" role="alert">
          <p>{error}</p>
          <button type="button" className="btn btn--sm" onClick={() => load()}>
            Retry
          </button>
        </div>
      ) : (
        <>
          {tab === 'overview' ? (
            <>
              <div className="grid-main">
                <section className="card panel report-card">
                  <div className="panel-head">
                    <h2 className="panel-title">Conversation volume</h2>
                    <span className="badge badge--indigo">Last {Math.min(days, 30)} days</span>
                  </div>
                  <div className="chart-stat">
                    <strong className="numeric">{totalCalls}</strong>
                    <span className="muted">calls in the selected period</span>
                  </div>
                  <LineChart buckets={buckets} valueKey="value" />
                </section>
                <section className="card panel report-card">
                  <div className="panel-head">
                    <h2 className="panel-title">Enquiry breakdown</h2>
                  </div>
                  <div className="mt">
                    <BarList
                      items={intents.slice(0, 8)}
                      emptyText="No intents recorded yet."
                    />
                  </div>
                </section>
              </div>
              <div className="grid2 mb">
                <section className="card panel report-card">
                  <div className="panel-head">
                    <h2 className="panel-title">Call outcomes</h2>
                  </div>
                  <div className="mt">
                    <BarList
                      items={outcomes}
                      emptyText="No call outcomes recorded yet."
                    />
                  </div>
                </section>
                <section className="card panel report-card">
                  <div className="panel-head">
                    <h2 className="panel-title">Operational performance</h2>
                  </div>
                  <div className="mt">
                    <div className="info-row">
                      <span>Unique callers</span>
                      <strong className="numeric">{uniqueCallers}</strong>
                    </div>
                    <div className="info-row">
                      <span>Transferred calls</span>
                      <strong className="numeric">{transferredCount}</strong>
                    </div>
                    <div className="info-row">
                      <span>Abandoned calls</span>
                      <strong className="numeric">{abandonedCount}</strong>
                    </div>
                    <div className="info-row">
                      <span>Unanswered questions</span>
                      <strong className="numeric">{unansweredCount}</strong>
                    </div>
                    <div className="info-row">
                      <span>Billed minutes</span>
                      <strong className="numeric">{billedMinutes}</strong>
                    </div>
                    <div className="info-row">
                      <span>Recorded call charges</span>
                      <strong className="numeric">{formatCurrencyINR(totalCharge)}</strong>
                    </div>
                  </div>
                </section>
              </div>
            </>
          ) : null}

          {tab === 'calls' ? (
            <div className="grid-main">
              <section className="card panel report-card">
                <div className="panel-head">
                  <h2 className="panel-title">Calls per day</h2>
                  <span className="badge badge--indigo">Last {Math.min(days, 30)} days</span>
                </div>
                <LineChart buckets={buckets} valueKey="value" />
              </section>
              <section className="card panel report-card">
                <div className="panel-head">
                  <h2 className="panel-title">Handling snapshot</h2>
                </div>
                <div className="big-pair">
                  <div className="big-pair__cell">
                    <div className="big-pair__k">Average handling time</div>
                    <div className="big-pair__v">{avgDuration !== null ? `${avgDuration}s` : '—'}</div>
                    <div className="big-pair__s">Completed calls</div>
                  </div>
                  <div className="big-pair__cell">
                    <div className="big-pair__k">Transferred calls</div>
                    <div className="big-pair__v">{transferredCount}</div>
                    <div className="big-pair__s">Provider transfer requested</div>
                  </div>
                </div>
                <p className="muted small">Abandoned calls: {abandonedCount}</p>
                <div className="divider" />
                <div className="panel-head">
                  <h3 className="panel-title">Language distribution</h3>
                </div>
                <div className="mt">
                  <BarList items={languages} emptyText="No languages recorded yet." />
                </div>
              </section>
            </div>
          ) : null}

          {tab === 'products' ? (
            <div className="grid2">
              <section className="card panel report-card">
                <div className="panel-head">
                  <h2 className="panel-title">Most requested brands</h2>
                </div>
                <div className="mt">
                  <BarList
                    items={brands.slice(0, 10)}
                    emptyText="No brand enquiries recorded yet."
                  />
                </div>
              </section>
              <section className="card panel report-card">
                <div className="panel-head">
                  <h2 className="panel-title">Product category demand</h2>
                </div>
                <div className="mt">
                  <BarList
                    items={categories}
                    emptyText="No category enquiries recorded yet."
                  />
                </div>
              </section>
              <section className="card panel report-card report-card--wide">
                <div className="panel-head">
                  <h2 className="panel-title">Products without confirmed prices</h2>
                </div>
                <p className="report-answer">
                  Review unconfirmed catalog entries so the agent never quotes draft prices.
                </p>
                <Link className="btn btn--sm" href="/catalog">
                  <Icon name="package" size={14} /> Open product catalog
                </Link>
              </section>
            </div>
          ) : null}

          {tab === 'enquiries' ? (
            <div className="grid2">
              <section className="card panel report-card">
                <div className="panel-head">
                  <h2 className="panel-title">Estimate requests</h2>
                </div>
                <p className="report-answer">
                  <b>{estimateTickets.length}</b> estimate requests in this period ·{' '}
                  <b>{insideVizag}</b> inside Vizag · <b>{outsideVizag}</b> outside Vizag.
                </p>
                <div className="big-pair">
                  <div className="big-pair__cell">
                    <div className="big-pair__k">Won</div>
                    <div className="big-pair__v">{won}</div>
                    <div className="big-pair__s">Marked won</div>
                  </div>
                  <div className="big-pair__cell">
                    <div className="big-pair__k">Lost</div>
                    <div className="big-pair__v">{lost}</div>
                    <div className="big-pair__s">Marked lost</div>
                  </div>
                </div>
                <p className="muted small">
                  No response: {noResponse} · Still open: {openEstimates}
                </p>
              </section>
              <section className="card panel report-card">
                <div className="panel-head">
                  <h2 className="panel-title">Planned visits by branch</h2>
                </div>
                <p className="report-answer">
                  Planned visits are not confirmed store visits or completed purchases.
                </p>
                <BarList
                  items={visitBranches}
                  emptyText="No planned visits recorded in this period."
                />
              </section>
            </div>
          ) : null}

          {tab === 'quality' ? (
            <div className="grid2">
              <section className="card panel report-card">
                <div className="panel-head">
                  <h2 className="panel-title">AI quality overview</h2>
                </div>
                <p className="report-answer">
                  <b>{flagged.length}</b> calls require review in this period.
                </p>
                <div className="big-pair">
                  <div className="big-pair__cell">
                    <div className="big-pair__k">Calls requiring review</div>
                    <div className="big-pair__v">{flagged.length}</div>
                    <div className="big-pair__s">Open in review queue</div>
                  </div>
                  <div className="big-pair__cell">
                    <div className="big-pair__k">Unanswered questions</div>
                    <div className="big-pair__v">{unansweredCount}</div>
                    <div className="big-pair__s">Recorded by the agent</div>
                  </div>
                </div>
                <Link className="card__link" href="/review">
                  Open review queue <Icon name="arrow-up-right" size={13} />
                </Link>
              </section>
              <section className="card panel report-card report-card--wide">
                <div className="panel-head">
                  <h2 className="panel-title">Unanswered questions</h2>
                </div>
                <p className="report-answer">
                  Questions the agent could not answer from confirmed knowledge.
                </p>
                {unanswered.length === 0 ? (
                  <p className="muted small">No unanswered questions recorded in this period.</p>
                ) : (
                  <table className="price-table">
                    <thead>
                      <tr>
                        <th>Question</th>
                        <th className="right">Frequency</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {unanswered.map((item) => (
                        <tr key={item.label}>
                          <td>{item.label}</td>
                          <td className="right numeric">{item.value}</td>
                          <td>
                            <Link href="/catalog">Review catalog</Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
            </div>
          ) : null}

          {tab === 'costs' ? (
            <div className="grid-main">
              <section className="card panel report-card">
                <div className="panel-head">
                  <h2 className="panel-title">Daily spending</h2>
                </div>
                <p className="report-answer">
                  <b>{formatCurrencyINR(totalCharge)}</b> of recorded call charges in this
                  period.
                </p>
                <ColumnChart
                  buckets={buckets}
                  valueKey="spend"
                  formatValue={(value) => formatCurrencyINR(value)}
                />
              </section>
              <div className="stack">
                <section className="card panel report-card">
                  <div className="panel-head">
                    <h2 className="panel-title">Cost per call</h2>
                  </div>
                  <p className="report-answer">
                    Charges are stored per call using the client rate in force at the time.
                  </p>
                  <div className="big-pair">
                    <div className="big-pair__cell">
                      <div className="big-pair__k">Average charge per call</div>
                      <div className="big-pair__v">
                        {totalCalls > 0 ? formatCurrencyINR(totalCharge / totalCalls) : '—'}
                      </div>
                      <div className="big-pair__s">Selected period</div>
                    </div>
                    <div className="big-pair__cell">
                      <div className="big-pair__k">Billed minutes</div>
                      <div className="big-pair__v numeric">{billedMinutes}</div>
                      <div className="big-pair__s">Started-minute billing</div>
                    </div>
                  </div>
                </section>
                <section className="card panel report-card">
                  <div className="panel-head">
                    <h2 className="panel-title">Billing</h2>
                  </div>
                  <p className="report-answer">
                    Only the client rate is stored. Provider cost and margin are never shown.
                  </p>
                  <Link className="btn btn--sm" href="/credit">
                    <Icon name="wallet" size={14} /> Open billing
                  </Link>
                </section>
              </div>
            </div>
          ) : null}

          <p className="muted small report-foot">
            Last loaded {formatIst(new Date().toISOString())}. Reports use stored call, ticket
            and catalog facts only.
          </p>
        </>
      )}
    </main>
  );
}
