'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useDashboardSession } from '../lib/session-context.jsx';
import { buildTodayViewModel } from '../lib/today.mjs';
import { formatIstTime, toIstDateString } from '../lib/ist.mjs';
import { fetchAllRows } from '../lib/paging.mjs';
import { useLiveRefresh } from '../lib/use-live-refresh.mjs';
import Icon from '../components/Icon.jsx';

const rupeeFormatter = new Intl.NumberFormat('en-IN');
const formatCurrency = (value) => `₹${rupeeFormatter.format(value)}`;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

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

function countInboundBetween(rows, nowMs, fromOffset, toOffset) {
  let count = 0;
  for (const row of rows) {
    if (!row || row.direction === 'outbound') continue;
    const key = toIstDateString(row.started_at);
    let matched = false;
    for (let offset = fromOffset; offset <= toOffset; offset += 1) {
      if (key === toIstDateString(nowMs - offset * DAY_MS)) {
        matched = true;
        break;
      }
    }
    if (matched) count += 1;
  }
  return count;
}

function OverviewSkeleton() {
  return (
    <div className="nr-skeleton" role="status" aria-live="polite">
      <span className="skeleton" style={{ width: '100%', height: 286 }} />
      <div className="nr-tiles">
        <span className="skeleton" style={{ height: 136 }} />
        <span className="skeleton" style={{ height: 136 }} />
        <span className="skeleton" style={{ height: 136 }} />
        <span className="skeleton" style={{ height: 136 }} />
      </div>
      <span className="skeleton" style={{ width: '100%', height: 280 }} />
      <span className="sr-only">Loading overview…</span>
    </div>
  );
}

export default function OverviewPage() {
  const { client, profile, status } = useDashboardSession();
  const [view, setView] = useState(null);
  const [callRows, setCallRows] = useState([]);
  const [agentSettings, setAgentSettings] = useState({});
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
      const now = new Date();
      const cutoffIso = new Date(now.getTime() - 30 * DAY_MS).toISOString();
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
            .select(
              'id, contact_id, direction, started_at, duration_sec, intent, sentiment, review_flags, outcome, transferred, transfer_answered, unanswered_question, visit_planned, visit_branch, visit_time_text, summary',
            )
            .gte('started_at', cutoffIso)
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
  const todayKey = toIstDateString(nowMs);
  const weekBuckets = buildWeekBuckets(callRows, nowMs);
  const totalWeek = weekBuckets.reduce((sum, bucket) => sum + bucket.count, 0);
  const previousWeek = countInboundBetween(callRows, nowMs, 7, 13);
  const maxBar = Math.max(1, ...weekBuckets.map((bucket) => bucket.count));
  let deltaText = 'First week of calls';
  if (previousWeek > 0 && totalWeek > 0) {
    const pct = Math.round(((totalWeek - previousWeek) / previousWeek) * 100);
    if (pct > 0) deltaText = `↑ ${pct}% vs last week`;
    else if (pct < 0) deltaText = `↓ ${Math.abs(pct)}% vs last week`;
    else deltaText = 'Same as last week';
  } else if (totalWeek > 0 && previousWeek === 0) {
    deltaText = 'New this week';
  } else if (totalWeek === 0) {
    deltaText = 'No calls yet';
  }

  const sectionMap = {};
  if (view) {
    for (const section of view.sections) sectionMap[section.key] = section;
  }
  const countFor = (key) => sectionMap[key]?.count ?? 0;
  const inboundToday = callRows.filter(
    (row) => row.direction !== 'outbound' && toIstDateString(row.started_at) === todayKey,
  ).length;
  const missedCount = countFor('missed_lost_calls') + countFor('failed_transfers');
  const estimatesWaiting = countFor('estimate_requests');
  const plannedVisits = countFor('planned_visits');

  const recentCalls = callRows
    .filter(
      (row) =>
        row &&
        row.direction !== 'outbound' &&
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

  const tiles = [
    {
      key: 'today',
      label: 'Calls today',
      value: inboundToday,
      icon: 'phone-incoming',
      href: `/calls?date=${todayKey}`,
    },
    {
      key: 'missed',
      label: 'Missed calls',
      value: missedCount,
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
                Inbound calls
              </span>
              <span className="nr-hero__chip">
                <Icon name="calendar" size={13} /> This week
              </span>
            </div>
            <div className="nr-hero__value">
              <strong className="numeric">{totalWeek}</strong>
              <span className="nr-hero__delta">{deltaText}</span>
            </div>
            <p className="nr-hero__sub">Last 7 days, newest day on the right</p>
            <div className="nr-bars" aria-hidden="true">
              {weekBuckets.map((bucket) => {
                const height =
                  bucket.count > 0 ? Math.max(12, Math.round((bucket.count / maxBar) * 100)) : 7;
                return (
                  <div className="nr-bar-col" key={bucket.key}>
                    <span
                      className={bucket.isToday ? 'nr-bar is-today' : 'nr-bar'}
                      style={{ height: `${height}%` }}
                      title={`${bucket.label}: ${bucket.count} calls`}
                    />
                    <span className="nr-bar__label">{bucket.label}</span>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="nr-tiles" aria-label="Today at a glance">
            {tiles.map((tile) => {
              const body = (
                <>
                  <span className="nr-tile__icon" aria-hidden="true">
                    <Icon name={tile.icon} size={17} />
                  </span>
                  <div>
                    <div className="nr-tile__value numeric">{tile.value}</div>
                    <div className="nr-tile__label">{tile.label}</div>
                  </div>
                </>
              );
              return tile.href ? (
                <Link className="nr-tile" key={tile.key} href={tile.href}>
                  {body}
                </Link>
              ) : (
                <article className="nr-tile" key={tile.key}>
                  {body}
                </article>
              );
            })}
          </section>

          <section className="nr-section" aria-labelledby="nr-recent-title">
            <div className="nr-section__head">
              <h2 id="nr-recent-title">Recent calls</h2>
              <Link className="nr-section__link" href="/calls">
                View all <Icon name="arrow-right" size={13} />
              </Link>
            </div>
            {recentCalls.length === 0 ? (
              <div className="nr-empty">
                No calls yet. New calls will appear here, newest first.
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
