/**
 * Staging agent package generator (Phase 2, Plans 02-01 and 02-03).
 *
 * Reads a staging data snapshot (JSON exported from the Supabase SQL Editor
 * query in supabase/staging/export-staging-data.sql, or the seed-parity
 * example snapshot) plus the non-secret staging config
 * (supabase/agent/staging/staging-config.json) and writes deterministic
 * artifacts under supabase/agent/staging/generated/:
 *
 *   - knowledge-block-v1.md              confirmed-only knowledge text
 *   - knowledge-preview.md               every included/excluded row + reason
 *   - knowledge-manifest.json            catalog_version, counts, warnings
 *   - agent-instructions-v1-hook-off.md  paste-ready launch instructions
 *   - agent-instructions-v2-hook-on.md   hook-probe staging instructions
 *   - output-variables.json              26-variable schema for Sarvam
 *   - package-manifest.json              package inputs, warnings, versions
 *
 * The pure helpers composeKnowledgeOutputs(), validateStagingConfig(),
 * composeAgentInstructions(), buildOutputVariablesJson() and
 * buildPackageManifest() return file contents so tests can assert
 * byte-for-byte regeneration parity. The CLI has a guarded main so importing
 * this module in tests never runs the generator.
 *
 * Run:
 *   node scripts/build-staging-agent.ts
 *   node scripts/build-staging-agent.ts --data supabase/staging/staging-data.json
 *   node scripts/build-staging-agent.ts --config <path> --out-dir <path>
 *
 * No environment variables are read, no network is called and no npm
 * dependencies are used.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildKnowledgeBlock } from '../supabase/functions/_shared/knowledge-block.ts';
import type {
  KnowledgeBlockResult,
  KnowledgeDataset,
} from '../supabase/functions/_shared/knowledge-block.ts';
import { OUTPUT_VARIABLE_SPECS } from '../supabase/functions/_shared/agent-variables.ts';
import { decideTicket, ticketPriority } from '../supabase/functions/_shared/ticket-rules.ts';
import { decideTransfer } from '../supabase/functions/_shared/transfer-rules.ts';
import type { TransferReason } from '../supabase/functions/_shared/transfer-rules.ts';

export const DEFAULT_DATA_PATH = 'supabase/staging/staging-data.example.json';
export const DEFAULT_CONFIG_PATH = 'supabase/agent/staging/staging-config.json';
export const DEFAULT_VERSIONS_PATH = 'supabase/agent/staging/versions.json';
export const DEFAULT_OUT_DIR = 'supabase/agent/staging/generated';
export const TEMPLATE_PATH = 'supabase/agent/staging/agent-instructions.template.md';
export const BLOCK_FILE = 'knowledge-block-v1.md';
export const PREVIEW_FILE = 'knowledge-preview.md';
export const MANIFEST_FILE = 'knowledge-manifest.json';
export const INSTRUCTIONS_V1_FILE = 'agent-instructions-v1-hook-off.md';
export const INSTRUCTIONS_V2_FILE = 'agent-instructions-v2-hook-on.md';
export const OUTPUT_VARIABLES_FILE = 'output-variables.json';
export const PACKAGE_MANIFEST_FILE = 'package-manifest.json';
export const OUTPUT_VARIABLES_VERSION = 'phase2-v1';
export const DEFAULT_VERSION_IDS = ['v1-hook-off', 'v2-hook-on'];

export interface KnowledgeOutputs {
  block: string;
  preview: string;
  manifest: string;
  result: KnowledgeBlockResult;
}

export interface StagingTransferConfig {
  enabled?: boolean | null;
  number?: string | null;
  hours?: string | null;
}

export interface StagingConfig {
  business_name?: string | null;
  languages?: string[] | null;
  start_language?: string | null;
  greeting_wording?: string | null;
  greeting_default?: string | null;
  max_call_length_min?: number | null;
  max_call_length_client_confirmed?: boolean | null;
  ticket_tool?: string | null;
  transfer?: StagingTransferConfig | null;
}

export interface StagingValidationResult {
  errors: string[];
  warnings: string[];
  resolved: {
    greeting: string;
    languages: string[];
    startLanguage: string | null;
    maxCallLengthMin: number | null;
    businessName: string | null;
    ticketTool: string | null;
  };
}

export interface ComposeInstructionsInput {
  versionId: string;
  hookMode: string;
  knowledge: KnowledgeBlockResult;
  config: StagingConfig;
  validation: StagingValidationResult;
}

export interface PackageManifestInput {
  knowledge: KnowledgeBlockResult;
  config: StagingConfig;
  validation: StagingValidationResult;
  dataPath: string;
  configPath: string;
  versions?: unknown;
}

export interface CliArgs {
  data: string;
  config: string;
  versions: string;
  outDir: string;
}

function normalizeSourcePath(sourcePath: string): string {
  return String(sourcePath).replace(/\\/g, '/');
}

// Any newline, control character, line separator or invisible formatting
// character in a config-derived prompt string is rejected at validation and
// neutralised before composition so a client-editable value can never become
// a new instruction line.
const UNSAFE_PROMPT_CHARS_RE =
  /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u2028\u2029]/g;

function sanitizePromptText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(UNSAFE_PROMPT_CHARS_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasUnsafePromptValue(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  return new RegExp(UNSAFE_PROMPT_CHARS_RE.source).test(raw) || raw.includes('{{');
}

/**
 * Pure helper: build the three generated file contents for a dataset. Pass the
 * snapshot path as sourcePath so the manifest records exactly where the data
 * came from (the parity test regenerates from the manifest's knowledge_source).
 */
