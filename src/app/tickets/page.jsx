'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useDashboardSession } from '../../lib/session-context.jsx';
import { can } from '../../lib/session.mjs';
import { invokeDashboardFunction } from '../../lib/edge-client.mjs';
import { formatIst } from '../../lib/ist.mjs';
import { fetchAllRows } from '../../lib/paging.mjs';
import { useLiveRefresh } from '../../lib/use-live-refresh.mjs';
import Icon from '../../components/Icon.jsx';
import {
  TICKET_TYPES,
  ESTIMATE_OUTCOMES,
  nextStatusOptionsForTicket,
  validateTicketUpdate,
  ticketNumberLabel,
  groupTicketsByStatus,
  filterTicketsByType,
  estimateTicketDetails,
  statusLabel,
  typeLabel,
} from '../../lib/tickets.mjs';

const OUTCOME_LABELS = Object.freeze({
  won: 'Won',
  lost: 'Lost',
  no_response: 'No response',
});

function outcomeLabel(outcome) {
  if (typeof outcome !== 'string') return '';
  if (Object.prototype.hasOwnProperty.call(OUTCOME_LABELS, outcome)) {
    return OUTCOME_LABELS[outcome];
  }
  return outcome;
}

const TICKET_UPDATE_ERRORS = Object.freeze({
  forbidden: 'You do not have permission to update this ticket.',
  invalid_ticket_transition: 'That status change is not allowed.',
  invalid_ticket_close: 'Estimate tickets need an outcome and a resolution note to close.',
  ticket_not_found: 'This ticket no longer exists.',
  invalid_outcome: 'Check the form and try again.',
  invalid_note: 'Check the form and try again.',
  invalid_request: 'Check the form and try again.',
  invalid_status: 'Check the form and try again.',
  invalid_payload: 'Check the form and try again.',
});

function isTicketControlTarget(target) {
  if (!target || typeof target.closest !== 'function') return false;
  return Boolean(
    target.closest('a, button, details, summary, input, select, textarea, label, form'),
  );
}

function ticketUpdateErrorMessage(code) {
  if (
    typeof code === 'string' &&
    Object.prototype.hasOwnProperty.call(TICKET_UPDATE_ERRORS, code)
  ) {
    return TICKET_UPDATE_ERRORS[code];
  }
  return 'Could not update the ticket. Try again.';
}

