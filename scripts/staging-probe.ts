/**
 * Staging probe CLI (Phase 2, Plan 02-04).
 *
 * Zero-dependency operator CLI used by the user from a local shell to settle
 * the Sarvam/Vobiz provider unknowns recorded in docs/staging-agent:
 *
 *   - deployment create body shape (S1): explicit `--shape=agent_phone_number`
 *     or `--shape=phone_numbers`, never auto-retrying the other shape;
 *   - optional `--allowed-days=<comma list>` override so an unverified day
 *     literal (MON..SUN) can be adjusted after a 4xx without a code change;
 *   - deployment status (GET), active version update (PATCH), pause/resume
 *     (PUT status action) (S2/S3/S13);
 *   - analytics interactions summary with transcript excluded and allowlisted
 *     fields only (S7), plus the sorted top-level key names of agent_variables
 *     (never any values);
 *   - WAV size maths for the measured bytes/duration pair (S18).
 *
 * Safety (PRIV-04, SEC-03, T-2-10..T-2-13):
 *   - every API call goes through the shared `sarvamRequest` transport in
 *     supabase/functions/_shared/sarvam.ts; there is no raw HTTP client here;
 *   - `SARVAM_API_KEY` is read from `process.env` only inside this CLI entry
 *     and is never logged, printed, returned or included in an error;
 *   - errors print status/category/attempts only — never a response body;
 *   - responses are reduced to allowlisted summaries before logging through
 *     `safeLog` + `redactPii`; phone numbers, `user_contact`, transcripts and
 *     raw audio URLs never reach stdout;
 *   - POST deployment create uses the default single-attempt (non-idempotent)
 *     transport call — no blind create retry (AGENT-16);
 *   - `webhook_config` accepts `webhook_id` only; an inline `url` is never
 *     emitted (unsigned inline deliveries are forbidden).
 *
 * Pure helpers are exported and tested directly in
 * tests/phase2-staging-probe.test.mjs. Run with `node scripts/staging-probe.ts`.
 * Erasable TypeScript only; no npm dependencies; no env reads except the API
 * key for API subcommands.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sarvamRequest, SarvamError } from '../supabase/functions/_shared/sarvam.ts';
import { redactPii, safeLog } from '../supabase/functions/_shared/log.ts';

export type DeploymentCreateShape = 'agent_phone_number' | 'phone_numbers';
export type StatusAction = 'pause' | 'resume';

export interface DeploymentCreateInput {
  name: string;
  app_id: string;
  app_version: number;
  connection_id: string;
  phone_number: string;
  allowed_days?: string[];
  webhook_id?: string | null;
}

export interface DeploymentCreateBody {
  name: string;
  app_id: string;
  app_version: number;
  connection_configs: Array<Record<string, unknown>>;
  inbound_config: {
    start_time: string;
    end_time: string;
    allowed_days: string[];
    timezone: string;
  };
  webhook_config?: { webhook_id: string };
}

export interface DeploymentSummary {
  deployment_id: string | null;
  status: string | null;
  app_version: number | null;
  name: string | null;
}

export interface InteractionSummary {
  interaction_id: string | null;
  channel_direction: string | null;
  ended_by: string | null;
  failure_reason: string | null;
  duration: number | null;
  has_audio: boolean;
  app_version: number | null;
  deployment_id: string | null;
  agent_variable_keys: string[];
}

export interface InteractionsPathParams {
  from: string;
  to: string;
  limit?: number;
  include_forwarded_calls?: boolean;
}

export interface WavRate {
  bytes_per_min: number;
  mb_per_min: number;
  mb_per_3min_call: number;
  gb_per_300_calls_day: number;
}

export const DEFAULT_ALLOWED_DAYS: string[] = [
  'MON',
  'TUE',
  'WED',
  'THU',
  'FRI',
  'SAT',
  'SUN',
];
export const STAGING_START_TIME = '00:00';
export const STAGING_END_TIME = '23:59';
export const STAGING_TIMEZONE = 'Asia/Kolkata';

const ISO_LIKE_RE = /^\d{4}-\d{2}-\d{2}/;

function requireNonEmptyString(label: string, value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Missing required field: ${label}`);
  }
  return value.trim();
}

function requirePositiveInteger(label: string, value: unknown): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    !Number.isInteger(value) ||
    value <= 0
  ) {
    throw new Error(`Invalid or missing field: ${label} (positive integer required)`);
  }
  return value;
}

/**
 * Build the deployment-create request body for one explicit shape.
 *
 * Shape A (`agent_phone_number`) and shape B (`phone_numbers`) are both
 * unverified in public docs (S1); the caller chooses one and the CLI never
 * retries with the other. The inbound schedule is fixed to 00:00-23:59
 * Asia/Kolkata across the supplied days (default all seven). `webhook_config`
 * carries `webhook_id` only when a non-empty id is supplied and never a `url`.
 */