export function composeKnowledgeOutputs(
  dataset: KnowledgeDataset,
  sourcePath: string = DEFAULT_DATA_PATH,
): KnowledgeOutputs {
  const result = buildKnowledgeBlock(dataset);
  const includedBranches = result.included.filter((entry) => entry.type === 'branch').length;
  const includedCatalog = result.included.filter((entry) => entry.type === 'catalog').length;
  const excludedBranches = result.excluded.filter((entry) => entry.type === 'branch').length;
  const excludedCatalog = result.excluded.filter((entry) => entry.type === 'catalog').length;
  const manifestObject = {
    knowledge_source: normalizeSourcePath(sourcePath),
    catalog_version: result.catalog_version,
    confirmed_only: result.confirmed_only,
    generated_files: [BLOCK_FILE, PREVIEW_FILE, MANIFEST_FILE],
    counts: {
      included_total: result.included.length,
      included_branches: includedBranches,
      included_catalog: includedCatalog,
      excluded_total: result.excluded.length,
      excluded_branches: excludedBranches,
      excluded_catalog: excludedCatalog,
      warnings: result.warnings.length,
    },
    included: result.included,
    excluded: result.excluded,
    warnings: result.warnings,
  };
  return {
    block: result.text,
    preview: result.preview,
    manifest: `${JSON.stringify(manifestObject, null, 2)}\n`,
    result,
  };
}

/**
 * Validate the non-secret staging config (AGENT-02, AGENT-05, S17).
 *
 * Fatal errors (returned in `errors`) block generation:
 *   - resolved greeting must contain an AI disclosure AND a recording notice;
 *   - each named language must be a non-empty string and start_language must
 *     be one of the named languages;
 *   - max_call_length_min must be an integer 1..60;
 *   - transfer.enabled true requires a non-empty number and hours;
 *   - ticket_tool must be not_installed, on or lite.
 *
 * Pending client answers (returned in `warnings`) never block the seed build:
 *   - greeting_wording not supplied -> GREETING_WORDING_PENDING_CLIENT;
 *   - languages empty -> LANGUAGES_NOT_SET + START_LANGUAGE_NOT_SET;
 *   - max_call_length_client_confirmed !== true -> MAX_CALL_LENGTH_STAGING_VALUE;
 *   - business_name null/empty -> BUSINESS_NAME_NOT_SET;
 *   - transfer disabled -> TRANSFERS_OFF.
 */
