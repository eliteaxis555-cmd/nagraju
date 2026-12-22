'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useDashboardSession } from '../../lib/session-context.jsx';
import { can } from '../../lib/session.mjs';
import { formatIst } from '../../lib/ist.mjs';
import { fetchAllRows } from '../../lib/paging.mjs';
import { useLiveRefresh } from '../../lib/use-live-refresh.mjs';
import Icon from '../../components/Icon.jsx';

const REVIEW_TABS = [
  { key: 'all', label: 'All' },
  { key: 'price', label: 'Price issues' },
  { key: 'complaint', label: 'Complaints' },
  { key: 'transfers', label: 'Transfers' },
  { key: 'missing', label: 'Missing details' },
];

const REVIEW_GUIDANCE = [
  ['headphones', 'Listen to the call', 'Check the recording where available.'],
  ['file-text', 'Verify extraction', 'Compare the summary and transcript.'],
  ['pencil', 'Correct the outcome', 'Record a reason for any correction.'],
  ['check-check', 'Complete review', 'Close the flag after validation.'],
];

function flagsFor(row) {
  if (Array.isArray(row?.review_flags)) return row.review_flags.map(String);
  return [];
}

function reasonLabel(flags) {
  if (flags.length === 0) return 'Flagged for review';
  return flags
    .map((flag) => String(flag).replace(/_/g, ' '))
    .join(' · ');
}

function matchesTab(row, tab) {
  const flags = flagsFor(row).join(' ').toLowerCase();
  const intent = String(row?.intent || '').toLowerCase();
  if (tab === 'price') return /quote|price|mismatch/.test(flags);
  if (tab === 'complaint') return /complaint|negative/.test(flags) || intent.includes('complaint');
  if (tab === 'transfers') {
    return (
      /transfer/.test(flags) ||
      (row?.transferred === true && row?.transfer_answered !== true)
    );
  }
  if (tab === 'missing') {
    return (
      /missing|invalid|unclear/.test(flags) ||
      !row?.intent ||
      !row?.outcome ||
      (typeof row?.summary === 'string' && row.summary.trim() === '')
    );
  }
  return true;
}

function priorityForRow(row) {
  const flags = flagsFor(row).join(' ').toLowerCase();
  if (/complaint|negative|urgent/.test(flags)) return { label: 'Urgent', tone: 'red' };
  if (/quote|price|mismatch|transfer/.test(flags)) return { label: 'High', tone: 'amber' };
  return { label: 'Normal', tone: 'neutral' };
}