export function buildDeploymentCreateBody(
  shape: DeploymentCreateShape,
  input: DeploymentCreateInput,
): DeploymentCreateBody {
  if (shape !== 'agent_phone_number' && shape !== 'phone_numbers') {
    throw new Error(`Unknown deployment create body shape: ${String(shape)}`);
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Deployment create input is required');
  }
  const name = requireNonEmptyString('name', input.name);
  const appId = requireNonEmptyString('app_id', input.app_id);
  const appVersion = requirePositiveInteger('app_version', input.app_version);
  const connectionId = requireNonEmptyString('connection_id', input.connection_id);
  const phoneNumber = requireNonEmptyString('phone_number', input.phone_number);

  let allowedDays: string[];
  if (input.allowed_days === undefined) {
    allowedDays = [...DEFAULT_ALLOWED_DAYS];
  } else {
    if (!Array.isArray(input.allowed_days) || input.allowed_days.length === 0) {
      throw new Error('allowed_days must be a non-empty array when supplied');
    }
    allowedDays = input.allowed_days.map((day) => requireNonEmptyString('allowed_days entry', day));
  }

  const connectionConfig: Record<string, unknown> =
    shape === 'agent_phone_number'
      ? { connection_id: connectionId, agent_phone_number: phoneNumber }
      : { connection_id: connectionId, phone_numbers: [phoneNumber] };

  const body: DeploymentCreateBody = {
    name,
    app_id: appId,
    app_version: appVersion,
    connection_configs: [connectionConfig],
    inbound_config: {
      start_time: STAGING_START_TIME,
      end_time: STAGING_END_TIME,
      allowed_days: allowedDays,
      timezone: STAGING_TIMEZONE,
    },
  };

  const webhookId =
    typeof input.webhook_id === 'string' ? input.webhook_id.trim() : '';
  if (webhookId !== '') {
    body.webhook_config = { webhook_id: webhookId };
  }
  return body;
}

/** Build the guarded active-deployment version update body (S2/S13). */
export function buildUpdateVersionBody(appVersion: number): { app_version: number } {
  return { app_version: requirePositiveInteger('app_version', appVersion) };
}

/** Build the pause/resume status action body (S3). */
export function buildStatusActionBody(action: StatusAction): { action: StatusAction } {
  if (action !== 'pause' && action !== 'resume') {
    throw new Error(`Unknown status action: ${String(action)}`);
  }
  return { action };
}

/** Deployment collection path, or one deployment path when an id is given. */
export function deploymentPath(org: string, workspace: string, deploymentId?: string): string {
  const safeOrg = requireNonEmptyString('org', org);
  const safeWorkspace = requireNonEmptyString('workspace', workspace);
  const base = `/api/app-authoring/v1/orgs/${encodeURIComponent(safeOrg)}/workspaces/${encodeURIComponent(safeWorkspace)}/deployments`;
  if (deploymentId === undefined || deploymentId === null) return base;
  const safeId = requireNonEmptyString('deploymentId', deploymentId);
  return `${base}/${encodeURIComponent(safeId)}`;
}