function TicketActions({ client, profile, ticket, onChanged, onNotice, onError }) {
  const options = nextStatusOptionsForTicket(profile, ticket);
  const [statusChoice, setStatusChoice] = useState('');
  const [outcome, setOutcome] = useState('');
  const [resolutionNote, setResolutionNote] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [localError, setLocalError] = useState('');

  useEffect(() => {
    setStatusChoice('');
    setOutcome('');
    setResolutionNote('');
  }, [ticket.id, ticket.status]);

  if (options.length === 0) return null;

  const isEstimateClose =
    statusChoice === 'closed' && ticket.type === 'estimate_request';

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    setLocalError('');

    const patch = {};
    if (statusChoice) {
      patch.status = statusChoice;
    }
    if (isEstimateClose) {
      patch.outcome = outcome || null;
      patch.resolution_note = resolutionNote.trim() ? resolutionNote.trim() : null;
    }
    if (note.trim()) {
      patch.note = note.trim();
    }

    const check = validateTicketUpdate(ticket, patch);
    if (!check.ok) {
      setLocalError(check.error);
      return;
    }

    setSaving(true);
    try {
      const result = await invokeDashboardFunction(client, 'tickets-update', { ticket_id: ticket.id, patch: check.patch });
      if (result && result.ok) {
        setStatusChoice('');
        setOutcome('');
        setResolutionNote('');
        setNote('');
        setLocalError('');
        if (typeof onError === 'function') onError(null);
        if (typeof onNotice === 'function') onNotice('Ticket updated.');
        if (typeof onChanged === 'function') await onChanged();
      } else {
        const code =
          result && result.data && typeof result.data.error === 'string'
            ? result.data.error
            : '';
        const message = ticketUpdateErrorMessage(code);
        setLocalError(message);
        if (typeof onNotice === 'function') onNotice(null);
        if (typeof onError === 'function') onError(message);
      }
    } catch {
      const message = 'Could not update the ticket. Try again.';
      setLocalError(message);
      if (typeof onNotice === 'function') onNotice(null);
      if (typeof onError === 'function') onError(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="ticket-actions stack" onSubmit={handleSubmit}>
      <p className="muted small ticket-actions__help">
        Choose the next step, add an optional note, then press Update ticket.
      </p>
      <div className="field">
        <label className="label" htmlFor={`status-${ticket.id}`}>
          Next status
        </label>
        <select
          id={`status-${ticket.id}`}
          className="select"
          value={statusChoice}
          onChange={(event) => setStatusChoice(event.target.value)}
        >
          <option value="">Choose status</option>
          {options.map((option) => (
            <option key={option} value={option}>
              {statusLabel(option)}
            </option>
          ))}
        </select>
      </div>
      {isEstimateClose ? (
        <>
          <div className="field">
            <label className="label" htmlFor={`outcome-${ticket.id}`}>
              Outcome
            </label>
            <select
              id={`outcome-${ticket.id}`}
              className="select"
              value={outcome}
              onChange={(event) => setOutcome(event.target.value)}
            >
              <option value="">Choose outcome</option>
              {ESTIMATE_OUTCOMES.map((value) => (
                <option key={value} value={value}>
                  {outcomeLabel(value)}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="label" htmlFor={`resolution-${ticket.id}`}>
              Resolution note
            </label>
            <textarea
              id={`resolution-${ticket.id}`}
              className="textarea"
              value={resolutionNote}
              maxLength={2000}
              aria-required="true"
              onChange={(event) => setResolutionNote(event.target.value)}
            />
          </div>
        </>
      ) : null}
      <div className="field">
        <label className="label" htmlFor={`note-${ticket.id}`}>
          Note (optional)
        </label>
        <textarea
          id={`note-${ticket.id}`}
          className="textarea"
          value={note}
          maxLength={2000}
          onChange={(event) => setNote(event.target.value)}
        />
      </div>
      {localError ? (
        <p className="notice notice-error" role="alert">
          {localError}
        </p>
      ) : null}
      <div className="row">
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? 'Updating…' : 'Update ticket'}
        </button>
      </div>
    </form>
  );
}

function EstimateDetails({ ticket }) {
  const details = estimateTicketDetails(ticket);
  return (
    <dl className="estimate-details stack">
      <div>
        <dt className="muted">Name</dt>
        <dd>{details.customer_name}</dd>
      </div>
      <div>
        <dt className="muted">Place</dt>
        <dd>{details.site_place}</dd>
      </div>
      <div>
        <dt className="muted">In Vizag</dt>
        <dd>{details.site_in_vizag}</dd>
      </div>
      <div>
        <dt className="muted">Requirements</dt>
        <dd>{details.requirements_text}</dd>
      </div>
      <div>
        <dt className="muted">Estimate wanted</dt>
        <dd>{details.estimate_required}</dd>
      </div>
    </dl>
  );
}

function TicketMeta({ ticket, profileMap }) {
  return (
    <div className="stack">
      <div className="row">
        <span className="mono">{ticketNumberLabel(ticket.number)}</span>
        <span className="pill">{typeLabel(ticket.type)}</span>
        <span className={`pill pill-${ticket.priority}`}>{ticket.priority}</span>
        <span className={`pill pill-${ticket.status}`}>{statusLabel(ticket.status)}</span>
      </div>
      <p>{ticket.summary}</p>
      <div className="row">
        <span className="muted">
          Assignee: {profileMap[ticket.assigned_to]?.full_name || 'Unassigned'}
        </span>
        {ticket.repeat_count > 0 ? (
          <span className="pill pill-warm">Repeats: {ticket.repeat_count}</span>
        ) : null}
        {ticket.due_at ? (
          <span className="pill pill-warm">Due {formatIst(ticket.due_at)}</span>
        ) : null}
      </div>
      {ticket.type === 'estimate_request' ? (
        <EstimateDetails ticket={ticket} />
      ) : null}
      {ticket.status === 'closed' || ticket.outcome ? (
        <div className="stack">
          <p>Outcome: {ticket.outcome ? outcomeLabel(ticket.outcome) : '—'}</p>
          {ticket.resolution_note ? (
            <p>Resolution: {ticket.resolution_note}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export default function TicketsPage() {
  const { client, profile, status } = useDashboardSession();
  const [tickets, setTickets] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [view, setView] = useState('list');
  const [selectedId, setSelectedId] = useState('');
  const ticketDrawerRef = useRef(null);
  const ticketOpenerRef = useRef(null);
  const [typeFilter, setTypeFilter] = useState('');
  const [notice, setNotice] = useState(null);
  const [actionError, setActionError] = useState(null);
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
      const ticketsQuery = fetchAllRows(() =>
        client
          .from('tickets')
          .select(
            'id, number, type, priority, status, summary, details, source, assigned_to, due_at, first_response_at, resolved_at, outcome, resolution_note, repeat_count, created_at, updated_at, contact_id',
          )
          .order('created_at', { ascending: false })
          .order('id', { ascending: true }),
      );
      const profilesQuery = client
        .from('profiles')
        .select('id, full_name, role, active')
        .order('full_name', { ascending: true });
      const alertsQuery = can(profile?.role, 'readManagerAlerts')
        ? client
            .from('notifications')
            .select('id, kind, ref_id, body, sent, created_at')
            .eq('kind', 'assignee_deactivated')
            .order('created_at', { ascending: false })
            .limit(20)
        : Promise.resolve({ data: [], error: null });

      const [ticketsRes, profilesRes, alertsRes] = await Promise.all([
        ticketsQuery,
        profilesQuery,
        alertsQuery,
      ]);
      if (seq !== requestSeqRef.current) return;
      if (ticketsRes?.error || profilesRes?.error || alertsRes?.error) {
        throw new Error('load_failed');
      }
      setTickets(ticketsRes?.data ?? []);
      setProfiles(profilesRes?.data ?? []);
      setAlerts(alertsRes?.data ?? []);
      loadedRef.current = true;
      setLoading(false);
    } catch {
      if (seq !== requestSeqRef.current) return;
      if (!loadedRef.current) {
        setTickets([]);
        setProfiles([]);
        setAlerts([]);
        setLoading(false);
        setError('Could not load tickets. Try again.');
      }
    }
  }, [client, profile?.id, profile?.role, status]);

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
    if (!selectedId) return undefined;
    const timer = setTimeout(() => {
      const first = ticketDrawerRef.current?.querySelector(
        'button:not([disabled]), a[href], select:not([disabled]), input:not([disabled]), textarea:not([disabled])',
      );
      if (first && typeof first.focus === 'function') first.focus();
    }, 20);
    return () => clearTimeout(timer);
  }, [selectedId]);

  const openTicket = (id, event) => {
    if (event && typeof event.currentTarget === 'object') {
      ticketOpenerRef.current = event.currentTarget;
    }
    setSelectedId(id);
  };

  const handleTicketClick = (event, id) => {
    if (isTicketControlTarget(event.target)) return;
    openTicket(id, event);
  };

  const handleTicketKeyDown = (event, id) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openTicket(id, event);
    }
  };

  const closeTicket = () => {
    setSelectedId('');
    const opener = ticketOpenerRef.current;
    if (opener && typeof opener.focus === 'function') opener.focus();
  };

  const trapTicketFocus = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeTicket();
      return;
    }
    if (event.key !== 'Tab') return;
    const root = event.currentTarget;
    const nodes = Array.from(
      root.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    );
    if (nodes.length === 0) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (event.shiftKey && event.target === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && event.target === last) {
      event.preventDefault();
      first.focus();
    }
  };

  useLiveRefresh(client, ['tickets'], load);

  if (status !== 'active') {
    return (
      <main className="page">
        <p role="status" aria-live="polite">
          Checking session…
        </p>
      </main>
    );
  }

  const profileMap = {};
  for (const profileRow of profiles) {
    if (profileRow && typeof profileRow.id === 'string') {
      profileMap[profileRow.id] = profileRow;
    }
  }
  const filtered = filterTicketsByType(tickets, typeFilter);
  const columns = groupTicketsByStatus(filtered);
  const selectedTicket = tickets.find((ticket) => ticket.id === selectedId) || null;
  const selectedDetails = selectedTicket ? estimateTicketDetails(selectedTicket) : null;
  const activeStatuses = ['open', 'in_progress', 'waiting_customer'];
  const ticketMetrics = [
    {
      key: 'open',
      icon: 'inbox',
      label: 'Open tickets',
      value: tickets.filter((ticket) => activeStatuses.includes(ticket.status)).length,
      sub: 'Awaiting resolution',
    },
    {
      key: 'urgent',
      icon: 'circle-alert',
      label: 'Urgent',
      value: tickets.filter(
        (ticket) => ticket.priority === 'urgent' && activeStatuses.includes(ticket.status),
      ).length,
      sub: 'Immediate attention',
    },
    {
      key: 'estimates',
      icon: 'file-text',
      label: 'Estimates',
      value: tickets.filter(
        (ticket) => ticket.type === 'estimate_request' && activeStatuses.includes(ticket.status),
      ).length,
      sub: 'Customer quotations',
    },
    {
      key: 'resolved',
      icon: 'check-check',
      label: 'Resolved',
      value: tickets.filter((ticket) => ['resolved', 'closed'].includes(ticket.status)).length,
      sub: 'Resolved or closed',
    },
  ];

  return (
    <main className="page">
      <header className="page-head">
        <div>
          <h1>Tickets</h1>
          <p className="page-subtitle">Manage customer enquiries, complaints and estimates.</p>
          <p className="muted small">Times shown in IST.</p>
        </div>
        <div className="page-actions">
          {profile ? (
            <span className="role-badge">
              {profile.role === 'viewer' ? 'Viewer · read-only' : profile.role}
            </span>
          ) : null}
          <span className="pill pill-cold">{tickets.length} total</span>
        </div>
      </header>

      {view === 'list' ? (
        <div className="card metrics tickets-metrics" aria-label="Ticket summary">
          {ticketMetrics.map((metric) => (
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
      ) : null}

      <div className="toolbar">
        <div className="field">
          <label className="label" htmlFor="ticket-type-filter">
            Filter by type
          </label>
          <select
            id="ticket-type-filter"
            className="select"
            value={typeFilter}
            onChange={(event) => setTypeFilter(event.target.value)}
          >
            <option value="">All types</option>
            {TICKET_TYPES.map((type) => (
              <option key={type} value={type}>
                {typeLabel(type)}
              </option>
            ))}
          </select>
        </div>
        <span className="toolbar__spacer" />
        <div className="segmented" role="group" aria-label="Ticket view">
          <button
            type="button"
            className="btn"
            aria-pressed={view === 'list'}
            onClick={() => setView('list')}
          >
            <Icon name="list" size={14} /> List
          </button>
          <button
            type="button"
            className="btn"
            aria-pressed={view === 'board'}
            onClick={() => setView('board')}
          >
            <Icon name="columns" size={14} /> Board
          </button>
        </div>
      </div>
      <p className="muted small">
        Tap any ticket to open it and update its status. Unassigned tickets stay in the shared
        queue; tickets assigned to a deactivated user return automatically.
      </p>

      {can(profile?.role, 'readManagerAlerts') && alerts.length > 0 ? (
        <section className="notice notice-warn stack" aria-label="Manager alerts">
          <h2 className="card__title">Manager alerts</h2>
          <ul className="stack">
            {alerts.map((alert) => (
              <li key={alert.id}>
                {alert.body} — {formatIst(alert.created_at)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {notice ? (
        <p className="notice notice-ok" role="status">
          {notice}
        </p>
      ) : null}
      {actionError ? (
        <p className="notice notice-error" role="alert">
          {actionError}
        </p>
      ) : null}

      {loading ? (
        <div className="card card--pad stack" role="status" aria-live="polite">
          <span className="skeleton" style={{ width: '28%', height: 18 }} />
          <span className="skeleton" style={{ width: '100%', height: 140 }} />
          <span className="sr-only">Loading tickets…</span>
        </div>
      ) : error ? (
        <div className="notice notice-error" role="alert">
          <p>{error}</p>
          <button type="button" className="btn" onClick={() => load()}>
            Retry
          </button>
        </div>
      ) : (
        <div className="stack">
          {filtered.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state__icon">
                <Icon name="tickets" size={20} />
              </div>
              <strong className="empty-state-title">
                {typeFilter ? 'No tickets of this type.' : 'No tickets yet.'}
              </strong>
            </div>
          ) : view === 'board' ? (
            <div className="ticket-board grid-3">
              {columns.map((column) => (
                <section
                  key={column.status}
                  aria-labelledby={`ticket-column-${column.status}`}
                  className="ticket-column stack"
                >
                  <div className="board-col__head">
                    <h2 id={`ticket-column-${column.status}`} className="section-title">
                      {statusLabel(column.status)}
                    </h2>
                    <span className="count-badge">{column.tickets.length}</span>
                  </div>
                  {column.tickets.length === 0 ? (
                    <p className="muted small">No tickets.</p>
                  ) : (
                    column.tickets.map((ticket) => (
                      <div
                        key={`card-${ticket.id}`}
                        className="ticket-card-shell"
                        role="button"
                        tabIndex={0}
                        aria-label={`Open ticket ${ticketNumberLabel(ticket.number)}`}
                        onClick={(event) => handleTicketClick(event, ticket.id)}
                        onKeyDown={(event) => handleTicketKeyDown(event, ticket.id)}
                      >
                        <article key={ticket.id} className="card">
                          <div className="ticket-card-main">
                            <TicketMeta ticket={ticket} profileMap={profileMap} />
                            <button
                              type="button"
                              className="btn btn--sm ticket-open-btn"
                              onClick={(event) => {
                                event.stopPropagation();
                                openTicket(ticket.id, event);
                              }}
                            >
                              Open <Icon name="chevron-right" size={13} />
                            </button>
                          </div>
                          <details className="row-actions" onClick={(event) => event.stopPropagation()}>
                            <summary className="row-actions__summary">
                              Change status <Icon name="chevron-down" size={13} />
                            </summary>
                            <div className="row-actions__panel">
                              <TicketActions
                                client={client}
                                profile={profile}
                                ticket={ticket}
                                onChanged={load}
                                onNotice={setNotice}
                                onError={setActionError}
                              />
                            </div>
                          </details>
                        </article>
                      </div>
                    ))
                  )}
                </section>
              ))}
            </div>
          ) : (
            <div className="card card--flush table-card">
              <div className="table-wrap" tabIndex={0} aria-label="Scrollable tickets table">
                <table className="table data-table">
                  <thead>
                    <tr>
                      <th scope="col">Ticket</th>
                      <th scope="col">Type</th>
                      <th scope="col">Priority</th>
                      <th scope="col">Status</th>
                      <th scope="col">Summary</th>
                      <th scope="col">Assignee</th>
                      <th scope="col">Due</th>
                      <th scope="col">Outcome</th>
                      <th scope="col">Open</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((ticket) => (
                      <tr
                        key={ticket.id}
                        className="ticket-row is-clickable"
                        tabIndex={0}
                        aria-label={`Open ticket ${ticketNumberLabel(ticket.number)}`}
                        onClick={(event) => handleTicketClick(event, ticket.id)}
                        onKeyDown={(event) => handleTicketKeyDown(event, ticket.id)}
                      >
                        <td className="mono">
                          <button
                            type="button"
                            className="btn btn--link mono"
                            onClick={(event) => {
                              event.stopPropagation();
                              openTicket(ticket.id, event);
                            }}
                          >
                            {ticketNumberLabel(ticket.number)}
                          </button>
                        </td>
                        <td>{typeLabel(ticket.type)}</td>
                        <td>
                          <span className={`pill pill-${ticket.priority}`}>
                            {ticket.priority}
                          </span>
                        </td>
                        <td>
                          <span className={`pill pill-${ticket.status}`}>
                            {statusLabel(ticket.status)}
                          </span>
                        </td>
                        <td>
                          <div className="stack" style={{ gap: 6 }}>
                            <p className="clip-2">{ticket.summary}</p>
                            {ticket.repeat_count > 0 ? (
                              <p className="muted small">
                                Repeats: {ticket.repeat_count}
                              </p>
                            ) : null}
                          </div>
                        </td>
                        <td>
                          {profileMap[ticket.assigned_to]?.full_name || 'Unassigned'}
                        </td>
                        <td>{ticket.due_at ? formatIst(ticket.due_at) : '—'}</td>
                        <td>
                          {ticket.status === 'closed' || ticket.outcome ? (
                            <div className="stack" style={{ gap: 4 }}>
                              <p>
                                Outcome:{' '}
                                {ticket.outcome ? outcomeLabel(ticket.outcome) : '—'}
                              </p>
                              {ticket.resolution_note ? (
                                <p className="small">Resolution: {ticket.resolution_note}</p>
                              ) : null}
                            </div>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="ticket-actions-cell">
                          <button
                            type="button"
                            className="btn btn--sm ticket-open-btn"
                            onClick={(event) => {
                              event.stopPropagation();
                              openTicket(ticket.id, event);
                            }}
                          >
                            Open <Icon name="chevron-right" size={13} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {selectedTicket ? (
        <div
          className="drawer-backdrop"
          role="presentation"
          onClick={closeTicket}
        >
          <aside
            ref={ticketDrawerRef}
            className="drawer"
            role="dialog"
            aria-modal="true"
            aria-label={`Ticket ${ticketNumberLabel(selectedTicket.number)}`}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={trapTicketFocus}
          >
            <div className="drawer__head">
              <div>
                <div className="row">
                  <span className="mono">{ticketNumberLabel(selectedTicket.number)}</span>
                  <span className={`pill pill-${selectedTicket.priority}`}>
                    {selectedTicket.priority}
                  </span>
                  <span className={`pill pill-${selectedTicket.status}`}>
                    {statusLabel(selectedTicket.status)}
                  </span>
                </div>
                <h2 className="drawer__title mt-2">
                  {typeLabel(selectedTicket.type) || 'Ticket'}
                </h2>
                <div className="drawer__sub">
                  {profileMap[selectedTicket.assigned_to]?.full_name || 'Unassigned'}
                  {selectedTicket.due_at
                    ? ` · Due ${formatIst(selectedTicket.due_at)}`
                    : ''}
                </div>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="Close ticket details"
                onClick={closeTicket}
              >
                <Icon name="x" />
              </button>
            </div>
            <div className="drawer__body">
              {selectedDetails && selectedTicket.type === 'estimate_request' &&
              selectedDetails.site_in_vizag === 'no' ? (
                <div className="info-banner mb-3">
                  <Icon name="alert-triangle" size={18} />
                  <div>
                    <b>Site outside Vizag</b>
                    This enquiry requires a staff decision. The customer has not been refused
                    service.
                  </div>
                </div>
              ) : null}
              <div className="drawer-section">
                <div className="drawer-label">Summary</div>
                <p>{selectedTicket.summary || '—'}</p>
              </div>
              {selectedTicket.type === 'estimate_request' ? (
                <div className="drawer-section">
                  <div className="drawer-label">Estimate details</div>
                  <EstimateDetails ticket={selectedTicket} />
                </div>
              ) : null}
              {selectedTicket.status === 'closed' || selectedTicket.outcome ? (
                <div className="drawer-section">
                  <div className="drawer-label">Resolution</div>
                  <p>Outcome: {selectedTicket.outcome ? outcomeLabel(selectedTicket.outcome) : '—'}</p>
                  {selectedTicket.resolution_note ? (
                    <p>Resolution: {selectedTicket.resolution_note}</p>
                  ) : null}
                </div>
              ) : null}
              <div className="drawer-section">
                <div className="drawer-label">Update status</div>
                <TicketActions
                  client={client}
                  profile={profile}
                  ticket={selectedTicket}
                  onChanged={load}
                  onNotice={setNotice}
                  onError={setActionError}
                />
              </div>
            </div>
            <div className="drawer__foot">
              <button
                type="button"
                className="btn"
                onClick={closeTicket}
              >
                Close
              </button>
              {selectedTicket.contact_id ? (
                <Link
                  className="btn btn-primary"
                  href={`/contacts?id=${selectedTicket.contact_id}`}
                >
                  View customer
                </Link>
              ) : null}
            </div>
          </aside>
        </div>
      ) : null}
    </main>
  );
}