export function validateStagingConfig(config: StagingConfig | null | undefined): StagingValidationResult {
  const safe: StagingConfig = config && typeof config === 'object' ? config : {};
  const errors: string[] = [];
  const warnings: string[] = [];
  const addError = (code: string): void => {
    if (!errors.includes(code)) errors.push(code);
  };
  const checkPromptText = (raw: unknown): string => {
    if (hasUnsafePromptValue(raw)) addError('CONFIG_TEXT_INVALID');
    return sanitizePromptText(raw);
  };

  // Greeting resolution: sanitized greeting_wording when non-empty, else greeting_default.
  const wording = checkPromptText(safe.greeting_wording);
  const fallback = checkPromptText(safe.greeting_default);
  const greeting = wording || fallback;
  const hasAiDisclosure = /\bAI\b|artificial intelligence/i.test(greeting);
  const hasRecordingNotice = /\brecord(ed|ing)?\b/i.test(greeting);
  if (!hasAiDisclosure || !hasRecordingNotice) {
    errors.push('GREETING_MISSING_DISCLOSURE');
  }
  if (wording === '') {
    warnings.push('GREETING_WORDING_PENDING_CLIENT');
  }

  // Languages. []/null is the intentional pending case; any supplied value
  // that is malformed (non-array, blank or non-string entry) is a hard error.
  let rawLanguages: unknown[] = [];
  let languagesMalformed = false;
  if (Array.isArray(safe.languages)) {
    rawLanguages = safe.languages;
  } else if (safe.languages !== null && safe.languages !== undefined) {
    languagesMalformed = true;
    addError('LANGUAGES_FIELD_INVALID');
  }
  const normalizedLanguages: string[] = [];
  let hasInvalidLanguageEntry = false;
  for (const entry of rawLanguages) {
    if (typeof entry !== 'string') {
      hasInvalidLanguageEntry = true;
      continue;
    }
    checkPromptText(entry);
    const trimmed = sanitizePromptText(entry);
    if (trimmed === '') {
      hasInvalidLanguageEntry = true;
      continue;
    }
    normalizedLanguages.push(trimmed);
  }
  if (hasInvalidLanguageEntry) {
    addError('LANGUAGE_ENTRY_INVALID');
  }
  const languagesSuppliedMalformed =
    languagesMalformed || (rawLanguages.length > 0 && hasInvalidLanguageEntry);
  let startLanguage: string | null = null;
  if (normalizedLanguages.length === 0) {
    if (!languagesSuppliedMalformed) {
      warnings.push('LANGUAGES_NOT_SET');
      warnings.push('START_LANGUAGE_NOT_SET');
    }
  } else {
    checkPromptText(safe.start_language);
    const rawStart = sanitizePromptText(safe.start_language);
    if (rawStart === '' || !normalizedLanguages.includes(rawStart)) {
      addError('START_LANGUAGE_NOT_IN_LANGUAGES');
      startLanguage = rawStart === '' ? null : rawStart;
    } else {
      startLanguage = rawStart;
    }
  }

  // Max call length (S17: set explicitly; plan suggests 15-20 minutes).
  const rawMax = safe.max_call_length_min;
  const maxCallLengthMin =
    typeof rawMax === 'number' && Number.isInteger(rawMax) ? rawMax : null;
  if (maxCallLengthMin === null || maxCallLengthMin < 1 || maxCallLengthMin > 60) {
    errors.push('MAX_CALL_LENGTH_INVALID');
  }
  if (safe.max_call_length_client_confirmed !== true) {
    warnings.push('MAX_CALL_LENGTH_STAGING_VALUE');
  }

  // Business name.
  checkPromptText(safe.business_name);
  const cleanBusinessName = sanitizePromptText(safe.business_name);
  const businessName = cleanBusinessName === '' ? null : cleanBusinessName;
  if (businessName === null) {
    warnings.push('BUSINESS_NAME_NOT_SET');
  }

  // Transfers (off until the client supplies destination and hours).
  const transfer: StagingTransferConfig =
    safe.transfer && typeof safe.transfer === 'object' ? safe.transfer : {};
  if (transfer.enabled === true) {
    checkPromptText(transfer.number);
    checkPromptText(transfer.hours);
    const number = sanitizePromptText(transfer.number);
    const hours = sanitizePromptText(transfer.hours);
    if (number === '' || hours === '') {
      errors.push('TRANSFER_CONFIG_INCOMPLETE');
    }
  } else {
    warnings.push('TRANSFERS_OFF');
  }

  // Ticket tool mode.
  const ticketToolRaw =
    typeof safe.ticket_tool === 'string' ? safe.ticket_tool.trim() : '';
  if (!['not_installed', 'on', 'lite'].includes(ticketToolRaw)) {
    errors.push('TICKET_TOOL_MODE_INVALID');
  }

  return {
    errors,
    warnings,
    resolved: {
      greeting,
      languages: normalizedLanguages,
      startLanguage,
      maxCallLengthMin:
        maxCallLengthMin !== null && maxCallLengthMin >= 1 && maxCallLengthMin <= 60
          ? maxCallLengthMin
          : null,
      businessName,
      ticketTool: ticketToolRaw === '' ? null : ticketToolRaw,
    },
  };
}

function buildBusinessNameLine(validation: StagingValidationResult): string {
  const name = sanitizePromptText(validation.resolved.businessName);
  if (name) {
    return `You are the inbound phone assistant for ${name}.`;
  }
  return 'You are the inbound phone assistant for the business. BUSINESS NAME: PENDING CLIENT - not yet supplied; never invent or speak a business name.';
}

function buildLanguageSection(validation: StagingValidationResult): string {
  const languages = validation.resolved.languages
    .map((entry) => sanitizePromptText(entry))
    .filter((entry) => entry.length > 0);
  if (languages.length === 0) {
    return [
      '## Languages',
      "PENDING CLIENT Q6: languages not named. The client has not yet supplied the languages callers use or the starting language. Do not assume or invent a language. Speak only in the caller's language from the named list once it is supplied.",
    ].join('\n');
  }
  const startLanguage =
    sanitizePromptText(validation.resolved.startLanguage) || languages[0];
  return [
    '## Languages',
    `Named client languages: ${languages.join(', ')}.`,
    `Start every call in: ${startLanguage}.`,
    'Speak only the client-named languages listed here and never switch to or accept a language the client has not named.',
  ].join('\n');
}

function buildGreetingRule(hookOff: boolean): string {
  if (hookOff) {
    return [
      'Open every call with exactly this greeting, verbatim.',
      'Do not invent or alter the greeting.',
      'Never speak a caller name in the greeting.',
    ].join(' ');
  }
  return [
    'Open every call with this greeting; if the start hook supplies a non-empty caller_name, greet the caller by that name first and then give this greeting.',
    'Do not invent or alter the greeting.',
    'The caller_name supplied by the start hook is the only allowed addition; never guess or invent a name, and when caller_name is empty use this greeting verbatim without a caller name.',
  ].join(' ');
}

