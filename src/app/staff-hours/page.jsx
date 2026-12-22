'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useDashboardSession } from '../../lib/session-context.jsx';
import { canManage } from '../../lib/admin-capabilities.mjs';
import { invokeDashboardFunction } from '../../lib/edge-client.mjs';
import { formatIst } from '../../lib/ist.mjs';
import {
  DAY_LABELS,
  validateHolidaysForm,
  validateHoursForm,
  validateStaffForm,
} from '../../lib/editors.mjs';
import {
  formatBusinessStatus,
  formatTimeRange,
  istPartsFromEpochMs,
  whoIsOnRotaNow,
} from '../../lib/hours.mjs';

const HOURS_UPDATE_ERRORS = Object.freeze({
  forbidden: 'You do not have permission to update staff and hours.',
  invalid_request: 'Check the form and try again.',
  invalid_payload: 'Check the form and try again.',
});

const STAFF_UPDATE_ERRORS = Object.freeze({
  forbidden: 'You do not have permission to update the rota.',
  staff_not_found: 'This staff member no longer exists. Reload the page.',
  invalid_request: 'Check the form and try again.',
  invalid_payload: 'Check the form and try again.',
});

function hoursUpdateErrorMessage(code) {
  if (
    typeof code === 'string' &&
    Object.prototype.hasOwnProperty.call(HOURS_UPDATE_ERRORS, code)
  ) {
    return HOURS_UPDATE_ERRORS[code];
  }
  return 'Could not save the changes. Try again.';
}

function staffUpdateErrorMessage(code) {
  if (
    typeof code === 'string' &&
    Object.prototype.hasOwnProperty.call(STAFF_UPDATE_ERRORS, code)
  ) {
    return STAFF_UPDATE_ERRORS[code];
  }
  return 'Could not save the staff member. Try again.';
}

const NOW_REASON_TEXT = Object.freeze({
  transfers_disabled:
    'Transfers disabled: the setting is off, so calls will not transfer.',
  holiday:
    'Holiday: today is marked as a holiday, so calls will not transfer.',
  closed: 'Closed: the business is closed right now.',
  unknown_hours:
    'Unknown hours: no business hours are set for today, so a transfer cannot be confirmed.',
  no_rota_coverage:
    'No rota coverage: no active staff member is on the rota for this time.',
  available: 'A rota staff member is available.',
});

function timeInputValue(value) {
  if (typeof value !== 'string') return '';
  const match = /^(\d{1,2}):(\d{2})/.exec(value.trim());
  if (!match) return '';
  return `${match[1].padStart(2, '0')}:${match[2]}`;
}

function hoursRowsFromData(rows) {
  const byDay = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || typeof row !== 'object') continue;
    const day = Number(row.day_of_week);
    if (Number.isInteger(day) && day >= 0 && day <= 6 && !byDay.has(day)) {
      byDay.set(day, row);
    }
  }
  return DAY_LABELS.map((_, day) => {
    const existing = byDay.get(day);
    return {
      day_of_week: day,
      open_time: existing ? timeInputValue(existing.open_time) : '',
      close_time: existing ? timeInputValue(existing.close_time) : '',
      closed: existing ? existing.closed === true : false,
    };
  });
}

function holidaysRowsFromData(rows) {
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => row && typeof row === 'object')
    .map((row) => ({
      day: typeof row.day === 'string' ? row.day : '',
      name: typeof row.name === 'string' ? row.name : '',
    }));
}

function emptyStaffForm() {
  return {
    name: '',
    department: '',
    phone_e164: '',
    days: [],
    from_time: '',
    to_time: '',
    rank: '',
    active: true,
  };
}

function staffFormFromRow(row) {
  const source = row && typeof row === 'object' ? row : {};
  const days = Array.isArray(source.days)
    ? source.days
        .map((day) => Number(day))
        .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
    : [];
  return {
    name: typeof source.name === 'string' ? source.name : '',
    department: typeof source.department === 'string' ? source.department : '',
    phone_e164: typeof source.phone_e164 === 'string' ? source.phone_e164 : '',
    days: Array.from(new Set(days)).sort((a, b) => a - b),
    from_time: timeInputValue(source.from_time),
    to_time: timeInputValue(source.to_time),
    rank:
      source.rank === null || source.rank === undefined
        ? ''
        : String(source.rank),
    active: source.active !== false,
  };
}

