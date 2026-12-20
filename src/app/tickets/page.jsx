'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useDashboardSession } from '../../lib/session-context.jsx';
import { can } from '../../lib/session.mjs';
import { formatIst } from '../../lib/ist.mjs';
import { useLiveRefresh } from '../../lib/use-live-refresh.mjs';
import {
  TICKET_TYPES,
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
  const [view, setView] = useState('board');
  const [typeFilter, setTypeFilter] = useState('');
  const requestSeqRef = useRef(0);

  const load = useCallback(async () => {
    if (!client || status !== 'active') return;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    setLoading(true);
    setError(null);
    try {
      const ticketsQuery = client
        .from('tickets')
        .select(
          'id, number, type, priority, status, summary, details, source, assigned_to, due_at, first_response_at, resolved_at, outcome, resolution_note, repeat_count, created_at, updated_at, contact_id',
        )
        .order('created_at', { ascending: false })
        .limit(500);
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
      setLoading(false);
    } catch {
      if (seq !== requestSeqRef.current) return;
      setTickets([]);
      setProfiles([]);
      setAlerts([]);
      setLoading(false);
      setError('Could not load tickets. Try again.');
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

  return (
    <main className="page">
      <header className="page-head">
        <div className="row">
          <h1>Tickets</h1>
          {profile ? (
            <span className="pill pill-cold">
              {profile.full_name || 'Staff'} ({profile.role})
            </span>
          ) : null}
        </div>
        <p className="muted">Times shown in IST.</p>
      </header>

      <div className="card stack">
        <div className="row wrap">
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
          <div className="row" role="group" aria-label="Ticket view">
            <button
              type="button"
              className={view === 'board' ? 'btn btn-primary' : 'btn'}
              aria-pressed={view === 'board'}
              onClick={() => setView('board')}
            >
              Board
            </button>
            <button
              type="button"
              className={view === 'list' ? 'btn btn-primary' : 'btn'}
              aria-pressed={view === 'list'}
              onClick={() => setView('list')}
            >
              List
            </button>
          </div>
        </div>
        <p className="muted">
          Unassigned tickets wait here; tickets assigned to a deactivated user return
          automatically.
        </p>
      </div>

      {can(profile?.role, 'readManagerAlerts') && alerts.length > 0 ? (
        <section className="notice notice-warn stack" aria-label="Manager alerts">
          <h2>Manager alerts</h2>
          <ul className="stack">
            {alerts.map((alert) => (
              <li key={alert.id}>
                {alert.body} — {formatIst(alert.created_at)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {loading ? (
        <p role="status" aria-live="polite">
          Loading tickets…
        </p>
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
            <p className="muted">
              {typeFilter ? 'No tickets of this type.' : 'No tickets yet.'}
            </p>
          ) : view === 'board' ? (
            <div className="grid-3">
              {columns.map((column) => (
                <section
                  key={column.status}
                  aria-labelledby={`ticket-column-${column.status}`}
                  className="stack"
                >
                  <h2 id={`ticket-column-${column.status}`} className="section-title">
                    {statusLabel(column.status)}{' '}
                    <span className="count-badge">{column.tickets.length}</span>
                  </h2>
                  {column.tickets.length === 0 ? (
                    <p className="muted">No tickets.</p>
                  ) : (
                    column.tickets.map((ticket) => (
                      <article key={ticket.id} className="card">
                        <TicketMeta ticket={ticket} profileMap={profileMap} />
                      </article>
                    ))
                  )}
                </section>
              ))}
            </div>
          ) : (
            <div className="table-wrap">
              <table className="table">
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
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((ticket) => (
                    <tr key={ticket.id}>
                      <td className="mono">{ticketNumberLabel(ticket.number)}</td>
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
                        <div className="stack">
                          <p>{ticket.summary}</p>
                          {ticket.repeat_count > 0 ? (
                            <p className="muted">Repeats: {ticket.repeat_count}</p>
                          ) : null}
                          {ticket.type === 'estimate_request' ? (
                            <EstimateDetails ticket={ticket} />
                          ) : null}
                        </div>
                      </td>
                      <td>
                        {profileMap[ticket.assigned_to]?.full_name || 'Unassigned'}
                      </td>
                      <td>{ticket.due_at ? formatIst(ticket.due_at) : '—'}</td>
                      <td>
                        {ticket.status === 'closed' || ticket.outcome ? (
                          <div className="stack">
                            <p>
                              Outcome:{' '}
                              {ticket.outcome ? outcomeLabel(ticket.outcome) : '—'}
                            </p>
                            {ticket.resolution_note ? (
                              <p>Resolution: {ticket.resolution_note}</p>
                            ) : null}
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>—</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