function buildHookSection(versionId: string, hookOff: boolean): string {
  const safeVersionId = sanitizePromptText(versionId);
  if (hookOff) {
    return [
      '## Start Hook',
      `Agent version: ${safeVersionId}.`,
      'Start hook: OFF. No hook variables are supplied. Never assume or speak a caller name in the greeting.',
    ].join('\n');
  }
  return [
    '## Start Hook',
    `Agent version: ${safeVersionId}.`,
    'Start hook: ON.',
    'The start hook supplies these nine variables: caller_name, caller_known, language, previous_summary, open_ticket, business_status, transfer_available, transfer_number, is_blocked.',
    '- caller_name and caller_known: use caller_name only if non-empty; otherwise use the plain greeting without a caller name. Never guess or assume a name.',
    "- language: use language only if non-empty, and only for the first sentence; otherwise use the client's starting language.",
    '- previous_summary and open_ticket: use only as brief context; never read private notes aloud.',
    '- business_status: open, closed, holiday or unknown. When business_status is unknown, opening hours are not entered, so never state hours.',
    '- transfer_available and transfer_number: use only when the CONFIRMED KNOWLEDGE BLOCK says transfers are ON; otherwise never transfer.',
    '- is_blocked: if is_blocked is yes, politely end the call and do not help further.',
  ].join('\n');
}

function buildOutputVariablesSection(): string {
  const lines: string[] = [];
  lines.push('## Output Variables');
  lines.push(
    'Extract every output variable after every call; use only the listed enum values; use an empty string when a value does not apply; quoted_items lists every price you stated as series, price and unit, empty if none; callback_datetime is ISO 8601 IST or empty; call_summary is one sentence.',
  );
  lines.push('');
  for (const spec of OUTPUT_VARIABLE_SPECS) {
    if (spec.type === 'enum') {
      lines.push(
        `- ${spec.name} (enum: ${(spec.values ?? []).join(', ')}): ${spec.description}`,
      );
    } else {
      lines.push(`- ${spec.name} (string): ${spec.description}`);
    }
  }
  return lines.join('\n');
}

function ticketOutcomeLabel(decision: {
  action: string;
  ticket_type: string | null;
  priority: string | null;
}): string {
  if (decision.action === 'merge_event') {
    return `No new ticket (${decision.ticket_type}): adds an event to the open ticket instead of a new ticket`;
  }
  if (decision.action === 'create' && decision.ticket_type) {
    return `${decision.ticket_type}, ${decision.priority}`;
  }
  return 'No ticket';
}

function buildTicketDecisionSection(): string {
  const complaintDecision = decideTicket({ complaint_past_purchase: true });
  const complaintUrgent = ticketPriority('complaint', 'high', 'neutral');
  const complaintLabel = `${complaintDecision.ticket_type}, ${complaintDecision.priority} (${complaintUrgent} when urgency is high or sentiment is negative)`;
  const mergeDecision = decideTicket({
    complaint_past_purchase: true,
    existing_open_ticket_same_type: true,
    merge_enabled: true,
  });
  const rows: Array<[string, string, string]> = [
    [
      'Asks only for an address, branch, phone number or directions',
      ticketOutcomeLabel(decideTicket({ call_intent: 'branch_info' })),
      'The call is logged; nothing for staff to do',
    ],
    [
      'Asks a price that is in the list and gets the answer',
      ticketOutcomeLabel(decideTicket({ price_listed_and_answered: true })),
      'The call is logged with the prices quoted',
    ],
    [
      'House construction and does not want a cost estimate',
      ticketOutcomeLabel(
        decideTicket({ call_intent: 'house_construction', estimate_required: 'no' }),
      ),
      'Details kept on the call and the lead',
    ],
    [
      'Wants to buy or says they will visit',
      ticketOutcomeLabel(decideTicket({ visit_only: true })),
      'Branch and time are saved; a planned visit is not a ticket',
    ],
    [
      'Wrong number, spam, sales pitch',
      ticketOutcomeLabel(decideTicket({ wrong_number_spam_sales: true })),
      'No ticket; block if it repeats',
    ],
    [
      'Silent, cut off, or hung up in seconds',
      ticketOutcomeLabel(decideTicket({ silent_or_abandoned: true })),
      'End the call quickly and politely',
    ],
    [
      'Wants a price, size, brand or availability that is not in the list, or wants staff to confirm',
      ticketOutcomeLabel(decideTicket({ unlisted_or_unconfirmed: true })),
      'Product details captured; say the team will confirm and never guess',
    ],
    [
      'Asks for Finolex Silver on request',
      ticketOutcomeLabel(decideTicket({ silver_on_request: true })),
      'Say Silver is not recommended but can be arranged on request',
    ],
    [
      'House construction and wants a cost estimate',
      ticketOutcomeLabel(
        decideTicket({ call_intent: 'house_construction', estimate_required: 'yes' }),
      ),
      'Name, place, in Vizag or not, requirements, estimate required',
    ],
    [
      'Asks for a person to call back',
      ticketOutcomeLabel(decideTicket({ callback_requested: 'yes' })),
      'A follow-up task is created with the time the caller gave',
    ],
    [
      'Complaint or problem with a past purchase, delivery or bill',
      complaintLabel,
      'Also a transfer if one is available',
    ],
    [
      'Same caller and same type of issue as an open ticket inside the merge window',
      ticketOutcomeLabel(mergeDecision),
      'Adds an event to the open ticket instead of a new ticket',
    ],
  ];

  const lines: string[] = [];
  lines.push('## Ticket Decision Table');
  lines.push(
    'Use this ticket decision table to decide ticket_needed, ticket_type and ticket_summary in the extracted output variables. When several triggers apply the order is complaint > estimate_request > product_followup > callback > none; estimate_request and complaint are high and everything else is normal.',
  );
  lines.push('');
  lines.push('| Situation | Ticket type and priority | Notes |');
  lines.push('|---|---|---|');
  for (const [situation, outcome, notes] of rows) {
    lines.push(`| ${situation} | ${outcome} | ${notes} |`);
  }
  lines.push('');
  lines.push(
    'No live ticket tool is installed in this staging version: never promise a ticket number; say the team will confirm and record the details.',
  );
  lines.push('');
  lines.push(
    'When a live ticket tool is installed: say a short line first, then repeat back only the number the tool returns.',
  );
  return lines.join('\n');
}

