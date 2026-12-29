'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useDashboardSession } from '../lib/session-context.jsx';
import { buildTodayViewModel } from '../lib/today.mjs';
import { formatIstTime, toIstDateString } from '../lib/ist.mjs';
import { fetchAllRows } from '../lib/paging.mjs';
import { useLiveRefresh } from '../lib/use-live-refresh.mjs';
import {
  DATE_PRESETS,
  resolveDateSelection,
  filterInboundCallsForSelection,
  summariseCalls,
  buildDailyBreakdown,
  formatDateLabel,
  previousDayCount,
} from '../lib/insights.mjs';
import Icon from '../components/Icon.jsx';

const rupeeFormatter = new Intl.NumberFormat('en-IN');
const formatCurrency = (value) => `₹${rupeeFormatter.format(value)}`;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const CALL_ANALYTICS_COLUMNS = [
  'id',
  'contact_id',
  'direction',
  'started_at',
  'duration_sec',
  'phone_e164',
  'charge',
  'intent',
  'sentiment',
  'review_flags',
  'outcome',
  'product_category',
  'brand',
  'series',
  'transferred',
  'transfer_answered',
  'unanswered_question',
  'visit_planned',
  'visit_branch',
  'visit_time_text',
  'summary',
].join(', ');

function formatLongDate(value) {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(new Date(value));
  } catch {
    return 'Today';
  }
}

function formatDuration(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value < 0) return '—';
  const whole = Math.round(value);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function humanise(value) {
  return value ? String(value).replace(/_/g, ' ') : '';
}

function weekdayLabel(dateKey) {
  const parsed = Date.parse(`${dateKey}T00:00:00Z`);
  if (!Number.isFinite(parsed)) return '';
  return WEEKDAYS[new Date(parsed).getUTCDay()] || '';
}

function buildWeekBuckets(rows, nowMs) {
  const buckets = [];
  const indexByKey = new Map();
  for (let offset = 6; offset >= 0; offset -= 1) {
    const key = toIstDateString(nowMs - offset * DAY_MS);
    indexByKey.set(key, buckets.length);
    buckets.push({
      key,
      label: weekdayLabel(key),
      count: 0,
      isToday: offset === 0,
    });
  }
  for (const row of rows) {
    if (!row || row.direction === 'outbound') continue;
    const index = indexByKey.get(toIstDateString(row.started_at));
    if (index === undefined) continue;
    buckets[index].count += 1;
  }
  return buckets;
}

function OverviewSkeleton() {
  return (
    <div className="nr-skeleton" role="status" aria-live="polite">
      <span className="skeleton" style={{ width: '100%', height: 54 }} />
      <span className="skeleton" style={{ width: '100%', height: 286 }} />
      <span className="skeleton" style={{ width: '100%', height: 150 }} />
      <div className="nr-tiles">
        <span className="skeleton" style={{ height: 120 }} />
        <span className="skeleton" style={{ height: 120 }} />
        <span className="skeleton" style={{ height: 120 }} />
        <span className="skeleton" style={{ height: 120 }} />
      </div>
      <span className="skeleton" style={{ width: '100%', height: 220 }} />
      <span className="sr-only">Loading overview…</span>
    </div>
  );
}

