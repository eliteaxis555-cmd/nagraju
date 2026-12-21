'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useDashboardSession } from '../../lib/session-context.jsx';
import { invokeDashboardFunction } from '../../lib/edge-client.mjs';
import { formatIst } from '../../lib/ist.mjs';
import { fetchAllRows } from '../../lib/paging.mjs';
import { useLiveRefresh } from '../../lib/use-live-refresh.mjs';
import FollowupActions from '../../components/FollowupActions.jsx';
import {
  FOLLOWUP_KINDS,
  FOLLOWUP_STATUSES,
  FOLLOWUP_KIND_LABELS,
  FOLLOWUP_STATUS_LABELS,
  FOLLOWUP_MODE_LABELS,
  DEFAULT_FOLLOWUP_FILTERS,
  canActOnFollowups,
  canManageTransferSettings,
  isViewerReadOnly,
  callbackGateStatus,
  followupModeNote,
  effectiveModeLabel,
  buildFollowupsViewModel,
  validateTransferSettingsForm,
  buildTransferSettingsBody,
  mapFollowupActionError,
  transferFormFromRow,
} from '../../lib/followups.mjs';

const TRANSFER_DAY_LABELS = Object.freeze([
  'Sun',
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
]);

export default function FollowupsPage() {
  const { client, profile, status } = useDashboardSession();
  const [followups, setFollowups] = useState([]);
  const [contactsById, setContactsById] = useState({});
  const [profilesById, setProfilesById] = useState({});
  const [profilesList, setProfilesList] = useState([]);
  const [settings, setSettings] = useState({});
  const [transferAdmin, setTransferAdmin] = useState(null);
  const [transferForm, setTransferForm] = useState(transferFormFromRow(null));
  const [filters, setFilters] = useState({ ...DEFAULT_FOLLOWUP_FILTERS });
  const [activeTab, setActiveTab] = useState('today');
  const [searchQuery, setSearchQuery] = useState('');
  const [assigneeFilter, setAssigneeFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [transferSaving, setTransferSaving] = useState(false);
  const [transferError, setTransferError] = useState('');
  const [transferSuccess, setTransferSuccess] = useState('');
  const requestSeqRef = useRef(0);
  const loadedRef = useRef(false);
  const transferDirtyRef = useRef(false);
  const transferSeedRoleRef = useRef(null);
  const transferSeedRequestedRef = useRef(false);

  const updateTransferForm = (updater) => {
    transferDirtyRef.current = true;
    setTransferForm(updater);
  };

  const load = useCallback(async () => {
    if (!client || status !== 'active') return;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    const initial = !loadedRef.current;
    if (initial) {
      setLoading(true);
    }
    setLoadError('');
    try {
      const [followupsRes, contactsRes, profilesRes, settingsRes, transferRes] =
        await Promise.all([
          fetchAllRows(() =>
            client
              .from('v_followups_masked')
              .select(
                'id, contact_id, ticket_id, kind, status, mode, phone_e164, requested_text, due_at, requested_due_at, adjusted, needs_review, attempts, source_call_id, done_call_id, assigned_to, note, created_at, updated_at, auto_prepared_at, last_attempt_id, last_attempt_at, last_error_code, result_outcome',
              )
              .order('created_at', { ascending: false })
              .order('id', { ascending: true }),
          ),
          fetchAllRows(() =>
            client
              .from('v_contacts_masked')
              .select('id, name, phone_e164')
              .order('id', { ascending: true }),
          ),
          fetchAllRows(() =>
            client
              .from('profiles')
              .select('id, full_name, role, active')
              .order('id', { ascending: true }),
          ),
          client
            .from('settings')
            .select(
              'callback_auto_enabled, callback_start, callback_end, callback_days, callback_max_attempts, callback_gap_minutes, callback_max_days_ahead, transfer_enabled',
            )
            .eq('id', 1)
            .maybeSingle(),
          canManageTransferSettings(profile?.role)
            ? client
                .from('v_transfer_settings_admin')
                .select(
                  'transfer_enabled, transfer_number, transfer_start, transfer_end, transfer_days, large_order_rule_confirmed',
                )
                .eq('id', 1)
                .maybeSingle()
            : Promise.resolve({ data: null, error: null }),
        ]);
      if (seq !== requestSeqRef.current) return;
      if (
        followupsRes?.error ||
        contactsRes?.error ||
        profilesRes?.error ||
        settingsRes?.error ||
        transferRes?.error
      ) {
        throw new Error('load_failed');
      }
      const followupRows = Array.isArray(followupsRes?.data) ? followupsRes.data : [];
      const contactRows = Array.isArray(contactsRes?.data) ? contactsRes.data : [];
      const profileRows = Array.isArray(profilesRes?.data) ? profilesRes.data : [];

      const contactMap = {};
      for (const contact of contactRows) {
        if (contact && typeof contact.id === 'string') contactMap[contact.id] = contact;
      }
      const profileMap = {};
      for (const profileRow of profileRows) {
        if (profileRow && typeof profileRow.id === 'string') profileMap[profileRow.id] = profileRow;
      }

      setFollowups(followupRows);
      setContactsById(contactMap);
      setProfilesById(profileMap);
      setProfilesList(profileRows);
      setSettings(settingsRes?.data && typeof settingsRes.data === 'object' ? settingsRes.data : {});
      const transferRow =
        transferRes?.data && typeof transferRes.data === 'object' ? transferRes.data : null;
      const roleKey = typeof profile?.role === 'string' ? profile.role : '';
      const shouldSeedTransfer =
        !loadedRef.current ||
        transferSeedRoleRef.current !== roleKey ||
        transferSeedRequestedRef.current === true;
      setTransferAdmin(transferRow);
      if (shouldSeedTransfer) {
        setTransferForm(transferFormFromRow(transferRow));
        transferSeedRoleRef.current = roleKey;
        transferDirtyRef.current = false;
        transferSeedRequestedRef.current = false;
      }
      loadedRef.current = true;
      setLoading(false);
    } catch {
      if (seq !== requestSeqRef.current) return;
      if (!loadedRef.current) {
        setLoading(false);
        setLoadError('Could not load follow-ups. Try again.');
      }
    }
  }, [client, status, profile?.role]);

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

  useLiveRefresh(client, ['followups'], load);

  const toggleTransferDay = (dayIndex, checked) => {
    updateTransferForm((current) => {
      const currentDays = Array.isArray(current.transfer_days) ? current.transfer_days : [];
      const kept = checked
        ? [...currentDays, dayIndex]
        : currentDays.filter((day) => day !== dayIndex);
      const nextDays = Array.from(new Set(kept))
        .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
        .sort((a, b) => a - b);
      return { ...current, transfer_days: nextDays };
    });
  };

  const handleTransferSave = async (event) => {
    event.preventDefault();
    if (transferSaving) return;
    if (!client || !canManageTransferSettings(profile?.role)) return;
    setTransferError('');
    setTransferSuccess('');
    const currentTransfer = {
      transfer_enabled: transferAdmin?.transfer_enabled === true,
      transfer_number: transferAdmin?.transfer_number ?? null,
      transfer_start: transferAdmin?.transfer_start ?? null,
      transfer_end: transferAdmin?.transfer_end ?? null,
      transfer_days: Array.isArray(transferAdmin?.transfer_days) ? transferAdmin.transfer_days : null,
    };
    const validated = validateTransferSettingsForm(transferForm, currentTransfer);
    if (!validated || validated.ok !== true) {
      const code =
        validated && typeof validated.error === 'string' ? validated.error : 'invalid_payload';
      setTransferError(mapFollowupActionError(code));
      return;
    }
    const body = buildTransferSettingsBody(validated.patch);
    if (!body) {
      setTransferError(mapFollowupActionError('invalid_payload'));
      return;
    }
    setTransferSaving(true);
    try {
      const result = await invokeDashboardFunction(client, 'transfer-settings-update', body);
      if (result && result.ok) {
        transferSeedRequestedRef.current = true;
        setTransferSuccess(
          'Transfer settings saved. Changes apply to new calls and the next knowledge publish.',
        );
        await load();
      } else {
        const code =
          result && result.data && typeof result.data.error === 'string' ? result.data.error : '';
        setTransferError(mapFollowupActionError(code));
      }
    } catch {
      setTransferError(mapFollowupActionError('network_error'));
    } finally {
      setTransferSaving(false);
    }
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

  const gate = callbackGateStatus(settings);
  const modeNote = followupModeNote(settings);
  const view = buildFollowupsViewModel(
    { followups, contactsById, profilesById, settings },
    { now: new Date(), filters },
  );
  const canAct = canActOnFollowups(profile?.role);
  const canManageTransfers = canManageTransferSettings(profile?.role);
  const viewerReadOnly = isViewerReadOnly(profile?.role);
  const isDefaultFilters =
    filters.kind === 'all' && filters.status === 'open' && filters.mode === 'all';
  const todayKey = formatIst(new Date().toISOString()).slice(0, 10);
  const tabMatches = (row) => {
    if (activeTab === 'today') {
      return row.is_open && (row.overdue || (row.due_label !== null && formatIst(row.due_label).slice(0, 10) === todayKey));
    }
    if (activeTab === 'upcoming') {
      return row.is_open && row.due_label !== null && !row.overdue && formatIst(row.due_label).slice(0, 10) > todayKey;
    }
    if (activeTab === 'no_time') return row.is_open && row.due_label === null;
    if (activeTab === 'missed') return row.kind === 'missed_call';
    if (activeTab === 'completed') return !row.is_open;
    return true;
  };
  const searchTerm = searchQuery.trim().toLowerCase();
  const displayRows = view.rows.filter((row) => {
    if (!tabMatches(row)) return false;
    if (assigneeFilter === 'unassigned' && row.assigned_to) return false;
    if (assigneeFilter !== 'all' && assigneeFilter !== 'unassigned' && row.assigned_to !== assigneeFilter) return false;
    if (!searchTerm) return true;
    return [row.contact_name, row.phone_e164, row.requested_text, row.note, row.assignee_name, row.kind, row.status]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(searchTerm);
  });
  const tabCounts = {
    today: view.rows.filter((row) => row.is_open && (row.overdue || (row.due_label !== null && formatIst(row.due_label).slice(0, 10) === todayKey))).length,
    upcoming: view.rows.filter((row) => row.is_open && row.due_label !== null && !row.overdue && formatIst(row.due_label).slice(0, 10) > todayKey).length,
    no_time: view.rows.filter((row) => row.is_open && row.due_label === null).length,
    missed: view.rows.filter((row) => row.kind === 'missed_call').length,
    completed: view.rows.filter((row) => !row.is_open).length,
  };
  const selectTab = (nextTab) => {
    setActiveTab(nextTab);
    if (nextTab === 'missed') {
      setFilters((current) => ({ ...current, kind: 'missed_call', status: 'open' }));
    } else if (nextTab === 'completed') {
      setFilters((current) => ({ ...current, kind: 'all', status: 'all' }));
    } else {
      setFilters((current) => ({ ...current, kind: 'all', status: 'open' }));
    }
  };
  const assigneeOptions = profilesList.filter((row) => row && row.active === true);

  return (
    <main className="page">
      <header className="page-head">
        <div className="page-head-row">
          <div>
            <p className="eyebrow">Follow-ups</p>
            <h1>Follow-ups</h1>
          </div>
          <span className="role-badge">
            {profile?.role === 'viewer' ? 'Viewer · read-only' : profile?.role || 'Staff'}
          </span>
        </div>
        <p className="page-subtitle">
          Callbacks, messages and missed calls. Work each follow-up or let automatic callbacks run
          only when the gate is complete.
        </p>
        <p className="muted small">Times shown in IST</p>
        {viewerReadOnly ? (
          <p className="notice notice-warn small">
            Viewer read-only: phone numbers are masked by the database views and action controls
            are hidden.
          </p>
        ) : null}
      </header>

      <div className="tabs-row" role="tablist" aria-label="Follow-up groups">
        {[
          ['today', 'Today'],
          ['upcoming', 'Upcoming'],
          ['no_time', 'Needs a time'],
          ['missed', 'Missed'],
          ['completed', 'Completed'],
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={activeTab === key}
            className={activeTab === key ? 'tab-btn is-active' : 'tab-btn'}
            onClick={() => selectTab(key)}
          >
            {label} <span className="tab-btn__count">{tabCounts[key]}</span>
          </button>
        ))}
      </div>

      <div className="toolbar">
        <div className="search-input">
          <input
            className="input"
            type="text"
            placeholder="Search follow-ups..."
            aria-label="Search follow-ups"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="followups-filter-assignee">
            Assigned to
          </label>
          <select
            id="followups-filter-assignee"
            className="select"
            value={assigneeFilter}
            onChange={(event) => setAssigneeFilter(event.target.value)}
          >
            <option value="all">All assignees</option>
            <option value="unassigned">Unassigned</option>
            {assigneeOptions.map((member) => (
              <option key={member.id} value={member.id}>
                {member.full_name || member.id}
              </option>
            ))}
          </select>
        </div>
      </div>

      <section
        className={gate.gateOpen ? 'notice stack' : 'notice notice-warn stack'}
        aria-labelledby="followups-gate-heading"
      >
        <h2 id="followups-gate-heading" className="notice-title">
          Automatic callbacks and transfers
        </h2>
        <p className="notice-copy">{gate.label}</p>
        {gate.gateOpen ? (
          <p className="notice-copy">{modeNote}</p>
        ) : (
          <p className="notice-copy">
            Automatic callbacks are off — every callback is a manual staff task. The agent promises
            no time and nobody is dialled automatically.
          </p>
        )}
        {!gate.gateOpen && gate.missingFields.length > 0 ? (
          <p className="muted small">
            Missing or invalid gate fields: {gate.missingFields.join(', ')}
          </p>
        ) : null}
        {gate.gateOpen ? (
          <p className="muted small">
            Configured callback window: {settings.callback_start} to {settings.callback_end} IST;
            days {Array.isArray(settings.callback_days) ? settings.callback_days.join(', ') : '—'}
          </p>
        ) : null}
        {canManageTransfers ? (
          <p className="small">
            <Link href="/settings">Callback rules are managed in Settings</Link>
          </p>
        ) : (
          <p className="small muted">Callback rules are managed by admins and managers.</p>
        )}
        <p className="notice-copy">
          Transfers are {settings?.transfer_enabled === true ? 'on' : 'off'}. Transfers need a
          destination number, transfer hours/days and someone available; with the start hook in
          full mode the rota picks the destination. Price, address, estimate and visit callers are
          never transferred.
        </p>
      </section>

      {loading ? (
        <p role="status" aria-live="polite">
          Loading follow-ups…
        </p>
      ) : loadError ? (
        <div className="notice notice-error" role="alert">
          <p>{loadError}</p>
          <button type="button" className="btn" onClick={() => load()}>
            Retry
          </button>
        </div>
      ) : (
        <div className="stack">
          <section className="card stack" aria-labelledby="followups-filters-heading">
            <div className="card-head">
              <div>
                <h2 id="followups-filters-heading" className="section-title">
                  Filters
                </h2>
                <p className="muted small">
                  Showing {view.counts.total} follow-up{view.counts.total === 1 ? '' : 's'}.
                  Mode is the effective label and never shows Auto while the gate is closed.
                </p>
              </div>
              <button type="button" className="btn btn-secondary" onClick={() => load()}>
                Refresh
              </button>
            </div>
            <div className="row wrap toolbar">
              <div className="field">
                <label className="label" htmlFor="followups-filter-kind">
                  Kind
                </label>
                <select
                  id="followups-filter-kind"
                  className="select"
                  value={filters.kind}
                  onChange={(event) =>
                    setFilters((current) => ({ ...current, kind: event.target.value }))
                  }
                >
                  <option value="all">All</option>
                  {FOLLOWUP_KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {FOLLOWUP_KIND_LABELS[kind]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="label" htmlFor="followups-filter-status">
                  Status
                </label>
                <select
                  id="followups-filter-status"
                  className="select"
                  value={filters.status}
                  onChange={(event) =>
                    setFilters((current) => ({ ...current, status: event.target.value }))
                  }
                >
                  <option value="open">Open</option>
                  <option value="all">All</option>
                  {FOLLOWUP_STATUSES.map((statusValue) => (
                    <option key={statusValue} value={statusValue}>
                      {FOLLOWUP_STATUS_LABELS[statusValue]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="label" htmlFor="followups-filter-mode">
                  Mode
                </label>
                <select
                  id="followups-filter-mode"
                  className="select"
                  value={filters.mode}
                  onChange={(event) =>
                    setFilters((current) => ({ ...current, mode: event.target.value }))
                  }
                >
                  <option value="all">All</option>
                  <option value="manual">{FOLLOWUP_MODE_LABELS.manual}</option>
                  <option value="auto">{FOLLOWUP_MODE_LABELS.auto}</option>
                </select>
              </div>
            </div>
          </section>

          <section className="kpi-grid" aria-label="Follow-ups summary">
            {[
              { key: 'callbacks', label: 'Open callbacks', meta: 'Open callback tasks' },
              { key: 'messages', label: 'Open messages', meta: 'Open message tasks' },
              { key: 'missed', label: 'Missed calls', meta: 'Open missed-call tasks' },
              { key: 'overdue', label: 'Overdue', meta: 'Past the due time' },
              { key: 'no_time', label: 'Needs a time', meta: 'Open with no time set' },
              { key: 'auto_effective', label: 'Auto-effective', meta: 'Automatic gate open' },
            ].map((stat) => (
              <article className="stat-card" key={stat.key}>
                <span className="stat-card-label">{stat.label}</span>
                <strong className="stat-card-value numeric">{view.counts[stat.key]}</strong>
                <span className="stat-card-meta">{stat.meta}</span>
              </article>
            ))}
          </section>

          <section className="stack" aria-labelledby="followups-list-heading">
            <div className="row">
              <h2 id="followups-list-heading" className="section-title">
                Follow-ups
              </h2>
              <span className="count-badge">{view.counts.total}</span>
            </div>
            {view.rows.length === 0 ? (
              <div className="empty-state">
                <strong className="empty-state-title">
                  {isDefaultFilters
                    ? 'Nothing waiting right now.'
                    : 'No follow-ups match these filters.'}
                </strong>
              </div>
            ) : displayRows.length === 0 ? (
              <div className="empty-state">
                <strong className="empty-state-title">No follow-ups match these filters.</strong>
                <span className="empty-state__text">Try another group, search term or assignee.</span>
              </div>
            ) : (
              displayRows.map((row) => (
                <article
                  key={row.id ?? `${row.kind}-${row.created_at}-${row.status}`}
                  className={row.overdue ? 'card queue-card queue-card--danger' : 'card queue-card'}
                >
                  <div className="followup-row">
                    <div className="followup-time">
                      {row.due_label === null ? (
                        <span>No time</span>
                      ) : (
                        <span>{formatIst(row.due_at).slice(11, 16)}</span>
                      )}
                      <small>
                        {row.due_label === null
                          ? 'Needs a time'
                          : formatIst(row.due_at).slice(0, 10)}
                      </small>
                    </div>
                    <div className="stack">
                      <div className="row">
                        <span className="pill">
                          {FOLLOWUP_KIND_LABELS[row.kind] || row.kind || 'Follow-up'}
                        </span>
                        <span className={`pill pill-${row.status || 'closed'}`}>
                          {FOLLOWUP_STATUS_LABELS[row.status] || row.status || 'Unknown'}
                        </span>
                        <span className="pill">
                          {effectiveModeLabel({ mode: row.mode }, settings)}
                        </span>
                        {row.overdue ? <span className="pill pill-urgent">Overdue</span> : null}
                        {row.adjusted ? <span className="pill pill-warm">Adjusted</span> : null}
                        {row.needs_review ? (
                          <span className="pill pill-warm">Needs review</span>
                        ) : null}
                      </div>

                      <div className="row">
                        {row.due_label === null ? (
                          <span className="muted">No time set</span>
                        ) : (
                          <span>Due {formatIst(row.due_at)}</span>
                        )}
                        {row.adjusted && row.requested_due_at ? (
                          <span className="muted small">
                            Requested for {formatIst(row.requested_due_at)}
                          </span>
                        ) : null}
                      </div>

                      <p>
                        <strong>Caller asked for:</strong>{' '}
                        {typeof row.requested_text === 'string' && row.requested_text.trim() !== ''
                          ? row.requested_text
                          : 'No request text'}
                      </p>

                      <div className="row muted small">
                        <span>Attempts: {row.attempts}</span>
                        <span>Assignee: {row.assignee_name || 'Unassigned'}</span>
                        {row.result_outcome ? (
                          <span>Callback result: {row.result_outcome}</span>
                        ) : null}
                      </div>

                      {row.note ? <p className="small">Note: {row.note}</p> : null}

                      <div className="row small">
                        {row.contact_id ? (
                          <Link href={`/contacts?id=${row.contact_id}`}>
                            {row.contact_name || 'Contact'}
                          </Link>
                        ) : row.contact_name ? (
                          <span>{row.contact_name}</span>
                        ) : null}
                        {row.phone_e164 ? <span className="mono">{row.phone_e164}</span> : null}
                        {row.ticket_id ? <Link href="/tickets">Ticket</Link> : null}
                        {row.source_call_id ? (
                          <Link href={`/call?id=${row.source_call_id}`}>Source call</Link>
                        ) : null}
                        {row.done_call_id ? (
                          <Link href={`/call?id=${row.done_call_id}`}>Done call</Link>
                        ) : null}
                      </div>
                    </div>
                    <div className="followup-actions">
                      {canAct ? (
                        <FollowupActions
                          client={client}
                          profile={profile}
                          followup={row}
                          settings={settings}
                          profiles={profilesList}
                          onChanged={load}
                        />
                      ) : null}
                    </div>
                  </div>
                </article>
              ))
            )}
          </section>

          {canManageTransfers ? (
            <section
              className="card stack"
              id="followups-transfer-panel"
              aria-labelledby="followups-transfer-heading"
            >
              <div className="card-head">
                <div>
                  <h2 id="followups-transfer-heading" className="section-title">
                    Transfer controls
                  </h2>
                  <p className="muted small">
                    Admin and manager only. Fields load from the restricted transfer settings view.
                  </p>
                </div>
                <Link href="/staff-hours">Staff &amp; hours</Link>
              </div>
              <div className="stack">
                <p>Transfers stay off until the client supplies a destination number and hours.</p>
                <p className="small muted">
                  Hook-off transfers use one fixed destination, and the knowledge text states
                  suggested hours at the next publish. With the start hook in full mode the rota
                  picks the destination when someone is available. Outside hours or when no number
                  is available, the agent takes a message, creates a ticket and promises no time.
                  Price, address, estimate and visit callers are never transferred. Changes apply
                  to new calls and the next knowledge publish, and are logged.
                </p>
                <p className="small">
                  <Link href="/staff-hours">
                    Rota and who a transfer would go to now are managed in Staff &amp; hours.
                  </Link>
                </p>
              </div>

              <form className="stack" onSubmit={handleTransferSave} noValidate>
                <div className="field">
                  <label className="checkbox-row" htmlFor="followups-transfer-enabled">
                    <input
                      id="followups-transfer-enabled"
                      type="checkbox"
                      checked={transferForm.transfer_enabled}
                      disabled={transferSaving}
                      onChange={(event) =>
                        updateTransferForm((current) => ({
                          ...current,
                          transfer_enabled: event.target.checked,
                        }))
                      }
                    />
                    Enable transfers
                  </label>
                  <p className="field-hint">
                    Default off. Enabling requires a destination number, transfer start/end times
                    and at least one day; the server re-validates and refuses an incomplete
                    transfer gate.
                  </p>
                </div>

                <div className="form-grid">
                  <div className="field">
                    <label className="label" htmlFor="followups-transfer-number">
                      Destination number (E.164)
                    </label>
                    <input
                      id="followups-transfer-number"
                      className="input"
                      type="text"
                      value={transferForm.transfer_number}
                      disabled={transferSaving}
                      placeholder="+91..."
                      onChange={(event) =>
                        updateTransferForm((current) => ({
                          ...current,
                          transfer_number: event.target.value,
                        }))
                      }
                    />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="followups-transfer-start">
                      Transfer start (IST)
                    </label>
                    <input
                      id="followups-transfer-start"
                      className="input"
                      type="time"
                      step="1"
                      value={transferForm.transfer_start}
                      disabled={transferSaving}
                      onChange={(event) =>
                        updateTransferForm((current) => ({
                          ...current,
                          transfer_start: event.target.value,
                        }))
                      }
                    />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="followups-transfer-end">
                      Transfer end (IST)
                    </label>
                    <input
                      id="followups-transfer-end"
                      className="input"
                      type="time"
                      step="1"
                      value={transferForm.transfer_end}
                      disabled={transferSaving}
                      onChange={(event) =>
                        updateTransferForm((current) => ({
                          ...current,
                          transfer_end: event.target.value,
                        }))
                      }
                    />
                  </div>
                </div>

                <div className="field">
                  <span className="label" id="followups-transfer-days-label">
                    Transfer days
                  </span>
                  <div
                    className="row wrap"
                    role="group"
                    aria-labelledby="followups-transfer-days-label"
                  >
                    {TRANSFER_DAY_LABELS.map((dayLabel, dayIndex) => (
                      <label
                        key={dayLabel}
                        className="checkbox-row"
                        htmlFor={`followups-transfer-day-${dayIndex}`}
                      >
                        <input
                          id={`followups-transfer-day-${dayIndex}`}
                          type="checkbox"
                          checked={(
                            Array.isArray(transferForm.transfer_days)
                              ? transferForm.transfer_days
                              : []
                          ).includes(dayIndex)}
                          disabled={transferSaving}
                          onChange={(event) => toggleTransferDay(dayIndex, event.target.checked)}
                        />
                        {dayLabel}
                      </label>
                    ))}
                  </div>
                </div>

                <div className="field">
                  <label className="checkbox-row" htmlFor="followups-large-order-confirmed">
                    <input
                      id="followups-large-order-confirmed"
                      type="checkbox"
                      checked={transferForm.large_order_rule_confirmed}
                      disabled={transferSaving}
                      onChange={(event) =>
                        updateTransferForm((current) => ({
                          ...current,
                          large_order_rule_confirmed: event.target.checked,
                        }))
                      }
                    />
                    Large or contractor order transfer rule is confirmed
                  </label>
                  <p className="field-hint">
                    Default off. Gates large or contractor order transfers per the transfer table.
                  </p>
                </div>

                {transferError ? (
                  <p className="notice notice-error" role="alert">
                    {transferError}
                  </p>
                ) : null}
                {transferSuccess ? (
                  <p className="notice notice-ok" role="status">
                    {transferSuccess}
                  </p>
                ) : null}

                <div className="inline-actions">
                  <button type="submit" className="btn btn-primary" disabled={transferSaving}>
                    {transferSaving ? 'Saving…' : 'Save transfer settings'}
                  </button>
                </div>
                <p className="muted small">
                  Callback rules are edited on the <Link href="/settings">Settings</Link> page;
                  this panel does not edit callback rules or claim a provider-level transfer
                  verification.
                </p>
              </form>
            </section>
          ) : null}
        </div>
      )}
    </main>
  );
}
