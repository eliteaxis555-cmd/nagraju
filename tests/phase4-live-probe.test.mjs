// Zero-dependency helper, fixture, privacy and static tests for the Phase 4
// live-probe CLI (Phase 4, Plan 04-03: OPS-05, LIVE-01, LIVE-03, LIVE-06,
// CALLER-04, T-4-11). Run with: node --test tests/phase4-live-probe.test.mjs
//
// Pure helper tests and local --dry-run CLI smoke tests only: no network,
// database, credentials or env-file reads. Synthetic test secrets/phones are
// in-memory synthetic literals.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  PROBE_SCENARIOS,
  PROBE_REQUEST_TIMEOUT_MS,
  parseLiveProbeArgs,
  buildProbeRequests,
  summariseDryRun,
  summariseProbeResponse,
  scenarioExpectationMet,
  ticketDuplicateExpectationMet,
} from '../scripts/live-probe.ts';
import {
  CALM_FAILURE_REPLY,
  LITE_TICKET_REPLY,
} from '../supabase/functions/_shared/tool-request.ts';
import { EMPTY_CALLER_CONTEXT } from '../supabase/functions/_shared/caller-context.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');
const readJson = (rel) => JSON.parse(read(rel));
const clone = (value) => JSON.parse(JSON.stringify(value));

const FIXTURE_PATH = 'supabase/staging/fixtures/live-probe-fixtures.json';
const FIXTURES = readJson(FIXTURE_PATH);
const TOOL_CONFIG = readJson('supabase/agent/phase4/tool-config.json');

const BASE_URL = 'https://example.invalid/functions/v1';
const TOOL_SECRET = 'synthetic-tool-secret-value';
const CRON_SECRET = 'synthetic-cron-secret-value';
const SYNTHETIC_TOOL_SECRET = TOOL_SECRET;
const SYNTHETIC_CRON_SECRET = CRON_SECRET;
const UUID = '11111111-1111-4111-8111-111111111111';
const SECRET_SHAPES = [
  /sk_[A-Za-z0-9]{10,}/,
  /whsec_[A-Za-z0-9]{10,}/,
  /Bearer [A-Za-z0-9._-]{10,}/,
];

function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}

function fixtureById(id) {
  return FIXTURES.find((entry) => entry.id === id);
}

function build(scenario, extra = {}) {
  return buildProbeRequests({
    scenario,
    baseUrl: `${BASE_URL}/`,
    fixtures: deepFreeze(clone(FIXTURES)),
    toolSecret: SYNTHETIC_TOOL_SECRET,
    cronSecret: SYNTHETIC_CRON_SECRET,
    ...extra,
  });
}

