/**
 * Inbound webhook payload normaliser and plan-envelope builder
 * (Phase 3, PIPE-01..PIPE-09, CALLER-01/02/05, WALLET-02, PRIV-01, T-3-06).
 *
 * Turns a raw Sarvam inbound webhook payload into one deterministic plan
 * envelope for `apply_inbound_result`. It composes the frozen Phase 2
 * output-variable validator and ticket decision table unchanged with the
 * shared phone, privacy, scoring, wallet, quote and callback modules.
 *
 * Erasable TypeScript only (no Node imports, no env reads, no I/O).
 */

import {
  OUTPUT_VARIABLE_NAMES,
  validateExtractedVariables,
} from './agent-variables.ts';
import { ticketDecisionFromVariables, ticketPriority } from './ticket-rules.ts';
import { callerIdentity, normalisePhoneE164 } from './phone.ts';
import { maskTranscript } from './privacy.ts';
import { computeLeadScore, isRepeatCallerWithin7Days } from './scoring.ts';
import { computeCallCharge } from './wallet.ts';
import { detectQuotedMismatch } from './quote-check.ts';
import { resolveCallbackTime } from './callback-time.ts';
import type { CatalogRowForQuote } from './quote-check.ts';
import type { RateRow } from './wallet.ts';

export { isRepeatCallerWithin7Days } from './scoring.ts';

void isRepeatCallerWithin7Days;

export interface InboundNormaliseContext {
  maskPii: boolean;
  scoring?: unknown;
  publishedCatalog?: CatalogRowForQuote[] | null;
  languages?: string[] | null;
  isRepeatCaller7d?: boolean;
  rates?: RateRow[] | null;
}

export interface TicketPlan {
  action: 'create' | 'none';
  ticket_type: string | null;
  priority: string | null;
  summary: string;
  reason: string;
}

export interface CallbackPlan {
  requested: boolean;
  time_text: string;
  due_at: string | null;
  number_e164: string | null;
}

export interface NormalisedInboundResult {
  interaction_id: string;
  app_id: string | null;
  app_version: number | null;
  deployment_id: string | null;
  phone_e164: string | null;
  withheld: boolean;
  dialed_number: string | null;
  customer_name: string;
  started_at: string | null;
  ended_at: string | null;
  duration_sec: number | null;
  transcript: unknown;
  variables: Record<string, string>;
  raw_out_of_enum: Array<{ name: string; value: string }>;
  extraction_missing: boolean;
  invalid_extraction: boolean;
  empty_extraction: boolean;
  call_intent: string;
  call_outcome: string;
  sentiment: string;
  urgency: string;
  product_category: string | null;
  brand: string;
  series: string;
  quantity_text: string;
  site_in_vizag: string;
  estimate_required: string;
  quoted_items: string;
  visit_branch: string | null;
  visit_time_text: string;
  unanswered_question: string;
  summary: string | null;
  language: string | null;
  transferred: boolean;
  end_reason: string | null;
  visit_planned: boolean;
  abandoned: boolean;
  spam: boolean;
  do_not_call: boolean;
  ticket_plan: TicketPlan;
  callback: CallbackPlan;
  quote_check: ReturnType<typeof detectQuotedMismatch>;
  score_plan: ReturnType<typeof computeLeadScore>;
  wallet_plan: ReturnType<typeof computeCallCharge>;
  review_flags: string[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function trimmedString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function firstNonEmptyString(values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed.length > 0) return trimmed;
    }
  }
  return null;
}

function toIsoOrNull(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  const parsed = new Date(trimmed);
  if (!Number.isFinite(parsed.getTime())) return null;
  return parsed.toISOString();
}

function parseIntegerOrNull(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) && Number.isInteger(value) ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^-?\d+$/.test(trimmed)) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) && Number.isInteger(parsed) ? parsed : null;
  }
  return null;
}

function parseDurationSec(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.length === 0 || !/^\d+(?:\.\d+)?$/.test(trimmed)) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  }
  return null;
}

function hasReadableTranscript(transcript: unknown): boolean {
  if (!Array.isArray(transcript)) return false;
  for (const turn of transcript) {
    if (turn === null || typeof turn !== 'object' || Array.isArray(turn)) continue;
    const record = turn as Record<string, unknown>;
    for (const key of ['en_text', 'indic_text', 'text']) {
      const value = record[key];
      if (typeof value === 'string' && value.trim().length > 0) return true;
    }
  }
  return false;
}

function isWrongLanguage(language: string | null, languages: unknown): boolean {
  if (language === null) return false;
  if (!Array.isArray(languages) || languages.length === 0) return false;
  const strings = languages.filter((entry): entry is string => typeof entry === 'string');
  if (strings.length === 0) return false;
  const normalised = language.trim().toLowerCase();
  return !strings.some((entry) => entry.trim().toLowerCase() === normalised);
}