function daysLabel(days) {
  if (!Array.isArray(days)) return '—';
  const labels = days
    .map((day) => Number(day))
    .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
    .sort((a, b) => a - b)
    .map((day) => DAY_LABELS[day]);
  return labels.length > 0 ? labels.join(', ') : '—';
}

function WhoWouldTransferPanel({
  businessHours,
  holidays,
  staffDirectory,
  settings,
  nowMs,
}) {
  const nowParts = istPartsFromEpochMs(nowMs);
  const result = whoIsOnRotaNow(
    {
      businessHours,
      holidays,
      staffDirectory,
      settings: { transfer_enabled: settings?.transfer_enabled },
    },
    nowMs,
  );
  const todayRow = Array.isArray(businessHours)
    ? businessHours.find(
        (row) => row && Number(row.day_of_week) === nowParts.dayOfWeek,
      ) || null
    : null;
  const todayHours = todayRow
    ? todayRow.closed === true
      ? 'Closed all day'
      : formatTimeRange(todayRow.open_time, todayRow.close_time) ||
        'Hours not set'
    : 'Not set';
  const statusPillClass =
    result.businessStatus === 'open'
      ? 'pill pill-open'
      : result.businessStatus === 'closed'
        ? 'pill pill-closed'
        : result.businessStatus === 'holiday'
          ? 'pill pill-warm'
          : 'pill';

  return (
    <section
      className="card stack"
      aria-labelledby="who-would-transfer-heading"
    >
      <div className="card-head">
        <div>
          <h2 id="who-would-transfer-heading" className="section-title">
            Who would a transfer go to now?
          </h2>
          <p className="muted small">
            Read-only preview of the caller-context rota mirror at{' '}
            {formatIst(nowMs)}.
          </p>
        </div>
      </div>
      <div className="grid-2">
        <div className="stack">
          <div className="row wrap">
            <span className={statusPillClass}>
              Business status: {formatBusinessStatus(result.businessStatus)}
            </span>
            <span
              className={
                result.transfersEnabled
                  ? 'pill pill-resolved'
                  : 'pill pill-closed'
              }
            >
              {result.transfersEnabled ? 'Transfers enabled' : 'Transfers off'}
            </span>
          </div>
          <p className="muted small">
            Today ({DAY_LABELS[nowParts.dayOfWeek]}): {todayHours}
          </p>
          <p className="muted small">
            Live transfers are decided by the start hook in hook-full mode; this
            panel is a preview only.
          </p>
        </div>
        <div>
          {result.available === 'yes' && result.target ? (
            <dl className="detail-grid">
              <div className="detail-row">
                <dt className="detail-label">Target</dt>
                <dd className="detail-value">
                  {result.target.name || 'Unnamed staff member'}
                </dd>
              </div>
              <div className="detail-row">
                <dt className="detail-label">Department</dt>
                <dd className="detail-value">
                  {result.target.department || '—'}
                </dd>
              </div>
              <div className="detail-row">
                <dt className="detail-label">Phone</dt>
                <dd className="detail-value mono">
                  {result.target.phone || '—'}
                </dd>
              </div>
            </dl>
          ) : (
            <p>
              {NOW_REASON_TEXT[result.reason] ||
                'No transfer target is available right now.'}
            </p>
          )}
        </div>
      </div>
      <p className="notice notice-info">
        Hours enter the agent knowledge text at publish; live use is only by the
        start hook in hook-full mode.
      </p>
    </section>
  );
}

