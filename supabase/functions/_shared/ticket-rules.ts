/**
 * Ticket creation decision table (Phase 2, AGENT-14; priority rules TICKET-02).
 *
 * Implements plan section 4 "When to create a ticket" and section 6 priority
 * rules as one pure module. Phase 3 (post-call fallback in the webhook
 * pipeline) and Phase 4 (live create_ticket tool) import this file unchanged
 * so the agent prompt, the live tool and the post-call fallback cannot drift.
 *
 * Decision summary:
 *   - silent/cut-off/abandoned and wrong-number/spam/sales calls never create
 *     a ticket;
 *   - address-only, price-listed-and-answered, house-construction without an
 *     estimate, and visit-only/wants-to-buy situations create no ticket;
 *   - complaint about a past purchase/delivery/bill -> complaint, high
 *     (urgent when urgency is high or sentiment is negative, TICKET-02);
 *   - house construction with estimate_required yes -> estimate_request, high
 *     (including sites outside Vizag or unsure sites);
 *   - unlisted/unconfirmed price/brand/size, wants-staff-to-confirm, or
 *     Finolex Silver on request -> product_followup, normal;
 *   - callback requested -> callback, normal;
 *   - when several triggers apply the precedence is deterministic:
 *     complaint > estimate_request > product_followup > callback > none;
 *   - an explicit extracted ticket_needed=yes with a valid ticket_type is
 *     honoured as a fallback (priority rules still apply);
 *   - an existing open ticket of the same type with merging enabled returns
 *     action `merge_event` and ticket_needed `no` (ticket_type stays the
 *     would-be type so callers know which ticket to attach the event to).
 *
 * Erasable TypeScript only (no enums/namespaces, no Node imports, no env
 * reads, no I/O) so `node --test` runs it today and Deno runs it later.
 */

export type TicketType = 'estimate_request' | 'product_followup' | 'complaint' | 'callback' | 'other';
export type TicketPriority = 'urgent' | 'high' | 'normal' | 'low';
export type TicketAction = 'create' | 'merge_event' | 'none';

export interface TicketDecision {
  ticket_needed: 'yes' | 'no';
  ticket_type: TicketType | null;
  priority: TicketPriority | null;
  action: TicketAction;
  reason: string;
}

export interface TicketDecisionInput {
  call_intent?: string | null;
  estimate_required?: string | null;
  callback_requested?: string | null;
  price_listed_and_answered?: boolean;
  unlisted_or_unconfirmed?: boolean;
  wants_staff_to_confirm?: boolean;
  silver_on_request?: boolean;
  complaint_past_purchase?: boolean;
  silent_or_abandoned?: boolean;
  wrong_number_spam_sales?: boolean;
  visit_only?: boolean;
  urgency?: string | null;
  sentiment?: string | null;
  existing_open_ticket_same_type?: boolean;
  merge_enabled?: boolean;
  ticket_needed?: string | null;
  ticket_type?: string | null;
  ticket_summary?: string | null;
}

const TICKET_TYPES: string[] = [
  'estimate_request',
  'product_followup',
  'complaint',
  'callback',
  'other',
];

