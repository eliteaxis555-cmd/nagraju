// Pure Phase 7 follow-up browser helpers (UI-06, FOLLOW-02, FOLLOW-04..FOLLOW-06).
// Dependency-free ESM: no React/Next/Node/env/network/storage/logging imports.
// Server validators, RLS views and Edge handlers remain authoritative; this
// module only normalises form input, builds request bodies and maps safe
// human messages. Nothing here reads or masks caller data in the browser.

export const FOLLOWUP_KINDS = Object.freeze(['callback', 'message', 'missed_call', 'manual']);

export const FOLLOWUP_STATUSES = Object.freeze([
  'scheduled',
  'dialing',
  'done',
  'missed',
  'needs_review',
  'superseded',
  'cancelled',
]);

export const FOLLOWUP_OPEN_STATUSES = Object.freeze([
  'scheduled',
  'dialing',
  'needs_review',
  'missed',
]);

export const FOLLOWUP_ACTION_LABELS = Object.freeze({
  call_now: 'Call now',
  snooze: 'Snooze',
  set_time: 'Set time',
  reassign: 'Reassign',
  close: 'Close',
  record_result: 'Record callback result',
});

export const FOLLOWUP_KIND_LABELS = Object.freeze({
  callback: 'Callback',
  message: 'Message',
  missed_call: 'Missed call',
  manual: 'Manual',
});

export const FOLLOWUP_STATUS_LABELS = Object.freeze({
  scheduled: 'Scheduled',
  dialing: 'Dialing',
  done: 'Done',
  missed: 'Missed',
  needs_review: 'Needs review',
  superseded: 'Superseded',
  cancelled: 'Cancelled',
});

export const FOLLOWUP_MODE_LABELS = Object.freeze({
  manual: 'Manual',
  auto: 'Auto',
});

export const DEFAULT_FOLLOWUP_FILTERS = Object.freeze({
  kind: 'all',
  status: 'open',
  mode: 'all',
});

export const FOLLOWUP_CALL_OUTCOMES = Object.freeze([
  'info_given',
  'ticket_created',
  'callback_requested',
  'visit_planned',
  'transferred',
  'message_taken',
  'abandoned',
  'spam',
  'other',
]);

const FOLLOWUP_ACTING_ROLES = Object.freeze(['admin', 'manager', 'agent']);
const FOLLOWUP_TRANSFER_ROLES = Object.freeze(['admin', 'manager']);

const UUID_RE =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const E164_RE = /^\+[1-9][0-9]{7,14}$/;
const TIME_RE = /^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$/;
const ISO_TS_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?(Z|[+-]\d{2}:\d{2})$/;
const IST_OFFSET_MS = 330 * 60 * 1000;

const TRANSFER_KEYS = Object.freeze([
  'transfer_enabled',
  'transfer_number',
  'transfer_start',
  'transfer_end',
  'transfer_days',
  'large_order_rule_confirmed',
]);

const FOLLOWUP_ACTION_ERRORS = Object.freeze({
  provider_not_configured:
    'Calling is not configured or the provider is not ready — no call was placed.',
  contact_not_callable: 'This contact cannot be called (do-not-call/blocked).',
  contact_do_not_call: 'This contact cannot be called (do-not-call/blocked).',
  followup_dialing: 'This follow-up is already dialing.',
  followup_not_found: 'This follow-up no longer exists.',
  invalid_request: 'Check the form and try again.',
  invalid_payload: 'Check the form and try again.',
  invalid_action: 'Check the form and try again.',
  invalid_followup_state: 'This follow-up cannot be changed in its current state.',
  phone_required: 'This caller has no valid number to call.',
  assignee_not_found: 'That staff member is no longer active. Choose another assignee.',
  forbidden: 'You do not have permission to do that.',
  forbidden_actor: 'You do not have permission to do that.',
  network_error: 'Could not reach the server. Check your connection and try again.',
  invalid_response: 'Something went wrong. Try again.',
  internal_error: 'Something went wrong. Try again.',
  server_misconfigured: 'The server is not configured. Contact an administrator.',
  missing_config: 'The dashboard is not configured. Contact an administrator.',
  provider_error: 'Calling failed before the call was placed. Try again.',
  incomplete_transfer_gate:
    'Enabling transfers requires a destination number, transfer hours and at least one day.',
  invalid_minutes: 'Enter snooze minutes between 1 and 1440.',
  invalid_time: 'Enter a valid date and time.',
  invalid_note: 'Note must be 500 characters or fewer.',
});

