'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useDashboardSession } from '../../lib/session-context.jsx';
import { can } from '../../lib/session.mjs';
import { invokeDashboardFunction } from '../../lib/edge-client.mjs';
import { formatIst } from '../../lib/ist.mjs';
import {
  buildContactTimeline,
  formatScoreWhy,
  latestScoreLockReason,
  validateNoteForm,
} from '../../lib/contacts.mjs';
import { useLiveRefresh } from '../../lib/use-live-refresh.mjs';

function mapActionError(result) {
  const code =
    result && result.data && typeof result.data.error === 'string' ? result.data.error : '';
  if (code === 'forbidden') return 'You do not have permission to do that.';
  if (code === 'contact_not_found') return 'This contact no longer exists.';
  if (
    code === 'invalid_reason' ||
    code === 'invalid_request' ||
    code === 'invalid_note' ||
    code === 'invalid_payload' ||
    code === 'invalid_action'
  ) {
    return 'Check the form and try again.';
  }
  return 'Could not save the change. Try again.';
}

function ContactsView() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { client, profile, status } = useDashboardSession();
  const contactId = searchParams.get('id') || '';

  const [recent, setRecent] = useState([]);
  const [contact, setContact] = useState(null);
  const [calls, setCalls] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [notes, setNotes] = useState([]);
  const [followups, setFollowups] = useState([]);
  const [lockAudit, setLockAudit] = useState([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notFound, setNotFound] = useState(false);

  const [noteBody, setNoteBody] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const requestSeqRef = useRef(0);

  const loadRecent = useCallback(async () => {
    if (!client || status !== 'active') return;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    setLoading(true);
    setError('');
    setNotFound(false);
    try {
      const { data, error: queryError } = await client
        .from('v_contacts_masked')
        .select('id, phone_e164, name, band, score, is_vip, blocked, tags, last_call_at, call_count')
        .order('last_call_at', { ascending: false, nullsFirst: false })
        .limit(25);
      if (seq !== requestSeqRef.current) return;
      if (queryError) throw new Error('load_failed');
      setRecent(Array.isArray(data) ? data : []);
      setLoading(false);
    } catch {
      if (seq !== requestSeqRef.current) return;
      setLoading(false);
      setError('Could not load contacts. Try again.');
    }
  }, [client, status]);

  const load = useCallback(async () => {
    if (!client || status !== 'active' || !contactId) return;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    setLoading(true);
    setError('');
    setNotFound(false);
    try {
      const auditQuery = can(profile?.role, 'lockScore')
        ? client
            .from('audit_log')
            .select('id, action, before, after, created_at')
            .eq('entity', 'contact')
            .eq('entity_id', contactId)
            .eq('action', 'score_override')
            .order('created_at', { ascending: false })
            .limit(1)
        : Promise.resolve({ data: [], error: null });
      const [contactRes, callsRes, ticketsRes, notesRes, followupsRes, auditRes] =
        await Promise.all([
          client
            .from('v_contacts_masked')
            .select('id, phone_e164, name, email, language, aliases, tags, is_vip, blocked, block_reason, do_not_call, call_count, last_call_at, last_summary, lead_status, score, band, score_locked, score_breakdown, score_history, visit_planned, created_at')
            .eq('id', contactId)
            .maybeSingle(),
          client
            .from('v_calls_masked')
            .select('id, started_at, intent, outcome, sentiment, duration_sec, charge, summary, ticket_id')
            .eq('contact_id', contactId)
            .order('started_at', { ascending: false })
            .limit(50),
          client
            .from('tickets')
            .select('id, number, type, priority, status, summary, created_at, assigned_to, outcome, resolution_note')
            .eq('contact_id', contactId)
            .order('created_at', { ascending: false })
            .limit(50),
          client
            .from('contact_notes')
            .select('id, body, created_by, created_at, call_id, ticket_id')
            .eq('contact_id', contactId)
            .order('created_at', { ascending: false })
            .limit(100),
          client
            .from('v_followups_masked')
            .select('id, contact_id, kind, status, mode, requested_text, due_at, note, created_at')
            .eq('contact_id', contactId)
            .order('created_at', { ascending: false })
            .limit(50),
          auditQuery,
        ]);
      if (seq !== requestSeqRef.current) return;
      if (contactRes?.error) throw new Error('load_failed');
      if (!contactRes?.data) {
        setContact(null);
        setLoading(false);
        setNotFound(true);
        return;
      }
      if (
        callsRes?.error ||
        ticketsRes?.error ||
        notesRes?.error ||
        followupsRes?.error ||
        auditRes?.error
      ) {
        throw new Error('load_failed');
      }
      setContact(contactRes.data);
      setCalls(Array.isArray(callsRes?.data) ? callsRes.data : []);
      setTickets(Array.isArray(ticketsRes?.data) ? ticketsRes.data : []);
      setNotes(Array.isArray(notesRes?.data) ? notesRes.data : []);
      setFollowups(Array.isArray(followupsRes?.data) ? followupsRes.data : []);
      setLockAudit(Array.isArray(auditRes?.data) ? auditRes.data : []);
      setLoading(false);
    } catch {
      if (seq !== requestSeqRef.current) return;
      setLoading(false);
      setError('Could not load this contact. Try again.');
    }
  }, [client, status, contactId, profile?.id, profile?.role]);

  useEffect(() => {
    if (status !== 'active' || !client) return;
    if (contactId) {
      load();
    } else {
      loadRecent();
    }
  }, [contactId, client, profile?.id, status, load, loadRecent]);

  useEffect(() => {
    return () => {
      requestSeqRef.current += 1;
    };
  }, []);

  useLiveRefresh(client, ['calls', 'tickets', 'followups'], () => {
    if (contactId) {
      load();
    } else {
      loadRecent();
    }
  });

  const invokeContactAction = useCallback(
    async (functionName, payload, successMessage, options = {}) => {
      if (saving) return false;
      setSaving(true);
      setNotice('');
      setActionError('');
      try {
        const res = await invokeDashboardFunction(client, functionName, payload);
        if (res && res.ok) {
          if (options && options.navigateToList) {
            setNotice(successMessage);
            router.push('/contacts');
            return true;
          }
          setNotice(successMessage);
          await load();
          return true;
        }
        setActionError(mapActionError(res));
        return false;
      } catch {
        setActionError('Could not save the change. Try again.');
        return false;
      } finally {
        setSaving(false);
      }
    },
    [saving, client, load, router],
  );

  const submitNote = async (event) => {
    event.preventDefault();
    if (!contact) return;
    const validated = validateNoteForm(noteBody);
    if (!validated.ok) {
      setNotice('');
      setActionError(validated.error);
      return;
    }
    const ok = await invokeContactAction(
      'contact-notes',
      { contact_id: contact.id, body: validated.body },
      'Note added.',
    );
    if (ok) setNoteBody('');
  };

  if (status !== 'active') {
    return (
      <main className="page">
        <p role="status" aria-live="polite">
          Checking session…
        </p>
      </main>
    );
  }

  if (!contactId) {
    return (
      <main className="page">
        <div className="page-head">
          <h1>Contacts</h1>
          <p className="muted">
            Times shown in IST.{' '}
            {profile?.role === 'viewer' ? 'Phone numbers are masked for viewer accounts.' : ''}
          </p>
          <p className="muted">Contacts search and filters are not part of this phase.</p>
        </div>
        {notice ? (
          <p role="status" aria-live="polite" className="notice-ok">
            {notice}
          </p>
        ) : null}
        {actionError ? (
          <p role="alert" className="notice-error">
            {actionError}
          </p>
        ) : null}
        {loading ? (
          <p role="status" aria-live="polite">
            Loading contacts…
          </p>
        ) : error ? (
          <div className="notice notice-error" role="alert">
            <p>{error}</p>
            <button type="button" className="btn" onClick={() => loadRecent()}>
              Retry
            </button>
          </div>
        ) : recent.length === 0 ? (
          <p className="muted">No contacts yet.</p>
        ) : (
          <div className="stack">
            {recent.map((row) => (
              <div key={row.id} className="card">
                <div className="row">
                  <Link href={`/contacts?id=${row.id}`}>{row.name || 'Unnamed caller'}</Link>
                  <span className="mono">{row.phone_e164 || '—'}</span>
                  {row.is_vip ? <span className="pill pill-warm">VIP</span> : null}
                  {row.blocked ? <span className="pill pill-hot">Blocked</span> : null}
                  {row.band ? (
                    <span className={`pill pill-${row.band}`}>{row.band}</span>
                  ) : null}
                  {Number.isFinite(row.score) ? (
                    <span className="pill">Score {row.score}</span>
                  ) : null}
                </div>
                {Array.isArray(row.tags) && row.tags.length > 0 ? (
                  <p className="muted">Tags: {row.tags.join(', ')}</p>
                ) : null}
                <p className="muted">
                  Last call {formatIst(row.last_call_at)} · {row.call_count ?? 0} call(s)
                </p>
              </div>
            ))}
          </div>
        )}
      </main>
    );
  }

  const scoreView = formatScoreWhy(contact);
  const timeline = buildContactTimeline({ calls, tickets, notes, followups });
  const lockInfo = latestScoreLockReason(lockAudit);

  return (
    <main className="page">
      <div>
        <Link href="/contacts">← Back to contacts</Link>
      </div>
      <div className="page-head">
        <div className="row">
          <h1>{contact?.name || 'Unnamed caller'}</h1>
          {contact?.is_vip ? <span className="pill pill-warm">VIP</span> : null}
          {contact?.blocked ? <span className="pill pill-hot">Blocked</span> : null}
          {contact?.do_not_call ? <span className="pill pill-hot">Do not call</span> : null}
          {contact?.band ? (
            <span className={`pill pill-${contact.band}`}>{contact.band}</span>
          ) : null}
          {Number.isFinite(contact?.score) ? (
            <span className="pill">Score {contact.score}</span>
          ) : null}
          {contact?.score_locked ? <span className="pill pill-warm">Score locked</span> : null}
        </div>
        <p className="muted">Times shown in IST</p>
      </div>
      {notice ? (
        <p role="status" aria-live="polite" className="notice-ok">
          {notice}
        </p>
      ) : null}
      {actionError ? (
        <p role="alert" className="notice-error">
          {actionError}
        </p>
      ) : null}
      {loading ? (
        <p role="status" aria-live="polite">
          Loading contact…
        </p>
      ) : error ? (
        <div className="notice notice-error" role="alert">
          <p>{error}</p>
          <button type="button" className="btn" onClick={() => load()}>
            Retry
          </button>
        </div>
      ) : notFound ? (
        <div className="stack">
          <p>Contact not found.</p>
          <Link href="/contacts">Back to contacts</Link>
        </div>
      ) : contact ? (
        <div className="stack">
          <section className="card" aria-labelledby="contact-profile">
            <h2 id="contact-profile" className="section-title">
              Profile
            </h2>
            <div className="grid-2">
              <div className="field">
                <span className="label">Phone</span>
                <span className="mono">{contact.phone_e164 || '—'}</span>
              </div>
              <div className="field">
                <span className="label">Language</span>
                <span>{contact.language || '—'}</span>
              </div>
              <div className="field">
                <span className="label">Email</span>
                <span>{contact.email || '—'}</span>
              </div>
              <div className="field">
                <span className="label">Tags</span>
                <span>
                  {Array.isArray(contact.tags) && contact.tags.length > 0
                    ? contact.tags.join(', ')
                    : '—'}
                </span>
              </div>
              <div className="field">
                <span className="label">Aliases</span>
                <span>
                  {Array.isArray(contact.aliases) && contact.aliases.length > 0
                    ? contact.aliases.join(', ')
                    : '—'}
                </span>
              </div>
              <div className="field">
                <span className="label">Call count</span>
                <span>{contact.call_count ?? 0}</span>
              </div>
              <div className="field">
                <span className="label">Last call</span>
                <span>{formatIst(contact.last_call_at)}</span>
              </div>
              <div className="field">
                <span className="label">Visit planned</span>
                <span>{contact.visit_planned ? 'Yes' : 'No'}</span>
              </div>
              {contact.blocked ? (
                <div className="field">
                  <span className="label">Block reason</span>
                  <span>{contact.block_reason || '—'}</span>
                </div>
              ) : null}
              <div className="field">
                <span className="label">Last summary</span>
                <span>{contact.last_summary || '—'}</span>
              </div>
            </div>
            {calls.length > 0 ? (
              <p>
                <Link href={`/call?id=${encodeURIComponent(calls[0].id)}`}>Open latest call</Link>
              </p>
            ) : null}
          </section>

          <section className="card" aria-labelledby="contact-timeline">
            <div className="card-head">
              <h2 id="contact-timeline" className="section-title">
                Timeline
              </h2>
              <Link href="/tickets">Ticket board</Link>
            </div>
            {timeline.length === 0 ? (
              <p className="muted">No activity yet.</p>
            ) : (
              <ul className="timeline">
                {timeline.map((item) => (
                  <li key={`${item.kind}-${item.id}-${item.at}`} className="timeline-item">
                    <div className="row">
                      <span className="pill">{item.kind}</span>
                      {item.href ? (
                        <Link href={item.href}>{item.title}</Link>
                      ) : (
                        <span>{item.title}</span>
                      )}
                      <span className="muted">{formatIst(item.at)}</span>
                    </div>
                    {item.meta ? <p className="muted">{item.meta}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card" aria-labelledby="contact-score">
            <h2 id="contact-score" className="section-title">
              Enquiry score
            </h2>
            {!scoreView.hasScore ? (
              <p className="muted">No score yet.</p>
            ) : (
              <div className="stack">
                <div className="row">
                  <span className="pill">Score {scoreView.score ?? '—'}</span>
                  {scoreView.band ? (
                    <span className={`pill pill-${scoreView.band}`}>{scoreView.band}</span>
                  ) : null}
                  {contact.score_locked ? (
                    <span className="pill pill-warm">Score locked</span>
                  ) : null}
                </div>
                <p className="label">Why-breakdown</p>
                {scoreView.signals.length > 0 ? (
                  <ul>
                    {scoreView.signals.map((signal, index) => (
                      <li key={`${signal.name}-${index}`}>
                        {signal.label}: {signal.points}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted">No scoring signals recorded.</p>
                )}
                <p>Total {scoreView.total}</p>
                {scoreView.forcedClosedReason ? (
                  <p className="notice notice-warn">
                    Forced closed: {scoreView.forcedClosedReason}
                  </p>
                ) : null}
                {scoreView.history.length > 0 ? (
                  <div className="stack">
                    <p className="label">Recent score history</p>
                    <ul className="stack">
                      {scoreView.history.slice(0, 10).map((entry, index) => (
                        <li key={`${entry.at}-${entry.kind}-${index}`}>
                          <span className="pill">{entry.label}</span>{' '}
                          <span>
                            {entry.score ?? '—'}
                            {entry.band ? ` (${entry.band})` : ''}
                          </span>{' '}
                          <span className="muted">{formatIst(entry.at)}</span>
                          {entry.note ? <span className="muted"> — {entry.note}</span> : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            )}
            {lockInfo ? (
              <p>
                Lock reason: {lockInfo.reason} ({formatIst(lockInfo.at)})
              </p>
            ) : null}
          </section>

          <section className="card" aria-labelledby="contact-notes">
            <h2 id="contact-notes" className="section-title">
              Notes
            </h2>
            {notes.length === 0 ? (
              <p className="muted">No notes yet.</p>
            ) : (
              <ul className="stack">
                {notes.map((note) => (
                  <li key={note.id}>
                    <p>{note.body}</p>
                    <p className="muted">
                      {typeof note.created_by === 'string' && note.created_by.length > 0
                        ? note.created_by.slice(0, 8)
                        : 'Staff'}{' '}
                      · {formatIst(note.created_at)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {can(profile?.role, 'addNotes') ? (
              <form onSubmit={submitNote} className="stack">
                <div className="field">
                  <label htmlFor="note-body">Add note</label>
                  <textarea
                    id="note-body"
                    className="textarea"
                    maxLength={2000}
                    value={noteBody}
                    onChange={(event) => setNoteBody(event.target.value)}
                    disabled={saving}
                  />
                </div>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  Add note
                </button>
              </form>
            ) : profile?.role === 'viewer' ? (
              <p className="muted">Viewer accounts are read-only.</p>
            ) : null}
          </section>
        </div>
      ) : null}
    </main>
  );
}

export default function ContactsPage() {
  return (
    <Suspense
      fallback={
        <main className="page">
          <p role="status" aria-live="polite">
            Loading contacts…
          </p>
        </main>
      }
    >
      <ContactsView />
    </Suspense>
  );
}
