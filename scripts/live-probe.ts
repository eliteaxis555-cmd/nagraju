/**
 * Live-probe operator CLI (Phase 4, Plan 04-03: OPS-05, LIVE-01, LIVE-03,
 * LIVE-06, CALLER-04, T-4-11).
 *
 * Zero-dependency operator CLI used from a local shell to drill the hosted
 * live-call endpoints and the keep-warm function with synthetic fixtures:
 *   - ticket_create, ticket_duplicate, ticket_lite and ticket_wrong_secret on
 *     the create_ticket tool route;
 *   - hook_full and hook_lite on the caller-context start hook route;
 *   - warm on the auth-free live warm route;
 *   - keep_warm on the keep-warm cron function (x-cron-secret header).
 *
 * Safety (T-4-11, PRIV-04, SEC-03):
 *   - secrets are read only from the TOOL_SECRET and CRON_SECRET environment
 *     names inside the guarded CLI entry and are never printed, logged or
 *     returned; the wrong-secret drill uses a fixed wrong literal and never
 *     touches the real environment value;
 *   - --dry-run needs no secret and makes no network call: the summary carries
 *     only scenario, method, url, body byte count and header NAMES;
 *   - live responses are reduced by summariseProbeResponse to allowlisted
 *     safe fields (booleans, ticket-number pattern, safe enum values, key
 *     names only) and passed through redactPii; raw bodies, headers, reply
 *     text, caller names, phones, summaries, transfer numbers and secrets are
 *     never printed;
 *   - the network call runs only inside the guarded main after the --dry-run
 *     early return;
 *   - fixtures are synthetic-only (+9190000000xx numbers, Synthetic names).
 *
 * Pure helpers are exported for tests (tests/phase4-live-probe.test.mjs).
 * Erasable TypeScript only; no npm dependencies.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CALM_FAILURE_REPLY, LITE_TICKET_REPLY } from '../supabase/functions/_shared/tool-request.ts';
import { redactPii } from '../supabase/functions/_shared/log.ts';
import { EMPTY_CALLER_CONTEXT } from '../supabase/functions/_shared/caller-context.ts';

export const PROBE_SCENARIOS = [
  'ticket_create',
  'ticket_duplicate',
  'ticket_wrong_secret',
  'ticket_lite',
  'hook_full',
  'hook_lite',
  'warm',
  'keep_warm',
];

const TOOL_SCENARIOS = ['ticket_create', 'ticket_duplicate', 'ticket_wrong_secret', 'ticket_lite'];
const HOOK_SCENARIOS = ['hook_full', 'hook_lite'];
const FIXED_WRONG_SECRET = 'wrong-secret-value';
const DRY_RUN_PLACEHOLDER = 'dry-run-placeholder';
export const PROBE_REQUEST_TIMEOUT_MS = 10000;
const TICKET_NUMBER_RE = /^T-\d{4,}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HOOK_VARIABLE_KEYS = [
  'business_status',
  'caller_known',
  'caller_name',
  'is_blocked',
  'language',
  'open_ticket',
  'previous_summary',
  'transfer_available',
  'transfer_number',
];
const EMPTY_CONTEXT_ENTRIES = Object.entries(EMPTY_CALLER_CONTEXT) as [string, string][];

export interface LiveProbeArgs {
  scenario: string;
  baseUrl: string;
  fixture: string | null;
  interactionId: string | null;
  dryRun: boolean;
}

export interface ProbeRequest {
  scenario: string;
  method: 'GET' | 'POST';
  url: string;
  headers: Record<string, string>;
  body?: string;
  label: string;
}

interface FixtureSelection {
  id: string;
  body: unknown;
}

interface ProbeRequestInput {
  scenario: string;
  baseUrl: string;
  fixtures: unknown[];
  fixtureId?: string | null;
  interactionId?: string | null;
  toolSecret?: string;
  cronSecret?: string;
}

interface ProbeResponseInput {
  scenario: string;
  status: number;
  body: unknown;
  durationMs?: number | null;
}

interface DryRunSummaryRequest {
  label: string;
  method: string;
  url: string;
  body_bytes: number;
  header_names: string[];
}

interface DryRunSummary {
  scenario: string;
  dry_run: true;
  requests: DryRunSummaryRequest[];
}

const BOOLEAN_FLAGS = new Set(['dry-run']);
const VALUE_FLAGS = new Set(['scenario', 'base-url', 'fixture', 'interaction-id']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Parse long CLI flags. Missing values, unknown scenarios, non-https base
 * URLs, query/hash base URLs and unknown flags throw errors naming only the
 * flag (never any value, secret or body).
 */