const GENERIC_ACTION_ERROR = 'Something went wrong. Try again.';

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function isIntInRange(value, min, max) {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
  );
}

function parseTimeOfDay(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!TIME_RE.test(trimmed)) return null;
  const parts = trimmed.split(':');
  const hours = Number(parts[0]);
  const minutes = Number(parts[1]);
  const seconds = parts[2] === undefined ? 0 : Number(parts[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes) || !Number.isFinite(seconds)) {
    return null;
  }
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  if (seconds < 0 || seconds > 59) return null;
  return hours * 60 + minutes;
}

function isValidDaysValue(value) {
  if (!Array.isArray(value) || value.length === 0) return false;
  const seen = new Set();
  for (const item of value) {
    if (!isIntInRange(item, 0, 6)) return false;
    if (seen.has(item)) return false;
    seen.add(item);
  }
  return true;
}

function isValidCallbackDays(value) {
  if (!Array.isArray(value) || value.length === 0) return false;
  for (const item of value) {
    if (!isIntInRange(item, 0, 6)) return false;
  }
  return true;
}

function daysInMonth(year, month) {
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const lengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return lengths[month - 1] ?? 0;
}

function toMs(value) {
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return null;
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function toDateValue(value) {
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value : new Date();
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return new Date();
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date : new Date();
  }
  if (typeof value === 'string') {
    const ms = toMs(value);
    if (ms !== null) return new Date(ms);
  }
  return new Date();
}

function normaliseIsoTimestamp(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 40) return null;
  if (!ISO_TS_RE.test(trimmed)) return null;
  const parsedMs = Date.parse(trimmed);
  if (!Number.isFinite(parsedMs)) return null;
  const iso = new Date(parsedMs).toISOString();
  return Number.isFinite(Date.parse(iso)) ? iso : null;
}

function lookup(map, key) {
  if (key === null || key === undefined) return null;
  if (map instanceof Map) {
    const found = map.get(key);
    return isPlainObject(found) ? found : null;
  }
  if (!isPlainObject(map)) return null;
  const found = map[key];
  return isPlainObject(found) ? found : null;
}

function toAttempts(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? Math.trunc(value) : 0;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^[0-9]+$/.test(trimmed)) {
      const parsed = Number(trimmed);
      return Number.isFinite(parsed) ? parsed : 0;
    }
  }
  return 0;
}

function ascLinkedTime(aValue, bValue) {
  const a = toMs(aValue);
  const b = toMs(bValue);
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a - b;
}

function descLinkedTime(aValue, bValue) {
  const a = toMs(aValue);
  const b = toMs(bValue);
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return b - a;
}

export function canActOnFollowups(role) {
  return typeof role === 'string' && FOLLOWUP_ACTING_ROLES.includes(role);
}

export function canManageTransferSettings(role) {
  return typeof role === 'string' && FOLLOWUP_TRANSFER_ROLES.includes(role);
}

export function isViewerReadOnly(role) {
  return role === 'viewer';
}

/**
 * Mirrors the server automatic-callback gate completeness
 * (`callbackAutoGateOpen` / SQL `callback_auto_gate_open`): enabled true plus
 * valid window times, non-empty days 0..6 and positive bounded attempts, gap
 * and horizon. Never invents defaults.
 */
export function callbackGateStatus(settings) {
  const safe = isPlainObject(settings) ? settings : {};
  const autoEnabled = safe.callback_auto_enabled === true;
  const missingFields = [];

  if (!autoEnabled) missingFields.push('callback_auto_enabled');
  if (parseTimeOfDay(safe.callback_start) === null) missingFields.push('callback_start');
  if (parseTimeOfDay(safe.callback_end) === null) missingFields.push('callback_end');
  if (!isValidCallbackDays(safe.callback_days)) missingFields.push('callback_days');
  if (!isIntInRange(safe.callback_max_attempts, 1, 10)) {
    missingFields.push('callback_max_attempts');
  }
  if (!isIntInRange(safe.callback_gap_minutes, 1, 1440)) {
    missingFields.push('callback_gap_minutes');
  }
  if (!isIntInRange(safe.callback_max_days_ahead, 1, 60)) {
    missingFields.push('callback_max_days_ahead');
  }

  const gateOpen = missingFields.length === 0;
  return {
    gateOpen,
    autoEnabled,
    missingFields,
    label: gateOpen
      ? 'Automatic callbacks are on - due callbacks dial only inside the callback window.'
      : 'Automatic callbacks are off - manual staff tasks; the agent promises no time.',
  };
}

