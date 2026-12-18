// Zero-dependency tests for the staging probe CLI (Phase 2, Plan 02-04:
// AGENT-01, AGENT-05, AGENT-11, AGENT-13, LIVE-07 plus PRIV-04/SEC-03 probe
// privacy and T-2-10..T-2-13 mitigations).
// Run with: node --test tests/phase2-staging-probe.test.mjs
//
// Pure helpers are tested directly; the CLI smoke tests run only local
// subcommands (wav-rate) and the missing-key failure path — no network,
// database, credentials or npm installs are used.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  buildDeploymentCreateBody,
  buildUpdateVersionBody,
  buildStatusActionBody,
  deploymentPath,
  deploymentStatusPath,
  buildInteractionsPath,
  parseDeploymentSummary,
  summariseInteraction,
  computeWavRate,
  DEFAULT_ALLOWED_DAYS,
} from '../scripts/staging-probe.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const BASE_INPUT = {
  name: 'staging deployment',
  app_id: 'app-fixture-1',
  app_version: 3,
  connection_id: 'conn-fixture-1',
  phone_number: '+919876543210',
};

const EXPECTED_DAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

function hasKeyDeep(value, keyName) {
  if (value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some((item) => hasKeyDeep(item, keyName));
  for (const [key, child] of Object.entries(value)) {
    if (key === keyName) return true;
    if (hasKeyDeep(child, keyName)) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// buildDeploymentCreateBody — shapes A and B and the fixed inbound schedule
// ---------------------------------------------------------------------------

test('shape A (agent_phone_number) produces the exact create body with the 00:00-23:59 Asia/Kolkata all-day schedule', () => {
  const body = buildDeploymentCreateBody('agent_phone_number', BASE_INPUT);
  assert.deepEqual(body, {
    name: 'staging deployment',
    app_id: 'app-fixture-1',
    app_version: 3,
    connection_configs: [
      { connection_id: 'conn-fixture-1', agent_phone_number: '+919876543210' },
    ],
    inbound_config: {
      start_time: '00:00',
      end_time: '23:59',
      allowed_days: EXPECTED_DAYS,
      timezone: 'Asia/Kolkata',
    },
  });
  assert.deepEqual(DEFAULT_ALLOWED_DAYS, EXPECTED_DAYS);
  assert.ok(!hasKeyDeep(body, 'webhook_config'), 'no webhook_config without a webhook_id');
  assert.ok(!hasKeyDeep(body, 'url'), 'no inline url key anywhere in the create body');
});

test('shape B (phone_numbers) uses an array phone_numbers list and never emits agent_phone_number', () => {
  const body = buildDeploymentCreateBody('phone_numbers', BASE_INPUT);
  assert.deepEqual(body, {
    name: 'staging deployment',
    app_id: 'app-fixture-1',
    app_version: 3,
    connection_configs: [
      { connection_id: 'conn-fixture-1', phone_numbers: ['+919876543210'] },
    ],
    inbound_config: {
      start_time: '00:00',
      end_time: '23:59',
      allowed_days: EXPECTED_DAYS,
      timezone: 'Asia/Kolkata',
    },
  });
  assert.ok(!('agent_phone_number' in body.connection_configs[0]));
});

test('custom allowed_days override is respected without mutating the default days list', () => {
  const days = ['mon', 'tue'];
  const body = buildDeploymentCreateBody('agent_phone_number', {
    ...BASE_INPUT,
    allowed_days: days,
  });
  assert.deepEqual(body.inbound_config.allowed_days, ['mon', 'tue']);
  assert.deepEqual(DEFAULT_ALLOWED_DAYS, EXPECTED_DAYS, 'default days remain untouched');
  assert.deepEqual(days, ['mon', 'tue'], 'input array is not mutated');
});

test('webhook_config carries webhook_id only when supplied and never an inline url', () => {
  const withId = buildDeploymentCreateBody('agent_phone_number', {
    ...BASE_INPUT,
    webhook_id: 'whcfg-fixture-1',
  });
  assert.deepEqual(withId.webhook_config, { webhook_id: 'whcfg-fixture-1' });
  assert.ok(!hasKeyDeep(withId, 'url'));

  const blankId = buildDeploymentCreateBody('agent_phone_number', {
    ...BASE_INPUT,
    webhook_id: '   ',
  });
  assert.ok(!('webhook_config' in blankId));

  const withUrlOnly = buildDeploymentCreateBody('agent_phone_number', {
    ...BASE_INPUT,
    webhook_url: 'https://example.invalid/hook',
    url: 'https://example.invalid/hook',
  });
  assert.ok(!hasKeyDeep(withUrlOnly, 'url'), 'inline url input must be ignored');
  assert.ok(!hasKeyDeep(withUrlOnly, 'webhook_url'));
});

test('unknown shape, missing required fields, bad app_version and empty allowed_days throw', () => {
  assert.throws(() => buildDeploymentCreateBody('agent_phone_numbers', BASE_INPUT), /shape/i);
  assert.throws(() => buildDeploymentCreateBody(undefined, BASE_INPUT), /shape/i);
  for (const field of [
    'name',
    'app_id',
    'connection_id',
    'phone_number',
  ]) {
    const missing = { ...BASE_INPUT };
    delete missing[field];
    assert.throws(
      () => buildDeploymentCreateBody('agent_phone_number', missing),
      /Missing required field/,
      `${field} missing must throw`,
    );
    assert.throws(
      () => buildDeploymentCreateBody('agent_phone_number', { ...BASE_INPUT, [field]: '  ' }),
      /Missing required field/,
      `${field} blank must throw`,
    );
  }
  for (const badVersion of [undefined, null, '3', 0, -1, 1.5, Number.NaN]) {
    assert.throws(
      () => buildDeploymentCreateBody('agent_phone_number', { ...BASE_INPUT, app_version: badVersion }),
      /app_version/,
      `app_version ${String(badVersion)} must throw`,
    );
  }
  assert.throws(
    () => buildDeploymentCreateBody('agent_phone_number', { ...BASE_INPUT, allowed_days: [] }),
    /allowed_days/,
  );
  assert.throws(
    () => buildDeploymentCreateBody('agent_phone_number', { ...BASE_INPUT, allowed_days: ['MON', ' '] }),
    /allowed_days/,
  );
  assert.throws(() => buildDeploymentCreateBody('agent_phone_number', null), /input is required/i);
});

// ---------------------------------------------------------------------------
// update-version / pause / resume bodies and paths
// ---------------------------------------------------------------------------

test('update-version body is { app_version } and rejects invalid versions', () => {
  assert.deepEqual(buildUpdateVersionBody(7), { app_version: 7 });
  for (const bad of [undefined, null, '7', 0, -2, 2.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => buildUpdateVersionBody(bad), /app_version/);
  }
});

test('status action body accepts only pause and resume', () => {
  assert.deepEqual(buildStatusActionBody('pause'), { action: 'pause' });
  assert.deepEqual(buildStatusActionBody('resume'), { action: 'resume' });
  for (const bad of ['stop', '', undefined, null, 'PAUSE']) {
    assert.throws(() => buildStatusActionBody(bad), /Unknown status action/);
  }
});

test('deployment and status paths encode path segments and validate required ids', () => {
  assert.equal(
    deploymentPath('org one', 'ws/two'),
    '/api/app-authoring/v1/orgs/org%20one/workspaces/ws%2Ftwo/deployments',
  );
  assert.equal(
    deploymentPath('org one', 'ws/two', 'dep/1'),
    '/api/app-authoring/v1/orgs/org%20one/workspaces/ws%2Ftwo/deployments/dep%2F1',
  );
  assert.equal(
    deploymentStatusPath('org', 'ws', 'dep/1'),
    '/api/app-authoring/v1/orgs/org/workspaces/ws/deployments/dep%2F1/status',
  );
  assert.throws(() => deploymentPath('', 'ws'), /org/);
  assert.throws(() => deploymentPath('org', '   '), /workspace/);
  assert.throws(() => deploymentPath('org', 'ws', ''), /deploymentId/);
  assert.throws(() => deploymentStatusPath('org', 'ws', ''), /deploymentId/);
});

// ---------------------------------------------------------------------------
// buildInteractionsPath — encoded params, transcript excluded, forwarded true
// ---------------------------------------------------------------------------

test('interactions path encodes path ids and query params, defaults limit 100 and forces transcript false', () => {
  const from = '2026-12-18T00:00:00+05:30';
  const to = '2026-12-19T00:00:00+05:30';
  const url = buildInteractionsPath('org one', 'ws/two', 'app/three', { from, to });
  const parsed = new URL(url, 'https://apps.sarvam.ai');
  assert.equal(
    parsed.pathname,
    '/api/analytics/v1/org%20one/ws%2Ftwo/app%2Fthree/interactions',
  );
  assert.equal(parsed.searchParams.get('from'), from);
  assert.equal(parsed.searchParams.get('to'), to);
  assert.equal(parsed.searchParams.get('limit'), '100');
  assert.equal(parsed.searchParams.get('include_transcript'), 'false');
  assert.equal(parsed.searchParams.get('include_forwarded_calls'), 'true');
  assert.ok(url.includes('include_transcript=false'));
  assert.ok(url.includes('include_forwarded_calls=true'));
  assert.ok(url.includes('limit=100'));
  assert.ok(url.includes('from=2026-12-18T00%3A00%3A00%2B05%3A30'), 'params encoded via URLSearchParams');
});

test('interactions path honours a valid custom limit and still forces include_transcript=false', () => {
  const url = buildInteractionsPath('org', 'ws', 'app', {
    from: '2026-12-18',
    to: '2026-12-19',
    limit: 250,
    include_transcript: true,
    include_forwarded_calls: false,
  });
  const parsed = new URL(url, 'https://apps.sarvam.ai');
  assert.equal(parsed.searchParams.get('limit'), '250');
  assert.equal(parsed.searchParams.get('include_transcript'), 'false');
  assert.equal(parsed.searchParams.get('include_forwarded_calls'), 'true');
  assert.equal(parsed.searchParams.has('include_transcript'), true);
});

test('interactions path rejects missing/non-ISO dates, bad limits and blank ids', () => {
  assert.throws(
    () => buildInteractionsPath('org', 'ws', 'app', { to: '2026-12-19' }),
    /from/,
  );
  assert.throws(
    () => buildInteractionsPath('org', 'ws', 'app', { from: '', to: '2026-12-19' }),
    /from/,
  );
  assert.throws(
    () => buildInteractionsPath('org', 'ws', 'app', { from: '2026-12-18', to: '' }),
    /to/,
  );
  assert.throws(
    () => buildInteractionsPath('org', 'ws', 'app', { from: 'yesterday', to: 'today' }),
    /ISO-like/,
  );
  for (const badLimit of [1001, 5000, 0, -1, 1.5, Number.NaN]) {
    assert.throws(
      () =>
        buildInteractionsPath('org', 'ws', 'app', {
          from: '2026-12-18',
          to: '2026-12-19',
          limit: badLimit,
        }),
      /limit/,
    );
  }
  assert.throws(
    () => buildInteractionsPath('', 'ws', 'app', { from: '2026-12-18', to: '2026-12-19' }),
    /org/,
  );
  assert.throws(
    () => buildInteractionsPath('org', 'ws', '', { from: '2026-12-18', to: '2026-12-19' }),
    /appId/,
  );
  assert.throws(() => buildInteractionsPath('org', 'ws', 'app', null), /parameters are required/);
});

// ---------------------------------------------------------------------------
// parseDeploymentSummary — allowlisted fields only
// ---------------------------------------------------------------------------

test('parseDeploymentSummary returns only deployment_id/status/app_version/name and ignores everything else', () => {
  const summary = parseDeploymentSummary({
    deployment_id: 'dep-fixture-1',
    status: 'active',
    app_version: 3,
    name: 'staging deployment',
    user_contact: '+919876543210',
    transcript: 'should never appear',
    api_key: 'fixture-value',
    extra: { nested: true },
  });
  assert.deepEqual(summary, {
    deployment_id: 'dep-fixture-1',
    status: 'active',
    app_version: 3,
    name: 'staging deployment',
  });
  assert.deepEqual(Object.keys(summary).sort(), [
    'app_version',
    'deployment_id',
    'name',
    'status',
  ]);
  const serialized = JSON.stringify(summary);
  assert.ok(!serialized.includes('9876543210'));
  assert.ok(!serialized.includes('should never appear'));
  assert.ok(!serialized.includes('extra'));
});

test('parseDeploymentSummary searches the id key, coerces numeric app_version and returns null for missing input', () => {
  assert.deepEqual(parseDeploymentSummary({ id: 42, status: 'paused', app_version: '5' }), {
    deployment_id: '42',
    status: 'paused',
    app_version: 5,
    name: null,
  });
  assert.deepEqual(parseDeploymentSummary({ deployment_id: 'dep-1', id: 'other' }), {
    deployment_id: 'dep-1',
    status: null,
    app_version: null,
    name: null,
  });
  assert.equal(parseDeploymentSummary(null), null);
  assert.equal(parseDeploymentSummary(undefined), null);
  assert.equal(parseDeploymentSummary('not-an-object'), null);
  assert.equal(parseDeploymentSummary([]), null);
  assert.equal(parseDeploymentSummary({ unrelated: true }), null);
});

// ---------------------------------------------------------------------------
// summariseInteraction — allowlist + PII stripping + key names only
// ---------------------------------------------------------------------------

test('summariseInteraction strips user_contact, transcripts, phone fields, raw audio_url and agent_variable values', () => {
  const item = {
    interaction_id: '20261218/fixture-1',
    channel_direction: 'inbound',
    ended_by: 'USER_ENDS',
    failure_reason: null,
    duration: 47,
    call_duration: 999,
    audio_url: 'https://example.invalid/recordings/20261218%2Ffixture-1.wav?sig=raw-audio-url-token',
    app_version: 3,
    deployment_id: 'dep-fixture-1',
    user_contact: '+919876543210',
    caller_number: '+919876543210',
    phone: '+919876543210',
    to_number: '+919876543210',
    extra_phone_field: '+919876543210',
    transcript_text: 'secret transcript words',
    transcript: [
      { role: 'user', en_text: 'my number is +919876543210 and secret transcript words' },
    ],
    agent_variables: {
      visit_branch: 'lighting',
      customer_name: 'Sensitive Fixture Name',
    },
  };
  const summary = summariseInteraction(item);
  assert.ok(summary, 'summary must be returned');
  assert.deepEqual(Object.keys(summary).sort(), [
    'agent_variable_keys',
    'app_version',
    'channel_direction',
    'deployment_id',
    'duration',
    'ended_by',
    'failure_reason',
    'has_audio',
    'interaction_id',
  ]);
  assert.equal(summary.interaction_id, '20261218/fixture-1');
  assert.equal(summary.channel_direction, 'inbound');
  assert.equal(summary.ended_by, 'USER_ENDS');
  assert.equal(summary.failure_reason, null);
  assert.equal(summary.duration, 47);
  assert.equal(summary.has_audio, true);
  assert.equal(summary.app_version, 3);
  assert.equal(summary.deployment_id, 'dep-fixture-1');
  assert.deepEqual(summary.agent_variable_keys, ['customer_name', 'visit_branch']);

  const serialized = JSON.stringify(summary);
  for (const forbidden of [
    '9876543210',
    '+919876543210',
    'secret transcript words',
    'Sensitive Fixture Name',
    'raw-audio-url-token',
    'example.invalid',
    'user_contact',
    'caller_number',
    'to_number',
    'extra_phone_field',
    'transcript',
    'audio_url',
  ]) {
    assert.ok(
      !serialized.includes(forbidden),
      `summary must not contain forbidden PII/value fragment: ${forbidden}`,
    );
  }
  assert.ok(!('user_contact' in summary));
  assert.ok(!('audio_url' in summary));
  assert.ok(!('transcript' in summary));
  assert.ok(!('phone' in summary));
  assert.ok(!('agent_variables' in summary));
});

test('summariseInteraction uses duration fallbacks, has_audio false without audio_url and [] for non-object variables', () => {
  const fromCallDuration = summariseInteraction({
    interaction_id: 'id-1',
    call_duration: 12,
    agent_variables: { zeta: 'value-1', alpha: 'value-2' },
  });
  assert.equal(fromCallDuration.duration, 12);
  assert.equal(fromCallDuration.has_audio, false);
  assert.deepEqual(fromCallDuration.agent_variable_keys, ['alpha', 'zeta']);

  const fromDurationSec = summariseInteraction({
    interaction_id: 'id-2',
    duration_sec: '30',
    agent_variables: ['not', 'an', 'object'],
  });
  assert.equal(fromDurationSec.duration, 30);
  assert.deepEqual(fromDurationSec.agent_variable_keys, []);

  const noVars = summariseInteraction({ interaction_id: 'id-3', agent_variables: null });
  assert.deepEqual(noVars.agent_variable_keys, []);
  assert.equal(noVars.duration, null);

  assert.equal(summariseInteraction(null), null);
  assert.equal(summariseInteraction(undefined), null);
  assert.equal(summariseInteraction('text'), null);
  assert.equal(summariseInteraction([]), null);
});

// ---------------------------------------------------------------------------
// computeWavRate — decimal MB maths and validation
// ---------------------------------------------------------------------------

test('computeWavRate computes bytes/min, MB/min, MB per 3-min call and GB/day at 300 calls', () => {
  const rate = computeWavRate(4_000_000, 180);
  assert.ok(Math.abs(rate.bytes_per_min - 1_333_333.3333333333) < 1e-4);
  assert.ok(Math.abs(rate.mb_per_min - 1.3333333333333333) < 1e-9);
  assert.equal(rate.mb_per_3min_call, 4);
  assert.equal(rate.gb_per_300_calls_day, 1.2);
  assert.ok(Math.abs(rate.bytes_per_min - (4_000_000 * 60) / 180) < 1e-6);
  assert.ok(Math.abs(rate.mb_per_3min_call - (4_000_000 * 180) / 180 / 1_000_000) < 1e-12);
  assert.ok(Math.abs(rate.gb_per_300_calls_day - (rate.mb_per_3min_call * 300) / 1000) < 1e-12);
});

test('computeWavRate handles zero bytes and throws on invalid inputs', () => {
  assert.deepEqual(computeWavRate(0, 60), {
    bytes_per_min: 0,
    mb_per_min: 0,
    mb_per_3min_call: 0,
    gb_per_300_calls_day: 0,
  });
  for (const [bytes, duration] of [
    [-1, 60],
    [1000, 0],
    [1000, -5],
    [Number.NaN, 60],
    [1000, Number.POSITIVE_INFINITY],
    ['1000', 60],
    [1000, '60'],
    [undefined, 60],
  ]) {
    assert.throws(() => computeWavRate(bytes, duration), /must/);
  }
});

// ---------------------------------------------------------------------------
// Static source assertions — shared transport, env-only key, no PII leaks
// ---------------------------------------------------------------------------

test('staging-probe.ts reuses sarvamRequest and safeLog/redactPii with no raw fetch or console logging', () => {
  const source = read('scripts/staging-probe.ts');
  assert.match(source, /sarvamRequest\s*(?:<[^>]+>)?\s*\(/, 'must call shared sarvamRequest');
  assert.doesNotMatch(source, /\bfetch\s*\(/, 'must not call raw fetch');
  assert.ok(!source.includes('fetch('), 'no direct fetch( substring');
  assert.match(source, /process\.env\.SARVAM_API_KEY/, 'reads the key from env only');
  assert.doesNotMatch(source, /process\.env\.(?!SARVAM_API_KEY)/, 'no other env var reads');
  assert.doesNotMatch(source, /console\.log/, 'no console.log in the probe script');
  assert.ok(source.includes("from '../supabase/functions/_shared/log.ts'"));
  assert.ok(source.includes("from '../supabase/functions/_shared/sarvam.ts'"));
  assert.ok(!source.includes("'./log.ts'"), 'must not use ./log.ts relative path');
  const logImport = source.match(
    /import\s*\{([^}]*)\}\s*from\s*'\.\.\/supabase\/functions\/_shared\/log\.ts'/,
  );
  assert.ok(logImport, 'imports from the shared log module');
  assert.ok(/\bsafeLog\b/.test(logImport[1]), 'imports safeLog from the shared log module');
  assert.ok(/\bredactPii\b/.test(logImport[1]), 'imports redactPii from the shared log module');
  assert.match(
    source,
    /import\s*\{[^}]*\bsarvamRequest\b[^}]*\}\s*from\s*'\.\.\/supabase\/functions\/_shared\/sarvam\.ts'/,
    'imports sarvamRequest from the shared transport module',
  );
});

test('staging-probe.ts never hardcodes a key, never retries create with the other shape and prints only safe errors', () => {
  const source = read('scripts/staging-probe.ts');
  assert.doesNotMatch(source, /sk_[A-Za-z0-9]{10,}/);
  assert.doesNotMatch(source, /whsec_[A-Za-z0-9]{10,}/);
  assert.doesNotMatch(source, /Bearer [A-Za-z0-9._-]{10,}/);

  // create-deployment: single-attempt POST through default transport options (no idempotent flag).
  assert.match(
    source,
    /sarvamRequest<unknown>\(\s*'POST',\s*deploymentPath\(org, workspace\),\s*body,\s*apiKey,\s*\)/,
  );
  // update-version: PATCH explicitly flagged idempotent.
  assert.match(
    source,
    /sarvamRequest<unknown>\(\s*'PATCH',\s*deploymentPath\(org, workspace, deploymentId\),\s*buildUpdateVersionBody\(appVersion\),\s*apiKey,\s*\{\s*idempotent:\s*true\s*\},?\s*\)/,
  );
  // pause/resume: PUT to status path with the status action body.
  assert.match(source, /sarvamRequest<unknown>\(\s*'PUT',\s*deploymentStatusPath\(org, workspace, deploymentId\),\s*buildStatusActionBody\(command\),\s*apiKey,\s*\)/);
  // explicit shape and allowed-days flags; no automatic shape retry loop.
  assert.ok(source.includes('--shape'));
  assert.ok(source.includes('--allowed-days'));
  assert.ok(source.includes('webhook-id'));
  assert.match(source, /requireFlag\(flags,\s*'shape'\)/);
  assert.match(source, /optionalFlag\(flags,\s*'allowed-days'\)/);
  assert.match(source, /optionalFlag\(flags,\s*'webhook-id'\)/);
  assert.match(source, /if \(shape !== 'agent_phone_number' && shape !== 'phone_numbers'\)/);
  assert.ok(!/catch[^}]*buildDeploymentCreateBody[\s\S]*phone_numbers/s.test(source), 'no catch-driven shape fallback');
  // SarvamError printing uses status/category/attempts only.
  assert.match(source, /error\.status/);
  assert.match(source, /error\.category/);
  assert.match(source, /error\.attempts/);
  assert.ok(!source.includes('error.body'));
  // output goes through safeLog.
  assert.match(source, /safeLog\('info'/);
});

// ---------------------------------------------------------------------------
// CLI smoke tests — local only (no network)
// ---------------------------------------------------------------------------

test('CLI wav-rate prints the computed rate as safeLog JSON without needing an API key', () => {
  const env = { ...process.env };
  delete env.SARVAM_API_KEY;
  const result = spawnSync(
    process.execPath,
    ['scripts/staging-probe.ts', 'wav-rate', '--bytes=4000000', '--duration-sec=180'],
    { cwd: root, encoding: 'utf8', env },
  );
  assert.equal(result.status, 0, result.stderr);
  const lines = result.stdout.trim().split(/\r?\n/).filter(Boolean);
  const parsed = lines.map((line) => JSON.parse(line));
  const entry = parsed.find((line) => line.msg === 'staging_wav_rate');
  assert.ok(entry, `expected a staging_wav_rate line, got: ${result.stdout}`);
  assert.equal(entry.fields.mb_per_3min_call, 4);
  assert.equal(entry.fields.gb_per_300_calls_day, 1.2);
  assert.ok(Math.abs(entry.fields.bytes_per_min - 1_333_333.3333333333) < 1e-4);
});

test('CLI create-deployment without SARVAM_API_KEY exits 1, names only the env var and never prints the phone value', () => {
  const env = { ...process.env };
  delete env.SARVAM_API_KEY;
  const result = spawnSync(
    process.execPath,
    [
      'scripts/staging-probe.ts',
      'create-deployment',
      '--shape=agent_phone_number',
      '--org=org-fixture',
      '--workspace=ws-fixture',
      '--app-id=app-fixture',
      '--app-version=3',
      '--connection-id=conn-fixture',
      '--phone=+919876543210',
      '--name=staging deployment',
    ],
    { cwd: root, encoding: 'utf8', env },
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /SARVAM_API_KEY/);
  assert.ok(!result.stderr.includes('9876543210'), 'must not echo the phone flag');
  assert.ok(!result.stdout.includes('staging_deployment_created'), 'must not print a success summary');
});