/** Deployment status action path (`.../deployments/{id}/status`). */
export function deploymentStatusPath(
  org: string,
  workspace: string,
  deploymentId: string,
): string {
  const safeId = requireNonEmptyString('deploymentId', deploymentId);
  return `${deploymentPath(org, workspace, safeId)}/status`;
}

/**
 * Analytics interactions path with encoded query params. `from`/`to` are
 * required ISO-like strings, `limit` defaults to 100 and is capped at 1000.
 * `include_transcript` is always forced to `false` and
 * `include_forwarded_calls` to `true`; callers cannot override either.
 */
export function buildInteractionsPath(
  org: string,
  workspace: string,
  appId: string,
  params: InteractionsPathParams,
): string {
  const safeOrg = requireNonEmptyString('org', org);
  const safeWorkspace = requireNonEmptyString('workspace', workspace);
  const safeAppId = requireNonEmptyString('appId', appId);
  if (!params || typeof params !== 'object') {
    throw new Error('Interactions path parameters are required');
  }
  const from = typeof params.from === 'string' ? params.from.trim() : '';
  const to = typeof params.to === 'string' ? params.to.trim() : '';
  if (from === '' || !ISO_LIKE_RE.test(from)) {
    throw new Error('from must be a non-empty ISO-like date/time');
  }
  if (to === '' || !ISO_LIKE_RE.test(to)) {
    throw new Error('to must be a non-empty ISO-like date/time');
  }
  const rawLimit = params.limit === undefined ? 100 : params.limit;
  if (
    typeof rawLimit !== 'number' ||
    !Number.isFinite(rawLimit) ||
    !Number.isInteger(rawLimit) ||
    rawLimit < 1
  ) {
    throw new Error('limit must be a positive integer');
  }
  if (rawLimit > 1000) {
    throw new Error('limit must be 1000 or less');
  }
  const search = new URLSearchParams();
  search.set('from', from);
  search.set('to', to);
  search.set('limit', String(rawLimit));
  search.set('include_transcript', 'false');
  search.set('include_forwarded_calls', 'true');
  return `/api/analytics/v1/${encodeURIComponent(safeOrg)}/${encodeURIComponent(safeWorkspace)}/${encodeURIComponent(safeAppId)}/interactions?${search.toString()}`;
}

/**
 * Reduce a deployment API response to the allowlisted summary fields only
 * (`deployment_id` from `deployment_id` or `id`, `status`, `app_version`,
 * `name`); every other field is ignored. Returns null for a missing or
 * non-object response.
 */