function buildTransferDecisionSection(): string {
  const otherwiseType = (reason: TransferReason): string => {
    const decision = decideTransfer({ reason, transfers_enabled: false });
    return decision.otherwise_ticket_type ?? 'other';
  };
  const otherwiseTicketPhrase = (reason: TransferReason): string => {
    const type = otherwiseType(reason);
    return `${type === 'estimate_request' ? 'an' : 'a'} ${type} ticket`;
  };
  const rows: Array<[string, string, string]> = [
    [
      'Caller asks for a person, the owner or a manager',
      'Yes, if transfers are on and someone is available',
      `Take a message, create ${otherwiseTicketPhrase('asks_person')}, and promise no time`,
    ],
    [
      'Complaint or dispute',
      'Yes, if available, after the agent notes the problem',
      `Take a message, create ${otherwiseTicketPhrase('complaint')}, and promise no time`,
    ],
    [
      'Payment, billing, delivery, exchange or warranty',
      'Yes, if available',
      `Take a message, create ${otherwiseTicketPhrase('billing_delivery_warranty')}, say the team will confirm, and promise no time`,
    ],
    [
      'Large or contractor order that needs negotiation (client-confirmed)',
      'Yes, if available and the large-order rule is confirmed by the client',
      `Take a message, create ${otherwiseTicketPhrase('large_contractor_order')}, and promise no time`,
    ],
    [
      'The agent could not answer after two tries',
      'Yes, if available',
      `Take a message, create ${otherwiseTicketPhrase('unable_after_two_tries')}, say the team will confirm, and promise no time`,
    ],
    [
      'Caller requests a particular branch-specific staff member',
      'No transfer',
      "Give that branch's confirmed number from the block; nothing further",
    ],
    [
      'Address, price from the list, estimate details, visit planning, branch information or any other question',
      'Never',
      'The agent completes these; take a message if needed, say the team will confirm, and promise no time',
    ],
  ];

  const lines: string[] = [];
  lines.push('## Transfer Decision Table');
  lines.push(
    'Transfer only as this transfer table says, and only when the TRANSFER section of the CONFIRMED KNOWLEDGE BLOCK says transfers are ON with a destination number and transfer hours, and someone is available. When transfers are OFF or no destination and hours are in the block, never transfer: take a message, note the ticket type, say the team will confirm, and promise no time.',
  );
  lines.push('');
  lines.push('| Situation | Transfer | Otherwise |');
  lines.push('|---|---|---|');
  for (const [situation, outcome, otherwise] of rows) {
    lines.push(`| ${situation} | ${outcome} | ${otherwise} |`);
  }
  lines.push('');
  lines.push(
    'Never transfer for a branch-specific staff request, an address question, a price from the list, estimate details, visit planning, branch information, or any other question.',
  );
  lines.push('');
  lines.push('When transfers are enabled, say one short line first before transferring.');
  return lines.join('\n');
}

function buildToolSection(validation: StagingValidationResult): string {
  const tool = validation.resolved.ticketTool;
  if (tool === 'not_installed' || !tool) {
    return [
      '## Tools',
      'No live ticket tool is installed in this staging version: never promise a ticket number; say the team will confirm and record the details.',
    ].join('\n');
  }
  return [
    '## Tools',
    `Ticket tool mode: ${tool}. Use the ticket tool only as the ticket decision table says.`,
  ].join('\n');
}

function resolveTemplatePath(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', TEMPLATE_PATH);
}

/**
 * Compose one version of the agent instructions by replacing every {{TOKEN}}
 * in agent-instructions.template.md. Throws if any token remains unresolved.
 */
