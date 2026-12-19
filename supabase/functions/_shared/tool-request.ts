/**
 * Pure create_ticket argument contract for the live mid-call tool
 * (Phase 4, LIVE-01, LIVE-02, LIVE-04, TICKET-02).
 *
 * Erasable TypeScript only (no tsc-only runtime constructs, no Node
 * imports, no environment reads, no I/O) so `node --test` runs it today and
 * Deno runs it in the Edge Function later. Web Crypto is the only platform
 * API used (SHA-256 digest).
 *
 * Key rules:
 *   - caller identity comes only from call-context fields
 *     (caller_number / user_phone_number / user_identifier) normalised via
 *     the shared normalisePhoneE164; spoken fields are never identity;
 *   - ticket priority comes from the shared Phase 2 ticketPriority table
 *     imported unchanged from ticket-rules.ts;
 *   - the digest is SHA-256 over the stable JSON of the normalised arguments
 *     excluding interaction_id (the tool_requests key already carries it);
 *   - reply strings and the timeout constant are exported once and imported
 *     by the HTTP handler so they cannot drift.
 */

import { ticketPriority } from './ticket-rules.ts';
import { normalisePhoneE164 } from './phone.ts';

export const TOOL_NAME = 'create_ticket';
export const CALM_FAILURE_REPLY = 'I have noted your request, the team will contact you.';
export const LITE_TICKET_REPLY = 'I have noted your request.';
export const TOOL_TIMEOUT_MS = 2500;

export interface TicketToolArgs {
  caller_number: string;
  call_intent: string;
  ticket_type: string;
  priority: 'urgent' | 'high' | 'normal';
  urgency: string;
  sentiment: string;
  summary: string;
  customer_name: string;
  site_place: string;
  site_in_vizag: string;
  estimate_required: string;
  requirements_text: string;
  product_category: string;
  brand: string;
  series: string;
  quantity_text: string;
  callback_time_text: string;
  unanswered_question: string;
}

const TICKET_TYPES: string[] = [
  'estimate_request',
  'product_followup',
  'complaint',
  'callback',
  'other',
];
const URGENCY_VALUES: string[] = ['high', 'normal', 'low'];
const SENTIMENT_VALUES: string[] = ['positive', 'neutral', 'negative'];
const SITE_IN_VIZAG_VALUES: string[] = ['yes', 'no', 'unknown'];
const ESTIMATE_REQUIRED_VALUES: string[] = ['yes', 'no', 'not_asked'];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function trimmedText(value: unknown, maxLength = 1000): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

function normalisedToken(value: unknown, allowed: string[]): string {
  const token = trimmedText(value).toLowerCase();
  return allowed.includes(token) ? token : '';
}

function firstNonEmptyString(values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.trim().length > 0) return value;
  }
  return '';
}

/**
 * Deterministic JSON serialisation: object keys sorted recursively, array
 * order preserved, undefined object properties omitted like JSON, array
 * undefined slots become null. Throws on unsupported values (functions,
 * symbols, bigint, top-level undefined).
 */
function stringifyValue(value: unknown): string | undefined {
  if (value === null) return 'null';
  const kind = typeof value;
  if (kind === 'string' || kind === 'boolean') return JSON.stringify(value);
  if (kind === 'number') {
    return Number.isFinite(value as number) ? JSON.stringify(value) : 'null';
  }
  if (kind === 'undefined') return undefined;
  if (kind === 'bigint' || kind === 'function' || kind === 'symbol') {
    throw new TypeError('stableStringify: unsupported value type');
  }
  if (Array.isArray(value)) {
    const parts = value.map((item) => {
      const serialised = stringifyValue(item);
      return serialised === undefined ? 'null' : serialised;
    });
    return '[' + parts.join(',') + ']';
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    const parts: string[] = [];
    for (const key of keys) {
      const serialised = stringifyValue(record[key]);
      if (serialised === undefined) continue;
      parts.push(JSON.stringify(key) + ':' + serialised);
    }
    return '{' + parts.join(',') + '}';
  }
  throw new TypeError('stableStringify: unsupported value');
}

/** Deterministic JSON with recursively sorted object keys. */
export function stableStringify(value: unknown): string {
  const serialised = stringifyValue(value);
  if (serialised === undefined) {
    throw new TypeError('stableStringify: unsupported top-level value');
  }
  return serialised;
}

/**
 * Normalise untrusted create_ticket arguments from the live tool body.
 * Returns { interaction_id, args } or null when the input is not a plain
 * object or carries no trimmed non-empty interaction_id. Never mutates the
 * input; unknown keys are ignored.
 */
export function normaliseTicketArguments(
  raw: unknown,
): { interaction_id: string; args: TicketToolArgs } | null {
  if (!isPlainObject(raw)) return null;

  const interactionId =
    typeof raw.interaction_id === 'string' ? raw.interaction_id.trim() : '';
  if (interactionId.length === 0) return null;

  // Caller identity is read only from call-context fields, never spoken ones.
  const rawPhone = firstNonEmptyString([
    raw.caller_number,
    raw.user_phone_number,
    raw.user_identifier,
  ]);
  const callerNumber = normalisePhoneE164(rawPhone) ?? '';

  const rawType = trimmedText(raw.ticket_type).toLowerCase();
  const ticketType = TICKET_TYPES.includes(rawType) ? rawType : 'other';

  let summary = trimmedText(raw.summary);
  if (summary.length === 0) summary = trimmedText(raw.ticket_summary);
  if (summary.length === 0) summary = `Follow-up requested (${ticketType})`;

  const urgency = normalisedToken(raw.urgency, URGENCY_VALUES);
  const sentiment = normalisedToken(raw.sentiment, SENTIMENT_VALUES);
  const priority = ticketPriority(ticketType, urgency, sentiment);

  const args: TicketToolArgs = {
    caller_number: callerNumber,
    call_intent: trimmedText(raw.call_intent),
    ticket_type: ticketType,
    priority,
    urgency,
    sentiment,
    summary,
    customer_name: trimmedText(raw.customer_name),
    site_place: trimmedText(raw.site_place),
    site_in_vizag: normalisedToken(raw.site_in_vizag, SITE_IN_VIZAG_VALUES),
    estimate_required: normalisedToken(raw.estimate_required, ESTIMATE_REQUIRED_VALUES),
    requirements_text: trimmedText(raw.requirements_text),
    product_category: trimmedText(raw.product_category),
    brand: trimmedText(raw.brand),
    series: trimmedText(raw.series),
    quantity_text: trimmedText(raw.quantity_text),
    callback_time_text: trimmedText(raw.callback_time_text),
    unanswered_question: trimmedText(raw.unanswered_question),
  };

  return { interaction_id: interactionId, args };
}

/**
 * Lowercase SHA-256 hex of stableStringify(args). interaction_id is excluded
 * because it is already part of the tool_requests unique key.
 */
export async function computeArgsDigest(args: TicketToolArgs): Promise<string> {
  const payload = stableStringify(args);
  const bytes = new TextEncoder().encode(payload);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const view = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < view.length; i += 1) {
    hex += view[i].toString(16).padStart(2, '0');
  }
  return hex;
}
