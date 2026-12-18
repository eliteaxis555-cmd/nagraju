/**
 * Output-variable contract for the inbound voice agent (Phase 2, AGENT-13).
 *
 * Plan section 4 "Output variables (extracted after the call)" is the single
 * source of truth for these 26 variables: names, order, types and enum labels
 * must match it exactly. Phase 3/4 code, the agent prompt generator and the
 * staging fixtures all import this module instead of re-declaring names.
 *
 * Validation rules (PIPE-09 alignment, T-2-04):
 *   - every one of the 26 names must be present on the input object; a
 *     missing key is reported in `missing` and normalised to '';
 *   - enum values must be strings; they are trimmed and lowercased before
 *     matching. An empty value (or whitespace-only) is accepted as "not
 *     applicable" and normalised to ''. A non-empty value outside the allowed
 *     list is never accepted silently: the raw string is kept in `outOfEnum`,
 *     normalised to '' and reported in `errors`;
 *   - string fields must be strings (empty allowed). Non-string values are
 *     reported in `errors` and normalised to '';
 *   - `callback_datetime` when non-empty must be ISO 8601 IST with a +05:30
 *     offset and `callback_number` when non-empty must be `+` plus 10-15
 *     digits; invalid values are reported and normalised to '';
 *   - unknown extra keys are ignored and never appear in `normalised`.
 *
 * Erasable TypeScript only (no enums/namespaces, no Node imports, no env
 * reads, no I/O) so `node --test` runs it today and Deno runs it later.
 */

export type OutputVariableType = 'enum' | 'string';

export interface OutputVariableSpec {
  name: string;
  type: OutputVariableType;
  values?: string[];
  description: string;
}

export interface OutOfEnumEntry {
  name: string;
  value: string;
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  missing: string[];
  outOfEnum: OutOfEnumEntry[];
  normalised: Record<string, string>;
}

export const OUTPUT_VARIABLE_NAMES: string[] = [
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
];

export const OUTPUT_VARIABLE_ENUMS: {
  call_intent: string[];
  call_outcome: string[];
  product_category: string[];
  site_in_vizag: string[];
  estimate_required: string[];
  visit_branch: string[];
  ticket_needed: string[];
  ticket_type: string[];
  sentiment: string[];
  urgency: string[];
  callback_requested: string[];
  do_not_call: string[];
} = {
  call_intent: [
    'branch_info',
    'product_enquiry',
    'price_enquiry',
    'house_construction',
    'purchase_visit',
    'callback_request',
    'complaint',
    'other',
  ],
  call_outcome: [
    'info_given',
    'ticket_created',
    'callback_requested',
    'visit_planned',
    'transferred',
    'message_taken',
    'abandoned',
    'spam',
    'other',
  ],
  product_category: [
    'wires',
    'switches',
    'lighting',
    'sanitary_plumbing',
    'fans_appliances',
    'jaguar',
    'other',
    'none',
  ],
  site_in_vizag: ['yes', 'no', 'unknown'],
  estimate_required: ['yes', 'no', 'not_asked'],
  visit_branch: ['head_office', 'lighting', 'sanitary_fans_appliances', 'jaguar', 'unsure', 'none'],
  ticket_needed: ['yes', 'no'],
  ticket_type: ['estimate_request', 'product_followup', 'complaint', 'callback', 'other'],
  sentiment: ['positive', 'neutral', 'negative'],
  urgency: ['high', 'normal', 'low'],
  callback_requested: ['yes', 'no'],
  do_not_call: ['yes', 'no'],
};