export function composeAgentInstructions(input: ComposeInstructionsInput): string {
  const { versionId, hookMode, knowledge, validation } = input;
  const template = readFileSync(resolveTemplatePath(), 'utf8');
  const hookOff = String(hookMode).toLowerCase() === 'off';
  const maxCallLength =
    validation.resolved.maxCallLengthMin !== null
      ? String(validation.resolved.maxCallLengthMin)
      : 'not set';

  const replacements = new Map<string, string>([
    ['{{BUSINESS_NAME_LINE}}', buildBusinessNameLine(validation)],
    ['{{GREETING_RULE}}', buildGreetingRule(hookOff)],
    ['{{GREETING}}', sanitizePromptText(validation.resolved.greeting)],
    ['{{LANGUAGE_SECTION}}', buildLanguageSection(validation)],
    ['{{HOOK_SECTION}}', buildHookSection(versionId, hookOff)],
    ['{{KNOWLEDGE_BLOCK}}', knowledge.text],
    ['{{OUTPUT_VARIABLES_SECTION}}', buildOutputVariablesSection()],
    ['{{TICKET_DECISION_SECTION}}', buildTicketDecisionSection()],
    ['{{TRANSFER_DECISION_SECTION}}', buildTransferDecisionSection()],
    ['{{TOOL_SECTION}}', buildToolSection(validation)],
    ['{{MAX_CALL_LENGTH}}', maxCallLength],
  ]);

  // Validate tokens against the template, then replace in a single pass so a
  // config value containing a token-like string (e.g. {{TOOL_SECTION}}) is
  // emitted literally and never re-expanded.
  const tokenPattern = /\{\{[A-Z0-9_]+\}\}/g;
  for (const match of template.match(tokenPattern) ?? []) {
    if (!replacements.has(match)) {
      throw new Error(`composeAgentInstructions: unresolved template token ${match}`);
    }
  }
  const output = template.replace(tokenPattern, (match) => replacements.get(match) ?? match);
  return output.endsWith('\n') ? output : `${output}\n`;
}

/** Machine-readable 26-variable schema for Sarvam output-variable configuration. */
export function buildOutputVariablesJson(): string {
  const variables = OUTPUT_VARIABLE_SPECS.map((spec) => {
    if (spec.type === 'enum') {
      return {
        name: spec.name,
        type: spec.type,
        values: [...(spec.values ?? [])],
        description: spec.description,
      };
    }
    return {
      name: spec.name,
      type: spec.type,
      description: spec.description,
    };
  });
  return `${JSON.stringify({ version: OUTPUT_VARIABLES_VERSION, variables }, null, 2)}\n`;
}

function resolveVersionIds(versions: unknown): string[] {
  if (versions && typeof versions === 'object' && !Array.isArray(versions)) {
    const container = versions as { versions?: unknown };
    if (Array.isArray(container.versions)) {
      return resolveVersionIds(container.versions);
    }
  }
  if (Array.isArray(versions)) {
    const ids: string[] = [];
    for (const item of versions) {
      if (typeof item === 'string' && item.trim() !== '') {
        ids.push(item.trim());
      } else if (
        item &&
        typeof item === 'object' &&
        typeof (item as { id?: unknown }).id === 'string'
      ) {
        ids.push((item as { id: string }).id);
      }
    }
    if (ids.length > 0) return ids;
  }
  return [...DEFAULT_VERSION_IDS];
}

/** Deterministic package manifest: inputs, warnings, counts, versions, files. */
export function buildPackageManifest(input: PackageManifestInput): string {
  const { knowledge, validation, dataPath, configPath, versions } = input;
  const includedBranches = knowledge.included.filter((entry) => entry.type === 'branch').length;
  const includedCatalog = knowledge.included.filter((entry) => entry.type === 'catalog').length;
  const excludedBranches = knowledge.excluded.filter((entry) => entry.type === 'branch').length;
  const excludedCatalog = knowledge.excluded.filter((entry) => entry.type === 'catalog').length;
  const manifestObject = {
    phase: '02',
    knowledge_source: normalizeSourcePath(dataPath),
    config_source: normalizeSourcePath(configPath),
    catalog_version: knowledge.catalog_version,
    knowledge_warnings: [...knowledge.warnings],
    config_warnings: [...validation.warnings],
    config_errors: [...validation.errors],
    counts: {
      included_total: knowledge.included.length,
      included_branches: includedBranches,
      included_catalog: includedCatalog,
      excluded_total: knowledge.excluded.length,
      excluded_branches: excludedBranches,
      excluded_catalog: excludedCatalog,
    },
    included: knowledge.included,
    excluded: knowledge.excluded,
    version_ids: resolveVersionIds(versions),
    generated_files: [
      BLOCK_FILE,
      PREVIEW_FILE,
      MANIFEST_FILE,
      INSTRUCTIONS_V1_FILE,
      INSTRUCTIONS_V2_FILE,
      OUTPUT_VARIABLES_FILE,
      PACKAGE_MANIFEST_FILE,
    ],
  };
  return `${JSON.stringify(manifestObject, null, 2)}\n`;
}

export interface VersionsValidationResult {
  errors: string[];
  ids: string[];
}

/**
 * Validate the committed-version slots file (LIVE-07): exactly two slots in
 * order v1-hook-off (launch, hook detached) then v2-hook-on (hook probe, lite),
 * neither with a live ticket tool installed in Phase 2 staging.
 */