export function parseDeploymentSummary(raw: unknown): DeploymentSummary | null {
  if (raw === null || raw === undefined || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const idCandidate = obj.deployment_id !== undefined ? obj.deployment_id : obj.id;
  let deploymentId: string | null = null;
  if (typeof idCandidate === 'string' && idCandidate.trim() !== '') {
    deploymentId = idCandidate.trim();
  } else if (typeof idCandidate === 'number' && Number.isFinite(idCandidate)) {
    deploymentId = String(idCandidate);
  }
  const status =
    typeof obj.status === 'string' && obj.status.trim() !== '' ? obj.status.trim() : null;
  const appVersionRaw = obj.app_version;
  let appVersion: number | null = null;
  if (typeof appVersionRaw === 'number' && Number.isFinite(appVersionRaw)) {
    appVersion = appVersionRaw;
  } else if (
    typeof appVersionRaw === 'string' &&
    appVersionRaw.trim() !== '' &&
    Number.isFinite(Number(appVersionRaw))
  ) {
    appVersion = Number(appVersionRaw);
  }
  const name = typeof obj.name === 'string' && obj.name.trim() !== '' ? obj.name.trim() : null;
  if (deploymentId === null && status === null && appVersion === null && name === null) {
    return null;
  }
  return {
    deployment_id: deploymentId,
    status,
    app_version: appVersion,
    name,
  };
}

/**
 * Reduce one analytics interaction item to the allowlisted summary fields.
 * Never returns `user_contact`, transcript text, an audio URL string or any
 * phone field; `duration` checks common duration keys, `has_audio` is the
 * boolean presence of `audio_url`, and `agent_variable_keys` is the sorted
 * list of top-level `agent_variables` key NAMES only (never values).
 * The result is passed through `redactPii` as defence in depth.
 */
export function summariseInteraction(item: unknown): InteractionSummary | null {
  if (item === null || item === undefined || typeof item !== 'object' || Array.isArray(item)) {
    return null;
  }
  const obj = item as Record<string, unknown>;
  const stringField = (key: string): string | null => {
    const value = obj[key];
    return typeof value === 'string' ? value : null;
  };
  let duration: number | null = null;
  for (const key of ['duration', 'call_duration', 'duration_sec']) {
    const value = obj[key];
    if (typeof value === 'number' && Number.isFinite(value)) {
      duration = value;
      break;
    }
    if (
      typeof value === 'string' &&
      value.trim() !== '' &&
      Number.isFinite(Number(value))
    ) {
      duration = Number(value);
      break;
    }
  }
  const appVersionRaw = obj.app_version;
  const appVersion =
    typeof appVersionRaw === 'number' && Number.isFinite(appVersionRaw) ? appVersionRaw : null;
  const deploymentIdRaw = obj.deployment_id;
  const deploymentId =
    typeof deploymentIdRaw === 'string' && deploymentIdRaw.trim() !== ''
      ? deploymentIdRaw.trim()
      : typeof deploymentIdRaw === 'number' && Number.isFinite(deploymentIdRaw)
        ? String(deploymentIdRaw)
        : null;
  let agentVariableKeys: string[] = [];
  const variables = obj.agent_variables;
  if (variables && typeof variables === 'object' && !Array.isArray(variables)) {
    agentVariableKeys = Object.keys(variables as Record<string, unknown>).sort();
  }
  const summary: InteractionSummary = {
    interaction_id: stringField('interaction_id'),
    channel_direction: stringField('channel_direction'),
    ended_by: stringField('ended_by'),
    failure_reason: stringField('failure_reason'),
    duration,
    has_audio: Boolean(obj.audio_url),
    app_version: appVersion,
    deployment_id: deploymentId,
    agent_variable_keys: agentVariableKeys,
  };
  return redactPii(summary) as InteractionSummary;
}

function requireFiniteNumber(label: string, value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${label} must be a finite number`);
  }
  return value;
}

/**
 * WAV size maths from one measured recording (S18).
 * Decimal MB (1,000,000 bytes). `mb_per_3min_call` is the size of a fixed
 * 3-minute call at the measured rate: bytes * 180 / durationSec / 1,000,000.
 */
export function computeWavRate(bytes: number, durationSec: number): WavRate {
  const safeBytes = requireFiniteNumber('bytes', bytes);
  const safeDuration = requireFiniteNumber('durationSec', durationSec);
  if (safeBytes < 0) throw new Error('bytes must be 0 or greater');
  if (safeDuration <= 0) throw new Error('durationSec must be greater than 0');
  const bytesPerMin = (safeBytes * 60) / safeDuration;
  const mbPerMin = bytesPerMin / 1_000_000;
  const mbPer3MinCall = (safeBytes * 180) / safeDuration / 1_000_000;
  const gbPer300CallsDay = (mbPer3MinCall * 300) / 1000;
  return {
    bytes_per_min: bytesPerMin,
    mb_per_min: mbPerMin,
    mb_per_3min_call: mbPer3MinCall,
    gb_per_300_calls_day: gbPer300CallsDay,
  };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function parseFlags(argv: string[]): Record<string, string> {
  const flags: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      throw new Error(`Unexpected argument: ${arg}`);
    }
    const eq = arg.indexOf('=');
    if (eq !== -1) {
      flags[arg.slice(2, eq)] = arg.slice(eq + 1);
    } else {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        flags[key] = '';
      } else {
        flags[key] = next;
        i += 1;
      }
    }
  }
  return flags;
}

function requireFlag(flags: Record<string, string>, name: string): string {
  const value = flags[name];
  if (value === undefined || value.trim() === '') {
    throw new Error(`Missing required flag: --${name}`);
  }
  return value.trim();
}

function optionalFlag(flags: Record<string, string>, name: string): string | null {
  const value = flags[name];
  if (value === undefined || value.trim() === '') return null;
  return value.trim();
}

function numberFlag(flags: Record<string, string>, name: string): number {
  const raw = requireFlag(flags, name);
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Flag --${name} must be a number`);
  }
  return parsed;
}

