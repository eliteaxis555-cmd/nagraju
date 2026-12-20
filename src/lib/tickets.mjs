// Pure ticket transition, validation and display helpers (Phase 5, UI-05,
// TICKET-05, TICKET-08). Mirrors the migration 013 update_ticket contract
// verbatim (forward skipping allowed along the chain, no backward moves,
// estimate close requires outcome plus resolution note). No React, Node or
// framework imports; never mutates its inputs.

export const TICKET_STATUSES = ['open', 'in_progress', 'waiting_customer', 'resolved', 'closed'];

export const TICKET_TYPES = [
  'estimate_request',
  'product_followup',
  'complaint',
  'callback',
  'other',
];

export const TICKET_PRIORITIES = ['urgent', 'high', 'normal', 'low'];

export const ESTIMATE_OUTCOMES = ['won', 'lost', 'no_response'];

export const ALLOWED_TICKET_TRANSITIONS = Object.freeze({
  open: Object.freeze(['in_progress', 'waiting_customer', 'resolved']),
  in_progress: Object.freeze(['waiting_customer', 'resolved']),
  waiting_customer: Object.freeze(['resolved']),
  resolved: Object.freeze(['closed']),
  closed: Object.freeze([]),
});

const ALLOWED_PATCH_KEYS = ['status', 'outcome', 'resolution_note', 'note'];
const PRIORITY_RANK = { urgent: 4, high: 3, normal: 2, low: 1 };

const STATUS_LABELS = {
  open: 'Open',
  in_progress: 'In progress',
  waiting_customer: 'Waiting customer',
  resolved: 'Resolved',
  closed: 'Closed',
};

const TYPE_LABELS = {
  estimate_request: 'Estimate request',
  product_followup: 'Product follow-up',
  complaint: 'Complaint',
  callback: 'Callback',
  other: 'Other',
};

const PRIORITY_LABELS = {
  urgent: 'Urgent',
  high: 'High',
  normal: 'Normal',
  low: 'Low',
};

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function toTimeMs(value) {
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === 'number' || typeof value === 'string') {
    if (typeof value === 'string' && value.trim() === '') return null;
    const ms = new Date(value).getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

function compareIds(a, b) {
  const aId = a.id === null || a.id === undefined ? '' : String(a.id);
  const bId = b.id === null || b.id === undefined ? '' : String(b.id);
  if (aId < bId) return -1;
  if (aId > bId) return 1;
  return 0;
}

export function priorityRank(priority) {
  return hasOwn(PRIORITY_RANK, priority) ? PRIORITY_RANK[priority] : 0;
}

export function allowedNextStatuses(status) {
  if (
    typeof status !== 'string' ||
    !hasOwn(ALLOWED_TICKET_TRANSITIONS, status)
  ) {
    return [];
  }
  return [...ALLOWED_TICKET_TRANSITIONS[status]];
}

export function nextStatusOptionsForTicket(profile, ticket) {
  if (!isPlainObject(profile) || !isPlainObject(ticket)) return [];
  const role = profile.role;
  if (role !== 'admin' && role !== 'manager' && role !== 'agent') return [];

  const base = allowedNextStatuses(ticket.status);
  if (base.length === 0) return [];

  if (role === 'admin' || role === 'manager') return base;

  if (
    role === 'agent' &&
    typeof profile.id === 'string' &&
    typeof ticket.assigned_to === 'string' &&
    ticket.assigned_to === profile.id
  ) {
    return base;
  }

  return [];
}

export function validateTicketUpdate(ticket, patch) {
  if (!isPlainObject(ticket)) return { ok: false, error: 'Ticket is missing.' };
  if (!isPlainObject(patch)) return { ok: false, error: 'Nothing to update.' };

  const keys = Object.keys(patch);
  if (keys.length === 0) return { ok: false, error: 'Choose a status or add a note.' };
  for (const key of keys) {
    if (!ALLOWED_PATCH_KEYS.includes(key)) {
      return { ok: false, error: 'Unsupported ticket field.' };
    }
  }

  const out = {};

  if (hasOwn(patch, 'status')) {
    const value = patch.status;
    if (
      typeof value !== 'string' ||
      !allowedNextStatuses(ticket.status).includes(value)
    ) {
      return { ok: false, error: 'That status change is not allowed.' };
    }
    out.status = value;
  }

  if (hasOwn(patch, 'outcome')) {
    const value = patch.outcome;
    if (
      value !== null &&
      !(typeof value === 'string' && ESTIMATE_OUTCOMES.includes(value))
    ) {
      return { ok: false, error: 'Choose won, lost, or no response.' };
    }
    out.outcome = value;
  }

  if (hasOwn(patch, 'resolution_note')) {
    const value = patch.resolution_note;
    if (value === null) {
      out.resolution_note = null;
    } else if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed.length > 2000) {
        return { ok: false, error: 'Resolution note must be 2000 characters or fewer.' };
      }
      out.resolution_note = trimmed === '' ? null : trimmed;
    } else {
      return { ok: false, error: 'Resolution note must be text.' };
    }
  }

  if (hasOwn(patch, 'note')) {
    const value = patch.note;
    if (typeof value !== 'string') {
      return { ok: false, error: 'Note must be between 1 and 2000 characters.' };
    }
    const trimmed = value.trim();
    if (trimmed.length < 1 || trimmed.length > 2000) {
      return { ok: false, error: 'Note must be between 1 and 2000 characters.' };
    }
    out.note = trimmed;
  }

  if (out.status === 'closed' && ticket.type === 'estimate_request') {
    if (!ESTIMATE_OUTCOMES.includes(out.outcome)) {
      return {
        ok: false,
        error: 'Choose won, lost, or no response to close this estimate ticket.',
      };
    }
    if (typeof out.resolution_note !== 'string' || out.resolution_note.length === 0) {
      return {
        ok: false,
        error: 'Enter a resolution note before closing this estimate ticket.',
      };
    }
  }

  const hasOutcomeOrResolution =
    hasOwn(out, 'outcome') || hasOwn(out, 'resolution_note');
  const effectiveStatus = hasOwn(out, 'status') ? out.status : ticket.status;
  if (
    hasOutcomeOrResolution &&
    (effectiveStatus !== 'closed' || ticket.type !== 'estimate_request')
  ) {
    return {
      ok: false,
      error: 'Outcome and resolution note are set when closing a ticket.',
    };
  }

  if (
    !hasOwn(out, 'status') &&
    !hasOwn(out, 'note') &&
    !hasOwn(out, 'outcome') &&
    !hasOwn(out, 'resolution_note')
  ) {
    return { ok: false, error: 'Choose a status or add a note.' };
  }

  return { ok: true, patch: out };
}

