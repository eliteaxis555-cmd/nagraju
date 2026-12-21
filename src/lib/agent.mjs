// Pure browser-side Phase 6 agent-screen helpers: 26 output variable names,
// mode/status labels, rollback versions, release form validation and request
// builders for agent-modes and deployment-release. No imports, no environment
// reads, no network, no storage and no logging. Server handlers and SQL remain
// authoritative for every release guard.

export const AGENT_OUTPUT_VARIABLE_NAMES = Object.freeze([
  'call_intent',
  'call_outcome',
  'product_category',
  'brand',
  'series',
  'quantity_text',
  'customer_name',
  'site_place',
  'site_in_vizag',
  'estimate_required',
  'requirements_text',
  'visit_branch',
  'visit_time_text',
  'quoted_items',
  'ticket_needed',
  'ticket_type',
  'ticket_summary',
  'unanswered_question',
  'sentiment',
  'urgency',
  'callback_requested',
  'callback_time_text',
  'callback_datetime',
  'callback_number',
  'do_not_call',
  'call_summary',
]);

export const START_HOOK_MODES = Object.freeze(['off', 'lite', 'full']);
export const TICKET_TOOL_MODES = Object.freeze(['on', 'lite']);
export const RELEASE_ACTIONS = Object.freeze(['release', 'rollback']);
export const RELEASE_STRATEGIES = Object.freeze(['pause_resume', 'active_patch']);

const MODE_LABELS = Object.freeze({
  off: 'Off',
  lite: 'Lite',
  full: 'Full',
  on: 'On',
});

const CURRENT_CALL_COUNT_EXPLANATION =
  'calls started in the last 15 minutes plus rows without end time; in-progress calls are recorded after they end';

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasKey(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function parsePositiveInteger(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) && Number.isInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === 'string') {
    const text = value.trim();
    if (/^\d+$/.test(text)) {
      const parsed = Number(text);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    }
  }
  return null;
}

export function modeLabel(mode) {
  if (typeof mode !== 'string') return 'Unknown';
  const key = mode.trim().toLowerCase();
  if (key === '') return 'Unknown';
  if (hasKey(MODE_LABELS, key)) return MODE_LABELS[key];
  return 'Unknown';
}

export function deploymentStatusLabel(status) {
  if (typeof status !== 'string' || status.trim() === '') return 'Not synced';
  const key = status.trim().toLowerCase();
  if (key === 'active') return 'Active';
  if (key === 'paused') return 'Paused';
  if (key === 'failed') return 'Failed';
  if (key === 'not_configured') return 'Not configured';
  return status.trim();
}

export function currentCallCountLabel(count) {
  let parsed = null;
  if (typeof count === 'number') {
    if (Number.isFinite(count) && Number.isInteger(count) && count >= 0) parsed = count;
  } else if (typeof count === 'string' && /^\d+$/.test(count.trim())) {
    const value = Number(count.trim());
    if (Number.isFinite(value) && value >= 0) parsed = value;
  }
  if (parsed === null) {
    return `Current call count unavailable - ${CURRENT_CALL_COUNT_EXPLANATION}.`;
  }
  return `Current call count: ${parsed} - ${CURRENT_CALL_COUNT_EXPLANATION}.`;
}

export function versionsForRollback(versions, currentAppVersion) {
  const current = parsePositiveInteger(currentAppVersion);
  const seen = new Set();
  if (Array.isArray(versions)) {
    for (const entry of versions) {
      const raw = isPlainObject(entry) ? entry.app_version : entry;
      const version = parsePositiveInteger(raw);
      if (version === null) continue;
      if (current !== null && version === current) continue;
      seen.add(version);
    }
  }
  return [...seen].sort((a, b) => b - a);
}

export function validateReleaseForm(input) {
  if (!isPlainObject(input)) {
    return { ok: false, errors: ['Release form must be an object'] };
  }
  const errors = [];
  const allowedKeys = [
    'action',
    'targetVersion',
    'strategy',
    'confirm',
    'activePatchVerified',
    'stagingTested',
    'currentAppVersion',
  ];
  for (const key of Object.keys(input)) {
    if (!allowedKeys.includes(key)) errors.push(`Unknown field: ${key}`);
  }

  const action = input.action;
  if (action !== 'release' && action !== 'rollback') {
    errors.push('Action must be release or rollback');
  }

  const target = parsePositiveInteger(input.targetVersion);
  if (target === null) errors.push('Target version must be a positive whole number');

  let strategy = 'pause_resume';
  if (input.strategy !== undefined) {
    if (typeof input.strategy !== 'string' || !RELEASE_STRATEGIES.includes(input.strategy)) {
      errors.push('Strategy must be pause_resume or active_patch');
    } else {
      strategy = input.strategy;
    }
  }

  if (input.confirm !== true) errors.push('Confirmation is required');

  const activePatchVerified = input.activePatchVerified;
  if (typeof activePatchVerified !== 'boolean') {
    errors.push('activePatchVerified must be true or false');
  }

  const stagingTested = input.stagingTested;
  if (typeof stagingTested !== 'boolean') {
    errors.push('stagingTested must be true or false');
  }

  let currentAppVersion = null;
  if (input.currentAppVersion !== undefined && input.currentAppVersion !== null) {
    currentAppVersion = parsePositiveInteger(input.currentAppVersion);
    if (currentAppVersion === null) {
      errors.push('currentAppVersion must be a positive whole number or empty');
    }
  }

  if (strategy === 'active_patch' && activePatchVerified !== true) {
    errors.push('Active PATCH is not verified; use pause and resume');
  }
  if ((action === 'release' || action === 'rollback') && stagingTested !== true) {
    errors.push('Target version must be staging tested before release or rollback');
  }
  if (
    action === 'rollback' &&
    currentAppVersion !== null &&
    target !== null &&
    target === currentAppVersion
  ) {
    errors.push('Target version is already the current version');
  }

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      action,
      target_app_version: target,
      strategy,
      confirm: true,
    },
  };
}

function buildReleaseLikeBody(action, input) {
  const safe = isPlainObject(input) ? input : {};
  const rawTarget = hasKey(safe, 'target_app_version')
    ? safe.target_app_version
    : safe.targetVersion;
  const target = parsePositiveInteger(rawTarget);
  const strategy =
    typeof safe.strategy === 'string' && safe.strategy.trim() !== ''
      ? safe.strategy.trim()
      : 'pause_resume';
  return {
    action,
    target_app_version: target === null ? (rawTarget === undefined ? null : rawTarget) : target,
    strategy,
    confirm: safe.confirm === true,
  };
}

export function buildReleaseBody(input) {
  return buildReleaseLikeBody('release', input);
}

export function buildRollbackBody(input) {
  return buildReleaseLikeBody('rollback', input);
}

export function buildAgentModesBody(input) {
  const safe = isPlainObject(input) ? input : {};
  const rawStart = safe.startHookMode !== undefined ? safe.startHookMode : safe.start_hook_mode;
  const rawTicket =
    safe.ticketToolMode !== undefined ? safe.ticketToolMode : safe.ticket_tool_mode;
  const startHookMode = typeof rawStart === 'string' ? rawStart.trim() : '';
  const ticketToolMode = typeof rawTicket === 'string' ? rawTicket.trim() : '';
  if (!START_HOOK_MODES.includes(startHookMode) || !TICKET_TOOL_MODES.includes(ticketToolMode)) {
    return null;
  }
  return {
    start_hook_mode: startHookMode,
    ticket_tool_mode: ticketToolMode,
  };
}