function initialsForName(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function ReviewQueuePage() {
  const { client, profile, status } = useDashboardSession();
  const [rows, setRows] = useState([]);
  const [contactsById, setContactsById] = useState({});
  const [tab, setTab] = useState('all');
  const [selectedId, setSelectedId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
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
    setError('');
    try {
      const [callsRes, contactsRes] = await Promise.all([
        fetchAllRows(() =>
          client
            .from('v_calls_masked')
            .select(
              'id, contact_id, started_at, intent, outcome, sentiment, summary, review_state, review_flags, transferred, transfer_answered, unanswered_question, brand, series, product_category, phone_e164',
            )
            .eq('review_state', 'flagged')
            .order('started_at', { ascending: false })
            .order('id', { ascending: true }),
        ),
        fetchAllRows(() =>
          client
            .from('v_contacts_masked')
            .select('id, name')
            .order('id', { ascending: true }),
        ),
      ]);
      if (seq !== requestSeqRef.current) return;
      if (callsRes?.error || contactsRes?.error) throw new Error('load_failed');
      const callRows = Array.isArray(callsRes?.data) ? callsRes.data : [];
      const contactMap = {};
      for (const contact of Array.isArray(contactsRes?.data) ? contactsRes.data : []) {
        if (contact && typeof contact.id === 'string') contactMap[contact.id] = contact;
      }
      setRows(callRows);
      setContactsById(contactMap);
      setSelectedId((current) => {
        if (current && callRows.some((row) => row.id === current)) return current;
        return callRows[0]?.id || '';
      });
      loadedRef.current = true;
      setLoading(false);
    } catch {
      if (seq !== requestSeqRef.current) return;
      if (!loadedRef.current) {
        setLoading(false);
        setError('Could not load the review queue. Try again.');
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

  useLiveRefresh(client, ['calls'], load);

  const filtered = rows.filter((row) => matchesTab(row, tab));
  const selected =
    filtered.find((row) => row.id === selectedId) ||
    rows.find((row) => row.id === selectedId) ||
    filtered[0] ||
    null;
  const canReview = can(profile?.role, 'reviewCalls');
  const customerName = (row) => {
    if (!row) return 'Customer';
    const contact = row.contact_id ? contactsById[row.contact_id] : null;
    return contact?.name || row.phone_e164 || 'Unnamed caller';
  };
  const pendingCount = rows.length;
  const unansweredQuestions = rows
    .map((row) => (typeof row.unanswered_question === 'string' ? row.unanswered_question.trim() : ''))
    .filter(Boolean);
  const transferChecks = rows.filter(
    (row) => row.transferred === true && row.transfer_answered !== true,
  ).length;
  const priceIssues = rows.filter((row) =>
    flagsFor(row).some((flag) => /quote|price|mismatch/i.test(flag)),
  ).length;
  const metrics = [
    {
      key: 'pending',
      icon: 'list-checks',
      label: 'Pending review',
      value: pendingCount,
      sub: 'Flagged conversations',
    },
    {
      key: 'unanswered',
      icon: 'message-circle-question',
      label: 'Unanswered',
      value: unansweredQuestions.length,
      sub: 'Knowledge gaps',
    },
    {
      key: 'transfers',
      icon: 'phone-forwarded',
      label: 'Transfer checks',
      value: transferChecks,
      sub: 'Outcome unverified',
    },
    {
      key: 'price',
      icon: 'circle-alert',
      label: 'Price issues',
      value: priceIssues,
      sub: 'Quoted vs published',
    },
  ];

  return (
    <main className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Review queue</h1>
          <p className="page-sub">Investigate conversations that need human attention.</p>
        </div>
        <div className="page-actions">
          <span className="role-badge">
            {profile?.role === 'viewer' ? 'Viewer · read-only' : profile?.role || 'Staff'}
          </span>
        </div>
      </header>

      <div className="card metrics review-metrics" aria-label="Review queue summary">
        {metrics.map((metric) => (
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

      {!canReview ? (
        <p className="banner banner--info" role="status">
          <Icon name="info" />
          <span className="banner__body">
            Viewer accounts are read-only. You can inspect flagged calls and open them,
            but corrections are available to authorised staff.
          </span>
        </p>
      ) : null}

      {loading ? (
        <div className="card card--pad stack" role="status" aria-live="polite">
          <span className="skeleton" style={{ width: '35%', height: 18 }} />
          <span className="skeleton" style={{ width: '100%', height: 120 }} />
          <span className="sr-only">Loading review queue…</span>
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
          <div className="tabs-row" role="tablist" aria-label="Review categories">
            {REVIEW_TABS.map((item) => {
              const count = rows.filter((row) => matchesTab(row, item.key)).length;
              return (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.key}
                  className={tab === item.key ? 'tab-btn is-active' : 'tab-btn'}
                  onClick={() => setTab(item.key)}
                >
                  {item.label}
                  <span className="tab-btn__count">{count}</span>
                </button>
              );
            })}
          </div>

          {rows.length === 0 ? (
            <section className="card panel">
              <div className="empty-state">
                <div className="empty-state__icon">
                  <Icon name="list-checks" size={20} />
                </div>
                <div className="empty-state__title">Nothing to review</div>
                <p className="empty-state__text">
                  Flagged calls will appear here when the AI marks a conversation for human
                  attention.
                </p>
              </div>
            </section>
          ) : filtered.length === 0 ? (
            <section className="card panel">
              <div className="empty-state">
                <div className="empty-state__icon">
                  <Icon name="filter" size={20} />
                </div>
                <div className="empty-state__title">No calls in this category</div>
                <p className="empty-state__text">
                  Try another category or clear the filter.
                </p>
                <button type="button" className="btn btn--sm mt-2" onClick={() => setTab('all')}>
                  Clear filter
                </button>
              </div>
            </section>
          ) : (
            <div className="grid-main review-workspace">
              <section className="card panel review-list" aria-label="Flagged calls">
                <div className="panel-head">
                  <h2 className="panel-title">Flagged conversations</h2>
                  <span className="badge badge--indigo">{filtered.length}</span>
                </div>
                <div className="review-rows">
                  {filtered.map((row) => {
                    const active = selected && selected.id === row.id;
                    const flags = flagsFor(row);
                    const priority = priorityForRow(row);
                    const name = customerName(row);
                    const initials = initialsForName(name);
                    return (
                      <button
                        key={row.id}
                        type="button"
                        className={
                          active ? 'review-row is-active' : 'review-row'
                        }
                        onClick={() => setSelectedId(row.id)}
                      >
                        <span className="avatar avatar--sm" aria-hidden="true">
                          {initials || <Icon name="audio-lines" size={14} />}
                        </span>
                        <span className="review-row__body">
                          <span className="row-title">{name}</span>
                          <span className="row-sub">
                            {reasonLabel(flags)}
                            {row.intent ? ` · ${String(row.intent).replace(/_/g, ' ')}` : ''}
                          </span>
                        </span>
                        <span className={`badge badge--${priority.tone}`}>{priority.label}</span>
                        <Icon name="chevron-right" size={15} className="chevron" />
                      </button>
                    );
                  })}
                </div>

                {unansweredQuestions.length > 0 ? (
                  <>
                    <div className="divider" />
                    <div className="panel-head">
                      <h2 className="panel-title">Unanswered questions</h2>
                    </div>
                    <div className="review-questions">
                      {unansweredQuestions.slice(0, 6).map((question, index) => (
                        <div className="list-row" key={`${question}-${index}`}>
                          <span className="icon-box" aria-hidden="true">
                            <Icon name="message-circle-question" size={17} />
                          </span>
                          <span className="grow row-title">{question}</span>
                          <Link className="card__link" href="/catalog">
                            Catalog <Icon name="arrow-up-right" size={13} />
                          </Link>
                        </div>
                      ))}
                    </div>
                  </>
                ) : null}
              </section>

              <div className="stack">
                {selected ? (
                  <section className="card panel stack" aria-label="Selected conversation">
                    <div className="panel-head">
                      <div>
                        <h2 className="panel-title">{customerName(selected)}</h2>
                        <p className="card__sub">
                          {formatIst(selected.started_at)} ·{' '}
                          {selected.intent || 'Intent not captured'}
                        </p>
                      </div>
                      <span className="badge badge--amber">
                        <Icon name="alert-triangle" size={12} />
                        {reasonLabel(flagsFor(selected))}
                      </span>
                    </div>
                    <div className="ai-summary">
                      <strong>Why this was flagged</strong>
                      {selected.unanswered_question
                        ? `Unanswered question: ${selected.unanswered_question}`
                        : selected.summary || 'This call was flagged for staff review.'}
                    </div>
                    <div>
                      {[
                        ['Intent', selected.intent || '—'],
                        ['Outcome', selected.outcome || '—'],
                        ['Sentiment', selected.sentiment || '—'],
                        [
                          'Product interest',
                          [selected.product_category, selected.brand, selected.series]
                            .filter(Boolean)
                            .join(' · ') || '—',
                        ],
                        [
                          'Transfer',
                          selected.transferred
                            ? selected.transfer_answered === true
                              ? 'Transferred · answered'
                              : selected.transfer_answered === false
                                ? 'Transferred · not answered'
                                : 'Transferred · answer unknown'
                            : 'Not transferred',
                        ],
                      ].map(([label, value]) => (
                        <div className="info-row" key={label}>
                          <span>{label}</span>
                          <strong>{value}</strong>
                        </div>
                      ))}
                    </div>
                    <div>
                      <h3 className="side-card__title">Summary</h3>
                      <p className="mt-2">{selected.summary || 'No summary recorded.'}</p>
                    </div>
                    <div className="transfer-actions inline-actions">
                      <Link className="btn btn--primary btn--sm" href={`/call?id=${selected.id}`}>
                        <Icon name="audio-lines" size={14} />
                        {canReview ? 'Open review conversation' : 'View call'}
                      </Link>
                      {selected.contact_id ? (
                        <Link
                          className="btn btn--sm"
                          href={`/contacts?id=${selected.contact_id}`}
                        >
                          View customer
                        </Link>
                      ) : null}
                    </div>
                  </section>
                ) : null}

                <section className="card panel" aria-label="Review guidance">
                  <div className="panel-head">
                    <h2 className="panel-title">Review guidance</h2>
                  </div>
                  <div className="notice mt-2">
                    <Icon name="info" size={17} />
                    <div>Only confirmed and published product information may be quoted.</div>
                  </div>
                  {REVIEW_GUIDANCE.map(([icon, title, text]) => (
                    <div className="list-row" key={title}>
                      <span className="icon-box" aria-hidden="true">
                        <Icon name={icon} size={17} />
                      </span>
                      <span>
                        <span className="row-title" style={{ display: 'block' }}>
                          {title}
                        </span>
                        <span className="row-sub" style={{ display: 'block' }}>
                          {text}
                        </span>
                      </span>
                    </div>
                  ))}
                </section>
              </div>
            </div>
          )}
        </>
      )}
    </main>
  );
}
