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

  return (
    <main className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Review queue</h1>
          <p className="page-sub">
            Review conversations that may require human attention.
          </p>
        </div>
        <div className="page-actions">
          <span className="role-badge">
            {profile?.role === 'viewer' ? 'Viewer · read-only' : profile?.role || 'Staff'}
          </span>
        </div>
      </header>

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
          <div className="pill-tabs" role="tablist" aria-label="Review categories">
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
          ) : filtered.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state__title">No calls in this category</div>
              <p className="empty-state__text">
                Try another category or clear the filter.
              </p>
              <button type="button" className="btn btn--sm mt-2" onClick={() => setTab('all')}>
                Clear filter
              </button>
            </div>
          ) : (
            <div className="review-workspace">
              <section className="card review-list" aria-label="Flagged calls">
                {filtered.map((row) => {
                  const active = selected && selected.id === row.id;
                  return (
                    <button
                      key={row.id}
                      type="button"
                      className={
                        active ? 'review-list__item is-active' : 'review-list__item'
                      }
                      onClick={() => setSelectedId(row.id)}
                    >
                      <div className="review-list__title">
                        {reasonLabel(flagsFor(row))}
                      </div>
                      <div className="review-list__sub">
                        {customerName(row)} · {formatIst(row.started_at)}
                      </div>
                    </button>
                  );
                })}
              </section>

              {selected ? (
                <section className="card card--pad stack" aria-label="Selected conversation">
                  <div className="row row--between">
                    <div>
                      <h2 className="card__title">{customerName(selected)}</h2>
                      <p className="card__sub">
                        {formatIst(selected.started_at)} · {selected.intent || 'Intent not captured'}
                      </p>
                    </div>
                    <span className="badge badge--amber">
                      <Icon name="alert-triangle" size={12} />
                      {reasonLabel(flagsFor(selected))}
                    </span>
                  </div>
                  <hr className="divider" />
                  <div>
                    <h3 className="side-card__title">Why this was flagged</h3>
                    <p className="mt-2">
                      {selected.unanswered_question
                        ? `Unanswered question: ${selected.unanswered_question}`
                        : selected.summary || 'This call was flagged for staff review.'}
                    </p>
                  </div>
                  <div className="detail-grid">
                    <div className="detail-row">
                      <span className="detail-label">Intent</span>
                      <span className="detail-value">{selected.intent || '—'}</span>
                    </div>
                    <div className="detail-row">
                      <span className="detail-label">Outcome</span>
                      <span className="detail-value">{selected.outcome || '—'}</span>
                    </div>
                    <div className="detail-row">
                      <span className="detail-label">Sentiment</span>
                      <span className="detail-value">{selected.sentiment || '—'}</span>
                    </div>
                    <div className="detail-row">
                      <span className="detail-label">Product interest</span>
                      <span className="detail-value">
                        {[selected.product_category, selected.brand, selected.series]
                          .filter(Boolean)
                          .join(' · ') || '—'}
                      </span>
                    </div>
                    <div className="detail-row">
                      <span className="detail-label">Transfer</span>
                      <span className="detail-value">
                        {selected.transferred
                          ? selected.transfer_answered === true
                            ? 'Transferred · answered'
                            : selected.transfer_answered === false
                              ? 'Transferred · not answered'
                              : 'Transferred · answer unknown'
                          : 'Not transferred'}
                      </span>
                    </div>
                  </div>
                  <div>
                    <h3 className="side-card__title">Summary</h3>
                    <p className="mt-2">{selected.summary || 'No summary recorded.'}</p>
                  </div>
                  <div className="transfer-actions">
                    <Link className="btn btn--primary btn--sm" href={`/call?id=${selected.id}`}>
                      <Icon name="phone-incoming" size={14} />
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
            </div>
          )}
        </>
      )}
    </main>
  );
}