export function effectiveModeLabel(row, settings) {
  const mode = isPlainObject(row) ? row.mode : null;
  if (mode === 'auto') {
    return callbackGateStatus(settings).gateOpen ? 'Auto' : 'Manual (auto off)';
  }
  return 'Manual';
}

export function followupModeNote(settings) {
  const gate = callbackGateStatus(settings);
  if (gate.gateOpen) {
    return 'Automatic callbacks are on — callbacks are dialled only inside the callback window, at least 5 minutes ahead and within the configured horizon; do-not-call, wallet and open-call checks still apply.';
  }
  return 'Automatic callbacks are off — every callback is a manual staff task. The agent promises no time and nobody is dialled automatically.';
}

export function validateSnoozeMinutes(value) {
  try {
    let minutes = null;
    if (typeof value === 'number') {
      if (Number.isInteger(value)) minutes = value;
    } else if (typeof value === 'string') {
      const trimmed = value.trim();
      if (/^[0-9]+$/.test(trimmed)) minutes = Number(trimmed);
    }
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
      return { ok: false, error: 'invalid_minutes' };
    }
    return { ok: true, minutes };
  } catch {
    return { ok: false, error: 'invalid_minutes' };
  }
}

/**
 * Convert an IST `datetime-local` input (`YYYY-MM-DDTHH:MM`, optional `:SS`)
 * to an ISO UTC timestamp using the fixed +05:30 IST offset with no daylight
 * saving. Rejects impossible calendar dates and invalid times.
 */
export function setTimeInputToIsoUtc(value) {
  try {
    if (typeof value !== 'string') return { ok: false, error: 'invalid_time' };
    const trimmed = value.trim();
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
    if (!match) return { ok: false, error: 'invalid_time' };

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    const second = match[6] === undefined ? 0 : Number(match[6]);
    if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) {
      return { ok: false, error: 'invalid_time' };
    }
    if (month < 1 || month > 12) return { ok: false, error: 'invalid_time' };
    if (day < 1 || day > daysInMonth(year, month)) return { ok: false, error: 'invalid_time' };
    if (!Number.isFinite(hour) || hour < 0 || hour > 23) {
      return { ok: false, error: 'invalid_time' };
    }
    if (!Number.isFinite(minute) || minute < 0 || minute > 59) {
      return { ok: false, error: 'invalid_time' };
    }
    if (!Number.isFinite(second) || second < 0 || second > 59) {
      return { ok: false, error: 'invalid_time' };
    }

    const utcProbe = new Date(0);
    utcProbe.setUTCFullYear(year, month - 1, day);
    utcProbe.setUTCHours(hour, minute, second, 0);
    if (
      utcProbe.getUTCFullYear() !== year ||
      utcProbe.getUTCMonth() !== month - 1 ||
      utcProbe.getUTCDate() !== day ||
      utcProbe.getUTCHours() !== hour ||
      utcProbe.getUTCMinutes() !== minute ||
      utcProbe.getUTCSeconds() !== second
    ) {
      return { ok: false, error: 'invalid_time' };
    }

    const epochMs = utcProbe.getTime();
    if (!Number.isFinite(epochMs)) return { ok: false, error: 'invalid_time' };
    const iso = new Date(epochMs - IST_OFFSET_MS).toISOString();
    if (!Number.isFinite(Date.parse(iso))) return { ok: false, error: 'invalid_time' };
    return { ok: true, iso };
  } catch {
    return { ok: false, error: 'invalid_time' };
  }
}

export function validateCloseNote(value) {
  try {
    if (value === null || value === undefined) return { ok: true, note: null };
    if (typeof value !== 'string') return { ok: false, error: 'invalid_note' };
    const trimmed = value.trim();
    if (trimmed.length === 0) return { ok: true, note: null };
    if (trimmed.length > 500) return { ok: false, error: 'invalid_note' };
    return { ok: true, note: trimmed };
  } catch {
    return { ok: false, error: 'invalid_note' };
  }
}