export function parseLiveProbeArgs(argv: string[]): LiveProbeArgs {
  let scenario: string | undefined;
  let baseUrl: string | undefined;
  let fixture: string | null = null;
  let interactionId: string | null = null;
  let dryRun = false;

  const list = Array.isArray(argv) ? argv : [];
  for (const arg of list) {
    if (typeof arg !== 'string' || !arg.startsWith('--')) {
      throw new Error('Unknown flag: expected --flag or --flag=value');
    }
    const eq = arg.indexOf('=');
    const name = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
    const value = eq === -1 ? undefined : arg.slice(eq + 1);

    if (BOOLEAN_FLAGS.has(name)) {
      if (eq !== -1) {
        throw new Error(`Flag --${name} does not take a value`);
      }
      dryRun = true;
      continue;
    }

    if (VALUE_FLAGS.has(name)) {
      if (value === undefined || value.trim() === '') {
        throw new Error(`Missing required value for --${name}`);
      }
      const trimmed = value.trim();
      if (name === 'scenario') scenario = trimmed;
      else if (name === 'base-url') baseUrl = trimmed;
      else if (name === 'fixture') fixture = trimmed;
      else interactionId = trimmed;
      continue;
    }

    throw new Error(`Unknown flag: --${name}`);
  }

  if (scenario === undefined) {
    throw new Error('Missing required flag: --scenario');
  }
  if (!PROBE_SCENARIOS.includes(scenario)) {
    throw new Error('Invalid value for --scenario');
  }
  if (baseUrl === undefined) {
    throw new Error('Missing required flag: --base-url');
  }
  if (baseUrl.includes('?') || baseUrl.includes('#')) {
    throw new Error('Flag --base-url must not include a query or hash');
  }
  let parsedBase: URL;
  try {
    parsedBase = new URL(baseUrl);
  } catch {
    throw new Error('Flag --base-url must be a valid https URL');
  }
  if (parsedBase.protocol !== 'https:') {
    throw new Error('Flag --base-url must be a valid https URL');
  }
  if (parsedBase.username !== '' || parsedBase.password !== '') {
    throw new Error('Flag --base-url must not include credentials');
  }
  if (parsedBase.search !== '' || parsedBase.hash !== '') {
    throw new Error('Flag --base-url must not include a query or hash');
  }
  baseUrl = baseUrl.replace(/\/+$/, '');

  if (interactionId !== null && /\s/.test(interactionId)) {
    throw new Error('Invalid value for --interaction-id');
  }

  return { scenario, baseUrl, fixture, interactionId, dryRun };
}