export function validateVersionsConfig(input: unknown): VersionsValidationResult {
  const errors: string[] = [];
  const ids: string[] = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    errors.push('versions file must be a JSON object');
    return { errors, ids };
  }
  const obj = input as Record<string, unknown>;
  if (obj.agent_key !== 'staging') {
    errors.push('agent_key must be "staging"');
  }
  const versions = obj.versions;
  if (!Array.isArray(versions) || versions.length !== 2) {
    errors.push('versions array must contain exactly two entries');
    return { errors, ids };
  }
  for (const entry of versions) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      errors.push('each version entry must be a JSON object');
      continue;
    }
    const version = entry as Record<string, unknown>;
    if (typeof version.id !== 'string' || version.id.trim() === '') {
      errors.push('each version entry needs a non-empty string id');
    } else {
      ids.push(version.id);
    }
    if (
      typeof version.instructions_file !== 'string' ||
      version.instructions_file.trim() === ''
    ) {
      errors.push(`version ${String(version.id)} needs an instructions_file`);
    }
    if (version.ticket_tool !== 'not_installed') {
      errors.push(`version ${String(version.id)} ticket_tool must be not_installed in Phase 2 staging`);
    }
  }
  if (ids.length === 2 && (ids[0] !== 'v1-hook-off' || ids[1] !== 'v2-hook-on')) {
    errors.push('versions must be ordered v1-hook-off then v2-hook-on');
  }
  const expectedSlots = [
    {
      id: 'v1-hook-off',
      hook_attached: false,
      hook_mode: 'off',
      is_launch: true,
      instructions_file: `supabase/agent/staging/generated/${INSTRUCTIONS_V1_FILE}`,
    },
    {
      id: 'v2-hook-on',
      hook_attached: true,
      hook_mode: 'lite',
      is_launch: false,
      instructions_file: `supabase/agent/staging/generated/${INSTRUCTIONS_V2_FILE}`,
    },
  ];
  for (let index = 0; index < expectedSlots.length; index += 1) {
    const expected = expectedSlots[index];
    const rawEntry = versions[index];
    if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) continue;
    const version = rawEntry as Record<string, unknown>;
    if (version.id !== expected.id) {
      errors.push(`version slot ${index + 1} must have id ${expected.id}`);
    }
    if (version.hook_attached !== expected.hook_attached) {
      errors.push(
        `${expected.id} hook_attached must be ${expected.hook_attached === true ? 'true' : 'false'}`,
      );
    }
    if (version.hook_mode !== expected.hook_mode) {
      errors.push(`${expected.id} hook_mode must be "${expected.hook_mode}"`);
    }
    if (version.is_launch !== expected.is_launch) {
      errors.push(`${expected.id} is_launch must be ${expected.is_launch === true ? 'true' : 'false'}`);
    }
    if (version.instructions_file !== expected.instructions_file) {
      errors.push(`${expected.id} instructions_file must be ${expected.instructions_file}`);
    }
  }
  if (obj.launch_version !== 'v1-hook-off') {
    errors.push('launch_version must be v1-hook-off');
  }
  const launchEntries = versions.filter(
    (entry) =>
      entry &&
      typeof entry === 'object' &&
      (entry as { is_launch?: unknown }).is_launch === true,
  );
  if (launchEntries.length !== 1) {
    errors.push('exactly one version entry must be marked is_launch true');
  }
  const launchEntry = versions[0] as { is_launch?: unknown } | undefined;
  if (!launchEntry || launchEntry.is_launch !== true) {
    errors.push('launch version entry must be marked is_launch true');
  }
  return { errors, ids };
}