function normaliseTransferNumber(raw) {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  if (typeof raw !== 'string') return { ok: false };
  const trimmed = raw.trim();
  if (trimmed === '') return { ok: true, value: null };
  if (!E164_RE.test(trimmed)) return { ok: false };
  return { ok: true, value: trimmed };
}

function normaliseTransferTime(raw) {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  if (typeof raw !== 'string') return { ok: false };
  const trimmed = raw.trim();
  if (trimmed === '') return { ok: true, value: null };
  if (parseTimeOfDay(trimmed) === null) return { ok: false };
  return { ok: true, value: trimmed };
}

function normaliseTransferDays(raw) {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  if (!Array.isArray(raw)) return { ok: false };
  if (raw.length === 0) return { ok: true, value: null };
  const days = [];
  for (const item of raw) {
    if (!isIntInRange(item, 0, 6)) return { ok: false };
    if (days.includes(item)) return { ok: false };
    days.push(item);
  }
  days.sort((a, b) => a - b);
  return { ok: true, value: days };
}

/**
 * Build the admin/manager transfer form state from a restricted transfer
 * settings row. Stored HH:MM:SS times are preserved verbatim (IN-04) so
 * saving unrelated changes never silently truncates seconds.
 */
export function transferFormFromRow(row) {
  const safe = isPlainObject(row) ? row : {};
  return {
    transfer_enabled: safe.transfer_enabled === true,
    transfer_number: typeof safe.transfer_number === 'string' ? safe.transfer_number : '',
    transfer_start: typeof safe.transfer_start === 'string' ? safe.transfer_start : '',
    transfer_end: typeof safe.transfer_end === 'string' ? safe.transfer_end : '',
    transfer_days: Array.isArray(safe.transfer_days) ? safe.transfer_days.slice() : [],
    large_order_rule_confirmed: safe.large_order_rule_confirmed === true,
  };
}

/**
 * Check whether the effective transfer values (provided patch merged over
 * current settings) satisfy the enable-completeness gate. Completeness only
 * applies when the effective transfer_enabled value is true.
 */
export function validateTransferEnableIntent(patch, currentSettings = {}) {
  const safePatch = isPlainObject(patch) ? patch : {};
  const safeCurrent = isPlainObject(currentSettings) ? currentSettings : {};
  const effectiveEnabled = hasOwn(safePatch, 'transfer_enabled')
    ? safePatch.transfer_enabled === true
    : safeCurrent.transfer_enabled === true;
  if (!effectiveEnabled) return { ok: true, missingFields: [] };

  const number = hasOwn(safePatch, 'transfer_number')
    ? safePatch.transfer_number
    : safeCurrent.transfer_number;
  const start = hasOwn(safePatch, 'transfer_start')
    ? safePatch.transfer_start
    : safeCurrent.transfer_start;
  const end = hasOwn(safePatch, 'transfer_end')
    ? safePatch.transfer_end
    : safeCurrent.transfer_end;
  const days = hasOwn(safePatch, 'transfer_days')
    ? safePatch.transfer_days
    : safeCurrent.transfer_days;

  const missingFields = [];
  const numberCheck = normaliseTransferNumber(number);
  if (!numberCheck.ok || numberCheck.value === null) missingFields.push('transfer_number');
  if (parseTimeOfDay(start) === null) missingFields.push('transfer_start');
  if (parseTimeOfDay(end) === null) missingFields.push('transfer_end');
  if (!isValidDaysValue(days)) missingFields.push('transfer_days');

  if (missingFields.length > 0) {
    return { ok: false, error: 'incomplete_transfer_gate', missingFields };
  }
  return { ok: true, missingFields: [] };
}

/**
 * Validate the admin/manager transfer panel form. Only provided keys are
 * returned in the patch; empty number/time/day values normalise to null.
 * Unknown keys, non-boolean flags, invalid E.164/time/day values and enabling
 * with an incomplete effective gate are rejected.
 */
