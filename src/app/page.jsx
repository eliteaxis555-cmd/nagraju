'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useDashboardSession } from '../lib/session-context.jsx';
import { buildTodayViewModel } from '../lib/today.mjs';
import { formatIst } from '../lib/ist.mjs';
import { fetchAllRows } from '../lib/paging.mjs';
import { useLiveRefresh } from '../lib/use-live-refresh.mjs';
import FollowupActions from '../components/FollowupActions.jsx';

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

function TodayItem({ sectionKey, item, view, client, profile, onChanged }) {
  if (!item) return null;
  if (item.kind === 'ticket') return <TicketItem item={item} view={view} />;
  if (item.kind === 'followup') {
    return <FollowupItem item={item} client={client} profile={profile} onChanged={onChanged} />;
  }
  if (item.kind === 'balance') return <BalanceItem item={item} />;
  return <CallItem item={item} sectionKey={sectionKey} />;
}

function TodaySection({ section, view, client, profile, onChanged }) {
  return (
    <section
      className="card"
      data-section={section.key}
      aria-labelledby={`today-${section.key}`}
    >
      <div className="card-head">
        <h2 id={`today-${section.key}`} className="section-title">
          {section.title} <span className="count-badge">{section.count}</span>
        </h2>
        <p className="muted small">{SECTION_DESCRIPTIONS[section.key] || ''}</p>
      </div>
      {section.items.length === 0 ? (
        <p className="empty-quiet">Nothing here right now.</p>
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
  const [loading, setLoading] = useState(true);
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
      const nextView = buildTodayViewModel(
        {
          tickets: ticketsRes?.data ?? [],
          calls: callsRes?.data ?? [],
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

  return (
    <main className="page">
      <header className="page-head">
        <div className="page-head-row">
          <div>
            <p className="eyebrow">{view ? formatIst(view.now) : 'Operations overview'}</p>
            <h1>Today</h1>
          </div>
          <div className="wallet-summary">
            <span className="muted small">Prepaid wallet</span>
            <strong className="numeric">
              {view && Number.isFinite(view.balance) ? formatCurrency(view.balance) : '—'}
            </strong>
          </div>
        </div>
        <p className="page-subtitle">A clear view of the calls and follow-ups that need the team’s attention.</p>
        <p className="muted small">Times shown in IST</p>
        {lowBalanceAlarm ? (
          <p className="notice notice-warn" role="status">
            Low balance: {formatCurrency(view.balance)} is at or below the alert threshold{' '}
            {formatCurrency(view.lowBalanceThreshold)}.
          </p>
        ) : null}
      </header>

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
        <div className="stack">
          <section className="kpi-grid" aria-label="Today overview">
            {[
              { key: 'estimate_requests', label: 'Estimate requests', meta: 'Waiting for staff follow-up' },
              { key: 'complaints_urgent', label: 'Complaints & urgent', meta: 'Needs staff attention' },
              { key: 'due_callbacks', label: 'Callbacks due', meta: 'Manual tasks · no auto-dial' },
              { key: 'missed_lost_calls', label: 'Missed & lost calls', meta: 'Review and follow up' },
            ].map((stat) => {
              const section = view.sections.find((item) => item.key === stat.key);
              return (
                <article className="stat-card" key={stat.key}>
                  <span className="stat-card-label">{stat.label}</span>
                  <strong className="stat-card-value">{section?.count ?? 0}</strong>
                  <span className="stat-card-meta">{stat.meta}</span>
                </article>
              );
            })}
          </section>
          <div className="today-layout">
            {view.sections.map((section) => (
              <TodaySection
                key={section.key}
                section={section}
                view={view}
                client={client}
                profile={profile}
                onChanged={load}
              />
            ))}
          </div>
        </div>
      ) : null}
    </main>
  );
}
