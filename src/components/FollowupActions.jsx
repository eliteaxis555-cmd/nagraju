'use client';

import { useEffect, useState } from 'react';
import { invokeDashboardFunction } from '../lib/edge-client.mjs';
import { CALL_OUTCOMES } from '../lib/calls.mjs';
import {
  FOLLOWUP_ACTION_LABELS,
  canActOnFollowups,
  validateSnoozeMinutes,
  setTimeInputToIsoUtc,
  validateCloseNote,
  buildFollowupUpdateBody,
  buildFollowupCallBody,
  mapFollowupActionError,
  callbackGateStatus,
  followupModeNote,
} from '../lib/followups.mjs';

const UUID_RE =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export default function FollowupActions({
  client,
  profile,
  followup,
  settings,
  profiles,
  onChanged,
}) {
  const role = profile?.role;
  const followupId = followup && typeof followup.id === 'string' ? followup.id.trim() : '';
  if (!canActOnFollowups(role) || !UUID_RE.test(followupId)) return null;
  return (
    <FollowupActionsInner
      client={client}
      profile={profile}
      followup={followup}
      followupId={followupId}
      settings={settings}
      profiles={profiles}
      onChanged={onChanged}
    />
  );
}

function FollowupActionsInner({
  followup,
  followupId,
  client,
  settings,
  profiles,
  onChanged,
}) {
  const hasSettingsProp = settings !== null && settings !== undefined;
  const hasProfilesProp = profiles !== null && profiles !== undefined;

  const [loadedSettings, setLoadedSettings] = useState(null);
  const [loadedProfiles, setLoadedProfiles] = useState(null);
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [snoozeMinutes, setSnoozeMinutes] = useState('15');
  const [setTimeValue, setSetTimeValue] = useState('');
  const [assignedTo, setAssignedTo] = useState(followup.assigned_to || '');
  const [closeNote, setCloseNote] = useState('');
  const [confirmCall, setConfirmCall] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);

  const [resultChoice, setResultChoice] = useState('');
  const [resultOutcome, setResultOutcome] = useState('');
  const [resultNote, setResultNote] = useState('');

  useEffect(() => {
    if (hasSettingsProp || !client) return undefined;
    let cancelled = false;
    const loadGate = async () => {
      try {
        const result = await client
          .from('settings')
          .select('callback_auto_enabled, callback_start, callback_end, callback_days, callback_max_attempts, callback_gap_minutes, callback_max_days_ahead')
          .eq('id', 1)
          .maybeSingle();
        if (cancelled) return;
        if (!result?.error && result?.data) setLoadedSettings(result.data);
      } catch {
        // Keep the manual-default notice when the gate read fails.
      }
    };
    loadGate();
    return () => {
      cancelled = true;
    };
  }, [client, hasSettingsProp]);

  useEffect(() => {
    if (hasProfilesProp || !client) return undefined;
    let cancelled = false;
    const loadProfiles = async () => {
      try {
        const result = await client
          .from('profiles')
          .select('id, full_name, role, active')
          .eq('active', true)
          .order('full_name', { ascending: true });
        if (cancelled) return;
        if (!result?.error && Array.isArray(result?.data)) setLoadedProfiles(result.data);
      } catch {
        if (!cancelled) setLoadedProfiles([]);
      }
    };
    loadProfiles();
    return () => {
      cancelled = true;
    };
  }, [client, hasProfilesProp]);

  const gateSettings = hasSettingsProp ? settings : loadedSettings || {};
  const gate = callbackGateStatus(gateSettings);
  const profileSource = hasProfilesProp ? profiles : loadedProfiles;
  const activeProfiles = Array.isArray(profileSource)
    ? profileSource.filter((row) => row && row.active === true)
    : [];
  const busy = saving !== '';
  const idPrefix = `followup-actions-${followupId}`;

  const applyResult = async (result, successMessage) => {
    if (result && result.ok) {
      setSuccess(successMessage);
      setError('');
      if (typeof onChanged === 'function') {
        try {
          await onChanged();
        } catch {
          // Reload failures surface in the parent view.
        }
      }
      return true;
    }
    const code =
      result && result.data && typeof result.data.error === 'string' ? result.data.error : '';
    setSuccess('');
    setError(mapFollowupActionError(code));
    return false;
  };

  const performCall = async (actionName, body, successMessage) => {
    if (busy) return false;
    setError('');
    setSuccess('');
    if (!body) {
      setError(mapFollowupActionError('invalid_payload'));
      return false;
    }
    setSaving(actionName);
    try {
      const result = await invokeDashboardFunction(client, 'followups-call', body);
      return await applyResult(result, successMessage);
    } catch {
      setSuccess('');
      setError(mapFollowupActionError('network_error'));
      return false;
    } finally {
      setSaving('');
    }
  };

  const performUpdate = async (actionName, body, successMessage) => {
    if (busy) return false;
    setError('');
    setSuccess('');
    if (!body) {
      setError(mapFollowupActionError('invalid_payload'));
      return false;
    }
    setSaving(actionName);
    try {
      const result = await invokeDashboardFunction(client, 'followups-update', body);
      return await applyResult(result, successMessage);
    } catch {
      setSuccess('');
      setError(mapFollowupActionError('network_error'));
      return false;
    } finally {
      setSaving('');
    }
  };

  const handleCallNow = async () => {
    if (!confirmCall) return;
    const body = buildFollowupCallBody(followupId, 'call_now');
    const label = FOLLOWUP_ACTION_LABELS.call_now;
    const ok = await performCall('call_now', body, `${label} request sent.`);
    if (ok) setConfirmCall(false);
  };

  const handleSnooze = async () => {
    const check = validateSnoozeMinutes(snoozeMinutes);
    if (!check.ok) {
      setSuccess('');
      setError(mapFollowupActionError('invalid_minutes'));
      return;
    }
    const body = buildFollowupUpdateBody(followupId, 'snooze', { minutes: check.minutes });
    await performUpdate('snooze', body, 'Follow-up snoozed.');
  };

  const handleSetTime = async () => {
    const converted = setTimeInputToIsoUtc(setTimeValue);
    if (!converted.ok) {
      setSuccess('');
      setError(mapFollowupActionError('invalid_time'));
      return;
    }
    const body = buildFollowupUpdateBody(followupId, 'set_time', { due_at: converted.iso });
    const ok = await performUpdate('set_time', body, 'Follow-up time updated.');
    if (ok) setSetTimeValue('');
  };

  const handleReassign = async () => {
    const body = buildFollowupUpdateBody(followupId, 'reassign', {
      assigned_to: assignedTo === '' ? null : assignedTo,
    });
    await performUpdate('reassign', body, 'Follow-up reassigned.');
  };

  const handleClose = async () => {
    if (!confirmClose) return;
    const noteCheck = validateCloseNote(closeNote);
    if (!noteCheck.ok) {
      setSuccess('');
      setError(mapFollowupActionError('invalid_note'));
      return;
    }
    const payload = noteCheck.note === null ? {} : { note: noteCheck.note };
    const body = buildFollowupUpdateBody(followupId, 'close', payload);
    const ok = await performUpdate('close', body, 'Follow-up closed.');
    if (ok) {
      setConfirmClose(false);
      setCloseNote('');
    }
  };

  const handleRecordResult = async () => {
    if (resultChoice !== 'connected' && resultChoice !== 'not_connected') return;
    const connected = resultChoice === 'connected';
    const extras = { connected };
    if (connected && resultOutcome !== '') extras.outcome = resultOutcome;
    if (resultNote.trim() !== '') extras.note = resultNote;
    const body = buildFollowupCallBody(followupId, 'record_result', extras);
    const message = connected
      ? 'Connected callback result recorded.'
      : 'Not connected callback result recorded.';
    const ok = await performCall('record_result', body, message);
    if (ok) {
      setResultChoice('');
      setResultOutcome('');
      setResultNote('');
    }
  };

  const canRecordResult = followup.kind === 'callback' && followup.status === 'dialing';

  return (
    <div className="stack" data-followup-actions={followupId}>
      {!gate.gateOpen ? (
        <p className="notice notice-warn small">{followupModeNote(gateSettings)}</p>
      ) : null}

      <p className="muted small">
        Automatic retries happen only when the provider dispatch fails. Once a call is placed,
        staff record Connected or Not connected; there is no automatic outbound result callback.
      </p>

      {error ? (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      ) : null}
      {success ? (
        <p className="notice notice-ok" role="status">
          {success}
        </p>
      ) : null}

      <div className="stack">
        <div className="field">
          <label className="checkbox-row" htmlFor={`${idPrefix}-call-confirm`}>
            <input
              id={`${idPrefix}-call-confirm`}
              type="checkbox"
              checked={confirmCall}
              disabled={busy}
              onChange={(event) => setConfirmCall(event.target.checked)}
            />
            Place an outbound callback call now?
          </label>
          <div className="inline-actions">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={busy || !confirmCall}
              onClick={handleCallNow}
            >
              {FOLLOWUP_ACTION_LABELS.call_now}
            </button>
          </div>
        </div>

        <div className="field">
          <label className="label" htmlFor={`${idPrefix}-snooze-minutes`}>
            Snooze minutes
          </label>
          <div className="inline-actions">
            <input
              id={`${idPrefix}-snooze-minutes`}
              className="input"
              type="number"
              min="1"
              max="1440"
              step="1"
              value={snoozeMinutes}
              disabled={busy}
              onChange={(event) => setSnoozeMinutes(event.target.value)}
            />
            {['15', '30', '60'].map((minutes) => (
              <button
                key={minutes}
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={busy}
                onClick={() => setSnoozeMinutes(minutes)}
              >
                {minutes} min
              </button>
            ))}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={busy}
              onClick={handleSnooze}
            >
              {FOLLOWUP_ACTION_LABELS.snooze}
            </button>
          </div>
        </div>

        <div className="field">
          <label className="label" htmlFor={`${idPrefix}-set-time`}>
            Set time (IST)
          </label>
          <div className="inline-actions">
            <input
              id={`${idPrefix}-set-time`}
              className="input"
              type="datetime-local"
              value={setTimeValue}
              disabled={busy}
              onChange={(event) => setSetTimeValue(event.target.value)}
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={busy}
              onClick={handleSetTime}
            >
              {FOLLOWUP_ACTION_LABELS.set_time}
            </button>
          </div>
        </div>

        <div className="field">
          <label className="label" htmlFor={`${idPrefix}-assignee`}>
            Reassign to
          </label>
          <div className="inline-actions">
            <select
              id={`${idPrefix}-assignee`}
              className="select"
              value={assignedTo}
              disabled={busy}
              onChange={(event) => setAssignedTo(event.target.value)}
            >
              <option value="">Unassigned</option>
              {activeProfiles.map((profileRow) => (
                <option key={profileRow.id} value={profileRow.id}>
                  {profileRow.full_name || profileRow.role || profileRow.id}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={busy}
              onClick={handleReassign}
            >
              {FOLLOWUP_ACTION_LABELS.reassign}
            </button>
          </div>
        </div>

        <div className="field">
          <label className="label" htmlFor={`${idPrefix}-close-note`}>
            Close note (optional)
          </label>
          <textarea
            id={`${idPrefix}-close-note`}
            className="textarea"
            rows="2"
            maxLength={500}
            value={closeNote}
            disabled={busy}
            onChange={(event) => setCloseNote(event.target.value)}
          />
          <label className="checkbox-row" htmlFor={`${idPrefix}-close-confirm`}>
            <input
              id={`${idPrefix}-close-confirm`}
              type="checkbox"
              checked={confirmClose}
              disabled={busy}
              onChange={(event) => setConfirmClose(event.target.checked)}
            />
            Close as done?
          </label>
          <div className="inline-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={busy || !confirmClose}
              onClick={handleClose}
            >
              {FOLLOWUP_ACTION_LABELS.close}
            </button>
          </div>
        </div>
      </div>

      {canRecordResult ? (
        <div
          className="card stack"
          role="group"
          aria-labelledby={`${idPrefix}-result-label`}
        >
          <p className="label" id={`${idPrefix}-result-label`}>
            Record callback result
          </p>
          <div className="inline-actions">
            <button
              type="button"
              className={`btn btn-sm ${resultChoice === 'connected' ? 'btn-primary' : 'btn-secondary'}`}
              aria-pressed={resultChoice === 'connected'}
              disabled={busy}
              onClick={() => setResultChoice('connected')}
            >
              Connected
            </button>
            <button
              type="button"
              className={`btn btn-sm ${resultChoice === 'not_connected' ? 'btn-primary' : 'btn-secondary'}`}
              aria-pressed={resultChoice === 'not_connected'}
              disabled={busy}
              onClick={() => {
                setResultChoice('not_connected');
                setResultOutcome('');
              }}
            >
              Not connected
            </button>
          </div>
          {resultChoice === 'connected' ? (
            <div className="field">
              <label className="label" htmlFor={`${idPrefix}-result-outcome`}>
                Outcome
              </label>
              <select
                id={`${idPrefix}-result-outcome`}
                className="select"
                value={resultOutcome}
                disabled={busy}
                onChange={(event) => setResultOutcome(event.target.value)}
              >
                <option value="">No outcome selected</option>
                {CALL_OUTCOMES.map((outcome) => (
                  <option key={outcome} value={outcome}>
                    {outcome}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          {resultChoice !== '' ? (
            <div className="field">
              <label className="label" htmlFor={`${idPrefix}-result-note`}>
                Result note (optional)
              </label>
              <textarea
                id={`${idPrefix}-result-note`}
                className="textarea"
                rows="2"
                maxLength={500}
                value={resultNote}
                disabled={busy}
                onChange={(event) => setResultNote(event.target.value)}
              />
              <div className="inline-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={busy || resultChoice === ''}
                  onClick={handleRecordResult}
                >
                  Record result
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
