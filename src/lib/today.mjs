// Pure Today view-model builder. No framework, Node or env imports.
import { toDate } from './ist.mjs';

export const VISIT_LOOKBACK_DAYS = 14;
export const CALL_LOOKBACK_DAYS = 7;
export const FAILED_TRANSFER_RING_MINUTES = 30;
export const DUE_SOON_HOURS = 4;

const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

const PRIORITIES = ['urgent', 'high', 'normal', 'low'];
const PRIORITY_RANK = { urgent: 4, high: 3, normal: 2, low: 1 };
const ACTIVE_TICKET_STATUSES = ['open', 'in_progress', 'waiting_customer'];

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function asRecords(value) {
  if (!Array.isArray(value)) return [];
  return value.filter((item) => isRecord(item));
}

function toFiniteNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function toMs(value) {
  const date = toDate(value);
  return date ? date.getTime() : null;
}

function ascTime(aValue, bValue) {
  const a = toMs(aValue);
  const b = toMs(bValue);
  const aKey = a === null ? Number.POSITIVE_INFINITY : a;
  const bKey = b === null ? Number.POSITIVE_INFINITY : b;
  return aKey - bKey;
}

function descTime(aValue, bValue) {
  const a = toMs(aValue);
  const b = toMs(bValue);
  const aKey = a === null ? Number.NEGATIVE_INFINITY : a;
  const bKey = b === null ? Number.NEGATIVE_INFINITY : b;
  return bKey - aKey;
}

function pad4(value) {
  return String(value ?? 0).padStart(4, '0');
}

function ticketNumber(ticket) {
  return `T-${pad4(ticket.number)}`;
}

function ticketItem(ticket) {
  return {
    kind: 'ticket',
    id: ticket.id ?? null,
    ticket_number: ticketNumber(ticket),
    type: ticket.type ?? null,
    priority: ticket.priority ?? null,
    status: ticket.status ?? null,
    summary: ticket.summary ?? '',
    due_at: ticket.due_at ?? null,
    created_at: ticket.created_at ?? null,
  };
}

function makeSection(key, title, items) {
  return { key, title, items, count: items.length };
}

function byPriorityThenOldest(a, b) {
  return priorityRank(b.priority) - priorityRank(a.priority) || ascTime(a.created_at, b.created_at);
}

export function priorityRank(priority) {
  return PRIORITY_RANK[priority] ?? 0;
}

export function isSlaConfigured(slaHours) {
  if (!isRecord(slaHours)) return false;
  for (const priority of PRIORITIES) {
    if (!(priority in slaHours)) continue;
    const hours = toFiniteNumber(slaHours[priority]);
    if (hours !== null && hours > 0) return true;
  }
  return false;
}