function parseAllowedDaysFlag(raw: string): string[] {
  const days = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
  if (days.length === 0) {
    throw new Error('--allowed-days must name at least one day literal');
  }
  return days;
}

/**
 * The only place the API key enters the process: a local shell environment
 * variable read at CLI invocation time. Never logged or echoed.
 */
function readApiKeyFromEnv(): string | null {
  const key = process.env.SARVAM_API_KEY;
  if (typeof key !== 'string' || key.trim() === '') return null;
  return key.trim();
}

function interactionItemsFromResponse(response: unknown): unknown[] {
  if (Array.isArray(response)) return response;
  if (response && typeof response === 'object') {
    const obj = response as Record<string, unknown>;
    if (Array.isArray(obj.interactions)) return obj.interactions;
    if (Array.isArray(obj.data)) return obj.data;
  }
  return [];
}

async function runApiCommand(
  command: string,
  flags: Record<string, string>,
  apiKey: string,
): Promise<void> {
  if (command === 'create-deployment') {
    const shape = requireFlag(flags, 'shape') as DeploymentCreateShape;
    const org = requireFlag(flags, 'org');
    const workspace = requireFlag(flags, 'workspace');
    const appId = requireFlag(flags, 'app-id');
    const appVersion = numberFlag(flags, 'app-version');
    const connectionId = requireFlag(flags, 'connection-id');
    const phone = requireFlag(flags, 'phone');
    const name = requireFlag(flags, 'name');
    const webhookId = optionalFlag(flags, 'webhook-id');
    const allowedDaysRaw = optionalFlag(flags, 'allowed-days');
    const allowedDays = allowedDaysRaw === null ? undefined : parseAllowedDaysFlag(allowedDaysRaw);

    const input: DeploymentCreateInput = {
      name,
      app_id: appId,
      app_version: appVersion,
      connection_id: connectionId,
      phone_number: phone,
    };
    if (allowedDays !== undefined) input.allowed_days = allowedDays;
    if (webhookId !== null) input.webhook_id = webhookId;

    const body = buildDeploymentCreateBody(shape, input);
    // Default single-attempt POST: no idempotent flag, no retry, no shape switch.
    const response = await sarvamRequest<unknown>(
      'POST',
      deploymentPath(org, workspace),
      body,
      apiKey,
    );
    safeLog('info', 'staging_deployment_created', {
      deployment: parseDeploymentSummary(response),
    });
    return;
  }

  if (command === 'deployment-status') {
    const org = requireFlag(flags, 'org');
    const workspace = requireFlag(flags, 'workspace');
    const deploymentId = requireFlag(flags, 'deployment-id');
    const response = await sarvamRequest<unknown>(
      'GET',
      deploymentPath(org, workspace, deploymentId),
      null,
      apiKey,
    );
    safeLog('info', 'staging_deployment_status', {
      deployment: parseDeploymentSummary(response),
    });
    return;
  }

  if (command === 'update-version') {
    const org = requireFlag(flags, 'org');
    const workspace = requireFlag(flags, 'workspace');
    const deploymentId = requireFlag(flags, 'deployment-id');
    const appVersion = numberFlag(flags, 'app-version');
    const response = await sarvamRequest<unknown>(
      'PATCH',
      deploymentPath(org, workspace, deploymentId),
      buildUpdateVersionBody(appVersion),
      apiKey,
      { idempotent: true },
    );
    safeLog('info', 'staging_deployment_version_updated', {
      deployment: parseDeploymentSummary(response),
    });
    return;
  }

  if (command === 'pause' || command === 'resume') {
    const org = requireFlag(flags, 'org');
    const workspace = requireFlag(flags, 'workspace');
    const deploymentId = requireFlag(flags, 'deployment-id');
    const response = await sarvamRequest<unknown>(
      'PUT',
      deploymentStatusPath(org, workspace, deploymentId),
      buildStatusActionBody(command),
      apiKey,
    );
    safeLog('info', `staging_deployment_${command}d`, {
      deployment: parseDeploymentSummary(response),
    });
    return;
  }

  if (command === 'list-interactions') {
    const org = requireFlag(flags, 'org');
    const workspace = requireFlag(flags, 'workspace');
    const appId = requireFlag(flags, 'app-id');
    const from = requireFlag(flags, 'from');
    const to = requireFlag(flags, 'to');
    const limitRaw = optionalFlag(flags, 'limit');
    const params: InteractionsPathParams = { from, to };
    if (limitRaw !== null) {
      const limit = Number(limitRaw);
      if (!Number.isFinite(limit)) {
        throw new Error('Flag --limit must be a number');
      }
      params.limit = limit;
    }
    const response = await sarvamRequest<unknown>(
      'GET',
      buildInteractionsPath(org, workspace, appId, params),
      null,
      apiKey,
    );
    const summaries = interactionItemsFromResponse(response)
      .map((item) => summariseInteraction(item))
      .filter((entry): entry is InteractionSummary => entry !== null);
    safeLog('info', 'staging_interactions_summary', {
      count: summaries.length,
      interactions: summaries,
    });
    return;
  }

  throw new Error(`Unknown command: ${command}`);
}