function BusinessHoursSection({
  client,
  businessHours,
  canEdit,
  onChanged,
  onNotice,
}) {
  const [rows, setRows] = useState(() => hoursRowsFromData(businessHours));
  const [saving, setSaving] = useState(false);
  const [localError, setLocalError] = useState('');

  useEffect(() => {
    setRows(hoursRowsFromData(businessHours));
  }, [businessHours]);

  const updateRow = (day, patch) => {
    setRows((prev) =>
      prev.map((row) =>
        row.day_of_week === day ? { ...row, ...patch } : row,
      ),
    );
  };

  const submitHours = async (event) => {
    event.preventDefault();
    if (saving) return;
    setLocalError('');
    if (typeof onNotice === 'function') onNotice('');
    const check = validateHoursForm(
      rows.map((row) => ({
        day_of_week: row.day_of_week,
        open_time: row.closed === true ? null : row.open_time,
        close_time: row.closed === true ? null : row.close_time,
        closed: row.closed === true,
      })),
    );
    if (!check.ok) {
      setLocalError(check.error);
      return;
    }

    setSaving(true);
    try {
      const result = await invokeDashboardFunction(client, 'hours-update', {
        action: 'hours',
        rows: check.value,
      });
      if (result && result.ok) {
        setLocalError('');
        if (typeof onNotice === 'function') onNotice('Business hours saved.');
        if (typeof onChanged === 'function') await onChanged();
      } else {
        const code =
          result && result.data && typeof result.data.error === 'string'
            ? result.data.error
            : '';
        setLocalError(hoursUpdateErrorMessage(code));
      }
    } catch {
      setLocalError('Could not save the changes. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const storedRows = (Array.isArray(businessHours) ? businessHours : [])
    .filter((row) => row && Number.isInteger(Number(row.day_of_week)))
    .slice()
    .sort((a, b) => Number(a.day_of_week) - Number(b.day_of_week));

  return (
    <section className="card stack" aria-labelledby="business-hours-heading">
      <div className="card-head">
        <div>
          <h2 id="business-hours-heading" className="section-title">
            Business hours
          </h2>
          <p className="muted small">
            Weekly opening hours in IST. These enter the agent knowledge text at
            publish; live use is only by the start hook in hook-full mode.
          </p>
        </div>
      </div>
      {!canEdit ? (
        storedRows.length === 0 ? (
          <p className="muted">No business hours set.</p>
        ) : (
          <div className="detail-grid">
            {storedRows.map((row) => (
              <div className="detail-row" key={row.day_of_week}>
                <span className="detail-label">
                  {DAY_LABELS[Number(row.day_of_week)] ||
                    `Day ${row.day_of_week}`}
                </span>
                <span className="detail-value">
                  {row.closed === true
                    ? 'Closed'
                    : formatTimeRange(row.open_time, row.close_time) ||
                      'Hours not set'}
                </span>
              </div>
            ))}
          </div>
        )
      ) : (
        <form className="stack" onSubmit={submitHours}>
          {storedRows.length === 0 ? (
            <p className="muted">
              No business hours set yet. Enter times or mark each day closed,
              then save.
            </p>
          ) : null}
          <div className="hours-editor">
            {rows.map((row) => {
              const day = row.day_of_week;
              const dayLabel = DAY_LABELS[day];
              return (
                <div className="form-section stack hours-row" key={day}>
                  <div className="row wrap">
                    <h3 className="section-title">{dayLabel}</h3>
                    <span className="muted small">
                      {row.closed
                        ? 'Closed all day'
                        : formatTimeRange(row.open_time, row.close_time) ||
                          'Times not set'}
                    </span>
                  </div>
                  <div className="grid-2">
                    <div className="field">
                      <label className="label" htmlFor={`hours-open-${day}`}>
                        {dayLabel} opening time
                      </label>
                      <input
                        id={`hours-open-${day}`}
                        className="input"
                        type="time"
                        value={row.open_time}
                        onChange={(event) =>
                          updateRow(day, { open_time: event.target.value })
                        }
                        disabled={saving || row.closed}
                      />
                    </div>
                    <div className="field">
                      <label className="label" htmlFor={`hours-close-${day}`}>
                        {dayLabel} closing time
                      </label>
                      <input
                        id={`hours-close-${day}`}
                        className="input"
                        type="time"
                        value={row.close_time}
                        onChange={(event) =>
                          updateRow(day, { close_time: event.target.value })
                        }
                        disabled={saving || row.closed}
                      />
                    </div>
                  </div>
                  <label
                    className="checkbox-row"
                    htmlFor={`hours-closed-${day}`}
                  >
                    <input
                      id={`hours-closed-${day}`}
                      type="checkbox"
                      checked={row.closed}
                      onChange={(event) =>
                        updateRow(day, { closed: event.target.checked })
                      }
                      disabled={saving}
                    />
                    Closed all day
                  </label>
                </div>
              );
            })}
          </div>
          {localError ? (
            <p className="notice notice-error" role="alert">
              {localError}
            </p>
          ) : null}
          <div className="row form-actions">
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving…' : 'Save business hours'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

function HolidaysSection({ client, holidays, canEdit, onChanged, onNotice }) {
  const [rows, setRows] = useState(() => holidaysRowsFromData(holidays));
  const [saving, setSaving] = useState(false);
  const [localError, setLocalError] = useState('');

  useEffect(() => {
    setRows(holidaysRowsFromData(holidays));
  }, [holidays]);

  const updateRow = (index, patch) => {
    setRows((prev) =>
      prev.map((row, rowIndex) =>
        rowIndex === index ? { ...row, ...patch } : row,
      ),
    );
  };
  const addRow = () => {
    setRows((prev) => [...prev, { day: '', name: '' }]);
  };
  const removeRow = (index) => {
    setRows((prev) => prev.filter((_, rowIndex) => rowIndex !== index));
  };

  const submitHolidays = async (event) => {
    event.preventDefault();
    if (saving) return;
    setLocalError('');
    if (typeof onNotice === 'function') onNotice('');
    const check = validateHolidaysForm(
      rows.map((row) => ({ day: row.day, name: row.name })),
    );
    if (!check.ok) {
      setLocalError(check.error);
      return;
    }

    setSaving(true);
    try {
      const result = await invokeDashboardFunction(client, 'hours-update', {
        action: 'holidays',
        rows: check.value,
      });
      if (result && result.ok) {
        setLocalError('');
        if (typeof onNotice === 'function') onNotice('Holidays saved.');
        if (typeof onChanged === 'function') await onChanged();
      } else {
        const code =
          result && result.data && typeof result.data.error === 'string'
            ? result.data.error
            : '';
        setLocalError(hoursUpdateErrorMessage(code));
      }
    } catch {
      setLocalError('Could not save the changes. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const storedHolidays = (Array.isArray(holidays) ? holidays : [])
    .filter((row) => row && typeof row.day === 'string')
    .slice()
    .sort((a, b) => String(a.day).localeCompare(String(b.day)));

  return (
    <section className="card stack" aria-labelledby="holidays-heading">
      <div className="card-head">
        <div>
          <h2 id="holidays-heading" className="section-title">
            Holidays
          </h2>
          <p className="muted small">
            Closed dates in IST. Dates are stored as YYYY-MM-DD. Removing all
            holidays and saving clears the list.
          </p>
        </div>
      </div>
      {!canEdit ? (
        storedHolidays.length === 0 ? (
          <p className="muted">No holidays set.</p>
        ) : (
          <ul className="stack">
            {storedHolidays.map((row) => (
              <li key={row.day} className="row wrap">
                <span className="mono">{row.day}</span>
                <span>{row.name || '—'}</span>
              </li>
            ))}
          </ul>
        )
      ) : (
        <form className="stack" onSubmit={submitHolidays}>
          {rows.length === 0 ? (
            <p className="muted">No holidays set.</p>
          ) : (
            <div className="stack">
              {rows.map((row, index) => (
                <div className="form-section stack holiday-row" key={`holiday-${index}`}>
                  <div className="grid-2">
                    <div className="field">
                      <label
                        className="label"
                        htmlFor={`holiday-day-${index}`}
                      >
                        Holiday date
                      </label>
                      <input
                        id={`holiday-day-${index}`}
                        className="input"
                        type="date"
                        value={row.day}
                        onChange={(event) =>
                          updateRow(index, { day: event.target.value })
                        }
                        disabled={saving}
                      />
                      <span className="field-hint">
                        Stored as YYYY-MM-DD.
                      </span>
                    </div>
                    <div className="field">
                      <label
                        className="label"
                        htmlFor={`holiday-name-${index}`}
                      >
                        Holiday name
                      </label>
                      <input
                        id={`holiday-name-${index}`}
                        className="input"
                        type="text"
                        maxLength={120}
                        value={row.name}
                        onChange={(event) =>
                          updateRow(index, { name: event.target.value })
                        }
                        disabled={saving}
                      />
                    </div>
                  </div>
                  <div className="row form-actions">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => removeRow(index)}
                      disabled={saving}
                    >
                      Remove holiday
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
          {localError ? (
            <p className="notice notice-error" role="alert">
              {localError}
            </p>
          ) : null}
          <div className="row form-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={addRow}
              disabled={saving}
            >
              Add holiday
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving…' : 'Save holidays'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

function RotaSection({
  client,
  staffDirectory,
  canEdit,
  onChanged,
  onNotice,
}) {
  const [editorOpen, setEditorOpen] = useState(false);
  const [staffId, setStaffId] = useState(null);
  const [staffForm, setStaffForm] = useState(() => emptyStaffForm());
  const [saving, setSaving] = useState(false);
  const [localError, setLocalError] = useState('');
  const editorDrawerRef = useRef(null);
  const editorOpenerRef = useRef(null);

  const staffRows = (Array.isArray(staffDirectory) ? staffDirectory : []).filter(
    (row) => row && typeof row.id === 'string',
  );

  const openAdd = (event) => {
    if (event && typeof event.currentTarget === 'object') editorOpenerRef.current = event.currentTarget;
    setStaffId(null);
    setStaffForm(emptyStaffForm());
    setLocalError('');
    setEditorOpen(true);
  };

  const openEdit = (member, event) => {
    if (event && typeof event.currentTarget === 'object') editorOpenerRef.current = event.currentTarget;
    setStaffId(member.id);
    setStaffForm(staffFormFromRow(member));
    setLocalError('');
    setEditorOpen(true);
  };

  const closeEditor = () => {
    setEditorOpen(false);
    setStaffId(null);
    setStaffForm(emptyStaffForm());
    setLocalError('');
    const opener = editorOpenerRef.current;
    if (opener && typeof opener.focus === 'function') opener.focus();
  };

  useEffect(() => {
    if (!editorOpen) return undefined;
    const timer = setTimeout(() => {
      const first = editorDrawerRef.current?.querySelector(
        'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])',
      );
      if (first && typeof first.focus === 'function') first.focus();
    }, 20);
    return () => clearTimeout(timer);
  }, [editorOpen]);

  const trapEditorFocus = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeEditor();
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

  const updateField = (key, value) => {
    setStaffForm((prev) => ({ ...prev, [key]: value }));
  };

  const toggleDay = (day, checked) => {
    setStaffForm((prev) => {
      const days = checked
        ? [...prev.days, day]
        : prev.days.filter((value) => value !== day);
      return {
        ...prev,
        days: Array.from(new Set(days)).sort((a, b) => a - b),
      };
    });
  };

  const submitStaff = async (event) => {
    event.preventDefault();
    if (saving) return;
    setLocalError('');
    if (typeof onNotice === 'function') onNotice('');
    const member = {
      name: staffForm.name,
      department: staffForm.department,
      phone_e164: staffForm.phone_e164,
      days: staffForm.days,
      from_time: staffForm.from_time,
      to_time: staffForm.to_time,
      rank: staffForm.rank,
      active: staffForm.active,
    };
    const check = validateStaffForm(member, { isCreate: staffId === null });
    if (!check.ok) {
      setLocalError(check.error);
      return;
    }

    setSaving(true);
    try {
      const result = await invokeDashboardFunction(client, 'staff-update', {
        staff_id: staffId,
        member: check.value,
      });
      if (result && result.ok) {
        setLocalError('');
        if (typeof onNotice === 'function') onNotice('Staff member saved.');
        setEditorOpen(false);
        setStaffId(null);
        setStaffForm(emptyStaffForm());
        if (typeof onChanged === 'function') await onChanged();
      } else {
        const code =
          result && result.data && typeof result.data.error === 'string'
            ? result.data.error
            : '';
        setLocalError(staffUpdateErrorMessage(code));
      }
    } catch {
      setLocalError('Could not save the staff member. Try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="card stack" aria-labelledby="rota-heading">
      <div className="card-head">
        <div>
          <h2 id="rota-heading" className="section-title">
            Transfer rota (staff directory)
          </h2>
          <p className="muted small">
            Staff are matched by IST weekday and time, then lowest rank, then
            name. Deactivate staff with the active checkbox instead of deleting
            them; the start hook in hook-full mode uses the live rota.
          </p>
        </div>
        {canEdit ? (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={(event) => openAdd(event)}
            disabled={saving}
          >
            Add staff
          </button>
        ) : null}
      </div>

      {canEdit && editorOpen ? (
        <div
          className="drawer-backdrop"
          role="presentation"
          onClick={closeEditor}
        >
          <aside
            ref={editorDrawerRef}
            className="drawer drawer--wide"
            role="dialog"
            aria-modal="true"
            aria-labelledby="staff-editor-title"
            onClick={(event) => event.stopPropagation()}
            onKeyDown={trapEditorFocus}
          >
            <div className="drawer__head">
              <div>
                <h3 className="drawer__title" id="staff-editor-title">
                  {staffId === null ? 'Add staff member' : 'Edit staff member'}
                </h3>
                <div className="drawer__sub">
                  Staff are matched by IST weekday and time, then rank and name.
                </div>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="Close staff editor"
                onClick={closeEditor}
              >
                ×
              </button>
            </div>
            <div className="drawer__body">
        <div className="form-section">
          <div className="form-section-head">
            <h3 className="section-title">
              {staffId === null ? 'Add staff member' : 'Edit staff member'}
            </h3>
          </div>
          <form className="stack" onSubmit={submitStaff}>
            <div className="grid-2">
              <div className="field">
                <label className="label" htmlFor="staff-name">
                  Staff name
                </label>
                <input
                  id="staff-name"
                  className="input"
                  type="text"
                  maxLength={120}
                  value={staffForm.name}
                  onChange={(event) =>
                    updateField('name', event.target.value)
                  }
                  disabled={saving}
                />
              </div>
              <div className="field">
                <label className="label" htmlFor="staff-department">
                  Department
                </label>
                <input
                  id="staff-department"
                  className="input"
                  type="text"
                  maxLength={80}
                  value={staffForm.department}
                  onChange={(event) =>
                    updateField('department', event.target.value)
                  }
                  disabled={saving}
                />
              </div>
              <div className="field">
                <label className="label" htmlFor="staff-phone">
                  Phone (E.164)
                </label>
                <input
                  id="staff-phone"
                  className="input"
                  type="text"
                  value={staffForm.phone_e164}
                  onChange={(event) =>
                    updateField('phone_e164', event.target.value)
                  }
                  disabled={saving}
                />
                <span className="field-hint">
                  Include the country code, for example +919876543210.
                </span>
              </div>
              <div className="field">
                <label className="label" htmlFor="staff-rank">
                  Rank (1–99)
                </label>
                <input
                  id="staff-rank"
                  className="input"
                  type="number"
                  min={1}
                  max={99}
                  step={1}
                  value={staffForm.rank}
                  onChange={(event) =>
                    updateField('rank', event.target.value)
                  }
                  disabled={saving}
                />
                <span className="field-hint">
                  Lower rank is tried first. Defaults to 1 on create.
                </span>
              </div>
              <div className="field">
                <label className="label" htmlFor="staff-from-time">
                  From time
                </label>
                <input
                  id="staff-from-time"
                  className="input"
                  type="time"
                  value={staffForm.from_time}
                  onChange={(event) =>
                    updateField('from_time', event.target.value)
                  }
                  disabled={saving}
                />
              </div>
              <div className="field">
                <label className="label" htmlFor="staff-to-time">
                  To time
                </label>
                <input
                  id="staff-to-time"
                  className="input"
                  type="time"
                  value={staffForm.to_time}
                  onChange={(event) =>
                    updateField('to_time', event.target.value)
                  }
                  disabled={saving}
                />
              </div>
            </div>
            <div className="field">
              <span className="label">Rota days</span>
              <div className="row wrap">
                {DAY_LABELS.map((label, day) => (
                  <label
                    className="checkbox-row"
                    key={day}
                    htmlFor={`staff-day-${day}`}
                  >
                    <input
                      id={`staff-day-${day}`}
                      type="checkbox"
                      checked={staffForm.days.includes(day)}
                      onChange={(event) =>
                        toggleDay(day, event.target.checked)
                      }
                      disabled={saving}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>
            <div className="field">
              <span className="label">Status</span>
              <label className="checkbox-row" htmlFor="staff-active">
                <input
                  id="staff-active"
                  type="checkbox"
                  checked={staffForm.active}
                  onChange={(event) =>
                    updateField('active', event.target.checked)
                  }
                  disabled={saving}
                />
                Active
              </label>
            </div>
            {localError ? (
              <p className="notice notice-error" role="alert">
                {localError}
              </p>
            ) : null}
            <div className="row form-actions">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={saving}
              >
                {saving ? 'Saving…' : 'Save staff member'}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={closeEditor}
                disabled={saving}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
            </div>
          </aside>
        </div>
      ) : null}

      {staffRows.length === 0 ? (
        <p className="muted">No staff members in the rota yet.</p>
      ) : (
        <div
          className="table-wrap"
          tabIndex={0}
          aria-label="Staff rota table"
        >
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Department</th>
                <th scope="col">Phone</th>
                <th scope="col">Days</th>
                <th scope="col">From</th>
                <th scope="col">To</th>
                <th scope="col">Rank</th>
                <th scope="col">Status</th>
                {canEdit ? <th scope="col">Actions</th> : null}
              </tr>
            </thead>
            <tbody>
              {staffRows.map((member) => (
                <tr key={member.id}>
                  <td>{member.name || '—'}</td>
                  <td>{member.department || '—'}</td>
                  <td className="mono">{member.phone_e164 || '—'}</td>
                  <td>{daysLabel(member.days)}</td>
                  <td>{timeInputValue(member.from_time) || '—'}</td>
                  <td>{timeInputValue(member.to_time) || '—'}</td>
                  <td className="numeric">{member.rank ?? '—'}</td>
                  <td>
                    {member.active === false ? (
                      <span className="pill pill-closed">Inactive</span>
                    ) : (
                      <span className="pill pill-resolved">Active</span>
                    )}
                  </td>
                  {canEdit ? (
                    <td>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={(event) => openEdit(member, event)}
                        disabled={saving}
                      >
                        Edit
                      </button>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function MetricGlyph({ name }) {
  const paths = {
    users: (
      <>
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
      </>
    ),
    'user-plus': (
      <>
        <circle cx="9" cy="7" r="4" />
        <path d="M2 21c.8-4 3.5-6 7-6s6.2 2 7 6M19 8v6M16 11h6" />
      </>
    ),
    calendar: (
      <>
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M16 3v4M8 3v4M3 10h18" />
      </>
    ),
    'phone-forwarded': (
      <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7A2 2 0 0 1 22 16.9z" />
    ),
  };
  return (
    <svg
      className="icon"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name] || paths.users}
    </svg>
  );
}

export default function StaffHoursPage() {
  const { client, profile, status } = useDashboardSession();
  const [businessHours, setBusinessHours] = useState([]);
  const [holidays, setHolidays] = useState([]);
  const [staffDirectory, setStaffDirectory] = useState([]);
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [nowMs, setNowMs] = useState(null);
  const [staffTab, setStaffTab] = useState('directory');
  const requestSeqRef = useRef(0);
  const loadedRef = useRef(false);
  const canEdit = canManage(profile?.role, 'manageStaffHours');

  const load = useCallback(async () => {
    if (!client || status !== 'active') return;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    if (!loadedRef.current) {
      setLoading(true);
    }
    setError('');
    try {
      const [hoursRes, holidaysRes, staffRes, settingsRes] = await Promise.all([
        client
          .from('business_hours')
          .select('day_of_week, open_time, close_time, closed')
          .order('day_of_week', { ascending: true }),
        client
          .from('holidays')
          .select('day, name')
          .order('day', { ascending: true }),
        client
          .from('staff_directory')
          .select(
            'id, name, department, phone_e164, days, from_time, to_time, rank, active',
          )
          .order('rank', { ascending: true })
          .order('name', { ascending: true }),
        client
          .from('settings')
          .select('transfer_enabled')
          .eq('id', 1)
          .maybeSingle(),
      ]);
      if (seq !== requestSeqRef.current) return;
      if (
        hoursRes?.error ||
        holidaysRes?.error ||
        staffRes?.error ||
        settingsRes?.error
      ) {
        throw new Error('load_failed');
      }
      setBusinessHours(Array.isArray(hoursRes?.data) ? hoursRes.data : []);
      setHolidays(Array.isArray(holidaysRes?.data) ? holidaysRes.data : []);
      setStaffDirectory(Array.isArray(staffRes?.data) ? staffRes.data : []);
      setSettings(settingsRes?.data ?? null);
      setNowMs(Date.now());
      loadedRef.current = true;
      setLoading(false);
    } catch {
      if (seq !== requestSeqRef.current) return;
      if (!loadedRef.current) {
        setBusinessHours([]);
        setHolidays([]);
        setStaffDirectory([]);
        setSettings(null);
        setLoading(false);
        setError('Could not load staff and hours. Try again.');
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

  if (status !== 'active') {
    return (
      <main className="page">
        <p role="status" aria-live="polite">
          Checking session…
        </p>
      </main>
    );
  }

  const staffCount = Array.isArray(staffDirectory) ? staffDirectory.length : 0;
  const activeStaffCount = Array.isArray(staffDirectory)
    ? staffDirectory.filter((member) => member && member.active === true).length
    : 0;
  const holidayCount = Array.isArray(holidays) ? holidays.length : 0;
  const transfersOn = Boolean(settings && settings.transfer_enabled === true);
  const staffMetrics = [
    {
      key: 'members',
      icon: 'users',
      label: 'Team members',
      value: staffCount,
      sub: 'In the staff directory',
    },
    {
      key: 'active',
      icon: 'user-plus',
      label: 'Active',
      value: activeStaffCount,
      sub: 'Available for transfers',
    },
    {
      key: 'holidays',
      icon: 'calendar',
      label: 'Holidays',
      value: holidayCount,
      sub: 'Configured holidays',
    },
    {
      key: 'transfers',
      icon: 'phone-forwarded',
      label: 'Transfers',
      value: transfersOn ? 'On' : 'Off',
      sub: transfersOn ? 'Transfer routing enabled' : 'Manual callbacks remain default',
    },
  ];

  return (
    <main className="page">
      <header className="page-head">
        <div className="page-head-row">
          <div>
            <p className="eyebrow">Organisation</p>
            <h1>Staff & hours</h1>
          </div>
          <div className="row">
            {profile ? (
              <span className="role-badge">
                {profile.role === 'viewer' ? 'Viewer · read-only' : profile.role}
              </span>
            ) : null}
            <span className="pill pill-cold">{staffDirectory.length} staff</span>
          </div>
        </div>
        <p className="page-subtitle">
          Manage your team, business availability and transfer schedules.
        </p>
        <p className="muted small">Times shown in IST.</p>
      </header>

      <div className="card metrics staff-metrics" aria-label="Staff and hours summary">
        {staffMetrics.map((metric) => (
          <div className="metric" key={metric.key}>
            <div className="metric-label">
              <MetricGlyph name={metric.icon} /> {metric.label}
            </div>
            <div className="metric-data">
              <div className="metric-number">{metric.value}</div>
            </div>
            <div className="metric-sub">{metric.sub}</div>
          </div>
        ))}
      </div>

      {notice ? (
        <p className="notice notice-ok" role="status" aria-live="polite">
          {notice}
        </p>
      ) : null}

      {!canEdit ? (
        <p className="notice notice-info">
          Read-only access — business hours, holidays and rota can be edited by
          admin or manager accounts.
        </p>
      ) : null}

      {loading ? (
        <p role="status" aria-live="polite">
          Loading staff and hours…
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
          <div className="tabs-row" role="tablist" aria-label="Staff and hours sections">
            {[
              ['directory', 'Staff directory'],
              ['hours', 'Business hours'],
              ['holidays', 'Holidays'],
              ['transfers', 'Transfers'],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={staffTab === key}
                className={staffTab === key ? 'tab-btn is-active' : 'tab-btn'}
                onClick={() => setStaffTab(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="staff-tab-panel" hidden={staffTab !== 'transfers'}>
            {nowMs === null ? (
              <p role="status" aria-live="polite">
                Loading transfer preview…
              </p>
            ) : (
              <WhoWouldTransferPanel
                businessHours={businessHours}
                holidays={holidays}
                staffDirectory={staffDirectory}
                settings={settings}
                nowMs={nowMs}
              />
            )}
            <p className="notice notice-info mt-4">
              Transfer destination, hours and day settings are configured in Follow-ups by admin
              and manager accounts. Transfers stay off until configured, and manual callbacks
              remain the default.
            </p>
          </div>
          <div className="staff-tab-panel" hidden={staffTab !== 'hours'}>
            <BusinessHoursSection
              client={client}
              businessHours={businessHours}
              canEdit={canEdit}
              onChanged={load}
              onNotice={setNotice}
            />
          </div>
          <div className="staff-tab-panel" hidden={staffTab !== 'holidays'}>
            <HolidaysSection
              client={client}
              holidays={holidays}
              canEdit={canEdit}
              onChanged={load}
              onNotice={setNotice}
            />
          </div>
          <div className="staff-tab-panel" hidden={staffTab !== 'directory'}>
            <RotaSection
              client={client}
              staffDirectory={staffDirectory}
              canEdit={canEdit}
              onChanged={load}
              onNotice={setNotice}
            />
          </div>
        </div>
      )}
    </main>
  );
}
