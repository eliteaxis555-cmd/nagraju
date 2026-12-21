'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useDashboardSession } from '../../lib/session-context.jsx';
import { invokeDashboardFunction } from '../../lib/edge-client.mjs';
import { canManage } from '../../lib/admin-capabilities.mjs';
import { formatIst } from '../../lib/ist.mjs';
import {
  DAY_LABELS,
  SCORING_BAND_KEYS,
  SCORING_BAND_LABELS,
  SCORING_SEED_BANDS,
  SCORING_SEED_WEIGHTS,
  SCORING_WEIGHT_KEYS,
  SCORING_WEIGHT_LABELS,
  SLA_PRIORITY_KEYS,
  SLA_PRIORITY_LABELS,
  settingsFormFromRow,
  validateSettingsForm,
} from '../../lib/editors.mjs';

const SECTION_NAMES = Object.freeze({
  languages: 'Languages',
  callback: 'Callback rules',
  sla: 'Due times',
  merge: 'Merging window',
  scoring: 'Scoring weights & bands',
  audio: 'Audio',
  notifications: 'Notifications',
  pii: 'PII masking',
});

const AUDIO_MODES = Object.freeze(['on_demand', 'flagged_only', 'all']);

const AUDIO_MODE_LABELS = Object.freeze({
  on_demand: 'On demand (default)',
  flagged_only: 'Flagged calls only',
  all: 'All calls',
});

const SETTINGS_ERRORS = Object.freeze({
  forbidden: 'You do not have permission to save settings.',
  invalid_request: 'Check the form and try again.',
  invalid_payload: 'Check the form and try again.',
});

function settingsErrorMessage(code) {
  if (typeof code === 'string' && Object.prototype.hasOwnProperty.call(SETTINGS_ERRORS, code)) {
    return SETTINGS_ERRORS[code];
  }
  return 'Could not save settings. Try again.';
}

const USER_ROLES = Object.freeze(['admin', 'manager', 'agent', 'viewer']);

const ROLE_LABELS = Object.freeze({
  admin: 'Admin',
  manager: 'Manager',
  agent: 'Agent',
  viewer: 'Viewer',
});

const USERS_ERRORS = Object.freeze({
  email_exists: 'A user with that email already exists.',
  last_admin_required: 'At least one active admin is required.',
  self_change_forbidden: 'Self-deactivation and demotion are refused.',
  user_not_found: 'That user no longer exists.',
  forbidden: 'You do not have permission to manage users.',
  invalid_request: 'Check the form and try again.',
  invalid_payload: 'Check the form and try again.',
  auth_error: 'Could not create the user in Supabase Auth. Try again.',
});

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function usersErrorMessage(code) {
  if (typeof code === 'string' && Object.prototype.hasOwnProperty.call(USERS_ERRORS, code)) {
    return USERS_ERRORS[code];
  }
  return 'Could not update users. Try again.';
}

function validateCreateUserInput(input) {
  const email = input && typeof input.email === 'string' ? input.email.trim() : '';
  if (email.length === 0 || email.length > 320 || !EMAIL_PATTERN.test(email)) {
    return { ok: false, error: 'Enter a valid email address.' };
  }
  const fullName = input && typeof input.full_name === 'string' ? input.full_name.trim() : '';
  if (fullName.length < 1 || fullName.length > 200) {
    return { ok: false, error: 'Full name must be between 1 and 200 characters.' };
  }
  const role = input ? input.role : '';
  if (!USER_ROLES.includes(role)) {
    return { ok: false, error: 'Select a valid role.' };
  }
  const password = input && typeof input.password === 'string' ? input.password : '';
  if (password.length < 8 || password.length > 72) {
    return { ok: false, error: 'Initial password must be between 8 and 72 characters.' };
  }
  return {
    ok: true,
    value: { email, full_name: fullName, role, active: true, password },
  };
}

function buildUserDrafts(list) {
  const drafts = {};
  if (!Array.isArray(list)) return drafts;
  for (const user of list) {
    if (user && typeof user.id === 'string') {
      drafts[user.id] = {
        full_name: typeof user.full_name === 'string' ? user.full_name : '',
        role: USER_ROLES.includes(user.role) ? user.role : 'viewer',
        active: user.active === true,
      };
    }
  }
  return drafts;
}