async function main(argv: string[]): Promise<number> {
  const command = argv[0];
  if (!command) {
    process.stderr.write(
      'Usage: node scripts/staging-probe.ts <create-deployment|deployment-status|update-version|pause|resume|list-interactions|wav-rate> [--flag=value ...]\n',
    );
    return 1;
  }

  try {
    if (command === 'wav-rate') {
      const flags = parseFlags(argv.slice(1));
      const bytes = numberFlag(flags, 'bytes');
      const durationSec = numberFlag(flags, 'duration-sec');
      const rate = computeWavRate(bytes, durationSec);
      safeLog('info', 'staging_wav_rate', { ...rate });
      return 0;
    }

    if (
      ![
        'create-deployment',
        'deployment-status',
        'update-version',
        'pause',
        'resume',
        'list-interactions',
      ].includes(command)
    ) {
      throw new Error(`Unknown command: ${command}`);
    }

    const flags = parseFlags(argv.slice(1));
    const apiKey = readApiKeyFromEnv();
    if (apiKey === null) {
      process.stderr.write(
        'Error: SARVAM_API_KEY is not set in the local environment. Set it only in your shell; never commit or paste its value.\n',
      );
      return 1;
    }
    await runApiCommand(command, flags, apiKey);
    return 0;
  } catch (error) {
    if (error instanceof SarvamError) {
      process.stderr.write(
        `${JSON.stringify({
          error: 'sarvam_error',
          status: error.status,
          category: error.category,
          attempts: error.attempts,
        })}\n`,
      );
      return 1;
    }
    const message = error instanceof Error ? error.message : 'unknown_error';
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