function normaliseToken(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function isTicketType(value: string): boolean {
  return TICKET_TYPES.includes(value);
}

function noTicket(reason: string): TicketDecision {
  return {
    ticket_needed: 'no',
    ticket_type: null,
    priority: null,
    action: 'none',
    reason,
  };
}

/**
 * Priority rules (plan section 6 / TICKET-02):
 *   - estimate_request and complaint are high;
 *   - urgency high or negative sentiment on a complaint raises it one level
 *     (high -> urgent);
 *   - everything else is normal.
 */
export function ticketPriority(
  type: string,
  urgency?: string | null,
  sentiment?: string | null,
): 'urgent' | 'high' | 'normal' {
  const normalisedType = normaliseToken(type);
  if (normalisedType === 'estimate_request') return 'high';
  if (normalisedType === 'complaint') {
    const highUrgency = normaliseToken(urgency) === 'high';
    const negativeSentiment = normaliseToken(sentiment) === 'negative';
    return highUrgency || negativeSentiment ? 'urgent' : 'high';
  }
  return 'normal';
}

/** Apply the AGENT-14 ticket decision table to one call's decision input. */
export function decideTicket(input: TicketDecisionInput): TicketDecision {
  const safe: TicketDecisionInput = input ?? {};

  // Calls that must never produce a ticket.
  if (safe.silent_or_abandoned === true) return noTicket('silent_or_abandoned');
  if (safe.wrong_number_spam_sales === true) return noTicket('wrong_number_spam_sales');
  if (safe.price_listed_and_answered === true) return noTicket('price_listed_and_answered');
  if (safe.visit_only === true) return noTicket('visit_only');

  const intent = normaliseToken(safe.call_intent);
  const estimateRequired = normaliseToken(safe.estimate_required);
  const callbackRequested = normaliseToken(safe.callback_requested);
  const urgency = normaliseToken(safe.urgency);
  const sentiment = normaliseToken(safe.sentiment);

  let type: string | null = null;
  let reason = '';

  // Precedence: complaint > estimate_request > product_followup > callback.
  if (safe.complaint_past_purchase === true) {
    type = 'complaint';
    reason = 'complaint_past_purchase';
  } else if (intent === 'house_construction' && estimateRequired === 'yes') {
    type = 'estimate_request';
    reason = 'house_construction_estimate_requested';
  } else if (safe.unlisted_or_unconfirmed === true) {
    type = 'product_followup';
    reason = 'unlisted_or_unconfirmed';
  } else if (safe.wants_staff_to_confirm === true) {
    type = 'product_followup';
    reason = 'wants_staff_to_confirm';
  } else if (safe.silver_on_request === true) {
    type = 'product_followup';
    reason = 'silver_on_request';
  } else if (callbackRequested === 'yes' || intent === 'callback_request') {
    type = 'callback';
    reason = 'callback_requested';
  }

  // Fallback: honour an explicit extracted ticket_needed=yes with a valid type.
  if (type === null) {
    const explicitNeeded = normaliseToken(safe.ticket_needed);
    const explicitType = normaliseToken(safe.ticket_type);
    if (explicitNeeded === 'yes' && isTicketType(explicitType)) {
      type = explicitType;
      reason = 'explicit_ticket_needed';
    }
  }

  if (type === null) return noTicket('no_ticket_trigger');

  const priority = ticketPriority(type, urgency, sentiment);

  if (safe.existing_open_ticket_same_type === true && safe.merge_enabled === true) {
    return {
      ticket_needed: 'no',
      ticket_type: type as TicketType,
      priority,
      action: 'merge_event',
      reason: 'merge_existing_open_ticket',
    };
  }

  return {
    ticket_needed: 'yes',
    ticket_type: type as TicketType,
    priority,
    action: 'create',
    reason,
  };
}

/**
 * Map the 26 extracted output variables (plus optional boolean flags that are
 * not extractable enums, such as unlisted_or_unconfirmed or merge_enabled) onto
 * decideTicket. Used by the Phase 3 post-call ticket step.
 */
export function ticketDecisionFromVariables(
  variables: Record<string, unknown>,
  flags: Record<string, boolean | undefined> = {},
): TicketDecision {
  const vars = variables ?? {};
  const flagsSafe = flags ?? {};
  const read = (name: string): string => {
    const value = vars[name];
    return typeof value === 'string' ? value : '';
  };

  const intent = read('call_intent');
  const derivedComplaint = normaliseToken(intent) === 'complaint';

  const input: TicketDecisionInput = {
    call_intent: intent,
    estimate_required: read('estimate_required'),
    callback_requested: read('callback_requested'),
    urgency: read('urgency'),
    sentiment: read('sentiment'),
    ticket_needed: read('ticket_needed'),
    ticket_type: read('ticket_type'),
    ticket_summary: read('ticket_summary'),
    price_listed_and_answered: flagsSafe.price_listed_and_answered,
    unlisted_or_unconfirmed: flagsSafe.unlisted_or_unconfirmed,
    wants_staff_to_confirm: flagsSafe.wants_staff_to_confirm,
    silver_on_request: flagsSafe.silver_on_request,
    complaint_past_purchase:
      typeof flagsSafe.complaint_past_purchase === 'boolean'
        ? flagsSafe.complaint_past_purchase
        : derivedComplaint,
    silent_or_abandoned: flagsSafe.silent_or_abandoned,
    wrong_number_spam_sales: flagsSafe.wrong_number_spam_sales,
    visit_only: flagsSafe.visit_only,
    existing_open_ticket_same_type: flagsSafe.existing_open_ticket_same_type,
    merge_enabled: flagsSafe.merge_enabled,
  };

  return decideTicket(input);
}