function validTicketTypeOrOther(candidate: string): string {
  const trimmed = candidate.trim();
  if (trimmed.length === 0) return 'other';
  const probe = ticketDecisionFromVariables(
    {
      call_intent: '',
      estimate_required: '',
      callback_requested: '',
      urgency: '',
      sentiment: '',
      ticket_needed: 'yes',
      ticket_type: trimmed,
      ticket_summary: '',
    },
    {},
  );
  return probe.action === 'create' && probe.ticket_type ? probe.ticket_type : 'other';
}

/** Extract a trimmed non-empty `interaction_id` from a plain payload object. */
export function extractInteractionId(raw: unknown): string | null {
  if (!isPlainObject(raw)) return null;
  const value = raw.interaction_id;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** Build the deterministic plan envelope for one inbound call payload. */
export function normaliseInboundPayload(
  raw: unknown,
  context: InboundNormaliseContext,
): NormalisedInboundResult {
  const payload: Record<string, unknown> = isPlainObject(raw) ? raw : {};
  const ctx = context ?? ({} as InboundNormaliseContext);
  const metadata: Record<string, unknown> = isPlainObject(payload.metadata)
    ? payload.metadata
    : {};

  const interactionId = extractInteractionId(payload) ?? '';
  const appId = firstNonEmptyString([payload.app_id]);
  const appVersion = parseIntegerOrNull(payload.app_version);
  const deploymentId = firstNonEmptyString([payload.deployment_id]);

  const identity = callerIdentity(payload.user_phone_number);
  const dialedNumber = normalisePhoneE164(payload.agent_phone_number);

  const startedAt = toIsoOrNull(payload.start_datetime);
  const endedAt = toIsoOrNull(payload.end_datetime);
  const durationSec = parseDurationSec(payload.duration);

  const transcript = maskTranscript(payload.interaction_transcript ?? null, ctx.maskPii === true);

  const variableSource = isPlainObject(payload.output_agent_variables)
    ? payload.output_agent_variables
    : isPlainObject(payload.final_agent_variables)
      ? payload.final_agent_variables
      : {};
  const validation = validateExtractedVariables(variableSource);
  const variables = validation.normalised;
  const rawOutOfEnum = validation.outOfEnum.map((entry) => ({
    name: entry.name,
    value: entry.value,
  }));

  const readVar = (name: string): string => {
    const value = variables[name];
    return typeof value === 'string' ? value.trim() : '';
  };

  const extractionMissing = validation.missing.length > 0;
  const invalidExtraction =
    validation.outOfEnum.length > 0 ||
    validation.errors.some((message) => !message.startsWith('missing variable'));
  const emptyExtraction = OUTPUT_VARIABLE_NAMES.every(
    (name) => readVar(name).length === 0,
  );

  const customerName = readVar('customer_name');
  const callIntent = readVar('call_intent');
  const abandoned = durationSec !== null && durationSec < 10 && emptyExtraction;
  const callOutcome = abandoned ? 'abandoned' : readVar('call_outcome');
  const sentiment = readVar('sentiment');
  const urgency = readVar('urgency');
  const productCategoryRaw = readVar('product_category');
  const productCategory =
    productCategoryRaw === '' || productCategoryRaw === 'none' ? null : productCategoryRaw;
  const brand = readVar('brand');
  const series = readVar('series');
  const quantityText = readVar('quantity_text');
  const siteInVizag = readVar('site_in_vizag');
  const estimateRequired = readVar('estimate_required');
  const quotedItems = readVar('quoted_items');
  const visitBranchRaw = readVar('visit_branch');
  const visitBranch =
    visitBranchRaw === '' || visitBranchRaw === 'none' ? null : visitBranchRaw;
  const visitTimeText = readVar('visit_time_text');
  const unansweredQuestion = readVar('unanswered_question');
  const callSummary = readVar('call_summary');
  const summary = callSummary.length > 0 ? callSummary : null;

  const languageRaw = firstNonEmptyString([
    payload.language,
    metadata.language,
    metadata.language_name,
  ]);
  const language = languageRaw === null ? null : languageRaw.slice(0, 40);
  const endReason = firstNonEmptyString([metadata.end_reason, metadata.ended_by]);

  const spam = callOutcome === 'spam';
  const doNotCall = readVar('do_not_call') === 'yes';
  const transferred =
    callOutcome === 'transferred' ||
    (endReason !== null && endReason.toLowerCase() === 'call_transfer');
  const visitPlanned =
    callIntent === 'purchase_visit' &&
    visitBranch !== null &&
    visitBranch !== 'unsure';

  const decision = ticketDecisionFromVariables(variables, {
    silent_or_abandoned: abandoned,
    wrong_number_spam_sales: spam,
  });

  const buildTicketSummary = (ticketType: string): string => {
    const ticketSummary = readVar('ticket_summary');
    if (ticketSummary.length > 0) return ticketSummary;
    if (callSummary.length > 0) return callSummary;
    return `Follow-up requested (${ticketType})`;
  };

  let ticketPlan: TicketPlan;
  if (decision.action === 'create' && decision.ticket_type) {
    const ticketType = decision.ticket_type;
    ticketPlan = {
      action: 'create',
      ticket_type: ticketType,
      priority: decision.priority,
      summary: buildTicketSummary(ticketType),
      reason: decision.reason,
    };
  } else if (
    decision.action === 'none' &&
    (callOutcome === 'ticket_created' || callOutcome === 'message_taken')
  ) {
    const ticketType = validTicketTypeOrOther(readVar('ticket_type'));
    ticketPlan = {
      action: 'create',
      ticket_type: ticketType,
      priority: ticketPriority(ticketType, urgency, sentiment),
      summary: buildTicketSummary(ticketType),
      reason: 'outcome_implies_ticket',
    };
  } else {
    ticketPlan = {
      action: 'none',
      ticket_type: null,
      priority: null,
      summary: '',
      reason: decision.reason,
    };
  }

  const callbackRequested = readVar('callback_requested') === 'yes';
  const callbackTimeText = readVar('callback_time_text');
  const callbackResolved = resolveCallbackTime({
    callback_datetime: readVar('callback_datetime'),
    callback_time_text: callbackTimeText,
    call_started_at: startedAt,
  });
  const callback = {
    requested: callbackRequested,
    time_text: callbackTimeText,
    due_at: callbackResolved.due_at,
    number_e164: normalisePhoneE164(readVar('callback_number')),
  };

  const quoteCheck = detectQuotedMismatch(quotedItems, ctx.publishedCatalog);

  const scorePlan = computeLeadScore({
    variables,
    durationSec,
    isRepeatCaller7d: ctx.isRepeatCaller7d === true,
    scoring: ctx.scoring,
    emptyExtraction,
  });

  const walletPlan = computeCallCharge({
    durationSec,
    direction: 'inbound',
    purpose: 'inbound',
    outcome: callOutcome,
    startedAt,
    rates: ctx.rates,
  });

  const flags: string[] = [];
  if (sentiment === 'negative') flags.push('negative_sentiment');
  if (urgency === 'high') flags.push('high_urgency');
  if (callIntent === 'complaint' || ticketPlan.ticket_type === 'complaint') {
    flags.push('complaint');
  }
  if (emptyExtraction) flags.push('empty_extraction');
  if (invalidExtraction) flags.push('invalid_extraction');
  if (quoteCheck.mismatch) flags.push('quoted_mismatch');
  if (
    durationSec !== null &&
    durationSec >= 10 &&
    !hasReadableTranscript(transcript)
  ) {
    flags.push('unclear_transcript');
  }
  if (isWrongLanguage(language, ctx.languages)) flags.push('wrong_language');
  const reviewFlags = Array.from(new Set(flags)).sort();

  return {
    interaction_id: interactionId,
    app_id: appId,
    app_version: appVersion,
    deployment_id: deploymentId,
    phone_e164: identity.phone_e164,
    withheld: identity.withheld,
    dialed_number: dialedNumber,
    customer_name: customerName,
    started_at: startedAt,
    ended_at: endedAt,
    duration_sec: durationSec,
    transcript,
    variables,
    raw_out_of_enum: rawOutOfEnum,
    extraction_missing: extractionMissing,
    invalid_extraction: invalidExtraction,
    empty_extraction: emptyExtraction,
    call_intent: callIntent,
    call_outcome: callOutcome,
    sentiment,
    urgency,
    product_category: productCategory,
    brand,
    series,
    quantity_text: quantityText,
    site_in_vizag: siteInVizag,
    estimate_required: estimateRequired,
    quoted_items: quotedItems,
    visit_branch: visitBranch,
    visit_time_text: visitTimeText,
    unanswered_question: unansweredQuestion,
    summary,
    language,
    transferred,
    end_reason: endReason,
    visit_planned: visitPlanned,
    abandoned,
    spam,
    do_not_call: doNotCall,
    ticket_plan: ticketPlan,
    callback,
    quote_check: quoteCheck,
    score_plan: scorePlan,
    wallet_plan: walletPlan,
    review_flags: reviewFlags,
  };
}
