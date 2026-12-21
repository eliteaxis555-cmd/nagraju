'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useDashboardSession } from '../lib/session-context.jsx';
import { buildTodayViewModel } from '../lib/today.mjs';
import { formatIst } from '../lib/ist.mjs';
import { fetchAllRows } from '../lib/paging.mjs';
import { useLiveRefresh } from '../lib/use-live-refresh.mjs';
import FollowupActions from '../components/FollowupActions.jsx';
import Icon from '../components/Icon.jsx';

const rupeeFormatter = new Intl.NumberFormat('en-IN');
const formatCurrency = (value) => `₹${rupeeFormatter.format(value)}`;

const SECTION_DESCRIPTIONS = {
  estimate_requests: 'Estimate requests waiting for staff follow-up.',
  complaints_urgent: 'Complaints and urgent or high-priority tickets.',
  planned_visits: 'Callers who planned a branch visit in the last 14 days.',
  due_callbacks: 'Scheduled callbacks that are due now or have no set time.',
  flagged_calls: 'Calls flagged for negative sentiment in the last 7 days.',
  missed_lost_calls: 'Abandoned calls and missed-call follow-ups.',
  failed_transfers: 'Transferred calls without a confirmed answer or with a quick re-ring.',
  unanswered_questions: 'Callers with an unanswered question in the last 7 days.',
  low_balance: 'Prepaid wallet balance at or below the configured alert threshold.',
  due_tickets: 'Active tickets nearing or past their due time.',
};

const TRANSFER_REASON_LABELS = {
  marked_not_answered: 'Marked not answered',
  rerang_within_30m: 'Caller rang again within 30 minutes',
};

const PRIORITY_TONES = {
  urgent: 'red',
  high: 'amber',
  normal: 'neutral',
  low: 'neutral',
};

function badgeToneForOutcome(outcome) {
  if (outcome === 'ticket_created') return 'blue';
  if (outcome === 'visit_planned') return 'green';
  if (outcome === 'abandoned' || outcome === 'spam') return 'red';
  return 'neutral';
}

function TodayItem({ sectionKey, item, view, client, profile, onChanged }) {
  if (!item) return null;
  if (item.kind === 'ticket') return <TicketItem item={item} view={view} />;
  if (item.kind === 'followup') {
    return <FollowupItem item={item} client={client} profile={profile} onChanged={onChanged} />;
  }
  if (item.kind === 'balance') return <BalanceItem item={item} />;
  return <CallItem item={item} sectionKey={sectionKey} />;
}

function TicketItem({ item, view }) {
  return (
    <div className="stack">
      <div className="row">
        <Link href="/tickets">{item.ticket_number}</Link>
        {item.type ? <span className="pill">{item.type}</span> : null}
        {item.priority ? <span className={`pill pill-${item.priority}`}>{item.priority}</span> : null}
        {item.status ? <span className={`pill pill-${item.status}`}>{item.status}</span> : null}
        {view.slaConfigured && item.due_at ? (
          <span className="pill pill-warm">Due {formatIst(item.due_at)}</span>
        ) : null}
        {view.slaConfigured && item.due_at && item.overdue ? (
          <span className="pill pill-urgent">Overdue</span>
        ) : null}
      </div>
      {item.summary ? <p className="clip-2">{item.summary}</p> : null}
    </div>
  );
}

function CallItem({ item, sectionKey }) {
  return (
    <div className="stack">
      <div className="row">
        <Link href={`/call?id=${item.id}`}>Call · {formatIst(item.started_at)}</Link>
        {item.contact_id ? <Link href={`/contacts?id=${item.contact_id}`}>Contact</Link> : null}
        {sectionKey === 'missed_lost_calls' && item.source === 'abandoned_call' ? (
          <span className="pill pill-warm">Abandoned call</span>
        ) : null}
        {item.sentiment ? <span className="pill pill-cold">Sentiment: {item.sentiment}</span> : null}
      </div>
      {item.summary ? <p className="clip-2">{item.summary}</p> : null}
      {item.visit_branch || item.visit_time_text ? (
        <p className="muted">
          Visit: {item.visit_branch || '—'} · {item.visit_time_text || 'Time not set'}
        </p>
      ) : null}
      {sectionKey === 'failed_transfers' ? (
        <p className="muted">
          Possible failed transfer: {TRANSFER_REASON_LABELS[item.reason] || 'Review the call'}
        </p>
      ) : null}
      {item.unanswered_question ? <p>Unanswered: {item.unanswered_question}</p> : null}
    </div>
  );
}