export function validateTransferSettingsForm(form, currentSettings = {}) {
  try {
    if (!isPlainObject(form)) return { ok: false, error: 'invalid_payload' };
    const keys = Object.keys(form);
    if (keys.length === 0) return { ok: false, error: 'invalid_payload' };
    for (const key of keys) {
      if (!TRANSFER_KEYS.includes(key)) return { ok: false, error: 'invalid_payload' };
    }

    const patch = {};
    for (const key of keys) {
      const raw = form[key];
      if (key === 'transfer_enabled' || key === 'large_order_rule_confirmed') {
        if (typeof raw !== 'boolean') return { ok: false, error: 'invalid_payload' };
        patch[key] = raw;
      } else if (key === 'transfer_number') {
        const checked = normaliseTransferNumber(raw);
        if (!checked.ok) return { ok: false, error: 'invalid_payload' };
        patch.transfer_number = checked.value;
      } else if (key === 'transfer_start' || key === 'transfer_end') {
        const checked = normaliseTransferTime(raw);
        if (!checked.ok) return { ok: false, error: 'invalid_payload' };
        patch[key] = checked.value;
      } else if (key === 'transfer_days') {
        const checked = normaliseTransferDays(raw);
        if (!checked.ok) return { ok: false, error: 'invalid_payload' };
        patch.transfer_days = checked.value;
      }
    }

    const current = isPlainObject(currentSettings) ? currentSettings : {};
    const intent = validateTransferEnableIntent(patch, current);
    if (!intent.ok) return { ok: false, error: intent.error };
    return { ok: true, patch };
  } catch {
    return { ok: false, error: 'invalid_payload' };
  }
}

export function buildFollowupUpdateBody(followupId, action, payload) {
  try {
    const id = typeof followupId === 'string' ? followupId.trim() : '';
    if (!UUID_RE.test(id)) return null;
    const act = typeof action === 'string' ? action.trim().toLowerCase() : '';
    const safePayload = isPlainObject(payload) ? payload : {};

    if (act === 'snooze') {
      const check = validateSnoozeMinutes(safePayload.minutes);
      if (!check.ok) return null;
      return { followup_id: id, action: 'snooze', patch: { minutes: check.minutes } };
    }
    if (act === 'set_time') {
      const iso = normaliseIsoTimestamp(safePayload.due_at);
      if (!iso) return null;
      return { followup_id: id, action: 'set_time', patch: { due_at: iso } };
    }
    if (act === 'reassign') {
      const raw = safePayload.assigned_to;
      let assignedTo = null;
      if (raw === null || raw === undefined) {
        assignedTo = null;
      } else if (typeof raw === 'string') {
        const trimmed = raw.trim();
        if (trimmed === '') assignedTo = null;
        else if (UUID_RE.test(trimmed)) assignedTo = trimmed;
        else return null;
      } else {
        return null;
      }
      return { followup_id: id, action: 'reassign', patch: { assigned_to: assignedTo } };
    }
    if (act === 'close') {
      const noteValue = hasOwn(safePayload, 'note') ? safePayload.note : null;
      const noteCheck = validateCloseNote(noteValue);
      if (!noteCheck.ok) return null;
      const patch = noteCheck.note === null ? {} : { note: noteCheck.note };
      return { followup_id: id, action: 'close', patch };
    }
    return null;
  } catch {
    return null;
  }
}

export function buildFollowupCallBody(followupId, action, extras) {
  try {
    const id = typeof followupId === 'string' ? followupId.trim() : '';
    if (!UUID_RE.test(id)) return null;
    const act = typeof action === 'string' ? action.trim().toLowerCase() : '';

    if (act === 'call_now') {
      return { followup_id: id, action: 'call_now' };
    }
    if (act !== 'record_result') return null;

    const safe = isPlainObject(extras) ? extras : {};
    if (typeof safe.connected !== 'boolean') return null;

    const hasOutcome = safe.outcome !== null && safe.outcome !== undefined;
    if (safe.connected === false && hasOutcome) return null;

    let outcome = null;
    if (hasOutcome) {
      if (typeof safe.outcome !== 'string') return null;
      const cleaned = safe.outcome.trim().toLowerCase();
      if (cleaned !== '') {
        if (!FOLLOWUP_CALL_OUTCOMES.includes(cleaned)) return null;
        outcome = cleaned;
      }
    }

    let callId = null;
    if (safe.call_id !== null && safe.call_id !== undefined) {
      if (typeof safe.call_id !== 'string') return null;
      const trimmed = safe.call_id.trim();
      if (!UUID_RE.test(trimmed)) return null;
      callId = trimmed;
    }

    let note = null;
    if (safe.note !== null && safe.note !== undefined) {
      if (typeof safe.note !== 'string') return null;
      const trimmed = safe.note.trim();
      if (trimmed.length > 500) return null;
      if (trimmed.length > 0) note = trimmed;
    }

    const body = { followup_id: id, action: 'record_result', connected: safe.connected };
    if (callId !== null) body.call_id = callId;
    if (outcome !== null) body.outcome = outcome;
    if (note !== null) body.note = note;
    return body;
  } catch {
    return null;
  }
}