export function parseCliArgs(argv: string[]): CliArgs {
  let data = DEFAULT_DATA_PATH;
  let config = DEFAULT_CONFIG_PATH;
  let versions = DEFAULT_VERSIONS_PATH;
  let outDir = DEFAULT_OUT_DIR;
  const requireValue = (flag: string, value: string | undefined): string => {
    if (value === undefined || value === '' || value.startsWith('--')) {
      throw new Error(`Missing value for ${flag}`);
    }
    return value;
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--data') {
      data = requireValue('--data', argv[i + 1]);
      i += 1;
    } else if (arg.startsWith('--data=')) {
      data = requireValue('--data', arg.slice('--data='.length));
    } else if (arg === '--config') {
      config = requireValue('--config', argv[i + 1]);
      i += 1;
    } else if (arg.startsWith('--config=')) {
      config = requireValue('--config', arg.slice('--config='.length));
    } else if (arg === '--versions') {
      versions = requireValue('--versions', argv[i + 1]);
      i += 1;
    } else if (arg.startsWith('--versions=')) {
      versions = requireValue('--versions', arg.slice('--versions='.length));
    } else if (arg === '--out-dir') {
      outDir = requireValue('--out-dir', argv[i + 1]);
      i += 1;
    } else if (arg.startsWith('--out-dir=')) {
      outDir = requireValue('--out-dir', arg.slice('--out-dir='.length));
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { data, config, versions, outDir };
}

function main(argv: string[]): number {
  let args: CliArgs;
  try {
    args = parseCliArgs(argv);
  } catch (error) {
    process.stderr.write(`Error: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }

  const dataPath = path.resolve(args.data);
  let raw: string;
  try {
    raw = readFileSync(dataPath, 'utf8');
  } catch {
    process.stderr.write(`Error: snapshot file not found or unreadable: ${args.data}\n`);
    return 1;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    process.stderr.write(`Error: invalid JSON in snapshot file: ${args.data}\n`);
    return 1;
  }

  const dataset = parsed as Partial<KnowledgeDataset> | null;
  if (
    !dataset ||
    typeof dataset !== 'object' ||
    !Array.isArray(dataset.branches) ||
    !Array.isArray(dataset.catalog_items)
  ) {
    process.stderr.write(
      'Error: snapshot must be a JSON object with "branches" and "catalog_items" arrays\n',
    );
    return 1;
  }

  let configRaw: string;
  try {
    configRaw = readFileSync(path.resolve(args.config), 'utf8');
  } catch {
    process.stderr.write(`Error: staging config file not found or unreadable: ${args.config}\n`);
    return 1;
  }
  let configParsed: unknown;
  try {
    configParsed = JSON.parse(configRaw);
  } catch {
    process.stderr.write(`Error: invalid JSON in staging config file: ${args.config}\n`);
    return 1;
  }
  if (!configParsed || typeof configParsed !== 'object' || Array.isArray(configParsed)) {
    process.stderr.write('Error: staging config must be a JSON object\n');
    return 1;
  }
  const config = configParsed as StagingConfig;
  const validation = validateStagingConfig(config);
  if (validation.errors.length > 0) {
    process.stderr.write(
      `Error: staging config validation failed: ${validation.errors.join(', ')}\n`,
    );
    return 1;
  }

  let versionsRaw: string;
  try {
    versionsRaw = readFileSync(path.resolve(args.versions), 'utf8');
  } catch {
    process.stderr.write(`Error: versions file not found or unreadable: ${args.versions}\n`);
    return 1;
  }
  let versionsParsed: unknown;
  try {
    versionsParsed = JSON.parse(versionsRaw);
  } catch {
    process.stderr.write(`Error: invalid JSON in versions file: ${args.versions}\n`);
    return 1;
  }
  const versionsValidation = validateVersionsConfig(versionsParsed);
  if (versionsValidation.errors.length > 0) {
    process.stderr.write(
      `Error: versions.json is invalid: ${versionsValidation.errors.join('; ')}\n`,
    );
    return 1;
  }
  const versionEntries = (
    versionsParsed as {
      versions: Array<{ id: string; hook_mode?: string }>;
    }
  ).versions;
  const v1Entry = versionEntries[0];
  const v2Entry = versionEntries[1];

  const outputs = composeKnowledgeOutputs(dataset as KnowledgeDataset, args.data);
  const knowledge = outputs.result;

  let instructionsV1: string;
  let instructionsV2: string;
  try {
    instructionsV1 = composeAgentInstructions({
      versionId: v1Entry.id,
      hookMode: v1Entry.hook_mode === 'off' ? 'off' : 'on',
      knowledge,
      config,
      validation,
    });
    instructionsV2 = composeAgentInstructions({
      versionId: v2Entry.id,
      hookMode: v2Entry.hook_mode === 'off' ? 'off' : 'on',
      knowledge,
      config,
      validation,
    });
  } catch (error) {
    process.stderr.write(
      `Error: could not compose agent instructions: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    return 1;
  }

  const outputVariables = buildOutputVariablesJson();
  const packageManifest = buildPackageManifest({
    knowledge,
    config,
    validation,
    dataPath: args.data,
    configPath: args.config,
    versions: versionsParsed,
  });

  const outDir = path.resolve(args.outDir);
  try {
    mkdirSync(outDir, { recursive: true });
    writeFileSync(path.join(outDir, BLOCK_FILE), outputs.block, 'utf8');
    writeFileSync(path.join(outDir, PREVIEW_FILE), outputs.preview, 'utf8');
    writeFileSync(path.join(outDir, MANIFEST_FILE), outputs.manifest, 'utf8');
    writeFileSync(path.join(outDir, INSTRUCTIONS_V1_FILE), instructionsV1, 'utf8');
    writeFileSync(path.join(outDir, INSTRUCTIONS_V2_FILE), instructionsV2, 'utf8');
    writeFileSync(path.join(outDir, OUTPUT_VARIABLES_FILE), outputVariables, 'utf8');
    writeFileSync(path.join(outDir, PACKAGE_MANIFEST_FILE), packageManifest, 'utf8');
  } catch (error) {
    process.stderr.write(
      `Error: could not write generated files to ${args.outDir}: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    return 1;
  }

  const { result } = outputs;
  const includedBranches = result.included.filter((entry) => entry.type === 'branch').length;
  const includedCatalog = result.included.filter((entry) => entry.type === 'catalog').length;
  const knowledgeWarnings =
    result.warnings.length > 0 ? result.warnings.join(', ') : 'none';
  const configWarnings =
    validation.warnings.length > 0 ? validation.warnings.join(', ') : 'none';
  process.stdout.write(
    `Generated staging agent package from ${normalizeSourcePath(args.data)} and ${normalizeSourcePath(args.config)}: ${includedBranches} branch row(s) included, ${includedCatalog} catalog row(s) included, ${result.excluded.length} entry(ies) excluded. Knowledge warnings: ${knowledgeWarnings}. Config warnings: ${configWarnings}\n`,
  );
  return 0;
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
const modulePath = fileURLToPath(import.meta.url);
if (invokedPath && invokedPath === path.resolve(modulePath)) {
  const exitCode = main(process.argv.slice(2));
  if (exitCode !== 0) process.exitCode = exitCode;
}