function FollowupItem({ item, client, profile, onChanged }) {
  const isMissedCall = item.source === 'missed_call' || item.kind === 'missed_call';
  return (
    <div className="stack">
      <div className="row">
        {item.contact_id ? <Link href={`/contacts?id=${item.contact_id}`}>Contact</Link> : null}
        <span className="pill">{isMissedCall ? 'Missed call' : 'Callback'}</span>
        {item.mode ? <span className="muted">{item.mode === 'auto' ? 'Auto' : 'Manual'}</span> : null}
        {item.due_at ? (
          <span className="pill pill-warm">Due {formatIst(item.due_at)}</span>
        ) : (
          <span className="muted">No time set</span>
        )}
      </div>
      {item.requested_text ? <p className="clip-2">{item.requested_text}</p> : null}
      <FollowupActions
        client={client}
        profile={profile}
        followup={item}
        onChanged={onChanged}
      />
    </div>
  );
}

function BalanceItem({ item }) {
  return (
    <p>
      Wallet balance {formatCurrency(item.balance)} is at or below the alert threshold{' '}
      {formatCurrency(item.threshold)}.
    </p>
  );
}

function TodaySection({ section, view, client, profile, onChanged }) {
  return (
    <section
      className="card card--flush today-section-card"
      data-section={section.key}
      aria-labelledby={`today-${section.key}`}
    >
      <div className="card__head">
        <div>
          <h2 id={`today-${section.key}`} className="section-title">
            {section.title} <span className="count-badge">{section.count}</span>
          </h2>
          <p className="card__sub">{SECTION_DESCRIPTIONS[section.key] || ''}</p>
        </div>
        {section.key === 'due_callbacks' ? (
          <Link className="card__link" href="/followups">
            View all
          </Link>
        ) : (
          <Link className="card__link" href="/calls">
            View all
          </Link>
        )}
      </div>
      {section.items.length === 0 ? (
        <p className="empty-quiet today-section-empty">Nothing here right now.</p>
      ) : (
        <ul className="today-list">
          {section.items.map((item, index) => (
            <li key={`${section.key}-${item.id ?? item.kind ?? index}`} className="today-item">
              <TodayItem
                sectionKey={section.key}
                item={item}
                view={view}
                client={client}
                profile={profile}
                onChanged={onChanged}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function TodayPage() {
  const { client, profile, status } = useDashboardSession();
  const [view, setView] = useState(null);
  const [recentCalls, setRecentCalls] = useState([]);
  const [callsToday, setCallsToday] = useState(null);
  const [attentionTab, setAttentionTab] = useState('all');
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
    if (initial) {
      setLoading(true);
    }
    setError(null);
    try {
      const now = new Date();
      const cutoffIso = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000).toISOString();
      const [ticketsRes, callsRes, followupsRes, walletRes, settingsRes] = await Promise.all([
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
            .select('id, contact_id, direction, started_at, sentiment, review_flags, outcome, transferred, transfer_answered, unanswered_question, visit_planned, visit_branch, visit_time_text, summary')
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
      ]);
      if (seq !== requestSeqRef.current) return;
      if (
        ticketsRes?.error ||
        callsRes?.error ||
        followupsRes?.error ||
        walletRes?.error ||
        settingsRes?.error
      ) {
        throw new Error('load_failed');
      }
      const callRows = Array.isArray(callsRes?.data) ? callsRes.data : [];
      const todayKey = formatIst(now).slice(0, 10);
      setCallsToday(
        callRows.filter((row) => formatIst(row.started_at).slice(0, 10) === todayKey).length,
      );
      setRecentCalls(callRows.slice(0, 5));
      const nextView = buildTodayViewModel(
        {
          tickets: ticketsRes?.data ?? [],
          calls: callRows,
          followups: followupsRes?.data ?? [],
          walletBalance: walletRes?.data?.balance ?? null,
          settings: settingsRes?.data ?? {},
        },
        { now: new Date() },
      );
      setView(nextView);
      loadedRef.current = true;
      setLoading(false);
    } catch {
      if (seq !== requestSeqRef.current) return;
      if (!loadedRef.current) {
        setLoading(false);
        setError('Could not load Today. Please try again.');
      }
    }
  }, [client, status]);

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
      <main className="page">
        <p role="status" aria-live="polite">
          Checking session…
        </p>
      </main>
    );
  }

  const lowBalanceAlarm =
    Boolean(view) &&
    Number.isFinite(view.balance) &&
    Number.isFinite(view.lowBalanceThreshold) &&
    view.balance <= view.lowBalanceThreshold;

  const sectionMap = {};
  if (view) {
    for (const section of view.sections) {
      sectionMap[section.key] = section;
    }
  }
  const todayKey = view ? formatIst(view.now).slice(0, 10) : '';
  const countFor = (key) => sectionMap[key]?.count ?? 0;
  const kpis = [
    {
      key: 'inbound_calls',
      label: 'Inbound calls',
      value: callsToday !== null ? callsToday : '—',
      sub: 'Answered today',
      icon: 'trending-up',
      href: `/calls?date=${todayKey}`,
    },
    {
      key: 'estimates',
      label: 'Estimates waiting',
      value: countFor('estimate_requests'),
      sub: 'Waiting for staff follow-up',
      icon: 'file',
      href: '/tickets',
    },
    {
      key: 'callbacks',
      label: 'Callbacks due',
      value: countFor('due_callbacks'),
      sub: 'Scheduled callbacks due',
      meta: 'Scheduled callbacks due',
      icon: 'calendar-clock',
      href: '/followups',
    },
    {
      key: 'visits',
      label: 'Planned visits',
      value: countFor('planned_visits'),
      sub: 'Callers planning a branch visit',
      icon: 'store',
      href: '#today-planned_visits',
    },
  ];

  const attentionSections = ['complaints_urgent', 'estimate_requests', 'due_tickets']
    .map((key) => sectionMap[key])
    .filter(Boolean);
  const allAttentionItems = [];
  for (const section of attentionSections) {
    for (const item of section.items) {
      allAttentionItems.push({ ...item, attentionSection: section.key });
    }
  }
  const attentionCounts = {
    all: allAttentionItems.length,
    urgent: allAttentionItems.filter(
      (item) =>
        item.priority === 'urgent' ||
        item.attentionSection === 'complaints_urgent',
    ).length,
    estimates: allAttentionItems.filter(
      (item) => item.type === 'estimate_request' || item.attentionSection === 'estimate_requests',
    ).length,
    complaints: allAttentionItems.filter(
      (item) =>
        item.type === 'complaint' ||
        (item.attentionSection === 'complaints_urgent' && item.type !== 'estimate_request'),
    ).length,
  };
  const attentionItems = allAttentionItems
    .filter((item) => {
      if (attentionTab === 'urgent') {
        return (
          item.priority === 'urgent' || item.attentionSection === 'complaints_urgent'
        );
      }
      if (attentionTab === 'estimates') {
        return (
          item.type === 'estimate_request' || item.attentionSection === 'estimate_requests'
        );
      }
      if (attentionTab === 'complaints') {
        return (
          item.type === 'complaint' ||
          (item.attentionSection === 'complaints_urgent' && item.type !== 'estimate_request')
        );
      }
      return true;
    })
    .slice(0, 5);

  const missedCount = countFor('missed_lost_calls') + countFor('failed_transfers');
  const unansweredSection = sectionMap.unanswered_questions;
  const topUnanswered =
    unansweredSection && unansweredSection.items.length > 0
      ? unansweredSection.items[0].unanswered_question
      : null;

  return (
    <main className="page">
      <header className="page-head">
        <div>
          <h1>Today</h1>
          <p className="page-sub">
            {view ? formatIst(view.now) : 'Operations overview'} · Times shown in IST
          </p>
        </div>
        <div className="page-actions">
          <Link className="btn" href="/setup">
            <Icon name="list-checks" size={16} /> Setup checklist
          </Link>
          <Link className="btn btn--primary" href="/tickets">
            <Icon name="tickets" size={16} /> Open tickets
          </Link>
        </div>
      </header>

      {!online ? (
        <div className="notice notice-warn online-notice" role="status">
          <div>
            <strong>Live updates are temporarily unavailable.</strong> Showing the last loaded
            information. The AI calling line is not affected by this dashboard connection issue.
          </div>
          <button type="button" className="btn btn--sm" onClick={() => load()}>
            Retry
          </button>
        </div>
      ) : null}

      {lowBalanceAlarm ? (
        <div className="notice notice-warn" role="status">
          <Icon name="alert-triangle" />
          <div className="banner__body">
            <span className="banner__title">Low balance:</span> {formatCurrency(view.balance)}{' '}
            is at or below the alert threshold {formatCurrency(view.lowBalanceThreshold)}.
            <div className="banner__actions">
              <Link className="btn btn--sm" href="/credit">
                View billing
              </Link>
            </div>
          </div>
        </div>
      ) : null}

      {loading ? (
        <p role="status" aria-live="polite">
          Loading Today…
        </p>
      ) : error ? (
        <div className="notice notice-error" role="alert">
          <p>{error}</p>
          <button type="button" className="btn" onClick={() => load()}>
            Retry
          </button>
        </div>
      ) : view ? (
        <>
          <section className="kpi-grid" aria-label="Today overview">
            {kpis.map((stat) => (
              <Link className="card kpi" key={stat.key} href={stat.href}>
                <div className="kpi__top">
                  <span className="kpi__label">{stat.label}</span>
                  <span className="kpi__icon">
                    <Icon name={stat.icon} size={18} />
                  </span>
                </div>
                <div className="kpi__value">{stat.value}</div>
                <div className="kpi__sub">{stat.sub}</div>
              </Link>
            ))}
          </section>

          <div className="today-grid">
            <div className="col-8 stack-gap">
              <section className="card card--flush" aria-label="Needs attention">
                <div className="card__head">
                  <div>
                    <h2 className="card__title">Needs attention</h2>
                    <p className="card__sub">
                      Priority work queue · open a ticket to work it
                    </p>
                  </div>
                  <Link className="card__link" href="/tickets">
                    View all <Icon name="arrow-right" size={13} />
                  </Link>
                </div>
                <div className="attention-tabs" role="tablist" aria-label="Attention filters">
                  {[
                    ['all', 'All'],
                    ['urgent', 'Urgent'],
                    ['estimates', 'Estimates'],
                    ['complaints', 'Complaints'],
                  ].map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={attentionTab === key}
                      className={attentionTab === key ? 'tab-btn is-active' : 'tab-btn'}
                      onClick={() => setAttentionTab(key)}
                    >
                      {label}{' '}
                      <span className="tab-btn__count">{attentionCounts[key]}</span>
                    </button>
                  ))}
                </div>
                {attentionItems.length === 0 ? (
                  <p className="empty-quiet today-section-empty">
                    Nothing here right now.
                  </p>
                ) : (
                  <div className="attention-list">
                    {attentionItems.map((item) => (
                      <Link
                        key={`${item.attentionSection}-${item.id ?? item.ticket_number}`}
                        className="attention-row"
                        href="/tickets"
                      >
                        <span className="attention-row__icon" aria-hidden="true">
                          <Icon
                            name={
                              item.priority === 'urgent' || item.type === 'complaint'
                                ? 'alert-triangle'
                                : 'file'
                            }
                            size={17}
                          />
                        </span>
                        <div>
                          <div className="attention-row__title">
                            {item.summary || item.type || 'Ticket'}
                          </div>
                          <div className="attention-row__meta">
                            <span className="mono">{item.ticket_number}</span>
                            <span className="muted">·</span>
                            <span>{item.status || 'open'}</span>
                            {view.slaConfigured && item.due_at ? (
                              <>
                                <span className="muted">·</span>
                                <span>Due {formatIst(item.due_at)}</span>
                              </>
                            ) : null}
                            {view.slaConfigured && item.due_at && item.overdue ? (
                              <span className="pill pill-urgent">Overdue</span>
                            ) : null}
                          </div>
                        </div>
                        <div className="attention-row__right">
                          {item.created_at ? (
                            <span className="attention-row__time">
                              {formatIst(item.created_at)}
                            </span>
                          ) : null}
                          {item.priority ? (
                            <span
                              className={`badge badge--${
                                PRIORITY_TONES[item.priority] || 'neutral'
                              }`}
                            >
                              {item.priority}
                            </span>
                          ) : null}
                          <Icon name="chevron-right" size={16} className="chevron" />
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
              </section>

              <section className="card card--flush" aria-labelledby="today-recent-calls">
                <div className="card__head card__head--border">
                  <div>
                    <h2 className="card__title" id="today-recent-calls">
                      Recent calls
                    </h2>
                    <p className="card__sub">Most recent completed calls in the last 14 days</p>
                  </div>
                  <Link className="card__link" href="/calls">
                    All calls <Icon name="arrow-right" size={13} />
                  </Link>
                </div>
                {recentCalls.length === 0 ? (
                  <p className="empty-quiet today-section-empty">
                    Nothing here right now.
                  </p>
                ) : (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th scope="col">Caller</th>
                          <th scope="col">Enquiry</th>
                          <th scope="col">Outcome</th>
                          <th scope="col">Time (IST)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {recentCalls.map((row) => (
                          <tr key={row.id}>
                            <td>
                              <Link className="cell-main" href={`/call?id=${row.id}`}>
                                {row.contact_id ? 'Customer' : 'Unknown caller'}
                              </Link>
                              {row.contact_id ? (
                                <>
                                  {' '}
                                  <Link
                                    className="cell-sub"
                                    href={`/contacts?id=${row.contact_id}`}
                                  >
                                    Contact
                                  </Link>
                                </>
                              ) : null}
                            </td>
                            <td>
                              <span className="clip-2">{row.summary || '—'}</span>
                            </td>
                            <td>
                              <span className={`badge badge--${badgeToneForOutcome(row.outcome)}`}>
                                {row.outcome ? String(row.outcome).replace(/_/g, ' ') : '—'}
                              </span>
                            </td>
                            <td className="muted numeric">{formatIst(row.started_at)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <div className="today-compact-grid">
                <Link className="card compact-card" href="/review">
                  <div className="compact-card__title">
                    <Icon name="list-checks" size={16} /> Call review
                  </div>
                  <div className="compact-card__stat">{countFor('flagged_calls')}</div>
                  <div className="compact-card__text">
                    Calls flagged for negative sentiment in the last 7 days.
                  </div>
                  <span className="compact-card__link">
                    Open review queue <Icon name="arrow-right" size={13} />
                  </span>
                </Link>
                <Link className="card compact-card" href="/calls">
                  <div className="compact-card__title">
                    <Icon name="arrow-right" size={16} /> Missed &amp; transfers
                  </div>
                  <div className="compact-card__stat">{missedCount}</div>
                  <div className="compact-card__text">
                    Abandoned calls, missed-call tasks and possible failed transfers.
                  </div>
                  <span className="compact-card__link">
                    Review calls <Icon name="arrow-right" size={13} />
                  </span>
                </Link>
                <Link className="card compact-card" href="/reports">
                  <div className="compact-card__title">
                    <Icon name="file" size={16} /> Unanswered questions
                  </div>
                  <div className="compact-card__stat">{countFor('unanswered_questions')}</div>
                  <div className="compact-card__text">
                    {topUnanswered
                      ? `Top: ${topUnanswered}`
                      : 'Questions the AI could not answer.'}
                  </div>
                  <span className="compact-card__link">
                    Open reports <Icon name="arrow-right" size={13} />
                  </span>
                </Link>
              </div>
            </div>

            <div className="col-4 stack-gap">
              {view.sections.map((section) => (
                section.key === 'planned_visits' || section.key === 'due_callbacks' ? (
                  <TodaySection
                    key={section.key}
                    section={section}
                    view={view}
                    client={client}
                    profile={profile}
                    onChanged={load}
                  />
                ) : null
              ))}
            </div>
          </div>
        </>
      ) : null}
    </main>
  );
}