function collectStrings(value, out = []) {
  if (typeof value === 'string') {
    out.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out);
  } else if (value !== null && typeof value === 'object') {
    for (const item of Object.values(value)) collectStrings(item, out);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

test('1. live-probe fixtures are synthetic-only, use only +9190000000xx numbers and match the tool field contract', () => {
  assert.equal(Array.isArray(FIXTURES), true);
  assert.ok(FIXTURES.length >= 3);
  assert.deepEqual(
    FIXTURES.map((entry) => entry.id),
    ['ticket_estimate', 'ticket_complaint', 'hook_probe'],
  );

  for (const fixture of FIXTURES) {
    assert.equal(fixture.synthetic_test_only, true);
    assert.equal(typeof fixture.description, 'string');
    assert.ok(fixture.description.length > 0);
    assert.equal(typeof fixture.route, 'string');
    assert.notEqual(fixture.body, null);
    assert.equal(typeof fixture.body, 'object');
  }

  const ticketEstimate = fixtureById('ticket_estimate');
  assert.equal(ticketEstimate.route, 'tool-create-ticket');
  assert.deepEqual(ticketEstimate.body, {
    interaction_id: '20261218/synthetic-probe-estimate',
    caller_number: '+919000000001',
    ticket_type: 'estimate_request',
    priority: 'high',
    summary: 'Synthetic estimate probe request',
    call_intent: 'house_construction',
    urgency: 'normal',
    sentiment: 'neutral',
    customer_name: 'Synthetic Probe Caller',
    site_place: 'Synthetic Vizag Layout',
    site_in_vizag: 'yes',
    estimate_required: 'yes',
    requirements_text: 'Synthetic requirements only',
  });

  const ticketComplaint = fixtureById('ticket_complaint');
  assert.equal(ticketComplaint.route, 'tool-create-ticket');
  assert.equal(ticketComplaint.body.interaction_id, '20261218/synthetic-probe-complaint');
  assert.equal(ticketComplaint.body.caller_number, '+919000000002');
  assert.equal(ticketComplaint.body.ticket_type, 'complaint');
  assert.equal(ticketComplaint.body.priority, 'urgent');
  assert.equal(ticketComplaint.body.call_intent, 'complaint');
  assert.equal(ticketComplaint.body.urgency, 'high');
  assert.equal(ticketComplaint.body.sentiment, 'negative');

  const hookProbe = fixtureById('hook_probe');
  assert.equal(hookProbe.route, 'caller-context');
  assert.deepEqual(hookProbe.body, { user_phone_number: '+919000000001' });

  // Tool fixture bodies only use fields from the create_ticket body allowlist.
  for (const fixture of [ticketEstimate, ticketComplaint]) {
    for (const key of Object.keys(fixture.body)) {
      assert.ok(
        TOOL_CONFIG.body_fields.includes(key),
        `${fixture.id} body field ${key} must be in tool-config body_fields`,
      );
    }
  }

  // Every phone-like string is in the synthetic +9190000000xx range.
  const allStrings = collectStrings(FIXTURES);
  for (const value of allStrings) {
    for (const match of value.match(/\+\d{9,}/g) ?? []) {
      assert.match(match, /^\+9190000000\d{2}$/, `phone-like value must be synthetic: ${match}`);
    }
  }
  const fixtureText = read(FIXTURE_PATH);
  for (const pattern of SECRET_SHAPES) {
    assert.doesNotMatch(fixtureText, pattern, 'fixtures must not contain secret-shaped literals');
  }
  assert.ok(!fixtureText.includes('.env.local'));
  assert.ok(!fixtureText.includes('+91 9') || fixtureText.includes('+9190000000'));
});

// ---------------------------------------------------------------------------
// Argument parsing
// ---------------------------------------------------------------------------

test('2. parseLiveProbeArgs parses valid flags, strips trailing slashes and rejects bad values naming only the flag', () => {
  const minimal = parseLiveProbeArgs([
    '--scenario=warm',
    '--base-url=https://example.invalid/functions/v1/',
  ]);
  assert.deepEqual(minimal, {
    scenario: 'warm',
    baseUrl: 'https://example.invalid/functions/v1',
    fixture: null,
    interactionId: null,
    dryRun: false,
  });

  const full = parseLiveProbeArgs([
    '--scenario=ticket_create',
    '--base-url=https://example.invalid/functions/v1///',
    '--fixture=ticket_complaint',
    '--interaction-id=20261219/probe-1',
    '--dry-run',
  ]);
  assert.deepEqual(full, {
    scenario: 'ticket_create',
    baseUrl: 'https://example.invalid/functions/v1',
    fixture: 'ticket_complaint',
    interactionId: '20261219/probe-1',
    dryRun: true,
  });

  assert.throws(
    () => parseLiveProbeArgs(['--base-url=https://example.invalid/functions/v1']),
    /--scenario/,
  );
  assert.throws(() => parseLiveProbeArgs(['--scenario=warm', '--base-url=']), /--base-url/);
  assert.throws(
    () => parseLiveProbeArgs(['--scenario=', '--base-url=https://example.invalid/fn']),
    /--scenario/,
  );
  assert.throws(
    () => parseLiveProbeArgs(['--scenario=not_a_scenario', '--base-url=https://example.invalid/fn']),
    (error) => /--scenario/.test(error.message) && !error.message.includes('not_a_scenario'),
  );
  assert.throws(
    () => parseLiveProbeArgs(['--scenario=warm', '--base-url=http://example.invalid/fn']),
    (error) => /--base-url/.test(error.message) && !error.message.includes('http://'),
  );
  assert.throws(
    () => parseLiveProbeArgs(['--scenario=warm', '--base-url=https://example.invalid/fn?x=1']),
    (error) => /--base-url/.test(error.message) && !error.message.includes('x=1'),
  );
  for (const credentialed of [
    'https://user:pass@example.invalid/fn',
    'https://user@example.invalid/fn',
    'https://:pass@example.invalid/fn',
  ]) {
    assert.throws(
      () => parseLiveProbeArgs(['--scenario=warm', `--base-url=${credentialed}`]),
      (error) => {
        assert.match(error.message, /--base-url/);
        assert.match(error.message, /credential/i);
        assert.ok(!error.message.includes('user'), 'error must not echo URL username');
        assert.ok(!error.message.includes('pass'), 'error must not echo URL password');
        assert.ok(!error.message.includes('example.invalid'), 'error must not echo URL host');
        return true;
      },
      `credentialed base URL ${credentialed} must be rejected`,
    );
  }
  assert.throws(
    () => parseLiveProbeArgs(['--scenario=warm', '--base-url=https://example.invalid/fn#frag']),
    (error) => /--base-url/.test(error.message) && !error.message.includes('frag'),
  );
  assert.throws(
    () => parseLiveProbeArgs(['--scenario=warm', '--base-url=not-a-url']),
    (error) => /--base-url/.test(error.message) && !error.message.includes('not-a-url'),
  );
  assert.throws(
    () =>
      parseLiveProbeArgs([
        '--scenario=warm',
        '--base-url=https://example.invalid/fn',
        '--bogus-flag',
      ]),
    /Unknown flag: --bogus-flag/,
  );
  assert.throws(
    () =>
      parseLiveProbeArgs([
        '--scenario=warm',
        '--base-url=https://example.invalid/fn',
        '--dry-run=true',
      ]),
    /--dry-run/,
  );
  assert.throws(
    () =>
      parseLiveProbeArgs([
        '--scenario=warm',
        '--base-url=https://example.invalid/fn',
        '--fixture=',
      ]),
    /--fixture/,
  );
  assert.throws(
    () =>
      parseLiveProbeArgs([
        '--scenario=warm',
        '--base-url=https://example.invalid/fn',
        '--interaction-id=has space',
      ]),
    /--interaction-id/,
  );
  assert.throws(() => parseLiveProbeArgs(['positional']), /Unknown flag/);
});

// ---------------------------------------------------------------------------
// Request building for all eight scenarios
// ---------------------------------------------------------------------------

test('3. buildProbeRequests covers all eight scenarios with exact methods, auth headers, labels and bodies', () => {
  assert.deepEqual(PROBE_SCENARIOS, [
    'ticket_create',
    'ticket_duplicate',
    'ticket_wrong_secret',
    'ticket_lite',
    'hook_full',
    'hook_lite',
    'warm',
    'keep_warm',
  ]);
  const ticketBody = fixtureById('ticket_estimate').body;
  const hookBody = fixtureById('hook_probe').body;

  const create = build('ticket_create');
  assert.equal(create.length, 1);
  assert.equal(create[0].scenario, 'ticket_create');
  assert.equal(create[0].method, 'POST');
  assert.equal(create[0].url, `${BASE_URL}/live-call/tool-create-ticket`);
  assert.equal(create[0].label, 'create');
  assert.deepEqual(create[0].headers, {
    'content-type': 'application/json',
    'x-tool-secret': SYNTHETIC_TOOL_SECRET,
  });
  assert.deepEqual(JSON.parse(create[0].body), ticketBody);

  const lite = build('ticket_lite');
  assert.equal(lite.length, 1);
  assert.equal(lite[0].scenario, 'ticket_lite');
  assert.equal(lite[0].label, 'ticket_lite');
  assert.equal(lite[0].method, 'POST');
  assert.equal(lite[0].url, `${BASE_URL}/live-call/tool-create-ticket`);
  assert.deepEqual(lite[0].headers, {
    'content-type': 'application/json',
    'x-tool-secret': SYNTHETIC_TOOL_SECRET,
  });
  assert.deepEqual(JSON.parse(lite[0].body), ticketBody);

  const duplicate = build('ticket_duplicate');
  assert.equal(duplicate.length, 2);
  assert.deepEqual(duplicate.map((req) => req.label), ['first', 'second']);
  assert.equal(duplicate[0].method, 'POST');
  assert.equal(duplicate[0].url, `${BASE_URL}/live-call/tool-create-ticket`);
  assert.equal(duplicate[0].url, duplicate[1].url);
  assert.deepEqual(duplicate[0].headers, duplicate[1].headers);
  assert.equal(duplicate[0].body, duplicate[1].body);
  assert.deepEqual(JSON.parse(duplicate[0].body), ticketBody);
  assert.ok(duplicate.every((req) => req.scenario === 'ticket_duplicate'));

  // wrong-secret must not require or use the real tool secret.
  const wrongSecret = buildProbeRequests({
    scenario: 'ticket_wrong_secret',
    baseUrl: BASE_URL,
    fixtures: FIXTURES,
  });
  assert.equal(wrongSecret.length, 1);
  assert.equal(wrongSecret[0].method, 'POST');
  assert.equal(wrongSecret[0].url, `${BASE_URL}/live-call/tool-create-ticket`);
  assert.equal(wrongSecret[0].headers['x-tool-secret'], 'wrong-secret-value');
  assert.notEqual(wrongSecret[0].headers['x-tool-secret'], SYNTHETIC_TOOL_SECRET);
  assert.deepEqual(JSON.parse(wrongSecret[0].body), ticketBody);
  assert.equal('x-cron-secret' in wrongSecret[0].headers, false);

  for (const scenario of ['hook_full', 'hook_lite']) {
    const hookRequests = build(scenario, { interactionId: '20261219/hook-ignore' });
    assert.equal(hookRequests.length, 1);
    assert.equal(hookRequests[0].scenario, scenario);
    assert.equal(hookRequests[0].method, 'POST');
    assert.equal(hookRequests[0].url, `${BASE_URL}/live-call/caller-context`);
    assert.equal(hookRequests[0].label, scenario);
    assert.deepEqual(hookRequests[0].headers, {
      'content-type': 'application/json',
      'x-tool-secret': SYNTHETIC_TOOL_SECRET,
    });
    assert.deepEqual(JSON.parse(hookRequests[0].body), hookBody);
    assert.equal('interaction_id' in JSON.parse(hookRequests[0].body), false);
  }

  const warm = buildProbeRequests({
    scenario: 'warm',
    baseUrl: `${BASE_URL}/`,
    fixtures: FIXTURES,
  });
  assert.equal(warm.length, 1);
  assert.equal(warm[0].scenario, 'warm');
  assert.equal(warm[0].method, 'GET');
  assert.equal(warm[0].url, `${BASE_URL}/live-call/warm`);
  assert.deepEqual(warm[0].headers, {});
  assert.equal(Object.prototype.hasOwnProperty.call(warm[0], 'body'), false);
  assert.equal(warm[0].label, 'warm');

  const keepWarm = build('keep_warm');
  assert.equal(keepWarm.length, 1);
  assert.equal(keepWarm[0].scenario, 'keep_warm');
  assert.equal(keepWarm[0].method, 'POST');
  assert.equal(keepWarm[0].url, `${BASE_URL}/keep-warm`);
  assert.deepEqual(keepWarm[0].headers, { 'x-cron-secret': SYNTHETIC_CRON_SECRET });
  assert.equal(Object.prototype.hasOwnProperty.call(keepWarm[0], 'body'), false);
  assert.equal(keepWarm[0].label, 'keep_warm');

  // Interaction-id override applies only to tool bodies and never mutates fixtures.
  const overrideCreate = build('ticket_create', { interactionId: '20261219/probe-override' });
  const overriddenBody = JSON.parse(overrideCreate[0].body);
  assert.equal(overriddenBody.interaction_id, '20261219/probe-override');
  assert.equal(overriddenBody.caller_number, ticketBody.caller_number);
  assert.equal(ticketBody.interaction_id, '20261218/synthetic-probe-estimate');

  // Fixture selection accepts an explicit fixture id.
  const complaint = build('ticket_create', { fixtureId: 'ticket_complaint' });
  assert.deepEqual(JSON.parse(complaint[0].body), fixtureById('ticket_complaint').body);
});

test('4. buildProbeRequests rejects missing secrets, unknown scenarios and unknown fixtures without echoing secrets or bodies', () => {
  for (const scenario of ['ticket_create', 'ticket_duplicate', 'ticket_lite', 'hook_full', 'hook_lite']) {
    for (const badSecret of [undefined, '', '   ']) {
      assert.throws(
        () =>
          buildProbeRequests({
            scenario,
            baseUrl: BASE_URL,
            fixtures: FIXTURES,
            toolSecret: badSecret,
            cronSecret: CRON_SECRET,
          }),
        (error) => {
          assert.match(error.message, /TOOL_SECRET is required/);
          for (const forbidden of [
            'Synthetic estimate probe request',
            'Synthetic complaint probe request',
            '+919000000001',
            'synthetic-tool-secret-value',
          ]) {
            assert.ok(!error.message.includes(forbidden), `error leaked ${forbidden}`);
          }
          return true;
        },
        `${scenario} missing tool secret`,
      );
    }
  }

  for (const badCron of [undefined, '', '   ']) {
    assert.throws(
      () =>
        buildProbeRequests({
          scenario: 'keep_warm',
          baseUrl: BASE_URL,
          fixtures: FIXTURES,
          toolSecret: SYNTHETIC_TOOL_SECRET,
          cronSecret: badCron,
        }),
      (error) => {
        assert.match(error.message, /CRON_SECRET is required/);
        assert.ok(!error.message.includes('Synthetic'));
        assert.ok(!error.message.includes('-secret-value'));
        return true;
      },
    );
  }

  assert.throws(
    () => build('ticket_create', { fixtureId: 'no_such_fixture' }),
    (error) => {
      for (const fixture of FIXTURES) {
        assert.ok(error.message.includes(fixture.id), `error should list ${fixture.id}`);
      }
      assert.match(error.message, /Unknown fixture id/);
      assert.ok(!error.message.includes('Synthetic estimate probe request'));
      return true;
    },
  );

  assert.throws(
    () => build('not_a_scenario'),
    (error) => {
      for (const scenario of PROBE_SCENARIOS) {
        assert.ok(error.message.includes(scenario), `error should list ${scenario}`);
      }
      return /Unknown scenario/.test(error.message);
    },
  );
});

// ---------------------------------------------------------------------------
// Dry-run summary privacy
// ---------------------------------------------------------------------------

test('5. summariseDryRun exposes only scenario, method, url, body_bytes and header names', () => {
  const requests = build('ticket_create');
  const summary = summariseDryRun(requests);
  assert.deepEqual(Object.keys(summary).sort(), ['dry_run', 'requests', 'scenario']);
  assert.equal(summary.scenario, 'ticket_create');
  assert.equal(summary.dry_run, true);
  assert.equal(summary.requests.length, 1);
  const entry = summary.requests[0];
  assert.deepEqual(Object.keys(entry).sort(), [
    'body_bytes',
    'header_names',
    'label',
    'method',
    'url',
  ]);
  assert.equal(entry.label, 'create');
  assert.equal(entry.method, 'POST');
  assert.equal(entry.url, `${BASE_URL}/live-call/tool-create-ticket`);
  assert.equal(entry.body_bytes, Buffer.byteLength(requests[0].body, 'utf8'));
  assert.deepEqual(entry.header_names, ['content-type', 'x-tool-secret']);

  const serialized = JSON.stringify(summary);
  for (const forbidden of [
    SYNTHETIC_TOOL_SECRET,
    '+919000000001',
    '9000000001',
    'Synthetic',
    '20261218/synthetic-probe-estimate',
    'caller_number',
    'interaction_id',
    CALM_FAILURE_REPLY,
  ]) {
    assert.ok(!serialized.includes(forbidden), `dry-run summary leaked ${forbidden}`);
  }

  const duplicateSummary = summariseDryRun(build('ticket_duplicate'));
  assert.equal(duplicateSummary.requests.length, 2);
  assert.deepEqual(duplicateSummary.requests.map((item) => item.label), ['first', 'second']);
  assert.equal(
    duplicateSummary.requests[0].body_bytes,
    duplicateSummary.requests[1].body_bytes,
  );
  assert.ok(duplicateSummary.requests[0].body_bytes > 0);

  const warmSummary = summariseDryRun(buildProbeRequests({
    scenario: 'warm',
    baseUrl: BASE_URL,
    fixtures: FIXTURES,
  }));
  assert.equal(warmSummary.requests[0].body_bytes, 0);
  assert.deepEqual(warmSummary.requests[0].header_names, []);
  assert.equal(warmSummary.requests[0].url, `${BASE_URL}/live-call/warm`);

  const keepWarmSummary = summariseDryRun(build('keep_warm'));
  assert.deepEqual(keepWarmSummary.requests[0].header_names, ['x-cron-secret']);
  assert.ok(!JSON.stringify(keepWarmSummary).includes(SYNTHETIC_CRON_SECRET));

  // Defence in depth: even a crafted request with URL userinfo is sanitised.
  const sanitised = summariseDryRun([
    {
      scenario: 'warm',
      method: 'GET',
      url: 'https://user:pass@example.invalid/fn/live-call/warm',
      headers: {},
      label: 'warm',
    },
  ]);
  assert.equal(sanitised.requests[0].url, 'https://example.invalid/fn/live-call/warm');
  assert.ok(!JSON.stringify(sanitised).includes('user'));
  assert.ok(!JSON.stringify(sanitised).includes('pass'));
});

// ---------------------------------------------------------------------------
// Response summaries
// ---------------------------------------------------------------------------

test('6. summariseProbeResponse extracts safe ticket-mode fields and never leaks raw text', () => {
  const onSummary = summariseProbeResponse({
    scenario: 'ticket_create',
    status: 200,
    body: {
      ok: true,
      reply: 'T-0042',
      ticket_number: 'T-0042',
      ticket_id: UUID,
      duplicate: false,
      mode: 'on',
      caller_name: 'Synthetic Ticket PII Name',
      user_phone_number: '+919000000001',
      summary: 'Synthetic ticket summary text',
      secret: 'synthetic_inline_secret',
    },
  });
  assert.equal(onSummary.scenario, 'ticket_create');
  assert.equal(onSummary.http_status, 200);
  assert.equal(onSummary.ok, true);
  assert.equal(onSummary.has_error_key, false);
  assert.equal(onSummary.ticket_number, 'T-0042');
  assert.equal(onSummary.ticket_id_present, true);
  assert.equal(onSummary.duplicate, false);
  assert.equal(onSummary.reply_is_calm, false);
  assert.equal(onSummary.reply_is_ticket_number, true);
  assert.equal(onSummary.reply_is_lite_noted, false);
  assert.equal(onSummary.mode, 'on');
  const onSerialized = JSON.stringify(onSummary);
  for (const forbidden of [
    'Synthetic Ticket PII Name',
    '+919000000001',
    '9000000001',
    'Synthetic ticket summary text',
    'synthetic_inline_secret',
    'T-0042', // reply text itself is not emitted under a reply field; only the allowlisted ticket_number field
  ]) {
    if (forbidden === 'T-0042') {
      assert.ok(!onSerialized.includes('"reply"'));
    } else {
      assert.ok(!onSerialized.includes(forbidden), `ticket summary leaked ${forbidden}`);
    }
  }

  const liteSummary = summariseProbeResponse({
    scenario: 'ticket_lite',
    status: 200,
    body: { ok: true, reply: LITE_TICKET_REPLY, ticket_number: '', ticket_id: '', mode: 'lite' },
  });
  assert.equal(liteSummary.mode, 'lite');
  assert.equal(liteSummary.reply_is_lite_noted, true);
  assert.equal(liteSummary.ticket_number, null);
  assert.equal(liteSummary.reply_is_ticket_number, false);
  assert.equal(liteSummary.reply_is_calm, false);
  assert.equal(liteSummary.ticket_id_present, false);
  assert.equal(liteSummary.duplicate, null);

  const fallbackSummary = summariseProbeResponse({
    scenario: 'ticket_create',
    status: 200,
    body: { ok: true, reply: CALM_FAILURE_REPLY, ticket_number: '', ticket_id: '', mode: 'fallback' },
  });
  assert.equal(fallbackSummary.reply_is_calm, true);
  assert.equal(fallbackSummary.reply_is_ticket_number, false);
  assert.equal(fallbackSummary.has_error_key, false);
  assert.equal(fallbackSummary.mode, 'fallback');
  assert.equal(fallbackSummary.ticket_number, null);

  const duplicateSummary = summariseProbeResponse({
    scenario: 'ticket_duplicate',
    status: 200,
    body: {
      ok: true,
      reply: 'T-0042',
      ticket_number: 'T-0042',
      ticket_id: UUID,
      duplicate: true,
      mode: 'on',
    },
  });
  assert.equal(duplicateSummary.duplicate, true);
  assert.equal(duplicateSummary.ticket_number, 'T-0042');

  const unauthorizedSummary = summariseProbeResponse({
    scenario: 'ticket_wrong_secret',
    status: 401,
    body: { ok: false, error: 'unauthorized' },
  });
  assert.equal(unauthorizedSummary.http_status, 401);
  assert.equal(unauthorizedSummary.ok, false);
  assert.equal(unauthorizedSummary.has_error_key, true);
  assert.equal(unauthorizedSummary.ticket_number, null);
  assert.equal(unauthorizedSummary.mode, null);

  for (const badBody of [null, undefined, 'text', [], 42, { ok: 'yes', mode: 'weird', ticket_number: 'BAD', ticket_id: 'not-a-uuid', duplicate: 'yes', reply: 'hello T-0042' }]) {
    const summary = summariseProbeResponse({ scenario: 'ticket_create', status: 200, body: badBody });
    assert.equal(summary.ticket_number, null);
    assert.equal(summary.ticket_id_present, false);
    assert.equal(summary.duplicate, null);
    assert.equal(summary.reply_is_calm, false);
    assert.equal(summary.reply_is_ticket_number, false);
    assert.equal(summary.reply_is_lite_noted, false);
    assert.equal(summary.mode, null);
    assert.equal(typeof summary.ok === 'boolean' || summary.ok === null, true);
  }
});

test('7. summariseProbeResponse hook summary exposes key names, presence booleans and safe enums only', () => {
  const hookBody = {
    caller_name: 'Synthetic Hook Name',
    caller_known: 'yes',
    language: 'Telugu',
    previous_summary: 'Synthetic previous summary secret text',
    open_ticket: 'Open ticket T-0001 (complaint, open): Synthetic open ticket note',
    business_status: 'closed',
    transfer_available: 'no',
    transfer_number: '+919000000009',
    is_blocked: 'no',
  };
  const summary = summariseProbeResponse({
    scenario: 'hook_full',
    status: 200,
    body: hookBody,
  });
  assert.equal(summary.scenario, 'hook_full');
  assert.equal(summary.http_status, 200);
  assert.equal(summary.ok, null);
  assert.equal(summary.has_error_key, false);
  assert.deepEqual(summary.variable_keys, [
    'business_status',
    'caller_known',
    'caller_name',
    'is_blocked',
    'language',
    'open_ticket',
    'previous_summary',
    'transfer_available',
    'transfer_number',
  ]);
  assert.equal(summary.caller_name_present, true);
  assert.equal(summary.caller_known, 'yes');
  assert.equal(summary.language_present, true);
  assert.equal(summary.previous_summary_present, true);
  assert.equal(summary.open_ticket_present, true);
  assert.equal(summary.business_status, 'closed');
  assert.equal(summary.transfer_available, 'no');
  assert.equal(summary.is_blocked, 'no');
  assert.equal(summary.transfer_number_present, true);

  const serialized = JSON.stringify(summary);
  for (const forbidden of [
    'Synthetic Hook Name',
    'Synthetic previous summary secret text',
    'Synthetic open ticket note',
    'Open ticket',
    'Telugu',
    '+919000000009',
    '9000000009',
  ]) {
    assert.ok(!serialized.includes(forbidden), `hook summary leaked ${forbidden}`);
  }

  const liteSummary = summariseProbeResponse({
    scenario: 'hook_lite',
    status: 200,
    body: {
      caller_name: '',
      caller_known: 'maybe',
      language: '',
      previous_summary: '',
      open_ticket: '',
      business_status: 'open; DROP TABLE',
      transfer_available: 'perhaps',
      transfer_number: '',
      is_blocked: 'YES!',
    },
  });
  assert.equal(liteSummary.caller_name_present, false);
  assert.equal(liteSummary.caller_known, null);
  assert.equal(liteSummary.language_present, false);
  assert.equal(liteSummary.previous_summary_present, false);
  assert.equal(liteSummary.open_ticket_present, false);
  assert.equal(liteSummary.business_status, null);
  assert.equal(liteSummary.transfer_available, null);
  assert.equal(liteSummary.is_blocked, null);
  assert.equal(liteSummary.transfer_number_present, false);

  const malformed = summariseProbeResponse({ scenario: 'hook_full', status: 200, body: null });
  assert.deepEqual(malformed.variable_keys, []);
  assert.equal(malformed.caller_name_present, false);
  assert.equal(malformed.caller_known, null);
  assert.equal(malformed.business_status, null);
});

test('8. summariseProbeResponse covers warm and keep-warm fields safely', () => {
  const warmSummary = summariseProbeResponse({
    scenario: 'warm',
    status: 200,
    body: { ok: true, warm: true },
  });
  assert.equal(warmSummary.http_status, 200);
  assert.equal(warmSummary.ok, true);
  assert.equal(warmSummary.warm, true);
  const warmFalse = summariseProbeResponse({
    scenario: 'warm',
    status: 200,
    body: { warm: 'true' },
  });
  assert.equal(warmFalse.warm, false);
  const warmMalformed = summariseProbeResponse({ scenario: 'warm', status: 500, body: 'oops' });
  assert.equal(warmMalformed.warm, false);
  assert.equal(warmMalformed.ok, null);

  const keepWarmBatch = [
    {
      body: { ok: true, live_ok: true, live_status: 200, latency_ms: 42 },
      expected: { live_ok: true, live_status: 200, latency_ms: 42 },
    },
    {
      body: { ok: true, live_ok: false, live_status: null, latency_ms: 0 },
      expected: { live_ok: false, live_status: null, latency_ms: 0 },
    },
    {
      body: { live_ok: 'yes', live_status: 200.5, latency_ms: 'fast' },
      expected: { live_ok: null, live_status: null, latency_ms: null },
    },
    {
      body: { live_ok: true, live_status: '200', latency_ms: Number.NaN },
      expected: { live_ok: true, live_status: null, latency_ms: null },
    },
  ];
  for (const entry of keepWarmBatch) {
    const summary = summariseProbeResponse({ scenario: 'keep_warm', status: 200, body: entry.body });
    assert.equal(summary.live_ok, entry.expected.live_ok);
    assert.equal(summary.live_status, entry.expected.live_status);
    assert.equal(summary.latency_ms, entry.expected.latency_ms);
  }
  const keepWarmMalformed = summariseProbeResponse({
    scenario: 'keep_warm',
    status: 401,
    body: null,
  });
  assert.equal(keepWarmMalformed.live_ok, null);
  assert.equal(keepWarmMalformed.live_status, null);
  assert.equal(keepWarmMalformed.latency_ms, null);
});

// ---------------------------------------------------------------------------
// Scenario pass criteria (runbook parity: hooks, ticket duplicate/create)
// ---------------------------------------------------------------------------

test('8b. scenarioExpectationMet enforces runbook pass criteria for ticket and hook scenarios', () => {
  const ticket = summariseProbeResponse({
    scenario: 'ticket_create',
    status: 200,
    body: {
      ok: true,
      mode: 'on',
      ticket_number: 'T-0042',
      ticket_id: UUID,
      reply: 'T-0042',
      duplicate: false,
    },
  });
  assert.equal(scenarioExpectationMet('ticket_create', ticket), true);
  assert.equal(
    scenarioExpectationMet('ticket_create', { ...ticket, ticket_id_present: false }),
    false,
    'ticket_create requires ticket_id_present',
  );
  assert.equal(
    scenarioExpectationMet('ticket_create', { ...ticket, reply_is_ticket_number: false }),
    false,
    'ticket_create requires reply matching T-xxxx',
  );
  assert.equal(scenarioExpectationMet('ticket_create', { ...ticket, mode: 'lite' }), false);
  assert.equal(scenarioExpectationMet('ticket_create', { ...ticket, ok: false }), false);
  assert.equal(scenarioExpectationMet('ticket_create', { ...ticket, http_status: 500 }), false);

  const lite = summariseProbeResponse({
    scenario: 'ticket_lite',
    status: 200,
    body: { ok: true, mode: 'lite', reply: LITE_TICKET_REPLY, ticket_number: '', ticket_id: '' },
  });
  assert.equal(scenarioExpectationMet('ticket_lite', lite), true);

  const wrongSecret = summariseProbeResponse({
    scenario: 'ticket_wrong_secret',
    status: 401,
    body: { ok: false, error: 'unauthorized' },
  });
  assert.equal(scenarioExpectationMet('ticket_wrong_secret', wrongSecret), true);
  assert.equal(scenarioExpectationMet('ticket_wrong_secret', { http_status: 200 }), false);

  // hook_lite: exact EMPTY_CALLER_CONTEXT deep equality.
  const hookLite = summariseProbeResponse({
    scenario: 'hook_lite',
    status: 200,
    body: { ...EMPTY_CALLER_CONTEXT },
  });
  assert.equal(hookLite.empty_context_match, true);
  assert.equal(scenarioExpectationMet('hook_lite', hookLite), true);
  assert.equal(scenarioExpectationMet('hook_full', hookLite), true);

  for (const badLiteBody of [
    { ...EMPTY_CALLER_CONTEXT, caller_name: 'Synthetic leaked' },
    { ...EMPTY_CALLER_CONTEXT, caller_known: 'maybe' },
    { ...EMPTY_CALLER_CONTEXT, business_status: 'open; DROP TABLE' },
    { ...EMPTY_CALLER_CONTEXT, is_blocked: 'YES' },
    { ...EMPTY_CALLER_CONTEXT, extra_key: '' },
    Object.fromEntries(Object.entries(EMPTY_CALLER_CONTEXT).slice(0, 8)),
  ]) {
    const summary = summariseProbeResponse({ scenario: 'hook_lite', status: 200, body: badLiteBody });
    assert.equal(
      scenarioExpectationMet('hook_lite', summary),
      false,
      `hook_lite must reject non-empty/malformed body: ${JSON.stringify(summary)}`,
    );
  }
  const liteNon200 = summariseProbeResponse({
    scenario: 'hook_lite',
    status: 500,
    body: { ...EMPTY_CALLER_CONTEXT },
  });
  assert.equal(scenarioExpectationMet('hook_lite', liteNon200), false);

  // hook_full: exact nine keys, allowlisted enum values, boolean presence flags.
  const hookFull = summariseProbeResponse({
    scenario: 'hook_full',
    status: 200,
    body: {
      caller_name: 'Synthetic Hook Name',
      caller_known: 'yes',
      language: 'Telugu',
      previous_summary: 'Synthetic previous summary',
      open_ticket: 'T-0001 complaint open',
      business_status: 'closed',
      transfer_available: 'no',
      transfer_number: '+919000000009',
      is_blocked: 'no',
    },
  });
  assert.equal(scenarioExpectationMet('hook_full', hookFull), true);
  for (const [key, badValue] of [
    ['caller_known', 'maybe'],
    ['business_status', 'open; DROP TABLE'],
    ['transfer_available', 'perhaps'],
    ['is_blocked', 'YES!'],
  ]) {
    const summary = summariseProbeResponse({
      scenario: 'hook_full',
      status: 200,
      body: {
        caller_name: 'Synthetic Hook Name',
        caller_known: 'yes',
        language: 'Telugu',
        previous_summary: 'Synthetic previous summary',
        open_ticket: 'T-0001 complaint open',
        business_status: 'closed',
        transfer_available: 'no',
        transfer_number: '+919000000009',
        is_blocked: 'no',
        [key]: badValue,
      },
    });
    assert.equal(
      scenarioExpectationMet('hook_full', summary),
      false,
      `hook_full must reject malformed enum for ${key}`,
    );
  }
  const extraKey = summariseProbeResponse({
    scenario: 'hook_full',
    status: 200,
    body: { ...EMPTY_CALLER_CONTEXT, is_vip: 'yes' },
  });
  assert.equal(scenarioExpectationMet('hook_full', extraKey), false, 'hook_full requires exactly nine keys');

  // ticket_duplicate: both 200, same ticket, repeat duplicate true, first boolean.
  const firstDup = summariseProbeResponse({
    scenario: 'ticket_duplicate',
    status: 200,
    body: { ok: true, mode: 'on', ticket_number: 'T-0042', ticket_id: UUID, reply: 'T-0042', duplicate: false },
  });
  const secondDup = summariseProbeResponse({
    scenario: 'ticket_duplicate',
    status: 200,
    body: { ok: true, mode: 'on', ticket_number: 'T-0042', ticket_id: UUID, reply: 'T-0042', duplicate: true },
  });
  assert.equal(ticketDuplicateExpectationMet(firstDup, secondDup, true), true);
  assert.equal(
    ticketDuplicateExpectationMet(firstDup, { ...secondDup, duplicate: false }, true),
    false,
    'ticket_duplicate requires second.duplicate === true',
  );
  assert.equal(
    ticketDuplicateExpectationMet({ ...firstDup, duplicate: null }, secondDup, true),
    false,
    'ticket_duplicate requires first.duplicate boolean',
  );
  assert.equal(
    ticketDuplicateExpectationMet(firstDup, secondDup, false),
    false,
    'ticket_duplicate requires same ticket number',
  );
  assert.equal(
    ticketDuplicateExpectationMet({ ...firstDup, duplicate: true }, secondDup, true),
    true,
    'already-duplicated first response (repeat probe run) still passes when repeat is duplicate true',
  );
  assert.equal(
    ticketDuplicateExpectationMet(firstDup, { ...secondDup, http_status: 500 }, true),
    false,
  );

  const warm = summariseProbeResponse({ scenario: 'warm', status: 200, body: { ok: true, warm: true } });
  assert.equal(scenarioExpectationMet('warm', warm), true);
  const keepWarm = summariseProbeResponse({
    scenario: 'keep_warm',
    status: 200,
    body: { ok: true, live_ok: true, live_status: 200, latency_ms: 42 },
  });
  assert.equal(scenarioExpectationMet('keep_warm', keepWarm), true);
  assert.equal(scenarioExpectationMet('keep_warm', { ...keepWarm, live_ok: false }), false);
});

// ---------------------------------------------------------------------------
// Static source assertions and local dry-run CLI smoke tests (no network)
// ---------------------------------------------------------------------------

test('9. live-probe.ts reuses shared constants/redactor, reads only allowed env names, has a guarded main and one fetch after dry-run', () => {
  const source = read('scripts/live-probe.ts');
  assert.match(
    source,
    /import\s*\{[^}]*\bCALM_FAILURE_REPLY\b[^}]*\}\s*from\s*'\.\.\/supabase\/functions\/_shared\/tool-request\.ts'/,
  );
  assert.match(
    source,
    /import\s*\{[^}]*\bLITE_TICKET_REPLY\b[^}]*\}\s*from\s*'\.\.\/supabase\/functions\/_shared\/tool-request\.ts'/,
  );
  assert.match(
    source,
    /import\s*\{[^}]*\bredactPii\b[^}]*\}\s*from\s*'\.\.\/supabase\/functions\/_shared\/log\.ts'/,
  );

  const envMatches = source.match(/process\.env\.[A-Za-z0-9_]+/g) ?? [];
  assert.ok(envMatches.length >= 2, 'must read the probe secrets from the local shell env');
  for (const match of envMatches) {
    assert.ok(
      match === 'process.env.TOOL_SECRET' || match === 'process.env.CRON_SECRET',
      `unexpected env read: ${match}`,
    );
  }
  assert.ok(envMatches.includes('process.env.TOOL_SECRET'));
  assert.ok(envMatches.includes('process.env.CRON_SECRET'));
  assert.ok(!source.includes('.env.local'));
  for (const pattern of SECRET_SHAPES) {
    assert.doesNotMatch(source, pattern);
  }

  assert.ok(source.includes('import.meta.url'));
  assert.ok(source.includes('fileURLToPath'));
  assert.ok(source.includes('process.argv[1]'));
  assert.ok(source.includes("'../supabase/staging/fixtures/live-probe-fixtures.json'") || source.includes('live-probe-fixtures.json'));

  assert.ok(source.includes('export function parseLiveProbeArgs('));
  assert.ok(source.includes('export function buildProbeRequests('));
  assert.ok(source.includes('export function summariseDryRun('));
  assert.ok(source.includes('export function summariseProbeResponse('));
  assert.ok(source.includes('export function scenarioExpectationMet('));
  assert.ok(source.includes('export function ticketDuplicateExpectationMet('));
  assert.match(
    source,
    /import\s*\{[^}]*\bEMPTY_CALLER_CONTEXT\b[^}]*\}\s*from\s*'\.\.\/supabase\/functions\/_shared\/caller-context\.ts'/,
    'probe CLI must reuse EMPTY_CALLER_CONTEXT for hook_lite expectations',
  );

  // CR-04-04: bounded fetch timeout via AbortController + clearTimeout.
  assert.ok(Number.isInteger(PROBE_REQUEST_TIMEOUT_MS), 'timeout constant is an integer');
  assert.ok(
    PROBE_REQUEST_TIMEOUT_MS >= 1000 && PROBE_REQUEST_TIMEOUT_MS <= 15000,
    'fetch timeout must be a bounded 1-15 s value',
  );
  assert.ok(source.includes('new AbortController()'), 'fetch must use AbortController');
  assert.ok(source.includes('controller.abort()'), 'fetch timeout must abort the controller');
  assert.ok(source.includes('clearTimeout('), 'fetch timeout timer must be cleared');
  assert.ok(source.includes('probe request timed out'), 'timeout must map to a sanitized error');
  assert.ok(source.includes("throw new Error('probe request failed')"), 'fetch errors must be sanitized');

  // CR-04-05: dry-run branch uses fixed placeholders and never reads env secrets.
  const dryRunBranchMatch = source.match(
    /if \(args\.dryRun\) \{[\s\S]*?toolSecret = DRY_RUN_PLACEHOLDER;[\s\S]*?cronSecret = DRY_RUN_PLACEHOLDER;[\s\S]*?\} else \{/,
  );
  assert.ok(dryRunBranchMatch, 'main must have a dry-run branch using fixed placeholders');
  assert.ok(
    !/process\.env\./.test(dryRunBranchMatch[0]),
    'dry-run branch must not read process.env secret values',
  );

  const mainIndex = source.indexOf('async function main');
  assert.ok(mainIndex !== -1, 'must define main');
  const helpersSource = source.slice(0, mainIndex);
  assert.ok(!/\bfetch\s*\(/.test(helpersSource), 'no network call before main');
  assert.ok(!/process\.env\./.test(helpersSource), 'no env read before the guarded main');

  const fetchMatches = source.match(/\bfetch\s*\(/g) ?? [];
  assert.equal(fetchMatches.length, 1, 'fetch must appear exactly once');
  const fetchIndex = source.indexOf('fetch(');
  const dryRunIndex = source.indexOf('dryRun');
  const summariseDryRunIndex = source.indexOf('summariseDryRun');
  assert.ok(dryRunIndex !== -1 && fetchIndex > dryRunIndex, 'fetch must run after dry-run handling');
  assert.ok(
    summariseDryRunIndex !== -1 && fetchIndex > summariseDryRunIndex,
    'fetch must run after the dry-run summary helper',
  );
  assert.ok(
    source.slice(fetchIndex).includes('console.log'),
    'live response summary is printed from main after fetch',
  );

  const consoleLines = source.split(/\r?\n/).filter((line) => line.includes('console.log'));
  assert.ok(consoleLines.length >= 1);
  for (const line of consoleLines) {
    assert.ok(
      !/\b(headers|body|secret)\b/i.test(line),
      `console.log line must not print headers/body/secret: ${line}`,
    );
  }
});

test('10. CLI dry-run works locally with no secrets, prints safe JSON and makes no network call', () => {
  const env = { ...process.env };
  delete env.TOOL_SECRET;
  delete env.CRON_SECRET;

  const warmRun = spawnSync(
    process.execPath,
    [
      'scripts/live-probe.ts',
      '--scenario=warm',
      '--base-url=https://example.invalid/functions/v1',
      '--dry-run',
    ],
    { cwd: root, encoding: 'utf8', env },
  );
  assert.equal(warmRun.status, 0, warmRun.stderr);
  const warmLine = warmRun.stdout.trim().split(/\r?\n/).filter(Boolean).pop();
  const warmSummary = JSON.parse(warmLine);
  assert.equal(warmSummary.scenario, 'warm');
  assert.equal(warmSummary.dry_run, true);
  assert.equal(warmSummary.requests.length, 1);
  assert.equal(warmSummary.requests[0].method, 'GET');
  assert.equal(warmSummary.requests[0].url, `${BASE_URL}/live-call/warm`);
  assert.deepEqual(warmSummary.requests[0].header_names, []);
  assert.equal(warmSummary.requests[0].body_bytes, 0);

  const createRun = spawnSync(
    process.execPath,
    [
      'scripts/live-probe.ts',
      '--scenario=ticket_create',
      '--base-url=https://example.invalid/functions/v1',
      '--dry-run',
    ],
    { cwd: root, encoding: 'utf8', env },
  );
  assert.equal(createRun.status, 0, createRun.stderr);
  const createLine = createRun.stdout.trim().split(/\r?\n/).filter(Boolean).pop();
  const createSummary = JSON.parse(createLine);
  assert.equal(createSummary.scenario, 'ticket_create');
  assert.equal(createSummary.requests.length, 1);
  assert.equal(createSummary.requests[0].label, 'create');
  assert.equal(createSummary.requests[0].method, 'POST');
  assert.equal(createSummary.requests[0].url, `${BASE_URL}/live-call/tool-create-ticket`);
  assert.deepEqual(createSummary.requests[0].header_names, ['content-type', 'x-tool-secret']);
  assert.ok(createSummary.requests[0].body_bytes > 0);
  for (const forbidden of [
    'dry-run-placeholder',
    '+919000000001',
    '9000000001',
    'Synthetic',
    'interaction_id',
    'caller_number',
  ]) {
    assert.ok(!createRun.stdout.includes(forbidden), `dry-run stdout leaked ${forbidden}`);
  }

  const liteRun = spawnSync(
    process.execPath,
    [
      'scripts/live-probe.ts',
      '--scenario=ticket_lite',
      '--base-url=https://example.invalid/functions/v1',
      '--dry-run',
    ],
    { cwd: root, encoding: 'utf8', env },
  );
  assert.equal(liteRun.status, 0, liteRun.stderr);
  const liteSummary = JSON.parse(
    liteRun.stdout.trim().split(/\r?\n/).filter(Boolean).pop(),
  );
  assert.equal(liteSummary.requests[0].label, 'ticket_lite');
  assert.equal(liteSummary.requests[0].url, `${BASE_URL}/live-call/tool-create-ticket`);

  const keepWarmRun = spawnSync(
    process.execPath,
    [
      'scripts/live-probe.ts',
      '--scenario=keep_warm',
      '--base-url=https://example.invalid/functions/v1',
      '--dry-run',
    ],
    { cwd: root, encoding: 'utf8', env },
  );
  assert.equal(keepWarmRun.status, 0, keepWarmRun.stderr);
  const keepWarmSummary = JSON.parse(keepWarmRun.stdout.trim().split(/\r?\n/).filter(Boolean).pop());
  assert.deepEqual(keepWarmSummary.requests[0].header_names, ['x-cron-secret']);
  assert.equal(keepWarmSummary.requests[0].body_bytes, 0);
  assert.ok(!keepWarmRun.stdout.includes('dry-run-placeholder'));

  // Missing secret in a real (non-dry) run fails before any network call.
  const noSecretRun = spawnSync(
    process.execPath,
    [
      'scripts/live-probe.ts',
      '--scenario=ticket_create',
      '--base-url=https://example.invalid/functions/v1',
    ],
    { cwd: root, encoding: 'utf8', env },
  );
  assert.equal(noSecretRun.status, 1);
  assert.match(noSecretRun.stderr, /TOOL_SECRET/);
  assert.ok(!noSecretRun.stderr.includes('Synthetic'));
  assert.ok(!noSecretRun.stderr.includes('9000000001'));
  assert.ok(!noSecretRun.stdout.includes('"scenario"'));

  const noCronRun = spawnSync(
    process.execPath,
    [
      'scripts/live-probe.ts',
      '--scenario=keep_warm',
      '--base-url=https://example.invalid/functions/v1',
    ],
    { cwd: root, encoding: 'utf8', env },
  );
  assert.equal(noCronRun.status, 1);
  assert.match(noCronRun.stderr, /CRON_SECRET/);
  assert.ok(!noCronRun.stderr.includes('Synthetic'));

  const badArgsRun = spawnSync(
    process.execPath,
    [
      'scripts/live-probe.ts',
      '--scenario=not_a_scenario',
      '--base-url=https://example.invalid/functions/v1',
      '--dry-run',
    ],
    { cwd: root, encoding: 'utf8', env },
  );
  assert.equal(badArgsRun.status, 1);
  assert.match(badArgsRun.stderr, /--scenario/);
  assert.ok(!badArgsRun.stderr.includes('not_a_scenario'));

  // CR-04-05: a credentialed base URL is rejected with a flag-only error and
  // the dry-run never echoes preset env secret values.
  const credentialedRun = spawnSync(
    process.execPath,
    [
      'scripts/live-probe.ts',
      '--scenario=warm',
      '--base-url=https://synthetic-user:synthetic-pass@example.invalid/functions/v1',
      '--dry-run',
    ],
    { cwd: root, encoding: 'utf8', env },
  );
  assert.equal(credentialedRun.status, 1);
  assert.match(credentialedRun.stderr, /--base-url/);
  assert.match(credentialedRun.stderr, /credential/i);
  for (const forbidden of ['synthetic-user', 'synthetic-pass', 'example.invalid']) {
    assert.ok(!credentialedRun.stderr.includes(forbidden), `stderr leaked ${forbidden}`);
    assert.ok(!credentialedRun.stdout.includes(forbidden), `stdout leaked ${forbidden}`);
  }

  const marker = 'synthetic-env-secret-marker-value';
  const markerRun = spawnSync(
    process.execPath,
    [
      'scripts/live-probe.ts',
      '--scenario=ticket_create',
      '--base-url=https://example.invalid/functions/v1',
      '--dry-run',
    ],
    { cwd: root, encoding: 'utf8', env: { ...env, TOOL_SECRET: marker, CRON_SECRET: marker } },
  );
  assert.equal(markerRun.status, 0, markerRun.stderr);
  assert.ok(!markerRun.stdout.includes(marker), 'dry-run stdout must not leak env secret values');
  assert.ok(!markerRun.stderr.includes(marker), 'dry-run stderr must not leak env secret values');
});