export const OUTPUT_VARIABLE_SPECS: OutputVariableSpec[] = [
  {
    name: 'call_intent',
    type: 'enum',
    values: OUTPUT_VARIABLE_ENUMS.call_intent,
    description: "Caller's primary reason for calling",
  },
  {
    name: 'call_outcome',
    type: 'enum',
    values: OUTPUT_VARIABLE_ENUMS.call_outcome,
    description: 'How the call ended from the agent point of view',
  },
  {
    name: 'product_category',
    type: 'enum',
    values: OUTPUT_VARIABLE_ENUMS.product_category,
    description: 'Product category the caller asked about (none when not applicable)',
  },
  {
    name: 'brand',
    type: 'string',
    description: 'Brand the caller asked about',
  },
  {
    name: 'series',
    type: 'string',
    description: 'Series or model the caller asked about',
  },
  {
    name: 'quantity_text',
    type: 'string',
    description: "Quantity the caller mentioned, in the caller's words",
  },
  {
    name: 'customer_name',
    type: 'string',
    description: "Caller's name when supplied",
  },
  {
    name: 'site_place',
    type: 'string',
    description: 'Place of construction for house-construction calls',
  },
  {
    name: 'site_in_vizag',
    type: 'enum',
    values: OUTPUT_VARIABLE_ENUMS.site_in_vizag,
    description: 'Whether the construction site is in Vizag (unknown when unsure or unasked)',
  },
  {
    name: 'estimate_required',
    type: 'enum',
    values: OUTPUT_VARIABLE_ENUMS.estimate_required,
    description: 'Whether a cost estimate was wanted',
  },
  {
    name: 'requirements_text',
    type: 'string',
    description: 'Product requirements for the construction',
  },
  {
    name: 'visit_branch',
    type: 'enum',
    values: OUTPUT_VARIABLE_ENUMS.visit_branch,
    description: 'Branch the caller plans to visit',
  },
  {
    name: 'visit_time_text',
    type: 'string',
    description: "Caller's words for when they plan to visit",
  },
  {
    name: 'quoted_items',
    type: 'string',
    description: 'Every price the agent stated (series, price, unit)',
  },
  {
    name: 'ticket_needed',
    type: 'enum',
    values: OUTPUT_VARIABLE_ENUMS.ticket_needed,
    description: 'Whether the decision table calls for a ticket',
  },
  {
    name: 'ticket_type',
    type: 'enum',
    values: OUTPUT_VARIABLE_ENUMS.ticket_type,
    description: 'Type of ticket required',
  },
  {
    name: 'ticket_summary',
    type: 'string',
    description: 'Short summary for the ticket',
  },
  {
    name: 'unanswered_question',
    type: 'string',
    description: 'Anything the agent could not answer',
  },
  {
    name: 'sentiment',
    type: 'enum',
    values: OUTPUT_VARIABLE_ENUMS.sentiment,
    description: 'Caller sentiment',
  },
  {
    name: 'urgency',
    type: 'enum',
    values: OUTPUT_VARIABLE_ENUMS.urgency,
    description: 'Call urgency',
  },
  {
    name: 'callback_requested',
    type: 'enum',
    values: OUTPUT_VARIABLE_ENUMS.callback_requested,
    description: 'Whether the caller asked for a callback',
  },
  {
    name: 'callback_time_text',
    type: 'string',
    description: "Caller's words for the callback time, in English",
  },
  {
    name: 'callback_datetime',
    type: 'string',
    description: 'Best-effort ISO 8601 IST callback time with a +05:30 offset',
  },
  {
    name: 'callback_number',
    type: 'string',
    description: 'Callback number only if different from the calling number',
  },
  {
    name: 'do_not_call',
    type: 'enum',
    values: OUTPUT_VARIABLE_ENUMS.do_not_call,
    description: 'Whether the caller asked not to be called',
  },
  {
    name: 'call_summary',
    type: 'string',
    description: 'One-sentence summary of the call',
  },
];

const CALLBACK_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?\+05:30$/;
const CALLBACK_NUMBER_RE = /^\+\d{10,15}$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Return an object with all 26 output-variable keys set to ''. */
export function blankVariables(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of OUTPUT_VARIABLE_NAMES) {
    out[name] = '';
  }
  return out;
}

/**
 * Validate a raw extraction against the 26-variable contract.
 *
 * Invalid values are never allowed to pass as valid normalised values: they
 * are reported in `errors` and normalised to ''. Out-of-enum non-empty raw
 * strings are preserved in `outOfEnum` so Phase 3 can store the raw value and
 * flag the call for review (PIPE-09).
 */
export function validateExtractedVariables(input: unknown): ValidationResult {
  const normalised = blankVariables();
  const errors: string[] = [];
  const missing: string[] = [];
  const outOfEnum: OutOfEnumEntry[] = [];

  if (!isPlainObject(input)) {
    errors.push('input must be a plain object');
    missing.push(...OUTPUT_VARIABLE_NAMES);
    return { ok: false, errors, missing, outOfEnum, normalised };
  }

  for (const spec of OUTPUT_VARIABLE_SPECS) {
    const name = spec.name;
    if (!Object.prototype.hasOwnProperty.call(input, name) || input[name] === undefined) {
      missing.push(name);
      errors.push(`missing variable: ${name}`);
      continue;
    }

    const raw = input[name];

    if (spec.type === 'enum') {
      if (typeof raw !== 'string') {
        errors.push(`${name} must be a string enum value`);
        continue;
      }
      const cleaned = raw.trim().toLowerCase();
      if (cleaned === '') {
        // Empty (or whitespace-only) is accepted as not applicable.
        continue;
      }
      const allowed = spec.values ?? [];
      if (allowed.includes(cleaned)) {
        normalised[name] = cleaned;
      } else {
        outOfEnum.push({ name, value: raw });
        errors.push(`out-of-enum value for ${name}: ${raw}`);
      }
      continue;
    }

    // String fields.
    if (typeof raw !== 'string') {
      errors.push(`${name} must be a string`);
      continue;
    }
    if (name === 'callback_datetime' && raw !== '' && !CALLBACK_DATETIME_RE.test(raw)) {
      errors.push('invalid callback_datetime: expected ISO 8601 with +05:30 offset');
      continue;
    }
    if (name === 'callback_number' && raw !== '' && !CALLBACK_NUMBER_RE.test(raw)) {
      errors.push('invalid callback_number: expected + followed by 10-15 digits');
      continue;
    }
    normalised[name] = raw;
  }

  return { ok: errors.length === 0, errors, missing, outOfEnum, normalised };
}