export default function OverviewPage() {
  const { client, profile, status } = useDashboardSession();
  const [view, setView] = useState(null);
  const [callRows, setCallRows] = useState([]);
  const [agentSettings, setAgentSettings] = useState({});
  const [datePreset, setDatePreset] = useState('Today');
  const [customDate, setCustomDate] = useState(
    () => resolveDateSelection({ preset: 'Today' }).date || '',
  );
  const [loading, setLoading] = useState(true);
  const [online, setOnline] = useState(true);
  const [error, setError] = useState(null);
  const requestSeqRef = useRef(0);
  const loadedRef = useRef(false);

  const load = useCallback(async () => {
    if (!client || status !== 'active') return;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    const initial = !loadedRef.current;
    if (initial) setLoading(true);
    setError(null);
    try {
      const [
        ticketsRes,
        callsRes,
        followupsRes,
        walletRes,
        settingsRes,
        agentSettingsRes,
      ] = await Promise.all([
        fetchAllRows(() =>
          client
            .from('tickets')
            .select('id, number, type, priority, status, summary, due_at, created_at, updated_at')
            .in('status', ['open', 'in_progress', 'waiting_customer'])
            .order('created_at', { ascending: true })
            .order('id', { ascending: true }),
        ),
        fetchAllRows(() =>
          client
            .from('v_calls_masked')
            .select(CALL_ANALYTICS_COLUMNS)
            .order('started_at', { ascending: false })
            .order('id', { ascending: true }),
        ),
        fetchAllRows(() =>
          client
            .from('v_followups_masked')
            .select('id, contact_id, ticket_id, kind, status, mode, requested_text, due_at, created_at')
            .in('kind', ['callback', 'missed_call'])
            .in('status', ['scheduled', 'needs_review'])
            .order('created_at', { ascending: false })
            .order('id', { ascending: true }),
        ),
        client.from('v_wallet').select('balance').maybeSingle(),
        client.from('settings').select('sla_hours, low_balance_amount').eq('id', 1).maybeSingle(),
        client
          .from('settings')
          .select('deployment_status, deployment_app_version')
          .eq('id', 1)
          .maybeSingle(),
      ]);
      if (seq !== requestSeqRef.current) return;
      if (ticketsRes?.error || callsRes?.error || followupsRes?.error || walletRes?.error) {
        throw new Error('load_failed');
      }
      const rows = Array.isArray(callsRes?.data) ? callsRes.data : [];
      setCallRows(rows);
      setView(
        buildTodayViewModel(
          {
            tickets: ticketsRes?.data ?? [],
            calls: rows,
            followups: followupsRes?.data ?? [],
            walletBalance: walletRes?.data?.balance ?? null,
            settings: settingsRes?.data ?? {},
          },
          { now: new Date() },
        ),
      );
      setAgentSettings(
        agentSettingsRes && !agentSettingsRes.error && agentSettingsRes.data
          ? agentSettingsRes.data
          : {},
      );
      loadedRef.current = true;
      setLoading(false);
    } catch {
      if (seq !== requestSeqRef.current) return;
      if (!loadedRef.current) {
        setLoading(false);
        setError('Could not load the overview. Please try again.');
      }
    }
  }, [client, status]);

  useEffect(() => {
    if (status === 'active' && client) load();
  }, [status, client, load]);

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

  useLiveRefresh(client, ['calls', 'tickets', 'followups', 'wallet_entries'], load);

  if (status !== 'active') {
    return (
      <main className="page nr-overview">
        <p role="status" aria-live="polite">
          Checking session…
        </p>
      </main>
    );
  }

  const nowMs = view ? new Date(view.now).getTime() : Date.now();
  const todayKey = toIstDateString(nowMs) || '';
  const resolvedSelection = resolveDateSelection({
    preset: datePreset,
    date: customDate,
    now: new Date(nowMs),
  });
  const selection = resolvedSelection.ok
    ? resolvedSelection
    : resolveDateSelection({ preset: 'All', now: new Date(nowMs) });
  const rangeRows = filterInboundCallsForSelection(callRows, selection);
  const rangeSummary = summariseCalls(rangeRows);
  const dailyRows = buildDailyBreakdown(
    callRows,
    selection.preset === 'All' ? {} : { date: selection.date, days: 7 },
  );
  const weekBuckets = buildWeekBuckets(callRows, nowMs);
  const maxBar = Math.max(1, ...weekBuckets.map((bucket) => bucket.count));

  let deltaText = '';
  if (selection.preset === 'All') {
    deltaText = `${rangeSummary.transfers} transfers · ${rangeSummary.personal} personal`;
  } else if (selection.date) {
    const previous = previousDayCount(callRows, selection.date);
    const diff = rangeSummary.total - previous;
    if (previous > 0 && diff > 0) deltaText = `↑ ${diff} vs previous day`;
    else if (previous > 0 && diff < 0) deltaText = `↓ ${Math.abs(diff)} vs previous day`;
    else if (previous > 0) deltaText = 'Same as previous day';
    else if (rangeSummary.total > 0) deltaText = 'No calls previous day';
    else deltaText = 'No calls yet';
  } else {
    deltaText = 'No calls yet';
  }

  const sectionMap = {};
  if (view) {
    for (const section of view.sections) sectionMap[section.key] = section;
  }
  const countFor = (key) => sectionMap[key]?.count ?? 0;
  const missedReviewCount = countFor('missed_lost_calls') + countFor('failed_transfers');
  const estimatesWaiting = countFor('estimate_requests');
  const plannedVisits = countFor('planned_visits');
  const callbacksDue = countFor('due_callbacks');

  const selectedDateLink = selection.date ? `/calls?date=${selection.date}` : '/calls';
  const periodRangeText =
    selection.preset === 'All'
      ? 'All calls · IST'
      : selection.preset === 'Today'
        ? `Today · ${formatDateLabel(selection.date)} · IST`
        : selection.preset === 'Yesterday'
          ? `Yesterday · ${formatDateLabel(selection.date)} · IST`
          : `${formatDateLabel(selection.date)} · IST`;

  const recentCalls = rangeRows
    .filter(
      (row) =>
        row &&
        Number.isFinite(Date.parse(row.started_at || '')) &&
        Boolean(
          row.phone_e164 ||
            row.intent ||
            row.outcome ||
            row.duration_sec !== null ||
            row.charge !== null,
        ),
    )
    .slice()
    .sort((a, b) => new Date(b.started_at).getTime() - new Date(a.started_at).getTime())
    .slice(0, 8);

  const lowBalanceAlarm =
    Boolean(view) &&
    Number.isFinite(view.balance) &&
    Number.isFinite(view.lowBalanceThreshold) &&
    view.balance <= view.lowBalanceThreshold;

  const agentActive = agentSettings?.deployment_status === 'active';

  const pct = (value) =>
    rangeSummary.total > 0 ? Math.min(100, Math.round((value / rangeSummary.total) * 100)) : 0;

  const analyticsCards = [
    {
      key: 'total',
      label: 'Calls',
      value: rangeSummary.total,
      percent: rangeSummary.total > 0 ? 100 : 0,
      hint: 'Inbound calls in selected period',
    },
    {
      key: 'transfers',
      label: 'Transfers',
      value: rangeSummary.transferred,
      percent: pct(rangeSummary.transferred),
      hint: `${pct(rangeSummary.transferred)}% of calls`,
    },
    {
      key: 'personal',
      label: 'Personal / Nagaraju',
      value: rangeSummary.personal,
      percent: pct(rangeSummary.personal),
      hint: `${pct(rangeSummary.personal)}% of calls`,
    },
    {
      key: 'product',
      label: 'Product enquiries',
      value: rangeSummary.product,
      percent: pct(rangeSummary.product),
      hint: `${pct(rangeSummary.product)}% of calls`,
    },
    {
      key: 'missed',
      label: 'Missed / abandoned',
      value: rangeSummary.missed,
      percent: pct(rangeSummary.missed),
      hint: `${pct(rangeSummary.missed)}% of calls`,
    },
    {
      key: 'avg',
      label: 'Avg call length',
      value: formatDuration(rangeSummary.avgDurationSec),
      percent: null,
      hint: 'Average duration in selected period',
    },
  ];

  const operationalTiles = [
    {
      key: 'missed_review',
      label: 'Needs review (7d)',
      value: missedReviewCount,
      icon: 'alert-triangle',
    },
    {
      key: 'estimates',
      label: 'Estimates waiting',
      value: estimatesWaiting,
      icon: 'file',
    },
    {
      key: 'visits',
      label: 'Planned visits',
      value: plannedVisits,
      icon: 'store',
    },
    {
      key: 'callbacks',
      label: 'Callbacks due',
      value: callbacksDue,
      icon: 'phone-incoming',
    },
  ];

  return (
    <main className="page nr-overview">
      {!online ? (
        <div className="nr-notice" role="status">
          <span>Live updates are temporarily unavailable. Showing the last loaded data.</span>
          <button type="button" className="btn btn--sm" onClick={() => load()}>
            Retry
          </button>
        </div>
      ) : null}

      {lowBalanceAlarm ? (
        <div className="nr-notice" role="status">
          <span>
            Low balance: {formatCurrency(view.balance)} is at or below the alert threshold{' '}
            {formatCurrency(view.lowBalanceThreshold)}.
          </span>
          <Link href="/credit">Add top-up</Link>
        </div>
      ) : null}

      <header className="nr-head">
        <div>
          <h1>Overview</h1>
          <p>
            {formatLongDate(nowMs)} · IST
            {agentActive ? ' · AI receptionist active' : ''}
          </p>
        </div>
      </header>

      <section className="rp-range" aria-label="Overview date range">
        <div className="rp-range__top">
          <span className="rp-range__title">Date</span>
          <span className="rp-range__span">{periodRangeText}</span>
        </div>
        <div className="rp-chips" role="group" aria-label="Date presets">
          {DATE_PRESETS.map((label) => (
            <button
              key={label}
              type="button"
              className="rp-chip"
              aria-pressed={datePreset === label}
              onClick={() => setDatePreset(label)}
            >
              {label}
            </button>
          ))}
        </div>
        {datePreset === 'Custom' ? (
          <div className="rp-custom">
            <div className="field">
              <label className="label" htmlFor="overview-custom-date">
                Date (IST)
              </label>
              <input
                id="overview-custom-date"
                className="input"
                type="date"
                value={customDate}
                max={todayKey}
                onChange={(event) => {
                  if (event.target.value) setCustomDate(event.target.value);
                }}
              />
            </div>
          </div>
        ) : null}
      </section>

      {loading ? (
        <OverviewSkeleton />
      ) : error ? (
        <div className="nr-notice nr-notice--error" role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn--sm" onClick={() => load()}>
            Retry
          </button>
        </div>
      ) : view ? (
        <>
          <section className="nr-hero" aria-labelledby="nr-hero-title">
            <div className="nr-hero__top">
              <span className="nr-hero__label" id="nr-hero-title">
                Inbound calls · {selection.label}
              </span>
              <span className="nr-hero__chip">
                <Icon name="calendar" size={13} /> {selection.label}
              </span>
            </div>
            <div className="nr-hero__value">
              <strong className="numeric">{rangeSummary.total}</strong>
              <span className="nr-hero__delta">{deltaText}</span>
            </div>
            <p className="nr-hero__sub">
              {selection.date ? `${formatDateLabel(selection.date)} · ` : 'All time · '}
              {rangeSummary.transfers} transfers · {rangeSummary.personal} personal ·{' '}
              {rangeSummary.product} product
            </p>
            <p className="nr-hero__sub">Last 7 days trend</p>
            <div className="nr-bars" aria-label="Last 7 days call trend">
              {weekBuckets.map((bucket) => {
                const height =
                  bucket.count > 0 ? Math.max(12, Math.round((bucket.count / maxBar) * 100)) : 7;
                return (
                  <div className="nr-bar-col" key={bucket.key} title={`${bucket.label}: ${bucket.count} calls`}>
                    <span
                      className={bucket.isToday ? 'nr-bar is-today' : 'nr-bar'}
                      style={{ height: `${height}%` }}
                    />
                    <span className="nr-bar__label">{bucket.label}</span>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="nr-section nr-analytics" aria-labelledby="nr-analytics-title">
            <div className="nr-section__head">
              <div>
                <h2 id="nr-analytics-title">Call analytics</h2>
                <p className="nr-section__sub">
                  {selection.label} · updates live when calls arrive
                </p>
              </div>
              <span className="badge badge--green">Live</span>
            </div>
            <div className="nr-stat-grid">
              {analyticsCards.map((card) => (
                <article className="nr-stat" key={card.key}>
                  <span className="nr-stat__label">{card.label}</span>
                  <strong className="nr-stat__value numeric">{card.value}</strong>
                  {card.percent !== null ? (
                    <span className="nr-stat__track" aria-hidden="true">
                      <span
                        className="nr-stat__fill"
                        style={{ width: `${card.percent}%` }}
                      />
                    </span>
                  ) : null}
                  <span className="nr-stat__hint">{card.hint}</span>
                </article>
              ))}
            </div>
            <p className="nr-analytics__note">
              A call can count in more than one category (for example, a transferred product call is
              counted in both Transfers and Product enquiries).
            </p>
          </section>

          <section className="nr-section nr-daily" aria-labelledby="nr-daily-title">
            <div className="nr-section__head">
              <div>
                <h2 id="nr-daily-title">Daily call analytics</h2>
                <p className="nr-section__sub">
                  {selection.preset === 'All'
                    ? 'Days with calls, newest first'
                    : 'Last 7 days ending selected date'}
                </p>
              </div>
              <Link className="nr-section__link" href={selectedDateLink}>
                Open calls <Icon name="arrow-right" size={13} />
              </Link>
            </div>
            <div className="nr-daily-wrap" tabIndex={0} aria-label="Scrollable daily call analytics">
              <table className="nr-daily-table">
                <thead>
                  <tr>
                    <th scope="col">Date</th>
                    <th scope="col" className="right">Calls</th>
                    <th scope="col" className="right">Transfers</th>
                    <th scope="col" className="right">Personal</th>
                    <th scope="col" className="right">Product</th>
                    <th scope="col" className="right">Missed</th>
                  </tr>
                </thead>
                <tbody>
                  {dailyRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="nr-daily__empty">
                        No calls recorded yet.
                      </td>
                    </tr>
                  ) : (
                    dailyRows.map((day) => (
                      <tr
                        key={day.key}
                        className={selection.date === day.key ? 'is-selected' : undefined}
                      >
                        <td>
                          <Link className="nr-day-link" href={`/calls?date=${day.key}`}>
                            {day.weekday} · {day.shortLabel}
                          </Link>
                        </td>
                        <td className="right numeric">{day.total}</td>
                        <td className="right numeric">{day.transferred}</td>
                        <td className="right numeric">{day.personal}</td>
                        <td className="right numeric">{day.product}</td>
                        <td className="right numeric">{day.missed}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="nr-tiles" aria-label="Needs attention">
            {operationalTiles.map((tile) => (
              <article className="nr-tile" key={tile.key}>
                <span className="nr-tile__icon" aria-hidden="true">
                  <Icon name={tile.icon} size={17} />
                </span>
                <div>
                  <div className="nr-tile__value numeric">{tile.value}</div>
                  <div className="nr-tile__label">{tile.label}</div>
                </div>
              </article>
            ))}
          </section>

          <section className="nr-section" aria-labelledby="nr-recent-title">
            <div className="nr-section__head">
              <h2 id="nr-recent-title">
                Recent calls{selection.preset === 'All' ? '' : ` · ${selection.label}`}
              </h2>
              <Link className="nr-section__link" href={selectedDateLink}>
                View all <Icon name="arrow-right" size={13} />
              </Link>
            </div>
            {recentCalls.length === 0 ? (
              <div className="nr-empty">
                No calls in this period. New calls will appear here, newest first.
              </div>
            ) : (
              <ul className="nr-call-list">
                {recentCalls.map((row) => (
                  <li key={row.id}>
                    <Link className="nr-call-row" href={`/call?id=${row.id}`}>
                      <span className="nr-call-row__icon" aria-hidden="true">
                        <Icon name="phone-incoming" size={16} />
                      </span>
                      <span className="nr-call-row__main">
                        <span className="nr-call-row__title">
                          {row.intent ? humanise(row.intent) : 'Inbound call'}
                          {row.outcome ? ` · ${humanise(row.outcome)}` : ''}
                        </span>
                        <span className="nr-call-row__sub">
                          {row.phone_e164 || 'Unknown caller'} · {formatIstTime(row.started_at)}
                        </span>
                      </span>
                      <span className="nr-call-row__right">
                        <b>{formatDuration(row.duration_sec)}</b>
                        <span>{row.transferred ? 'Transferred' : 'Inbound'}</span>
                      </span>
                      <Icon name="chevron-right" size={16} className="nr-call-row__chevron" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {profile?.role === 'viewer' ? (
            <p className="rp-muted">Viewer accounts are read-only. Phone numbers are masked.</p>
          ) : null}
        </>
      ) : null}
    </main>
  );
}