export function buildTodayViewModel(input, options = {}) {
  const source = isRecord(input) ? input : {};
  const opts = isRecord(options) ? options : {};
  const tickets = asRecords(source.tickets);
  const calls = asRecords(source.calls);
  const followups = asRecords(source.followups);
  const settings = isRecord(source.settings) ? source.settings : {};

  const nowDate = toDate(opts.now) ?? new Date();
  const nowMs = nowDate.getTime();
  const nowIso = new Date(nowMs).toISOString();
  const visitCutoff = nowMs - VISIT_LOOKBACK_DAYS * DAY_MS;
  const callCutoff = nowMs - CALL_LOOKBACK_DAYS * DAY_MS;

  const activeTickets = tickets.filter((ticket) => ACTIVE_TICKET_STATUSES.includes(ticket.status));

  // 1. Estimate requests waiting
  const estimateItems = activeTickets
    .filter((ticket) => ticket.type === 'estimate_request')
    .map(ticketItem)
    .sort(byPriorityThenOldest);

  // 2. Complaints & urgent tickets
  const complaintItems = activeTickets
    .filter(
      (ticket) =>
        ticket.type !== 'estimate_request' &&
        (ticket.type === 'complaint' || ticket.priority === 'urgent' || ticket.priority === 'high'),
    )
    .map(ticketItem)
    .sort(byPriorityThenOldest);

  // 3. Planned visits (14-day lookback)
  const plannedVisitItems = calls
    .filter((call) => {
      if (call.visit_planned !== true) return false;
      const startedMs = toMs(call.started_at);
      return startedMs !== null && startedMs >= visitCutoff;
    })
    .map((call) => ({
      kind: 'call',
      id: call.id ?? null,
      contact_id: call.contact_id ?? null,
      started_at: call.started_at,
      visit_branch: call.visit_branch ?? null,
      visit_time_text: call.visit_time_text ?? null,
      summary: call.summary ?? '',
    }))
    .sort((a, b) => descTime(a.started_at, b.started_at));

  // 4. Callbacks due
  const callbackItems = followups
    .filter((followup) => {
      if (followup.kind !== 'callback' || followup.status !== 'scheduled') return false;
      if (followup.due_at === null || followup.due_at === undefined) return true;
      const dueMs = toMs(followup.due_at);
      return dueMs !== null && dueMs <= nowMs;
    })
    .map((followup) => ({
      kind: 'followup',
      id: followup.id ?? null,
      contact_id: followup.contact_id ?? null,
      ticket_id: followup.ticket_id ?? null,
      requested_text: followup.requested_text ?? '',
      due_at: followup.due_at ?? null,
      mode: followup.mode ?? null,
      created_at: followup.created_at ?? null,
    }))
    .sort((a, b) => {
      const aDue = a.due_at === null ? null : toMs(a.due_at);
      const bDue = b.due_at === null ? null : toMs(b.due_at);
      if (aDue === null && bDue !== null) return 1;
      if (aDue !== null && bDue === null) return -1;
      if (aDue !== null && bDue !== null && aDue !== bDue) return aDue - bDue;
      return ascTime(a.created_at, b.created_at);
    });

  // 5. Flagged calls (negative sentiment, 7-day lookback)
  const flaggedItems = calls
    .filter((call) => {
      const startedMs = toMs(call.started_at);
      if (startedMs === null || startedMs < callCutoff) return false;
      const negativeSentiment = call.sentiment === 'negative';
      const flagged =
        Array.isArray(call.review_flags) && call.review_flags.includes('negative_sentiment');
      return negativeSentiment || flagged;
    })
    .map((call) => ({
      kind: 'call',
      id: call.id ?? null,
      contact_id: call.contact_id ?? null,
      started_at: call.started_at,
      sentiment: call.sentiment ?? null,
      summary: call.summary ?? '',
      review_flags: Array.isArray(call.review_flags) ? call.review_flags.slice() : [],
    }))
    .sort((a, b) => descTime(a.started_at, b.started_at));

  // 6. Missed & lost calls
  const abandonedCallItems = calls
    .filter((call) => {
      if (call.outcome !== 'abandoned') return false;
      const startedMs = toMs(call.started_at);
      return startedMs !== null && startedMs >= callCutoff;
    })
    .map((call) => ({
      kind: 'call',
      source: 'abandoned_call',
      id: call.id ?? null,
      contact_id: call.contact_id ?? null,
      started_at: call.started_at,
      outcome: call.outcome,
      summary: call.summary ?? '',
    }));

  const missedFollowupItems = followups
    .filter(
      (followup) =>
        followup.kind === 'missed_call' &&
        (followup.status === 'scheduled' || followup.status === 'needs_review'),
    )
    .map((followup) => ({
      kind: 'followup',
      source: 'missed_call',
      id: followup.id ?? null,
      contact_id: followup.contact_id ?? null,
      ticket_id: followup.ticket_id ?? null,
      requested_text: followup.requested_text ?? '',
      due_at: followup.due_at ?? null,
      mode: followup.mode ?? null,
      created_at: followup.created_at ?? null,
    }));

  const missedLostItems = [...abandonedCallItems, ...missedFollowupItems].sort((a, b) => {
    const aTime = a.kind === 'call' ? a.started_at : a.created_at;
    const bTime = b.kind === 'call' ? b.started_at : b.created_at;
    return descTime(aTime, bTime);
  });

  // 7. Possible failed transfers (7-day lookback)
  const failedTransferItems = [];
  for (const call of calls) {
    if (call.transferred !== true || call.transfer_answered === true) continue;
    const startedMs = toMs(call.started_at);
    if (startedMs === null || startedMs < callCutoff) continue;

    if (call.transfer_answered === false) {
      failedTransferItems.push({
        kind: 'call',
        id: call.id ?? null,
        contact_id: call.contact_id ?? null,
        started_at: call.started_at,
        transfer_answered: false,
        reason: 'marked_not_answered',
      });
      continue;
    }

    if (call.transfer_answered === null || call.transfer_answered === undefined) {
      const contactId = call.contact_id;
      if (contactId === null || contactId === undefined || contactId === '') continue;
      const hasRering = calls.some((other) => {
        if (other === call) return false;
        if (call.id !== undefined && call.id !== null && other.id === call.id) return false;
        if (other.contact_id !== contactId) return false;
        if (other.direction === 'outbound') return false;
        const otherMs = toMs(other.started_at);
        if (otherMs === null) return false;
        return (
          otherMs > startedMs &&
          otherMs <= startedMs + FAILED_TRANSFER_RING_MINUTES * MINUTE_MS
        );
      });
      if (hasRering) {
        failedTransferItems.push({
          kind: 'call',
          id: call.id ?? null,
          contact_id: call.contact_id ?? null,
          started_at: call.started_at,
          transfer_answered: null,
          reason: 'rerang_within_30m',
        });
      }
    }
  }
  failedTransferItems.sort((a, b) => descTime(a.started_at, b.started_at));

  // 8. Unanswered questions (7-day lookback)
  const unansweredItems = calls
    .filter((call) => {
      if (typeof call.unanswered_question !== 'string' || call.unanswered_question.trim() === '') {
        return false;
      }
      const startedMs = toMs(call.started_at);
      return startedMs !== null && startedMs >= callCutoff;
    })
    .map((call) => ({
      kind: 'call',
      id: call.id ?? null,
      contact_id: call.contact_id ?? null,
      started_at: call.started_at,
      unanswered_question: call.unanswered_question.trim(),
      summary: call.summary ?? '',
    }))
    .sort((a, b) => descTime(a.started_at, b.started_at));

  // 9. Low balance (only when threshold configured and balance <= threshold)
  const balanceValue = toFiniteNumber(source.walletBalance);
  const thresholdValue = toFiniteNumber(settings.low_balance_amount);
  const lowBalanceItems = [];
  if (balanceValue !== null && thresholdValue !== null && balanceValue <= thresholdValue) {
    lowBalanceItems.push({ kind: 'balance', balance: balanceValue, threshold: thresholdValue });
  }

  // 10. Near / past-due tickets (only when SLA hours are configured)
  const slaConfigured = isSlaConfigured(settings.sla_hours);
  const dueTicketItems = [];
  if (slaConfigured) {
    const dueCutoff = nowMs + DUE_SOON_HOURS * HOUR_MS;
    for (const ticket of activeTickets) {
      if (ticket.due_at === null || ticket.due_at === undefined) continue;
      const dueMs = toMs(ticket.due_at);
      if (dueMs === null || dueMs > dueCutoff) continue;
      const item = ticketItem(ticket);
      item.overdue = dueMs < nowMs;
      dueTicketItems.push(item);
    }
    dueTicketItems.sort((a, b) => {
      const aDue = toMs(a.due_at);
      const bDue = toMs(b.due_at);
      const aKey = aDue === null ? Number.POSITIVE_INFINITY : aDue;
      const bKey = bDue === null ? Number.POSITIVE_INFINITY : bDue;
      return aKey - bKey;
    });
  }

  const sections = [
    makeSection('estimate_requests', 'Estimate requests waiting', estimateItems),
    makeSection('complaints_urgent', 'Complaints & urgent tickets', complaintItems),
    makeSection('planned_visits', 'Planned visits', plannedVisitItems),
    makeSection('due_callbacks', 'Callbacks due', callbackItems),
    makeSection('flagged_calls', 'Flagged calls (negative sentiment)', flaggedItems),
    makeSection('missed_lost_calls', 'Missed & lost calls', missedLostItems),
    makeSection('failed_transfers', 'Possible failed transfers', failedTransferItems),
    makeSection('unanswered_questions', 'Unanswered questions', unansweredItems),
  ];
  if (lowBalanceItems.length > 0) {
    sections.push(makeSection('low_balance', 'Low balance', lowBalanceItems));
  }
  if (slaConfigured) {
    sections.push(makeSection('due_tickets', 'Near / past-due tickets', dueTicketItems));
  }

  return {
    now: nowIso,
    sections,
    slaConfigured,
    balance: balanceValue,
    lowBalanceThreshold: thresholdValue,
  };
}