export function buildTransferSettingsBody(patch) {
  if (!isPlainObject(patch)) return null;
  return { patch };
}

export function mapFollowupActionError(code) {
  const key = typeof code === 'string' ? code.trim() : '';
  if (hasOwn(FOLLOWUP_ACTION_ERRORS, key)) return FOLLOWUP_ACTION_ERRORS[key];
  return GENERIC_ACTION_ERROR;
}

export function isOverdue(dueAt, nowMs, status) {
  try {
    if (typeof status !== 'string' || !FOLLOWUP_OPEN_STATUSES.includes(status)) return false;
    const due = toMs(dueAt);
    const now = toMs(nowMs);
    if (due === null || now === null) return false;
    return due < now;
  } catch {
    return false;
  }
}

function normaliseFollowupFilters(raw) {
  const safe = isPlainObject(raw) ? raw : {};
  const rawKind = typeof safe.kind === 'string' ? safe.kind.trim() : '';
  const kind =
    rawKind === 'all' || FOLLOWUP_KINDS.includes(rawKind) ? rawKind : DEFAULT_FOLLOWUP_FILTERS.kind;

  const rawStatus = typeof safe.status === 'string' ? safe.status.trim() : '';
  const status =
    rawStatus === 'all' || rawStatus === 'open' || FOLLOWUP_STATUSES.includes(rawStatus)
      ? rawStatus
      : DEFAULT_FOLLOWUP_FILTERS.status;

  const rawMode = typeof safe.mode === 'string' ? safe.mode.trim() : '';
  const mode =
    rawMode === 'all' || rawMode === 'manual' || rawMode === 'auto'
      ? rawMode
      : DEFAULT_FOLLOWUP_FILTERS.mode;

  return { kind, status, mode };
}

/**
 * Build the filtered Follow-ups screen view model. Maps allowlisted rows with
 * computed labels/flags, sorts open rows by due time (past-due earliest first,
 * no-time last, tie created_at ascending) before closed rows newest first, and
 * counts the filtered rows. Tolerates malformed input, never mutates input and
 * never masks or rewrites the view-supplied phone value.
 */