function requireSecretValue(value: unknown, envName: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${envName} is required`);
  }
  return value;
}

function selectFixtureById(fixtures: unknown[], id: string): FixtureSelection {
  if (!Array.isArray(fixtures)) {
    throw new Error('Fixtures must be an array');
  }
  const available: string[] = [];
  for (const entry of fixtures) {
    if (entry !== null && typeof entry === 'object' && typeof (entry as { id?: unknown }).id === 'string') {
      available.push((entry as { id: string }).id);
    }
  }
  for (const entry of fixtures) {
    if (entry === null || typeof entry !== 'object') continue;
    const record = entry as { id?: unknown; body?: unknown };
    if (record.id === id) {
      return { id, body: record.body === undefined ? {} : record.body };
    }
  }
  const list = available.length > 0 ? available.join(', ') : '(none)';
  throw new Error(`Unknown fixture id: ${String(id)}. Available ids: ${list}`);
}

function buildFixtureBody(
  fixtureBody: unknown,
  interactionId: string | null | undefined,
  applyInteractionId: boolean,
): string {
  let value: unknown = fixtureBody;
  const override =
    typeof interactionId === 'string' && interactionId.trim() !== ''
      ? interactionId.trim()
      : null;
  if (
    applyInteractionId &&
    override !== null &&
    fixtureBody !== null &&
    typeof fixtureBody === 'object' &&
    !Array.isArray(fixtureBody)
  ) {
    value = { ...(fixtureBody as Record<string, unknown>), interaction_id: override };
  }
  return JSON.stringify(value === undefined ? {} : value);
}

/**
 * Build the ordered probe requests for one scenario. Pure: no filesystem,
 * environment or network access.
 */
export function buildProbeRequests(input: ProbeRequestInput): ProbeRequest[] {
  const safe = input !== null && typeof input === 'object' ? input : ({} as ProbeRequestInput);
  const scenario = typeof safe.scenario === 'string' ? safe.scenario : '';
  if (!PROBE_SCENARIOS.includes(scenario)) {
    throw new Error(`Unknown scenario: ${scenario}. Allowed scenarios: ${PROBE_SCENARIOS.join(', ')}`);
  }
  const rawBase = typeof safe.baseUrl === 'string' ? safe.baseUrl.trim() : '';
  if (rawBase === '') throw new Error('baseUrl is required');
  const base = rawBase.replace(/\/+$/, '');
  const fixtures = Array.isArray(safe.fixtures) ? safe.fixtures : [];
  const toolUrl = `${base}/live-call/tool-create-ticket`;
  const hookUrl = `${base}/live-call/caller-context`;
  const fixtureId =
    typeof safe.fixtureId === 'string' && safe.fixtureId.trim() !== ''
      ? safe.fixtureId.trim()
      : null;
  const interactionId =
    typeof safe.interactionId === 'string' && safe.interactionId.trim() !== ''
      ? safe.interactionId.trim()
      : null;

  const isTicketScenario = TOOL_SCENARIOS.includes(scenario);
  const isHookScenario = HOOK_SCENARIOS.includes(scenario);
  let fixtureBody: unknown = null;
  if (isTicketScenario || isHookScenario) {
    const defaultId = isTicketScenario ? 'ticket_estimate' : 'hook_probe';
    const selected = selectFixtureById(fixtures, fixtureId ?? defaultId);
    fixtureBody = selected.body;
  }

  if (scenario === 'ticket_create' || scenario === 'ticket_lite' || scenario === 'ticket_duplicate') {
    const toolSecret = requireSecretValue(safe.toolSecret, 'TOOL_SECRET');
    const headers = { 'content-type': 'application/json', 'x-tool-secret': toolSecret };
    const body = buildFixtureBody(fixtureBody, interactionId, true);
    if (scenario === 'ticket_duplicate') {
      return [
        { scenario, method: 'POST', url: toolUrl, headers: { ...headers }, body, label: 'first' },
        { scenario, method: 'POST', url: toolUrl, headers: { ...headers }, body, label: 'second' },
      ];
    }
    return [
      {
        scenario,
        method: 'POST',
        url: toolUrl,
        headers: { ...headers },
        body,
        label: scenario === 'ticket_lite' ? 'ticket_lite' : 'create',
      },
    ];
  }

  if (scenario === 'ticket_wrong_secret') {
    return [
      {
        scenario,
        method: 'POST',
        url: toolUrl,
        headers: { 'content-type': 'application/json', 'x-tool-secret': FIXED_WRONG_SECRET },
        body: buildFixtureBody(fixtureBody, interactionId, true),
        label: scenario,
      },
    ];
  }

  if (scenario === 'hook_full' || scenario === 'hook_lite') {
    const toolSecret = requireSecretValue(safe.toolSecret, 'TOOL_SECRET');
    return [
      {
        scenario,
        method: 'POST',
        url: hookUrl,
        headers: { 'content-type': 'application/json', 'x-tool-secret': toolSecret },
        body: buildFixtureBody(fixtureBody, null, false),
        label: scenario,
      },
    ];
  }

  if (scenario === 'warm') {
    return [{ scenario, method: 'GET', url: `${base}/live-call/warm`, headers: {}, label: 'warm' }];
  }

  // keep_warm
  const cronSecret = requireSecretValue(safe.cronSecret, 'CRON_SECRET');
  return [
    {
      scenario,
      method: 'POST',
      url: `${base}/keep-warm`,
      headers: { 'x-cron-secret': cronSecret },
      label: 'keep_warm',
    },
  ];
}

function safeDisplayUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let cleaned = raw;
  try {
    const parsed = new URL(raw);
    if (parsed.username !== '' || parsed.password !== '') {
      parsed.username = '';
      parsed.password = '';
      cleaned = parsed.toString();
    }
  } catch {
    cleaned = raw;
  }
  return cleaned.replace(/\/+$/, '');
}

/**
 * Build the safe dry-run summary: scenario, method, url, body byte count and
 * header NAMES only. Never includes header values, body content or secrets.
 * Any URL userinfo is stripped defensively even though --base-url rejects it.
 */
export function summariseDryRun(requests: ProbeRequest[]): DryRunSummary {
  const list = Array.isArray(requests) ? requests : [];
  const first = list[0];
  const scenario = first && typeof first.scenario === 'string' ? first.scenario : '';
  return {
    scenario,
    dry_run: true,
    requests: list.map((request) => {
      const body = typeof request.body === 'string' ? request.body : '';
      const headerNames =
        request.headers !== null && typeof request.headers === 'object'
          ? Object.keys(request.headers).sort()
          : [];
      return {
        label: typeof request.label === 'string' ? request.label : '',
        method: typeof request.method === 'string' ? request.method : '',
        url: safeDisplayUrl(request.url),
        body_bytes: body === '' ? 0 : Buffer.byteLength(body, 'utf8'),
        header_names: headerNames,
      };
    }),
  };
}

function allowlistedEnum(body: Record<string, unknown>, key: string, values: string[]): string | null {
  const raw = body[key];
  if (typeof raw !== 'string') return null;
  const token = raw.trim().toLowerCase();
  return values.includes(token) ? token : null;
}

function nonEmptyStringPresent(body: Record<string, unknown>, key: string): boolean {
  const raw = body[key];
  return typeof raw === 'string' && raw.trim() !== '';
}

/**
 * Reduce a live probe HTTP response to allowlisted safe fields only. Never
 * returns raw body, reply text, caller name, phone, summary, open-ticket
 * text, transfer number, headers or secrets.
 */
export function summariseProbeResponse(input: ProbeResponseInput): Record<string, unknown> {
  const safe = input !== null && typeof input === 'object' ? input : ({} as ProbeResponseInput);
  const scenario = typeof safe.scenario === 'string' ? safe.scenario : '';
  const status =
    typeof safe.status === 'number' && Number.isFinite(safe.status) ? safe.status : 0;
  const rawWasPlain = isPlainObject(safe.body);
  const body: Record<string, unknown> = rawWasPlain
    ? (safe.body as Record<string, unknown>)
    : {};

  const base: Record<string, unknown> = {
    scenario,
    http_status: status,
    ok: typeof body.ok === 'boolean' ? body.ok : null,
    has_error_key: Object.prototype.hasOwnProperty.call(body, 'error'),
  };

  if (TOOL_SCENARIOS.includes(scenario)) {
    const rawTicketNumber = typeof body.ticket_number === 'string' ? body.ticket_number.trim() : '';
    const ticketNumber = TICKET_NUMBER_RE.test(rawTicketNumber) ? rawTicketNumber : null;
    const rawTicketId = typeof body.ticket_id === 'string' ? body.ticket_id.trim() : '';
    const reply = typeof body.reply === 'string' ? body.reply : '';
    const replyTrimmed = reply.trim();
    const rawMode = typeof body.mode === 'string' ? body.mode.trim().toLowerCase() : '';
    const mode = ['on', 'lite', 'fallback'].includes(rawMode) ? rawMode : null;
    return {
      ...base,
      ticket_number: ticketNumber,
      ticket_id_present: UUID_RE.test(rawTicketId),
      duplicate: typeof body.duplicate === 'boolean' ? body.duplicate : null,
      reply_is_calm: reply === CALM_FAILURE_REPLY,
      reply_is_ticket_number: TICKET_NUMBER_RE.test(replyTrimmed),
      reply_is_lite_noted: reply === LITE_TICKET_REPLY,
      mode,
    };
  }

  if (HOOK_SCENARIOS.includes(scenario)) {
    const emptyContextMatch =
      rawWasPlain &&
      Object.keys(body).length === EMPTY_CONTEXT_ENTRIES.length &&
      EMPTY_CONTEXT_ENTRIES.every(([key, value]) => body[key] === value);
    return {
      ...base,
      variable_keys: rawWasPlain ? Object.keys(body).sort() : [],
      empty_context_match: emptyContextMatch,
      caller_name_present: nonEmptyStringPresent(body, 'caller_name'),
      caller_known: allowlistedEnum(body, 'caller_known', ['yes', 'no']),
      language_present: nonEmptyStringPresent(body, 'language'),
      previous_summary_present: nonEmptyStringPresent(body, 'previous_summary'),
      open_ticket_present: nonEmptyStringPresent(body, 'open_ticket'),
      business_status: allowlistedEnum(body, 'business_status', [
        'open',
        'closed',
        'holiday',
        'unknown',
      ]),
      transfer_available: allowlistedEnum(body, 'transfer_available', ['yes', 'no']),
      is_blocked: allowlistedEnum(body, 'is_blocked', ['yes', 'no']),
      transfer_number_present: nonEmptyStringPresent(body, 'transfer_number'),
    };
  }

  if (scenario === 'warm') {
    return { ...base, warm: body.warm === true };
  }

  if (scenario === 'keep_warm') {
    const rawStatus = body.live_status;
    const liveStatus =
      typeof rawStatus === 'number' && Number.isFinite(rawStatus) && Number.isInteger(rawStatus)
        ? rawStatus
        : null;
    const rawLatency = body.latency_ms;
    const latency =
      typeof rawLatency === 'number' && Number.isFinite(rawLatency) ? rawLatency : null;
    return {
      ...base,
      live_ok: typeof body.live_ok === 'boolean' ? body.live_ok : null,
      live_status: liveStatus,
      latency_ms: latency,
    };
  }

  return base;
}

/**
 * Pass a safe summary through redactPii as defence in depth, then re-assert
 * the allowlisted primitive fields so phone-keyed redaction does not garble
 * safe counters/flags such as ticket_number.
 */
function safeOutputSummary(summary: Record<string, unknown>): Record<string, unknown> {
  const redacted = redactPii(summary);
  const redactedRecord =
    redacted !== null && typeof redacted === 'object' && !Array.isArray(redacted)
      ? (redacted as Record<string, unknown>)
      : {};
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(summary)) {
    const value = summary[key];
    if (value === null || typeof value === 'boolean' || typeof value === 'number') {
      out[key] = value;
    } else if (Array.isArray(value)) {
      out[key] = value.every(
        (item) => typeof item === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(item),
      )
        ? [...value]
        : [];
    } else if (typeof value === 'string') {
      out[key] = /^[A-Za-z0-9_.-]{1,64}$/.test(value)
        ? value
        : String(redactedRecord[key] ?? '[redacted]');
    }
  }
  return out;
}

function hookVariableKeysExact(keys: unknown): boolean {
  if (!Array.isArray(keys) || keys.length !== HOOK_VARIABLE_KEYS.length) return false;
  return HOOK_VARIABLE_KEYS.every((key) => keys.includes(key));
}

function enumAllowed(value: unknown, allowed: string[]): boolean {
  return typeof value === 'string' && allowed.includes(value);
}

const HOOK_ENUM_RULES: [string, string[]][] = [
  ['caller_known', ['yes', 'no']],
  ['business_status', ['open', 'closed', 'holiday', 'unknown']],
  ['transfer_available', ['yes', 'no']],
  ['is_blocked', ['yes', 'no']],
];
const HOOK_PRESENCE_FIELDS = [
  'caller_name_present',
  'language_present',
  'previous_summary_present',
  'open_ticket_present',
  'transfer_number_present',
];

export function scenarioExpectationMet(
  scenario: string,
  summary: Record<string, unknown>,
): boolean {
  if (scenario === 'ticket_create') {
    return (
      summary.http_status === 200 &&
      summary.ok === true &&
      summary.mode === 'on' &&
      typeof summary.ticket_number === 'string' &&
      summary.ticket_id_present === true &&
      summary.reply_is_ticket_number === true
    );
  }
  if (scenario === 'ticket_lite') {
    return (
      summary.http_status === 200 &&
      summary.mode === 'lite' &&
      summary.reply_is_lite_noted === true &&
      summary.ticket_number === null
    );
  }
  if (scenario === 'ticket_wrong_secret') {
    return summary.http_status === 401;
  }
  if (scenario === 'hook_lite') {
    // Runbook: empty safe defaults matching EMPTY_CALLER_CONTEXT exactly.
    return (
      summary.http_status === 200 &&
      summary.empty_context_match === true &&
      hookVariableKeysExact(summary.variable_keys)
    );
  }
  if (scenario === 'hook_full') {
    // Runbook: exact nine keys, allowlisted enum values, safe presence booleans.
    return (
      summary.http_status === 200 &&
      hookVariableKeysExact(summary.variable_keys) &&
      HOOK_ENUM_RULES.every(([key, allowed]) => enumAllowed(summary[key], allowed)) &&
      HOOK_PRESENCE_FIELDS.every((key) => typeof summary[key] === 'boolean')
    );
  }
  if (scenario === 'warm') {
    return summary.http_status === 200 && summary.warm === true;
  }
  if (scenario === 'keep_warm') {
    return summary.http_status === 200 && summary.live_ok === true;
  }
  return false;
}

export function ticketDuplicateExpectationMet(
  firstSummary: Record<string, unknown>,
  secondSummary: Record<string, unknown>,
  sameTicket: boolean,
): boolean {
  return (
    firstSummary.http_status === 200 &&
    secondSummary.http_status === 200 &&
    sameTicket === true &&
    typeof firstSummary.duplicate === 'boolean' &&
    secondSummary.duplicate === true
  );
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

const FIXTURE_URL = new URL(
  '../supabase/staging/fixtures/live-probe-fixtures.json',
  import.meta.url,
);

async function main(argv: string[]): Promise<number> {
  let args: LiveProbeArgs;
  try {
    args = parseLiveProbeArgs(argv);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'invalid_arguments';
    process.stderr.write(`Error: ${message}\n`);
    return 1;
  }

  let loaded: unknown;
  try {
    loaded = JSON.parse(readFileSync(FIXTURE_URL, 'utf8'));
  } catch {
    process.stderr.write('Error: could not load live probe fixtures JSON\n');
    return 1;
  }
  const fixtures = Array.isArray(loaded) ? loaded : [];

  const needToolSecret = ['ticket_create', 'ticket_duplicate', 'ticket_lite', 'hook_full', 'hook_lite'].includes(
    args.scenario,
  );
  const needCronSecret = args.scenario === 'keep_warm';

  let toolSecret: string | undefined;
  let cronSecret: string | undefined;
  if (args.dryRun) {
    // Dry-run makes no network call and needs no secret: never read the real
    // TOOL_SECRET/CRON_SECRET env values in this branch.
    toolSecret = DRY_RUN_PLACEHOLDER;
    cronSecret = DRY_RUN_PLACEHOLDER;
  } else {
    if (needToolSecret) {
      const value = process.env.TOOL_SECRET ?? '';
      if (value.trim() === '') {
        process.stderr.write(
          'Error: TOOL_SECRET is required in the local shell environment. Never commit or paste its value.\n',
        );
        return 1;
      }
      toolSecret = value;
    }
    if (needCronSecret) {
      const value = process.env.CRON_SECRET ?? '';
      if (value.trim() === '') {
        process.stderr.write(
          'Error: CRON_SECRET is required in the local shell environment. Never commit or paste its value.\n',
        );
        return 1;
      }
      cronSecret = value;
    }
  }

  let requests: ProbeRequest[];
  try {
    requests = buildProbeRequests({
      scenario: args.scenario,
      baseUrl: args.baseUrl,
      fixtures,
      fixtureId: args.fixture,
      interactionId: args.interactionId,
      toolSecret,
      cronSecret,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'invalid_probe_request';
    process.stderr.write(`Error: ${message}\n`);
    return 1;
  }

  if (args.dryRun) {
    const dryRunSummary = summariseDryRun(requests);
    console.log(JSON.stringify(dryRunSummary));
    return 0;
  }

  try {
    const rawSummaries: Record<string, unknown>[] = [];
    for (const request of requests) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), PROBE_REQUEST_TIMEOUT_MS);
      const init: {
        method: string;
        headers: Record<string, string>;
        body?: string;
        signal: AbortSignal;
      } = {
        method: request.method,
        headers: request.headers,
        signal: controller.signal,
      };
      if (typeof request.body === 'string') init.body = request.body;
      let responseStatus = 0;
      let responseText = '';
      try {
        const response = await fetch(request.url, init);
        responseStatus = response.status;
        responseText = await response.text();
      } catch {
        if (controller.signal.aborted) {
          throw new Error('probe request timed out');
        }
        throw new Error('probe request failed');
      } finally {
        clearTimeout(timeoutId);
      }
      let parsedBody: unknown = {};
      try {
        parsedBody = JSON.parse(responseText);
      } catch {
        parsedBody = {};
      }
      rawSummaries.push(
        summariseProbeResponse({
          scenario: args.scenario,
          status: responseStatus,
          body: parsedBody,
        }),
      );
    }

    const summaries = rawSummaries.map((entry) => safeOutputSummary(entry));
    let results: Record<string, unknown>;
    let passed: boolean;
    if (args.scenario === 'ticket_duplicate') {
      const first = summaries[0] ?? {};
      const second = summaries[1] ?? {};
      const firstTicket = first.ticket_number;
      const sameTicket =
        typeof firstTicket === 'string' &&
        firstTicket.length > 0 &&
        firstTicket === second.ticket_number;
      results = { first, second, same_ticket: sameTicket };
      passed = ticketDuplicateExpectationMet(first, second, sameTicket);
    } else {
      const summary = summaries[0] ?? {};
      results = summary;
      passed = scenarioExpectationMet(args.scenario, summary);
    }
    console.log(JSON.stringify({ scenario: args.scenario, results }));
    return passed ? 0 : 1;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'probe_request_failed';
    process.stderr.write(`Error: ${message}\n`);
    return 1;
  }
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
const modulePath = fileURLToPath(import.meta.url);
if (invokedPath && invokedPath === path.resolve(modulePath)) {
  main(process.argv.slice(2))
    .then((code) => {
      if (code !== 0) process.exitCode = code;
    })
    .catch(() => {
      process.stderr.write('Error: unexpected failure\n');
      process.exitCode = 1;
    });
}
