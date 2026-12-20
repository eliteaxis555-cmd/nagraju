'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useDashboardSession } from '../../lib/session-context.jsx';
import { invokeDashboardFunction } from '../../lib/edge-client.mjs';
import { canManage } from '../../lib/admin-capabilities.mjs';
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

export default function SettingsPage() {
  const { client, profile, status } = useDashboardSession();
  const [form, setForm] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [savingSection, setSavingSection] = useState('');
  const [sectionErrors, setSectionErrors] = useState({});
  const [sectionNotices, setSectionNotices] = useState({});
  const requestSeqRef = useRef(0);
  const loadedRef = useRef(false);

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

  useEffect(() => {
    return () => {
      requestSeqRef.current += 1;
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
                <button type="submit" className="btn btn-primary" disabled={savingSection !== ''}>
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
                <button type="submit" className="btn btn-primary" disabled={savingSection !== ''}>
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
                <button type="submit" className="btn btn-primary" disabled={savingSection !== ''}>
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
                <button type="submit" className="btn btn-primary" disabled={savingSection !== ''}>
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
                <button type="submit" className="btn btn-primary" disabled={savingSection !== ''}>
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
                <button type="submit" className="btn btn-primary" disabled={savingSection !== ''}>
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
                <button type="submit" className="btn btn-primary" disabled={savingSection !== ''}>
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
                <button type="submit" className="btn btn-primary" disabled={savingSection !== ''}>
                  {savingSection === 'pii' ? 'Saving…' : 'Save PII masking'}
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}
    </main>
  );
}