export function buildFollowupsViewModel(input, options = {}) {
  try {
    const source = isPlainObject(input) ? input : {};
    const opts = isPlainObject(options) ? options : {};
    const filters = normaliseFollowupFilters(
      hasOwn(opts, 'filters') ? opts.filters : DEFAULT_FOLLOWUP_FILTERS,
    );
    const nowDate = toDateValue(opts.now);
    const nowMs = nowDate.getTime();
    const settings = isPlainObject(source.settings) ? source.settings : {};
    const contactsById = source.contactsById;
    const profilesById = source.profilesById;
    const rawFollowups = Array.isArray(source.followups) ? source.followups : [];

    const mapped = [];
    for (const row of rawFollowups) {
      if (!isPlainObject(row)) continue;
      const kind = typeof row.kind === 'string' ? row.kind : null;
      const status = typeof row.status === 'string' ? row.status : null;
      const mode = row.mode === 'auto' ? 'auto' : 'manual';

      if (filters.kind !== 'all' && kind !== filters.kind) continue;
      if (filters.status === 'open') {
        if (!FOLLOWUP_OPEN_STATUSES.includes(status)) continue;
      } else if (filters.status !== 'all' && status !== filters.status) {
        continue;
      }
      if (filters.mode !== 'all' && mode !== filters.mode) continue;

      const contact = lookup(contactsById, row.contact_id);
      const profile = lookup(profilesById, row.assigned_to);
      const contactName = contact && typeof contact.name === 'string' ? contact.name : null;
      const assigneeName =
        profile && typeof profile.full_name === 'string' ? profile.full_name : null;

      const rawDueAt = row.due_at === undefined ? null : row.due_at;
      const hasDue = rawDueAt !== null && rawDueAt !== '';
      const requestedText = typeof row.requested_text === 'string' ? row.requested_text : null;
      const requestedTrimmed = typeof requestedText === 'string' ? requestedText.trim() : '';

      mapped.push({
        id: row.id ?? null,
        contact_id: row.contact_id ?? null,
        ticket_id: row.ticket_id ?? null,
        kind,
        status,
        mode,
        effective_mode_label: effectiveModeLabel({ mode }, settings),
        phone_e164: row.phone_e164 === undefined ? null : row.phone_e164,
        requested_text: requestedText,
        due_at: hasDue ? rawDueAt : null,
        requested_due_at: row.requested_due_at ?? null,
        adjusted: row.adjusted === true,
        needs_review: row.needs_review === true,
        attempts: toAttempts(row.attempts),
        source_call_id: row.source_call_id ?? null,
        done_call_id: row.done_call_id ?? null,
        assigned_to: row.assigned_to ?? null,
        assignee_name: assigneeName,
        note: row.note === undefined ? null : row.note,
        created_at: row.created_at ?? null,
        updated_at: row.updated_at ?? null,
        auto_prepared_at: row.auto_prepared_at ?? null,
        last_attempt_id: row.last_attempt_id ?? null,
        last_attempt_at: row.last_attempt_at ?? null,
        last_error_code: row.last_error_code ?? null,
        result_outcome: row.result_outcome ?? null,
        is_open: FOLLOWUP_OPEN_STATUSES.includes(status),
        overdue: isOverdue(hasDue ? rawDueAt : null, nowMs, status),
        due_label: hasDue ? rawDueAt : null,
        contact_name: contactName,
        requested_label: requestedTrimmed.length > 0 ? requestedTrimmed : 'No request text',
      });
    }

    mapped.sort((a, b) => {
      if (a.is_open !== b.is_open) return a.is_open ? -1 : 1;
      if (a.is_open) {
        const aDue = a.due_label === null ? null : toMs(a.due_label);
        const bDue = b.due_label === null ? null : toMs(b.due_label);
        if (aDue === null && bDue !== null) return 1;
        if (aDue !== null && bDue === null) return -1;
        if (aDue !== null && bDue !== null && aDue !== bDue) return aDue - bDue;
        return ascLinkedTime(a.created_at, b.created_at);
      }
      const createdCompare = descLinkedTime(a.created_at, b.created_at);
      if (createdCompare !== 0) return createdCompare;
      return descLinkedTime(a.updated_at, b.updated_at);
    });

    const counts = {
      total: mapped.length,
      open: 0,
      callbacks: 0,
      messages: 0,
      missed: 0,
      manual: 0,
      overdue: 0,
      no_time: 0,
      auto_effective: 0,
    };
    for (const row of mapped) {
      if (row.is_open) counts.open += 1;
      if (row.is_open && row.kind === 'callback') counts.callbacks += 1;
      if (row.is_open && row.kind === 'message') counts.messages += 1;
      if (row.is_open && row.kind === 'missed_call') counts.missed += 1;
      if (row.mode === 'manual') counts.manual += 1;
      if (row.overdue) counts.overdue += 1;
      if (row.is_open && row.due_label === null) counts.no_time += 1;
      if (row.effective_mode_label === 'Auto') counts.auto_effective += 1;
    }

    return {
      rows: mapped,
      counts,
      filters,
      now: new Date(nowMs).toISOString(),
    };
  } catch {
    return {
      rows: [],
      counts: {
        total: 0,
        open: 0,
        callbacks: 0,
        messages: 0,
        missed: 0,
        manual: 0,
        overdue: 0,
        no_time: 0,
        auto_effective: 0,
      },
      filters: {
        kind: DEFAULT_FOLLOWUP_FILTERS.kind,
        status: DEFAULT_FOLLOWUP_FILTERS.status,
        mode: DEFAULT_FOLLOWUP_FILTERS.mode,
      },
      now: new Date().toISOString(),
    };
  }
}