export function ticketNumberLabel(number) {
  if (typeof number !== 'number' || !Number.isInteger(number) || number < 0) {
    return 'T-—';
  }
  return `T-${String(number).padStart(4, '0')}`;
}

export function groupTicketsByStatus(tickets) {
  const list = Array.isArray(tickets) ? tickets.filter(isPlainObject) : [];
  return TICKET_STATUSES.map((status) => ({
    status,
    tickets: list
      .filter((ticket) => ticket.status === status)
      .sort((a, b) => {
        const rankDiff = priorityRank(b.priority) - priorityRank(a.priority);
        if (rankDiff !== 0) return rankDiff;
        const aMs = toTimeMs(a.created_at);
        const bMs = toTimeMs(b.created_at);
        const aKey = aMs === null ? Number.POSITIVE_INFINITY : aMs;
        const bKey = bMs === null ? Number.POSITIVE_INFINITY : bMs;
        if (aKey !== bKey) return aKey - bKey;
        return compareIds(a, b);
      }),
  }));
}

export function filterTicketsByType(tickets, type) {
  const list = Array.isArray(tickets) ? tickets.slice() : [];
  if (!type || type === 'all') return list;
  return list.filter((ticket) => isPlainObject(ticket) && ticket.type === type);
}

function firstNonEmptyString(...values) {
  for (const value of values) {
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed.length > 0) return trimmed;
    }
  }
  return '';
}

export function estimateTicketDetails(ticket) {
  const details =
    isPlainObject(ticket) && isPlainObject(ticket.details) ? ticket.details : {};
  const read = (...keys) =>
    firstNonEmptyString(...keys.map((key) => details[key]));
  return {
    customer_name: read('customer_name', 'name') || '—',
    site_place: read('site_place', 'place') || '—',
    site_in_vizag: read('site_in_vizag', 'in_vizag') || '—',
    requirements_text: read('requirements_text', 'requirements') || '—',
    estimate_required: read('estimate_required', 'estimate_wanted') || '—',
  };
}

export function statusLabel(status) {
  if (typeof status === 'string' && hasOwn(STATUS_LABELS, status)) {
    return STATUS_LABELS[status];
  }
  return status === null || status === undefined ? '' : String(status);
}

export function typeLabel(type) {
  if (typeof type === 'string' && hasOwn(TYPE_LABELS, type)) {
    return TYPE_LABELS[type];
  }
  return type === null || type === undefined ? '' : String(type);
}

export function priorityLabel(priority) {
  if (typeof priority === 'string' && hasOwn(PRIORITY_LABELS, priority)) {
    return PRIORITY_LABELS[priority];
  }
  return priority === null || priority === undefined ? '' : String(priority);
}
