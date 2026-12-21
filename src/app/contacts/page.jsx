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
  normaliseContactEditForm,
  validateBlockForm,
  validateEraseForm,
  validateNoteForm,
  validateScoreLockForm,
} from '../../lib/contacts.mjs';
import { useLiveRefresh } from '../../lib/use-live-refresh.mjs';

const EMPTY_EDIT_FORM = Object.freeze({
  name: '',
  email: '',
  language: '',
  aliases: '',
  tags: '',
  is_vip: false,
});

function editFormFromValues(source) {
  const values = source && typeof source === 'object' ? source : {};
  return {
    name: typeof values.name === 'string' ? values.name : '',
    email: typeof values.email === 'string' ? values.email : '',
    language: typeof values.language === 'string' ? values.language : '',
    aliases: Array.isArray(values.aliases) ? values.aliases.join('\n') : '',
    tags: Array.isArray(values.tags) ? values.tags.join(', ') : '',
    is_vip: values.is_vip === true,
  };
}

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
  const [editForm, setEditForm] = useState({ ...EMPTY_EDIT_FORM });
  const [blockReason, setBlockReason] = useState('');
  const [scoreReason, setScoreReason] = useState('');
  const [eraseReason, setEraseReason] = useState('');
  const [eraseConfirm, setEraseConfirm] = useState(false);
  const requestSeqRef = useRef(0);
  const listLoadedRef = useRef(false);
  const detailLoadedIdRef = useRef('');

  const loadRecent = useCallback(async () => {
    if (!client || status !== 'active') return;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    const initial = !listLoadedRef.current;
    if (initial) {
      setLoading(true);
    }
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
      listLoadedRef.current = true;
      setLoading(false);
    } catch {
      if (seq !== requestSeqRef.current) return;
      if (!listLoadedRef.current) {
        setLoading(false);
        setError('Could not load contacts. Try again.');
      }
    }
  }, [client, status]);

  const load = useCallback(async () => {
    if (!client || status !== 'active' || !contactId) return;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    const initial = detailLoadedIdRef.current !== contactId;
    if (initial) {
      setLoading(true);
    }
    setError('');
    setNotFound(false);
    try {
      const auditQuery = can(profile?.role,'lockScore')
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
        detailLoadedIdRef.current = contactId;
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
      detailLoadedIdRef.current = contactId;
      setLoading(false);
    } catch {
      if (seq !== requestSeqRef.current) return;
      if (detailLoadedIdRef.current !== contactId) {
        setLoading(false);
        setError('Could not load this contact. Try again.');
      }
    }
  }, [client, status, contactId, profile?.id, profile?.role]);

  useEffect(() => {
    detailLoadedIdRef.current = '';
    setContact(null);
    setCalls([]);
    setTickets([]);
    setNotes([]);
    setFollowups([]);
    setLockAudit([]);
    setNoteBody('');
    setNotice('');
    setActionError('');
    setEditForm({ ...EMPTY_EDIT_FORM });
    setBlockReason('');
    setScoreReason('');
    setEraseReason('');
    setEraseConfirm(false);
    setError('');
    setNotFound(false);
  }, [contactId]);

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

  useEffect(() => {
    if (!contact) return;
    setEditForm(editFormFromValues(contact));
  }, [contact?.id]);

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

  const submitProfileEdit = async (event) => {
    event.preventDefault();
    if (!contact) return;
    const validated = normaliseContactEditForm(editForm);
    if (!validated.ok) {
      setNotice('');
      setActionError(validated.error);
      return;
    }
    const ok = await invokeContactAction(
      'contacts-update',
      { contact_id: contact.id, patch: validated.patch },
      'Contact updated.',
    );
    if (ok) {
      setEditForm(editFormFromValues(validated.patch));
    }
  };

  const submitBlock = async () => {
    if (!contact) return;
    const validated = validateBlockForm({ blocked: true, reason: blockReason });
    if (!validated.ok) {
      setNotice('');
      setActionError(validated.error);
      return;
    }
    await invokeContactAction(
      'contact-block',
      { contact_id: contact.id, blocked: true, reason: validated.reason },
      'Contact blocked.',
    );
  };

  const submitUnblock = async () => {
    if (!contact) return;
    const validated = validateBlockForm({ blocked: false, reason: blockReason });
    if (!validated.ok) {
      setNotice('');
      setActionError(validated.error);
      return;
    }
    await invokeContactAction(
      'contact-block',
      { contact_id: contact.id, blocked: false, reason: null },
      'Contact unblocked.',
    );
  };

  const submitScoreLock = async () => {
    if (!contact) return;
    const action = contact.score_locked ? 'unlock' : 'lock';
    const validated = validateScoreLockForm({ action, reason: scoreReason });
    if (!validated.ok) {
      setNotice('');
      setActionError(validated.error);
      return;
    }
    await invokeContactAction(
      'lead-score-override',
      { contact_id: contact.id, action: validated.action, reason: validated.reason },
      contact.score_locked ? 'Score unlocked.' : 'Score locked.',
    );
  };

  const submitErase = async (event) => {
    event.preventDefault();
    if (!contact) return;
    const validated = validateEraseForm({ confirm: eraseConfirm, reason: eraseReason });
    if (!validated.ok) {
      setNotice('');
      setActionError(validated.error);
      return;
    }
    await invokeContactAction(
      'contact-erase',
      { contact_id: contact.id, reason: validated.reason },
      'Contact erased.',
      { navigateToList: true },
    );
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
        <header className="page-head">
          <div>
            <h1>Contacts</h1>
            <p className="page-sub">Customer profiles, enquiry scores and recent activity.</p>
            <p className="muted small">
              Times shown in IST.{' '}
              {profile?.role === 'viewer' ? 'Phone numbers are masked for viewer accounts.' : ''}
            </p>
            <p className="muted small">Contacts search and filters are not part of this phase.</p>
          </div>
          <div className="page-actions">
            <span className="role-badge">
              {profile?.role === 'viewer' ? 'Viewer · read-only' : profile?.role || 'Staff'}
            </span>
          </div>
        </header>
        {notice ? <p role="status" aria-live="polite" className="notice-ok">{notice}</p> : null}
        {actionError ? <p role="alert" className="notice-error">{actionError}</p> : null}
        {loading ? (
          <p role="status" aria-live="polite">
            Loading contacts…
          </p>
        ) : error ? (
          <div className="notice notice-error" role="alert">
            <p>{error}</p>
            <button type="button" className="btn" onClick={() => loadRecent()} disabled={saving}>
              Retry
            </button>
          </div>
        ) : recent.length === 0 ? (
          <p className="muted">No contacts yet.</p>
        ) : (
          <div className="contact-list">
            {recent.map((row) => (
              <article key={row.id} className="card contact-list-card">
                <div className="contact-list-main">
                  <span className="avatar" aria-hidden="true">
                    {(row.name || 'U').slice(0, 1).toUpperCase()}
                  </span>
                  <div className="stack contact-list-copy">
                  <div className="row">
                  <Link className="contact-name" href={`/contacts?id=${row.id}`}>{row.name || 'Unnamed caller'}</Link>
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
                  <p className="muted small">
                    Last call {formatIst(row.last_call_at)} · {row.call_count ?? 0} call(s)
                  </p>
                  </div>
                </div>
                {Array.isArray(row.tags) && row.tags.length > 0 ? (
                  <p className="muted small">Tags: {row.tags.join(', ')}</p>
                ) : null}
              </article>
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
      <div className="breadcrumb">
        <Link href="/contacts">← Back to contacts</Link>
        <span aria-hidden="true">/</span>
        <span>Customer profile</span>
      </div>
      <div className="page-head page-head--contact">
        <div className="page-head-row">
          <div className="contact-identity">
          <span className="avatar" aria-hidden="true">
            {(contact?.name || 'U').slice(0, 1).toUpperCase()}
          </span>
          <div className="row">
          <h1>{contact?.name || 'Unnamed caller'}</h1>
          {contact?.is_vip ? <span className="pill pill-warm">VIP</span> : null}
          {contact?.blocked ? <span className="pill pill-hot">Blocked</span> : null}
          {contact?.do_not_call ? <span className="pill pill-warn">Do not call</span> : null}
          {contact?.band ? (
            <span className={`pill pill-${contact.band}`}>{contact.band}</span>
          ) : null}
          {Number.isFinite(contact?.score) ? (
            <span className="pill">Score {contact.score}</span>
          ) : null}
          {contact?.score_locked ? <span className="pill pill-warm">Score locked</span> : null}
          </div>
          </div>
        </div>
        <p className="muted">Times shown in IST</p>
      </div>
      {notice ? <p role="status" aria-live="polite" className="notice-ok">{notice}</p> : null}
      {actionError ? <p role="alert" className="notice-error">{actionError}</p> : null}
      {loading ? (
        <p role="status" aria-live="polite">
          Loading contact…
        </p>
      ) : error ? (
        <div className="notice notice-error" role="alert">
          <p>{error}</p>
          <button type="button" className="btn" onClick={() => load()} disabled={saving}>
            Retry
          </button>
        </div>
      ) : notFound ? (
        <div className="stack">
          <p>Contact not found.</p>
          <Link href="/contacts">Back to contacts</Link>
        </div>
      ) : contact ? (
        <div className="contact-detail-layout">
          <section className="card contact-profile-card" aria-labelledby="contact-profile">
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

          <section className="card contact-activity-card" aria-labelledby="contact-timeline">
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

          <section className="card lead-score-card" aria-labelledby="contact-score">
            <h2 id="contact-score" className="section-title">
              Enquiry score
            </h2>
            {!scoreView.hasScore ? (
              <p className="muted">No score yet.</p>
            ) : (
              <div className="stack">
                <div className="profile-score-head">
                  <strong className="profile-score-value numeric">
                    {scoreView.score ?? '—'} / 100
                  </strong>
                  {scoreView.band ? (
                    <span className={`pill pill-${scoreView.band}`}>{scoreView.band}</span>
                  ) : null}
                </div>
                <div className="score-bar" aria-hidden="true">
                  <span
                    style={{
                      width: `${Math.max(
                        0,
                        Math.min(100, Number(scoreView.score) || 0),
                      )}%`,
                    }}
                  />
                </div>
                <div className="row">
                  {contact.score_locked ? (
                    <span className="pill pill-warm">Score locked</span>
                  ) : null}
                  <span className="muted small">Weighted from configured signals.</span>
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

          <section className="card contact-notes-card" aria-labelledby="contact-notes">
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

          {can(profile?.role, 'writeContacts') ||
          can(profile?.role, 'blockContact') ||
          can(profile?.role, 'lockScore') ||
          can(profile?.role, 'eraseContact') ? (
            <div className="stack contact-actions-stack">
              <h2>Actions</h2>
              {can(profile?.role, 'writeContacts') ? (
                <section className="card" aria-labelledby="contact-edit-profile">
                  <h3 id="contact-edit-profile" className="section-title">
                    Edit profile
                  </h3>
                  <form onSubmit={submitProfileEdit} className="stack">
                    <div className="field">
                      <label htmlFor="edit-name">Edit name</label>
                      <input
                        id="edit-name"
                        className="input"
                        type="text"
                        maxLength={200}
                        value={editForm.name}
                        onChange={(event) =>
                          setEditForm((prev) => ({ ...prev, name: event.target.value }))
                        }
                        disabled={saving}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="edit-email">Edit email</label>
                      <input
                        id="edit-email"
                        className="input"
                        type="email"
                        maxLength={320}
                        value={editForm.email}
                        onChange={(event) =>
                          setEditForm((prev) => ({ ...prev, email: event.target.value }))
                        }
                        disabled={saving}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="edit-language">Edit language</label>
                      <input
                        id="edit-language"
                        className="input"
                        type="text"
                        maxLength={40}
                        value={editForm.language}
                        onChange={(event) =>
                          setEditForm((prev) => ({ ...prev, language: event.target.value }))
                        }
                        disabled={saving}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="edit-aliases">
                        Aliases (one per line or comma-separated)
                      </label>
                      <textarea
                        id="edit-aliases"
                        className="textarea"
                        value={editForm.aliases}
                        onChange={(event) =>
                          setEditForm((prev) => ({ ...prev, aliases: event.target.value }))
                        }
                        disabled={saving}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="edit-tags">Tags (comma-separated)</label>
                      <input
                        id="edit-tags"
                        className="input"
                        type="text"
                        value={editForm.tags}
                        onChange={(event) =>
                          setEditForm((prev) => ({ ...prev, tags: event.target.value }))
                        }
                        disabled={saving}
                      />
                    </div>
                    <div className="row">
                      <input
                        id="edit-vip"
                        type="checkbox"
                        checked={editForm.is_vip}
                        onChange={(event) =>
                          setEditForm((prev) => ({ ...prev, is_vip: event.target.checked }))
                        }
                        disabled={saving}
                      />
                      <label htmlFor="edit-vip">VIP</label>
                    </div>
                    <button type="submit" className="btn btn-primary" disabled={saving}>
                      Save profile
                    </button>
                  </form>
                </section>
              ) : null}

              {can(profile?.role, 'blockContact') ? (
                <section className="card" aria-labelledby="contact-block">
                  <h3 id="contact-block" className="section-title">
                    Block status
                  </h3>
                  {contact.blocked ? (
                    <p>Blocked{contact.block_reason ? ` — ${contact.block_reason}` : ''}</p>
                  ) : (
                    <p className="muted">Not blocked.</p>
                  )}
                  <div className="field">
                    <label htmlFor="block-reason">Block/unblock reason</label>
                    <input
                      id="block-reason"
                      className="input"
                      type="text"
                      maxLength={500}
                      value={blockReason}
                      onChange={(event) => setBlockReason(event.target.value)}
                      disabled={saving}
                    />
                  </div>
                  {contact.blocked ? (
                    <button
                      type="button"
                      className="btn"
                      onClick={submitUnblock}
                      disabled={saving}
                    >
                      Unblock contact
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={submitBlock}
                      disabled={saving}
                    >
                      Block contact
                    </button>
                  )}
                </section>
              ) : null}

              {can(profile?.role, 'lockScore') ? (
                <section className="card" aria-labelledby="contact-score-lock">
                  <h3 id="contact-score-lock" className="section-title">
                    Score lock
                  </h3>
                  <p className="muted">
                    Locking keeps the current score; staff changes are logged in the audit log.
                  </p>
                  <div className="field">
                    <label htmlFor="score-lock-reason">Score lock reason</label>
                    <input
                      id="score-lock-reason"
                      className="input"
                      type="text"
                      maxLength={500}
                      value={scoreReason}
                      onChange={(event) => setScoreReason(event.target.value)}
                      disabled={saving}
                    />
                  </div>
                  <button type="button" className="btn" onClick={submitScoreLock} disabled={saving}>
                    {contact.score_locked ? 'Unlock score' : 'Lock score'}
                  </button>
                </section>
              ) : null}

              {can(profile?.role, 'eraseContact') ? (
                <section
                  className="card danger-zone"
                  aria-labelledby="contact-erase"
                >
                  <h3 id="contact-erase" className="section-title">
                    Erase contact (DPDP)
                  </h3>
                  <p className="notice notice-warn">
                    Deletes this contact, their calls, notes and any stored audio reference; anonymises linked tickets; logs the erasure. Audio is streamed on demand and not stored by the dashboard; provider-side recordings follow the runbook checklist.
                  </p>
                  <form onSubmit={submitErase} className="stack">
                    <div className="field">
                      <label htmlFor="erase-reason">Erasure reason</label>
                      <p className="muted">
                        Use a reference code; do not enter the caller name, phone number, email or other personal data (PII) in this audit reason.
                      </p>
                      <input
                        id="erase-reason"
                        className="input"
                        type="text"
                        maxLength={500}
                        value={eraseReason}
                        onChange={(event) => setEraseReason(event.target.value)}
                        disabled={saving}
                      />
                    </div>
                    <div className="row">
                      <input
                        id="erase-confirm"
                        type="checkbox"
                        checked={eraseConfirm}
                        onChange={(event) => setEraseConfirm(event.target.checked)}
                        disabled={saving}
                      />
                      <label htmlFor="erase-confirm">
                        I confirm this erasure request (DPDP)
                      </label>
                    </div>
                    <button type="submit" className="btn btn-danger" disabled={saving}>
                      Erase contact
                    </button>
                  </form>
                </section>
              ) : null}
            </div>
          ) : null}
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