export default function SettingsPage() {
  const { client, profile, status } = useDashboardSession();
  const [form, setForm] = useState(null);
  const [savedForm, setSavedForm] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [savingSection, setSavingSection] = useState('');
  const [sectionErrors, setSectionErrors] = useState({});
  const [sectionNotices, setSectionNotices] = useState({});
  const [users, setUsers] = useState([]);
  const [usersLoading, setUsersLoading] = useState(true);
  const [usersError, setUsersError] = useState('');
  const [usersNotice, setUsersNotice] = useState('');
  const [createForm, setCreateForm] = useState({
    email: '',
    full_name: '',
    role: 'viewer',
    password: '',
  });
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const [userDrafts, setUserDrafts] = useState({});
  const [userErrors, setUserErrors] = useState({});
  const [updatingUserId, setUpdatingUserId] = useState('');
  const requestSeqRef = useRef(0);
  const loadedRef = useRef(false);
  const usersSeqRef = useRef(0);

  const loadSettings = useCallback(async () => {
    if (!client || status !== 'active' || !canManage(profile?.role, 'viewSettings')) return;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    if (!loadedRef.current) {
      setLoading(true);
    }
    setLoadError('');
    try {
      const result = await client
        .from('settings')
        .select(
          'languages, callback_auto_enabled, callback_start, callback_end, callback_days, callback_max_attempts, callback_gap_minutes, callback_max_days_ahead, callback_default_time, sla_hours, merge_tickets_hours, missed_call_task, scoring, audio_mode, audio_archive_cap_mb, digest_enabled, digest_time, alert_email, alert_whatsapp, low_balance_amount, negative_grace, mask_pii',
        )
        .eq('id', 1)
        .maybeSingle();
      if (seq !== requestSeqRef.current) return;
      if (result?.error) throw new Error('load_failed');
      const row = result?.data;
      if (!row) throw new Error('load_failed');
      setForm(settingsFormFromRow(row));
      setSavedForm(settingsFormFromRow(row));
      loadedRef.current = true;
      setLoading(false);
    } catch {
      if (seq !== requestSeqRef.current) return;
      if (!loadedRef.current) {
        setForm(null);
        setLoading(false);
        setLoadError('Could not load settings. Try again.');
      }
    }
  }, [client, profile?.role, status]);

  useEffect(() => {
    if (status === 'active' && client && canManage(profile?.role, 'viewSettings')) {
      loadSettings();
    }
  }, [status, client, profile?.role, loadSettings]);

  const loadUsers = useCallback(async () => {
    if (!client || status !== 'active' || !canManage(profile?.role, 'manageUsers')) return;
    const seq = usersSeqRef.current + 1;
    usersSeqRef.current = seq;
    setUsersLoading(true);
    setUsersError('');
    try {
      const result = await invokeDashboardFunction(client, 'users-admin', { action: 'list' });
      if (seq !== usersSeqRef.current) return;
      if (!result || !result.ok) {
        const code =
          result && result.data && typeof result.data.error === 'string'
            ? result.data.error
            : '';
        setUsers([]);
        setUserDrafts({});
        setUsersError(usersErrorMessage(code));
        return;
      }
      const list =
        result.data && Array.isArray(result.data.users) ? result.data.users : null;
      if (list === null) {
        setUsers([]);
        setUserDrafts({});
        setUsersError(usersErrorMessage(''));
        return;
      }
      setUsers(list);
      setUserDrafts(buildUserDrafts(list));
    } catch {
      if (seq !== usersSeqRef.current) return;
      setUsers([]);
      setUserDrafts({});
      setUsersError(usersErrorMessage(''));
    } finally {
      if (seq === usersSeqRef.current) {
        setUsersLoading(false);
      }
    }
  }, [client, profile?.role, status]);

  useEffect(() => {
    if (status === 'active' && client && canManage(profile?.role, 'manageUsers')) {
      loadUsers();
    }
  }, [status, client, profile?.role, loadUsers]);

  useEffect(() => {
    return () => {
      requestSeqRef.current += 1;
      usersSeqRef.current += 1;
    };
  }, []);

  const updateField = (key, value) => {
    setForm((current) => (current ? { ...current, [key]: value } : current));
  };

  const updateSlaHours = (key, value) => {
    setForm((current) =>
      current
        ? { ...current, sla_hours: { ...(current.sla_hours || {}), [key]: value } }
        : current,
    );
  };

  const toggleCallbackDay = (dayIndex, checked) => {
    setForm((current) => {
      if (!current) return current;
      const currentDays = Array.isArray(current.callback_days) ? current.callback_days : [];
      const kept = checked
        ? [...currentDays, dayIndex]
        : currentDays.filter((day) => day !== dayIndex);
      const nextDays = Array.from(new Set(kept))
        .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
        .sort((a, b) => a - b);
      return { ...current, callback_days: nextDays };
    });
  };

  const updateScoringWeight = (key, value) => {
    setForm((current) =>
      current
        ? {
            ...current,
            scoring: {
              ...(current.scoring || {}),
              weights: { ...((current.scoring && current.scoring.weights) || {}), [key]: value },
            },
          }
        : current,
    );
  };

  const updateScoringBand = (key, value) => {
    setForm((current) =>
      current
        ? {
            ...current,
            scoring: {
              ...(current.scoring || {}),
              bands: { ...((current.scoring && current.scoring.bands) || {}), [key]: value },
            },
          }
        : current,
    );
  };

  const resetScoringToSeed = () => {
    setForm((current) => {
      if (!current) return current;
      const weights = {};
      for (const key of SCORING_WEIGHT_KEYS) {
        weights[key] = String(SCORING_SEED_WEIGHTS[key]);
      }
      const bands = {};
      for (const key of SCORING_BAND_KEYS) {
        bands[key] = String(SCORING_SEED_BANDS[key]);
      }
      return { ...current, scoring: { weights, bands } };
    });
  };

  const handleSaveSection = async (section, event) => {
    event.preventDefault();
    if (savingSection) return;
    if (!client || !canManage(profile?.role, 'manageSettings')) return;
    setSectionErrors((current) => ({ ...current, [section]: '' }));
    setSectionNotices((current) => ({ ...current, [section]: '' }));
    const value = validateSettingsForm(section, form);
    if (!value || value.ok !== true) {
      const message =
        value && typeof value.error === 'string' ? value.error : 'Check the form and try again.';
      setSectionErrors((current) => ({ ...current, [section]: message }));
      return;
    }
    setSavingSection(section);
    try {
      const result = await invokeDashboardFunction(client, 'settings-update', {
        patch: value.patch,
      });
      if (result && result.ok) {
        await loadSettings();
        setSectionNotices((current) => ({
          ...current,
          [section]: `${SECTION_NAMES[section] || 'Settings'} saved.`,
        }));
      } else {
        const code =
          result && result.data && typeof result.data.error === 'string'
            ? result.data.error
            : '';
        setSectionErrors((current) => ({ ...current, [section]: settingsErrorMessage(code) }));
      }
    } catch {
      setSectionErrors((current) => ({ ...current, [section]: settingsErrorMessage('') }));
    } finally {
      setSavingSection('');
    }
  };

  const updateUserDraft = (userId, key, value) => {
    setUserDrafts((current) => ({
      ...current,
      [userId]: {
        ...(current[userId] || { full_name: '', role: 'viewer', active: true }),
        [key]: value,
      },
    }));
  };

  const handleCreateUser = async (event) => {
    event.preventDefault();
    if (creating) return;
    if (!client || !canManage(profile?.role, 'manageUsers')) return;
    setCreateError('');
    setUsersNotice('');
    const check = validateCreateUserInput(createForm);
    if (!check.ok) {
      setCreateError(check.error);
      return;
    }
    setCreating(true);
    try {
      const result = await invokeDashboardFunction(client, 'users-admin', {
        action: 'create',
        email: check.value.email,
        full_name: check.value.full_name,
        role: check.value.role,
        active: true,
        password: check.value.password,
      });
      if (result && result.ok) {
        setCreateForm({ email: '', full_name: '', role: 'viewer', password: '' });
        setUsersNotice('User created.');
        await loadUsers();
      } else {
        const code =
          result && result.data && typeof result.data.error === 'string'
            ? result.data.error
            : '';
        setCreateError(usersErrorMessage(code));
      }
    } catch {
      setCreateError(usersErrorMessage(''));
    } finally {
      setCreateForm((current) => ({ ...current, password: '' }));
      setCreating(false);
    }
  };

  const handleUpdateUser = async (event, user) => {
    event.preventDefault();
    if (updatingUserId) return;
    if (!client || !canManage(profile?.role, 'manageUsers')) return;
    if (!user || typeof user.id !== 'string') return;
    setUsersNotice('');
    setUserErrors((current) => ({ ...current, [user.id]: '' }));
    const draft = userDrafts[user.id];
    if (!draft) return;
    const patch = {};
    const originalFullName = typeof user.full_name === 'string' ? user.full_name : '';
    const draftFullName = typeof draft.full_name === 'string' ? draft.full_name.trim() : '';
    if (draftFullName !== originalFullName.trim()) {
      patch.full_name = draftFullName === '' ? null : draftFullName;
    }
    if (draft.role !== user.role) {
      patch.role = draft.role;
    }
    if ((draft.active === true) !== (user.active === true)) {
      patch.active = draft.active === true;
    }
    if (Object.keys(patch).length === 0) {
      setUserErrors((current) => ({ ...current, [user.id]: 'No changes to save.' }));
      return;
    }
    if (typeof patch.full_name === 'string' && patch.full_name.length > 200) {
      setUserErrors((current) => ({
        ...current,
        [user.id]: 'Full name must be 200 characters or fewer.',
      }));
      return;
    }
    if ('role' in patch && !USER_ROLES.includes(patch.role)) {
      setUserErrors((current) => ({ ...current, [user.id]: 'Select a valid role.' }));
      return;
    }
    if ('active' in patch && typeof patch.active !== 'boolean') {
      setUserErrors((current) => ({ ...current, [user.id]: 'Active must be true or false.' }));
      return;
    }
    const isSelf = user.id === profile?.id;
    if (isSelf && ('role' in patch || 'active' in patch)) {
      setUserErrors((current) => ({
        ...current,
        [user.id]: 'Self-deactivation and demotion are refused.',
      }));
      return;
    }
    setUpdatingUserId(user.id);
    try {
      const result = await invokeDashboardFunction(client, 'users-admin', {
        action: 'update',
        user_id: user.id,
        patch,
      });
      if (result && result.ok) {
        setUsersNotice('User updated.');
        await loadUsers();
      } else {
        const code =
          result && result.data && typeof result.data.error === 'string'
            ? result.data.error
            : '';
        setUserErrors((current) => ({ ...current, [user.id]: usersErrorMessage(code) }));
      }
    } catch {
      setUserErrors((current) => ({ ...current, [user.id]: usersErrorMessage('') }));
    } finally {
      setUpdatingUserId('');
    }
  };

  const SECTION_FIELDS = {
    languages: ['languages'],
    callback: [
      'callback_auto_enabled',
      'callback_start',
      'callback_end',
      'callback_days',
      'callback_max_attempts',
      'callback_gap_minutes',
      'callback_max_days_ahead',
      'callback_default_time',
      'missed_call_task',
    ],
    sla: ['sla_hours'],
    merge: ['merge_tickets_hours'],
    scoring: ['scoring'],
    audio: ['audio_mode', 'audio_archive_cap_mb'],
    notifications: [
      'digest_enabled',
      'digest_time',
      'alert_email',
      'alert_whatsapp',
      'low_balance_amount',
      'negative_grace',
    ],
    pii: ['mask_pii'],
  };
  const sectionDirty = {};
  for (const key of Object.keys(SECTION_FIELDS)) {
    sectionDirty[key] =
      Boolean(form && savedForm) &&
      SECTION_FIELDS[key].some(
        (field) => JSON.stringify(form[field] ?? null) !== JSON.stringify(savedForm[field] ?? null),
      );
  }
  const anyDirty = Object.values(sectionDirty).some(Boolean);

  if (status !== 'active') {
    return (
      <main className="page">
        <p role="status" aria-live="polite">
          Checking session…
        </p>
      </main>
    );
  }

  const canViewSettings = canManage(profile?.role, 'viewSettings');
  const canEditSettings = canManage(profile?.role, 'manageSettings');
  const canManageUsers = canManage(profile?.role, 'manageUsers');

  if (!canViewSettings || !canEditSettings) {
    return (
      <main className="page">
        <header className="page-head">
          <div className="page-head-row">
            <div>
              <p className="eyebrow">Administration</p>
              <h1>Settings</h1>
            </div>
          </div>
          <p className="muted small">Times shown in IST.</p>
        </header>
        <p className="notice notice-warn">
          You are not authorised to view Settings. Settings are available to admins and managers
          only.
        </p>
      </main>
    );
  }

  return (
    <main className="page">
      <header className="page-head">
        <div className="page-head-row">
          <div>
            <p className="eyebrow">Administration</p>
            <h1>Settings</h1>
          </div>
          <span className="role-badge">
            {profile?.role === 'viewer' ? 'Viewer · read-only' : profile?.role || 'Staff'}
          </span>
        </div>
        <p className="page-subtitle">
          Manage staff access and the rules that shape callbacks, tickets, scoring, audio and
          privacy.
        </p>
        <p className="muted small">Times shown in IST.</p>
      </header>

      {anyDirty ? (
        <p className="notice notice-warn" role="status">
          Unsaved changes. Save each changed section before leaving this page.
        </p>
      ) : null}

      {loading ? (
        <p role="status" aria-live="polite">
          Loading settings…
        </p>
      ) : loadError ? (
        <div className="notice notice-error" role="alert">
          <p>{loadError}</p>
          <button type="button" className="btn" onClick={() => loadSettings()}>
            Retry
          </button>
        </div>
      ) : form ? (
        <div className="stack">
          <nav className="card stack" aria-label="Settings sections">
            <h2 className="section-title">Settings sections</h2>
            <div className="row wrap">
              <a href="#settings-languages">Languages</a>
              <a href="#settings-callback">Callback rules</a>
              <a href="#settings-sla">Due times</a>
              <a href="#settings-merge">Merging window</a>
              <a href="#settings-scoring">Scoring weights &amp; bands</a>
              <a href="#settings-audio">Audio</a>
              <a href="#settings-notifications">Notifications</a>
              <a href="#settings-pii">PII masking</a>
            </div>
          </nav>

          <section
            className="form-section stack"
            id="settings-users"
            aria-labelledby="settings-users-heading"
          >
            <div className="form-section-head">
              <div className="stack">
                <h2 id="settings-users-heading">Users & roles</h2>
                <p className="field-hint">
                  Deactivated users lose access immediately through the session guard and row-level
                  security.
                </p>
              </div>
            </div>
            {canManageUsers ? (
              <div className="stack">
                {usersNotice ? (
                  <p className="notice notice-ok" role="status">
                    {usersNotice}
                  </p>
                ) : null}
                <div className="form-section stack">
                  <div className="form-section-head">
                    <h3>Create user</h3>
                  </div>
                  <form className="stack" onSubmit={handleCreateUser} noValidate>
                    <div className="form-grid">
                      <div className="field">
                        <label className="label" htmlFor="new-user-email">
                          Email
                        </label>
                        <input
                          id="new-user-email"
                          className="input"
                          type="email"
                          value={createForm.email}
                          onChange={(event) =>
                            setCreateForm((current) => ({
                              ...current,
                              email: event.target.value,
                            }))
                          }
                        />
                      </div>
                      <div className="field">
                        <label className="label" htmlFor="new-user-full-name">
                          Full name
                        </label>
                        <input
                          id="new-user-full-name"
                          className="input"
                          type="text"
                          maxLength={200}
                          value={createForm.full_name}
                          onChange={(event) =>
                            setCreateForm((current) => ({
                              ...current,
                              full_name: event.target.value,
                            }))
                          }
                        />
                      </div>
                      <div className="field">
                        <label className="label" htmlFor="new-user-role">
                          Role
                        </label>
                        <select
                          id="new-user-role"
                          className="select"
                          value={createForm.role}
                          onChange={(event) =>
                            setCreateForm((current) => ({
                              ...current,
                              role: event.target.value,
                            }))
                          }
                        >
                          {USER_ROLES.map((role) => (
                            <option key={role} value={role}>
                              {ROLE_LABELS[role]}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="field">
                        <label className="label" htmlFor="new-user-password">
                          Initial password
                        </label>
                        <input
                          id="new-user-password"
                          className="input"
                          type="password"
                          autoComplete="off"
                          value={createForm.password}
                          aria-describedby="new-user-password-hint"
                          onChange={(event) =>
                            setCreateForm((current) => ({
                              ...current,
                              password: event.target.value,
                            }))
                          }
                        />
                      </div>
                    </div>
                    <p id="new-user-password-hint" className="field-hint">
                      Share this password out-of-band. It is never shown again, logged or stored.
                    </p>
                    {createError ? (
                      <p className="notice notice-error" role="alert">
                        {createError}
                      </p>
                    ) : null}
                    <div className="form-actions">
                      <button type="submit" className="btn btn-primary" disabled={creating}>
                        {creating ? 'Creating…' : 'Create user'}
                      </button>
                    </div>
                  </form>
                </div>

                <div className="stack">
                  <div className="row">
                    <h3>Users</h3>
                    <span className="count-badge">{users.length}</span>
                  </div>
                  {usersLoading ? (
                    <p role="status" aria-live="polite">
                      Loading users…
                    </p>
                  ) : usersError ? (
                    <div className="notice notice-error" role="alert">
                      <p>{usersError}</p>
                      <button type="button" className="btn" onClick={() => loadUsers()}>
                        Retry
                      </button>
                    </div>
                  ) : users.length === 0 ? (
                    <div className="empty-state">
                      <strong className="empty-state-title">No users yet.</strong>
                      <span>Create the first staff account above.</span>
                    </div>
                  ) : (
                    <>
                      <div
                        className="table-wrap"
                        tabIndex={0}
                        aria-label="Scrollable users table"
                      >
                        <table className="table">
                          <thead>
                            <tr>
                              <th scope="col">Email</th>
                              <th scope="col">Full name</th>
                              <th scope="col">Role</th>
                              <th scope="col">Active</th>
                              <th scope="col">Created (IST)</th>
                            </tr>
                          </thead>
                          <tbody>
                            {users.map((user) => (
                              <tr key={user.id}>
                                <td>{user.email || '—'}</td>
                                <td>{user.full_name || '—'}</td>
                                <td>
                                  <span className="pill">{user.role || '—'}</span>
                                </td>
                                <td>
                                  <span
                                    className={`pill ${user.active ? 'pill-resolved' : 'pill-closed'}`}
                                  >
                                    {user.active ? 'Active' : 'Inactive'}
                                  </span>
                                </td>
                                <td className="mono">{formatIst(user.created_at)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <div className="stack">
                        <h3>Update users</h3>
                        {users.map((user) => {
                          const isSelf = user.id === profile?.id;
                          const userDraft = userDrafts[user.id] || {
                            full_name: typeof user.full_name === 'string' ? user.full_name : '',
                            role: user.role,
                            active: user.active === true,
                          };
                          return (
                            <form
                              key={user.id}
                              className="form-section stack"
                              onSubmit={(event) => handleUpdateUser(event, user)}
                              noValidate
                            >
                              <div className="form-section-head">
                                <div className="stack">
                                  <h3>{user.email || 'User'}</h3>
                                  <p className="field-hint">
                                    Created {formatIst(user.created_at)}
                                  </p>
                                </div>
                                {isSelf ? <span className="pill">You</span> : null}
                              </div>
                              <div className="form-grid">
                                <div className="field">
                                  <label className="label" htmlFor={`user-full-name-${user.id}`}>
                                    Full name
                                  </label>
                                  <input
                                    id={`user-full-name-${user.id}`}
                                    className="input"
                                    type="text"
                                    maxLength={200}
                                    value={userDraft.full_name}
                                    onChange={(event) =>
                                      updateUserDraft(user.id, 'full_name', event.target.value)
                                    }
                                  />
                                </div>
                                <div className="field">
                                  <label className="label" htmlFor={`user-role-${user.id}`}>
                                    Role
                                  </label>
                                  <select
                                    id={`user-role-${user.id}`}
                                    className="select"
                                    value={userDraft.role}
                                    disabled={isSelf}
                                    onChange={(event) =>
                                      updateUserDraft(user.id, 'role', event.target.value)
                                    }
                                  >
                                    {USER_ROLES.map((role) => (
                                      <option key={role} value={role}>
                                        {ROLE_LABELS[role]}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                <div className="field">
                                  <label className="checkbox-row" htmlFor={`user-active-${user.id}`}>
                                    <input
                                      id={`user-active-${user.id}`}
                                      type="checkbox"
                                      checked={userDraft.active === true}
                                      disabled={isSelf}
                                      onChange={(event) =>
                                        updateUserDraft(user.id, 'active', event.target.checked)
                                      }
                                    />
                                    Active
                                  </label>
                                </div>
                              </div>
                              {isSelf ? (
                                <p className="field-hint">
                                  Self-deactivation and demotion are refused; your role and active
                                  status cannot be changed.
                                </p>
                              ) : null}
                              {userErrors[user.id] ? (
                                <p className="notice notice-error" role="alert">
                                  {userErrors[user.id]}
                                </p>
                              ) : null}
                              <div className="form-actions">
                                <button
                                  type="submit"
                                  className="btn btn-primary"
                                  disabled={updatingUserId !== ''}
                                >
                                  {updatingUserId === user.id ? 'Saving…' : 'Save user'}
                                </button>
                              </div>
                            </form>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              </div>
            ) : (
              <p className="notice notice-warn">User management is admin-only.</p>
            )}
          </section>

          <section
            className="form-section stack"
            id="settings-languages"
            aria-labelledby="settings-languages-heading"
          >
            <div className="form-section-head">
              <div className="stack">
                <h2 id="settings-languages-heading">Languages</h2>
                <p className="field-hint">
                  Comma-separated language names, trimmed and deduplicated on save. The agent
                  cannot go live until languages are named and speech tested in each.
                </p>
              </div>
            </div>
            <form
              className="stack"
              onSubmit={(event) => handleSaveSection('languages', event)}
              noValidate
            >
              <div className="field">
                <label className="label" htmlFor="settings-languages-input">
                  Language names
                </label>
                <textarea
                  id="settings-languages-input"
                  className="textarea"
                  value={form.languages}
                  aria-describedby="settings-languages-hint"
                  onChange={(event) => updateField('languages', event.target.value)}
                />
                <p id="settings-languages-hint" className="field-hint">
                  Example: Telugu, Hindi, English
                </p>
              </div>
              {sectionErrors.languages ? (
                <p className="notice notice-error" role="alert">
                  {sectionErrors.languages}
                </p>
              ) : null}
              {sectionNotices.languages ? (
                <p className="notice notice-ok" role="status">
                  {sectionNotices.languages}
                </p>
              ) : null}
              <div className="form-actions">
                <button type="submit" className="btn btn-primary" disabled={savingSection !== '' || !sectionDirty[section]}>
                  {savingSection === 'languages' ? 'Saving…' : 'Save Languages'}
                </button>
              </div>
            </form>
          </section>

          <section
            className="form-section stack"
            id="settings-callback"
            aria-labelledby="settings-callback-heading"
          >
            <div className="form-section-head">
              <div className="stack">
                <h2 id="settings-callback-heading">Callback rules</h2>
                <p className="field-hint">
                  Default off. Automatic callbacks are delivered in Phase 7 and callbacks stay
                  manual tasks by default. Enabling auto requires a start time, end time, at least
                  one day, maximum attempts, gap minutes and maximum days ahead. Times are shown in
                  IST.
                </p>
              </div>
            </div>
            <form
              className="stack"
              onSubmit={(event) => handleSaveSection('callback', event)}
              noValidate
            >
              <div className="field">
                <label className="checkbox-row" htmlFor="settings-callback-auto">
                  <input
                    id="settings-callback-auto"
                    type="checkbox"
                    checked={Boolean(form.callback_auto_enabled)}
                    aria-describedby="settings-callback-auto-hint"
                    onChange={(event) =>
                      updateField('callback_auto_enabled', event.target.checked)
                    }
                  />
                  Enable automatic callbacks
                </label>
                <p id="settings-callback-auto-hint" className="field-hint">
                  Automatic callbacks are delivered in Phase 7. Callbacks stay manual tasks by
                  default until enabled here.
                </p>
              </div>
              <div className="form-grid">
                <div className="field">
                  <label className="label" htmlFor="settings-callback-start">
                    Callback start time
                  </label>
                  <input
                    id="settings-callback-start"
                    className="input"
                    type="time"
                    value={form.callback_start}
                    onChange={(event) => updateField('callback_start', event.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="label" htmlFor="settings-callback-end">
                    Callback end time
                  </label>
                  <input
                    id="settings-callback-end"
                    className="input"
                    type="time"
                    value={form.callback_end}
                    onChange={(event) => updateField('callback_end', event.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="label" htmlFor="settings-callback-default-time">
                    Default callback time
                  </label>
                  <input
                    id="settings-callback-default-time"
                    className="input"
                    type="time"
                    value={form.callback_default_time}
                    onChange={(event) => updateField('callback_default_time', event.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="label" htmlFor="settings-callback-max-attempts">
                    Maximum attempts
                  </label>
                  <input
                    id="settings-callback-max-attempts"
                    className="input"
                    type="number"
                    min="1"
                    max="10"
                    step="1"
                    value={form.callback_max_attempts}
                    onChange={(event) => updateField('callback_max_attempts', event.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="label" htmlFor="settings-callback-gap-minutes">
                    Gap between attempts (minutes)
                  </label>
                  <input
                    id="settings-callback-gap-minutes"
                    className="input"
                    type="number"
                    min="1"
                    max="1440"
                    step="1"
                    value={form.callback_gap_minutes}
                    onChange={(event) => updateField('callback_gap_minutes', event.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="label" htmlFor="settings-callback-max-days-ahead">
                    Maximum days ahead
                  </label>
                  <input
                    id="settings-callback-max-days-ahead"
                    className="input"
                    type="number"
                    min="1"
                    max="60"
                    step="1"
                    value={form.callback_max_days_ahead}
                    onChange={(event) =>
                      updateField('callback_max_days_ahead', event.target.value)
                    }
                  />
                </div>
              </div>
              <div className="field">
                <span className="label" id="settings-callback-days-label">
                  Callback days
                </span>
                <div
                  className="row wrap"
                  role="group"
                  aria-labelledby="settings-callback-days-label"
                >
                  {DAY_LABELS.map((dayLabel, dayIndex) => (
                    <label
                      key={dayLabel}
                      className="checkbox-row"
                      htmlFor={`settings-callback-day-${dayIndex}`}
                    >
                      <input
                        id={`settings-callback-day-${dayIndex}`}
                        type="checkbox"
                        checked={
                          (Array.isArray(form.callback_days) ? form.callback_days : []).includes(
                            dayIndex,
                          )
                        }
                        onChange={(event) =>
                          toggleCallbackDay(dayIndex, event.target.checked)
                        }
                      />
                      {dayLabel}
                    </label>
                  ))}
                </div>
              </div>
              <div className="field">
                <label className="checkbox-row" htmlFor="settings-missed-call-task">
                  <input
                    id="settings-missed-call-task"
                    type="checkbox"
                    checked={Boolean(form.missed_call_task)}
                    onChange={(event) => updateField('missed_call_task', event.target.checked)}
                  />
                  Create a missed-call task when a call is abandoned
                </label>
              </div>
              {sectionErrors.callback ? (
                <p className="notice notice-error" role="alert">
                  {sectionErrors.callback}
                </p>
              ) : null}
              {sectionNotices.callback ? (
                <p className="notice notice-ok" role="status">
                  {sectionNotices.callback}
                </p>
              ) : null}
              <div className="form-actions">
                <button type="submit" className="btn btn-primary" disabled={savingSection !== '' || !sectionDirty[section]}>
                  {savingSection === 'callback' ? 'Saving…' : 'Save Callback rules'}
                </button>
              </div>
            </form>
          </section>

          <section
            className="form-section stack"
            id="settings-sla"
            aria-labelledby="settings-sla-heading"
          >
            <div className="form-section-head">
              <div className="stack">
                <h2 id="settings-sla-heading">Due times</h2>
                <p className="field-hint">
                  Enter hours for each priority, or leave a field blank for not set. Due times are
                  set only when configured.
                </p>
              </div>
            </div>
            <form
              className="stack"
              onSubmit={(event) => handleSaveSection('sla', event)}
              noValidate
            >
              <div className="form-grid">
                {SLA_PRIORITY_KEYS.map((priority) => (
                  <div className="field" key={priority}>
                    <label className="label" htmlFor={`settings-sla-${priority}`}>
                      {SLA_PRIORITY_LABELS[priority]} (hours)
                    </label>
                    <input
                      id={`settings-sla-${priority}`}
                      className="input"
                      type="number"
                      min="0"
                      max="720"
                      step="any"
                      value={(form.sla_hours && form.sla_hours[priority]) ?? ''}
                      onChange={(event) => updateSlaHours(priority, event.target.value)}
                    />
                  </div>
                ))}
              </div>
              {sectionErrors.sla ? (
                <p className="notice notice-error" role="alert">
                  {sectionErrors.sla}
                </p>
              ) : null}
              {sectionNotices.sla ? (
                <p className="notice notice-ok" role="status">
                  {sectionNotices.sla}
                </p>
              ) : null}
              <div className="form-actions">
                <button type="submit" className="btn btn-primary" disabled={savingSection !== '' || !sectionDirty[section]}>
                  {savingSection === 'sla' ? 'Saving…' : 'Save Due times'}
                </button>
              </div>
            </form>
          </section>

          <section
            className="form-section stack"
            id="settings-merge"
            aria-labelledby="settings-merge-heading"
          >
            <div className="form-section-head">
              <div className="stack">
                <h2 id="settings-merge-heading">Merging window</h2>
                <p className="field-hint">
                  Leave blank to turn off ticket merging. Whole hours from 1 to 720.
                </p>
              </div>
            </div>
            <form
              className="stack"
              onSubmit={(event) => handleSaveSection('merge', event)}
              noValidate
            >
              <div className="field">
                <label className="label" htmlFor="settings-merge-hours">
                  Merging window (hours)
                </label>
                <input
                  id="settings-merge-hours"
                  className="input"
                  type="number"
                  min="1"
                  max="720"
                  step="1"
                  value={form.merge_tickets_hours}
                  onChange={(event) => updateField('merge_tickets_hours', event.target.value)}
                />
              </div>
              {sectionErrors.merge ? (
                <p className="notice notice-error" role="alert">
                  {sectionErrors.merge}
                </p>
              ) : null}
              {sectionNotices.merge ? (
                <p className="notice notice-ok" role="status">
                  {sectionNotices.merge}
                </p>
              ) : null}
              <div className="form-actions">
                <button type="submit" className="btn btn-primary" disabled={savingSection !== '' || !sectionDirty[section]}>
                  {savingSection === 'merge' ? 'Saving…' : 'Save Merging window'}
                </button>
              </div>
            </form>
          </section>

          <section
            className="form-section stack"
            id="settings-scoring"
            aria-labelledby="settings-scoring-heading"
          >
            <div className="form-section-head">
              <div className="stack">
                <h2 id="settings-scoring-heading">Scoring weights &amp; bands</h2>
                <p className="field-hint">
                  Scores run from 0 to 100. Spam and do-not-call calls are forced closed at 0. Bands
                  must be ordered closed ≤ cold minimum ≤ warm minimum ≤ hot minimum.
                </p>
              </div>
            </div>
            <form
              className="stack"
              onSubmit={(event) => handleSaveSection('scoring', event)}
              noValidate
            >
              <div className="row">
                <h3>Weights</h3>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={resetScoringToSeed}
                  disabled={savingSection !== ''}
                >
                  Reset scoring to seed values
                </button>
              </div>
              <div className="form-grid">
                {SCORING_WEIGHT_KEYS.map((key) => (
                  <div className="field" key={key}>
                    <label className="label" htmlFor={`settings-weight-${key}`}>
                      {SCORING_WEIGHT_LABELS[key]}
                    </label>
                    <input
                      id={`settings-weight-${key}`}
                      className="input"
                      type="number"
                      min="0"
                      max="100"
                      step="any"
                      value={(form.scoring && form.scoring.weights && form.scoring.weights[key]) ?? ''}
                      onChange={(event) => updateScoringWeight(key, event.target.value)}
                    />
                  </div>
                ))}
              </div>
              <h3>Bands</h3>
              <div className="form-grid">
                {SCORING_BAND_KEYS.map((key) => (
                  <div className="field" key={key}>
                    <label className="label" htmlFor={`settings-band-${key}`}>
                      {SCORING_BAND_LABELS[key]}
                    </label>
                    <input
                      id={`settings-band-${key}`}
                      className="input"
                      type="number"
                      min="0"
                      max="100"
                      step="any"
                      value={(form.scoring && form.scoring.bands && form.scoring.bands[key]) ?? ''}
                      onChange={(event) => updateScoringBand(key, event.target.value)}
                    />
                  </div>
                ))}
              </div>
              {sectionErrors.scoring ? (
                <p className="notice notice-error" role="alert">
                  {sectionErrors.scoring}
                </p>
              ) : null}
              {sectionNotices.scoring ? (
                <p className="notice notice-ok" role="status">
                  {sectionNotices.scoring}
                </p>
              ) : null}
              <div className="form-actions">
                <button type="submit" className="btn btn-primary" disabled={savingSection !== '' || !sectionDirty[section]}>
                  {savingSection === 'scoring' ? 'Saving…' : 'Save Scoring weights & bands'}
                </button>
              </div>
            </form>
          </section>

          <section
            className="form-section stack"
            id="settings-audio"
            aria-labelledby="settings-audio-heading"
          >
            <div className="form-section-head">
              <div className="stack">
                <h2 id="settings-audio-heading">Audio</h2>
                <p className="field-hint">
                  On-demand audio stores nothing. Audio archive and eviction jobs are delivered in
                  Phase 8. The free plan has 1 GB of storage; archiving all calls is unsuitable for
                  the free plan.
                </p>
              </div>
            </div>
            <form
              className="stack"
              onSubmit={(event) => handleSaveSection('audio', event)}
              noValidate
            >
              <div className="field">
                <label className="label" htmlFor="settings-audio-mode">
                  Audio mode
                </label>
                <select
                  id="settings-audio-mode"
                  className="select"
                  value={form.audio_mode}
                  aria-describedby="settings-audio-mode-hint"
                  onChange={(event) => updateField('audio_mode', event.target.value)}
                >
                  <option value="">Select audio mode</option>
                  {AUDIO_MODES.map((mode) => (
                    <option key={mode} value={mode}>
                      {AUDIO_MODE_LABELS[mode]}
                    </option>
                  ))}
                </select>
                <p id="settings-audio-mode-hint" className="field-hint">
                  Default is on demand, which stores nothing. Flagged calls only archives flagged
                  calls within the cap.
                </p>
              </div>
              {form.audio_mode === 'all' ? (
                <p className="notice notice-warn">
                  Archiving every call can fill the free-plan 1 GB storage quickly. Choose on demand
                  or flagged calls only unless storage is monitored.
                </p>
              ) : null}
              <div className="field">
                <label className="label" htmlFor="settings-audio-cap">
                  Audio archive cap (MB)
                </label>
                <input
                  id="settings-audio-cap"
                  className="input"
                  type="number"
                  min="50"
                  max="1024"
                  step="1"
                  value={form.audio_archive_cap_mb}
                  onChange={(event) => updateField('audio_archive_cap_mb', event.target.value)}
                />
                <p className="field-hint">Whole number from 50 to 1024 MB.</p>
              </div>
              {sectionErrors.audio ? (
                <p className="notice notice-error" role="alert">
                  {sectionErrors.audio}
                </p>
              ) : null}
              {sectionNotices.audio ? (
                <p className="notice notice-ok" role="status">
                  {sectionNotices.audio}
                </p>
              ) : null}
              <div className="form-actions">
                <button type="submit" className="btn btn-primary" disabled={savingSection !== '' || !sectionDirty[section]}>
                  {savingSection === 'audio' ? 'Saving…' : 'Save Audio'}
                </button>
              </div>
            </form>
          </section>

          <section
            className="form-section stack"
            id="settings-notifications"
            aria-labelledby="settings-notifications-heading"
          >
            <div className="form-section-head">
              <div className="stack">
                <h2 id="settings-notifications-heading">Notifications</h2>
                <p className="field-hint">
                  Notification delivery (Resend email and daily digest) is wired in Phase 8; saving
                  here only stores these settings and nothing is sent from this screen.
                </p>
              </div>
            </div>
            <form
              className="stack"
              onSubmit={(event) => handleSaveSection('notifications', event)}
              noValidate
            >
              <div className="field">
                <label className="checkbox-row" htmlFor="settings-digest-enabled">
                  <input
                    id="settings-digest-enabled"
                    type="checkbox"
                    checked={Boolean(form.digest_enabled)}
                    onChange={(event) => updateField('digest_enabled', event.target.checked)}
                  />
                  Enable daily digest
                </label>
              </div>
              <div className="form-grid">
                <div className="field">
                  <label className="label" htmlFor="settings-digest-time">
                    Digest time
                  </label>
                  <input
                    id="settings-digest-time"
                    className="input"
                    type="time"
                    value={form.digest_time}
                    onChange={(event) => updateField('digest_time', event.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="label" htmlFor="settings-alert-email">
                    Alert email
                  </label>
                  <input
                    id="settings-alert-email"
                    className="input"
                    type="email"
                    value={form.alert_email}
                    onChange={(event) => updateField('alert_email', event.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="label" htmlFor="settings-alert-whatsapp">
                    Alert WhatsApp
                  </label>
                  <input
                    id="settings-alert-whatsapp"
                    className="input"
                    type="text"
                    value={form.alert_whatsapp}
                    onChange={(event) => updateField('alert_whatsapp', event.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="label" htmlFor="settings-low-balance">
                    Low balance alert amount (INR)
                  </label>
                  <input
                    id="settings-low-balance"
                    className="input"
                    type="number"
                    min="0"
                    max="9999999"
                    step="any"
                    value={form.low_balance_amount}
                    onChange={(event) => updateField('low_balance_amount', event.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="label" htmlFor="settings-negative-grace">
                    Negative balance grace (INR)
                  </label>
                  <input
                    id="settings-negative-grace"
                    className="input"
                    type="number"
                    min="0"
                    max="9999999"
                    step="any"
                    value={form.negative_grace}
                    onChange={(event) => updateField('negative_grace', event.target.value)}
                  />
                </div>
              </div>
              {sectionErrors.notifications ? (
                <p className="notice notice-error" role="alert">
                  {sectionErrors.notifications}
                </p>
              ) : null}
              {sectionNotices.notifications ? (
                <p className="notice notice-ok" role="status">
                  {sectionNotices.notifications}
                </p>
              ) : null}
              <div className="form-actions">
                <button type="submit" className="btn btn-primary" disabled={savingSection !== '' || !sectionDirty[section]}>
                  {savingSection === 'notifications' ? 'Saving…' : 'Save Notifications'}
                </button>
              </div>
            </form>
          </section>

          <section
            className="form-section stack"
            id="settings-pii"
            aria-labelledby="settings-pii-heading"
          >
            <div className="form-section-head">
              <div className="stack">
                <h2 id="settings-pii-heading">PII masking</h2>
                <p className="field-hint">
                  Default on. When enabled, transcripts are masked before saving; audio is not
                  masked.
                </p>
              </div>
            </div>
            <form
              className="stack"
              onSubmit={(event) => handleSaveSection('pii', event)}
              noValidate
            >
              <div className="field">
                <label className="checkbox-row" htmlFor="settings-mask-pii">
                  <input
                    id="settings-mask-pii"
                    type="checkbox"
                    checked={form.mask_pii !== false}
                    aria-describedby="settings-mask-pii-hint"
                    onChange={(event) => updateField('mask_pii', event.target.checked)}
                  />
                  Mask PII in transcripts (default on)
                </label>
                <p id="settings-mask-pii-hint" className="field-hint">
                  Transcripts are masked before saving; audio is not masked.
                </p>
              </div>
              {sectionErrors.pii ? (
                <p className="notice notice-error" role="alert">
                  {sectionErrors.pii}
                </p>
              ) : null}
              {sectionNotices.pii ? (
                <p className="notice notice-ok" role="status">
                  {sectionNotices.pii}
                </p>
              ) : null}
              <div className="form-actions">
                <button type="submit" className="btn btn-primary" disabled={savingSection !== '' || !sectionDirty[section]}>
                  {savingSection === 'pii' ? 'Saving…' : 'Save PII masking'}
                </button>
              </div>
            </form>
          </section>

          <section
            className="form-section stack settings-danger-zone"
            id="settings-danger"
            aria-labelledby="settings-danger-heading"
          >
            <div className="form-section-head">
              <div className="stack">
                <h2 id="settings-danger-heading">Dangerous actions</h2>
                <p className="field-hint">
                  Irreversible or high-impact actions are kept separate from routine settings.
                  They require a reason and are recorded in the audit log where applicable.
                </p>
              </div>
            </div>
            <div className="notice notice-warn">
              Pausing the phone line is performed in the AI agent screen. Erasing a contact and
              their personal data is performed from the Contacts profile with an explicit DPDP
              confirmation. Deactivating a staff account is performed in Users &amp; roles above.
            </div>
            <div className="row wrap">
              <a className="btn btn-secondary btn-sm" href="/agent">
                Open AI agent controls
              </a>
              <a className="btn btn-secondary btn-sm" href="/contacts">
                Open Contacts
              </a>
              <a className="btn btn-secondary btn-sm" href="/followups">
                Open transfer controls
              </a>
            </div>
          </section>
        </div>
      ) : null}
    </main>
  );
}
