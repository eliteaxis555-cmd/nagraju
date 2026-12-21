// Zero-dependency tests for Phase 6 deployment/release backend
// (KNOW-04, OPS-02, UI-10, T-6-30..T-6-35).
// Run with: node --test tests/phase6-deployment.test.mjs
//
// Synthetic values only; fake auth/store/Sarvam fetch/clock and
// Request/Response only. No network, database, credentials, npm installs or
// env-file reads.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildStatusActionBody as probeBuildStatusActionBody,
  buildUpdateVersionBody as probeBuildUpdateVersionBody,
  deploymentPath as probeDeploymentPath,
  deploymentStatusPath as probeDeploymentStatusPath,
  parseDeploymentSummary as probeParseDeploymentSummary,
} from '../scripts/staging-probe.ts';
import {
  buildStatusActionBody,
  buildUpdateVersionBody,
  createSarvamDeploymentPort,
  deploymentPath,
  deploymentStatusPath,
  parseDeploymentSummary,
} from '../supabase/functions/_shared/deployment-sarvam.ts';
import {
  createDeploymentPauseHandler,
  createDeploymentReleaseHandler,
  createDeploymentResumeHandler,
  createDeploymentSyncHandler,
} from '../supabase/functions/_shared/deployment-handlers.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const TEST_KEY = 'synthetic-sarvam-key-value-0001';
const TEST_TARGET = { org: 'org one', workspace: 'ws/two', deploymentId: 'dep/1' };
const EXPECTED_DEPLOYMENT_URL =
  'https://apps.sarvam.ai/api/app-authoring/v1/orgs/org%20one/workspaces/ws%2Ftwo/deployments/dep%2F1';
const EXPECTED_STATUS_URL = EXPECTED_DEPLOYMENT_URL + '/status';

function makeFakeFetch(responses) {
  const calls = [];
  let index = 0;
  const fetchImpl = async (url, init) => {
    calls.push({
      url,
      method: init ? init.method : null,
      headers: init && init.headers ? { ...init.headers } : {},
      body: init ? init.body : undefined,
    });
    const entry =
      typeof responses === 'function'
        ? responses(index, url, init)
        : responses[Math.min(index, responses.length - 1)];
    index += 1;
    if (typeof entry === 'function') return entry(url, init);
    if (entry instanceof Error) throw entry;
    const status = entry && typeof entry.status === 'number' ? entry.status : 200;
    const body = entry ? entry.body : null;
    return {
      status,
      ok: status >= 200 && status < 300,
      headers: entry && entry.headers ? entry.headers : {},
      text: async () => (typeof body === 'string' ? body : JSON.stringify(body === undefined ? {} : body)),
    };
  };
  return { fetchImpl, calls };
}

function makeSleepRecorder() {
  const sleeps = [];
  return {
    sleeps,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  };
}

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
// Task 1: pure Sarvam deployment helpers parity and port transport behavior
// ---------------------------------------------------------------------------

test('1a. deployment path and status path parity with scripts/staging-probe.ts across encoded ids', () => {
  const combos = [
    ['org', 'ws', undefined],
    ['org one', 'ws/two', undefined],
    ['org one', 'ws/two', 'dep/1'],
    ['Org+One', 'Work Space', 'dep 9?x'],
    ['org', 'ws', '42'],
  ];
  for (const [org, workspace, deploymentId] of combos) {
    assert.equal(
      deploymentPath(org, workspace, deploymentId),
      probeDeploymentPath(org, workspace, deploymentId),
      `collection path parity ${org}/${workspace}`,
    );
    if (deploymentId !== undefined) {
      assert.equal(
        deploymentPath(org, workspace, deploymentId),
        probeDeploymentPath(org, workspace, deploymentId),
      );
      assert.equal(
        deploymentStatusPath(org, workspace, deploymentId),
        probeDeploymentStatusPath(org, workspace, deploymentId),
      );
    }
  }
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

test('1b. update-version and status-action bodies mirror staging-probe and reject invalid input', () => {
  for (const version of [1, 3, 7, 999]) {
    assert.deepEqual(buildUpdateVersionBody(version), probeBuildUpdateVersionBody(version));
    assert.deepEqual(buildUpdateVersionBody(version), { app_version: version });
  }
  for (const bad of [undefined, null, '7', 0, -2, 2.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => probeBuildUpdateVersionBody(bad), /app_version/);
    assert.throws(() => buildUpdateVersionBody(bad), /app_version/);
  }
  assert.deepEqual(buildStatusActionBody('pause'), probeBuildStatusActionBody('pause'));
  assert.deepEqual(buildStatusActionBody('resume'), probeBuildStatusActionBody('resume'));
  assert.deepEqual(buildStatusActionBody('pause'), { action: 'pause' });
  assert.deepEqual(buildStatusActionBody('resume'), { action: 'resume' });
  for (const bad of ['stop', '', undefined, null, 'PAUSE']) {
    assert.throws(() => probeBuildStatusActionBody(bad), /Unknown status action/);
    assert.throws(() => buildStatusActionBody(bad), /Unknown status action/);
  }
});

test('1c. parseDeploymentSummary parity: allowlisted fields, aliases, coercion and null cases', () => {
  const inputs = [
    {
      deployment_id: 'dep-1',
      status: 'active',
      app_version: 3,
      name: 'staging deployment',
      user_contact: '+919876543210',
      transcript: 'never appear',
      api_key: TEST_KEY,
      nested: { extra: true },
    },
    { id: 42, status: 'paused', app_version: '5' },
    { deployment_id: 'dep-1', id: 'other' },
    { deployment_id: '  dep-trim  ', status: '  active ', app_version: '  7 ', name: '  named ' },
    { id: null, status: '', app_version: 'abc', name: '   ' },
    { unrelated: true },
    null,
    undefined,
    'text',
    7,
    [],
    [{ deployment_id: 'x' }],
  ];
  for (const raw of inputs) {
    assert.deepEqual(parseDeploymentSummary(raw), probeParseDeploymentSummary(raw));
  }
  const summary = parseDeploymentSummary(inputs[0]);
  assert.deepEqual(Object.keys(summary).sort(), [
    'app_version',
    'deployment_id',
    'name',
    'status',
  ]);
  const serialized = JSON.stringify(summary);
  assert.ok(!serialized.includes(TEST_KEY));
  assert.ok(!serialized.includes('9876543210'));
  assert.ok(!serialized.includes('never appear'));
  assert.equal(parseDeploymentSummary({ unrelated: true }), null);
});

test('1d. port getDeployment GETs the encoded deployment path with X-API-Key and allowlists the response', async () => {
  const { fetchImpl, calls } = makeFakeFetch([
    {
      status: 200,
      body: {
        deployment_id: 'dep/1',
        status: 'active',
        app_version: 3,
        name: 'staging',
        transcript: 'private transcript',
        user_contact: '+919876543210',
      },
    },
  ]);
  const port = createSarvamDeploymentPort({ apiKey: TEST_KEY, fetchImpl });
  const result = await port.getDeployment(TEST_TARGET);
  assert.deepEqual(result, {
    ok: true,
    summary: { deployment_id: 'dep/1', status: 'active', app_version: 3, name: 'staging' },
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, EXPECTED_DEPLOYMENT_URL);
  assert.equal(calls[0].method, 'GET');
  assert.equal(calls[0].headers['X-API-Key'], TEST_KEY);
  const serialized = JSON.stringify(result);
  assert.ok(!serialized.includes(TEST_KEY));
  assert.ok(!serialized.includes('private transcript'));
  assert.ok(!serialized.includes('9876543210'));
  assert.ok(!hasKeyDeep(result, 'transcript'));
  assert.ok(!hasKeyDeep(result, 'user_contact'));
});

test('1e. port updateVersion PATCHes {app_version} to the deployment path and retries once via idempotent true', async () => {
  const { fetchImpl, calls } = makeFakeFetch([
    { status: 500, body: { error: 'boom raw body ' + TEST_KEY } },
    { status: 200, body: { id: 5, status: 'active', app_version: 7, name: 'named' } },
  ]);
  const { sleep, sleeps } = makeSleepRecorder();
  const port = createSarvamDeploymentPort({ apiKey: TEST_KEY, fetchImpl, sleep });
  const result = await port.updateVersion(TEST_TARGET, 7);
  assert.deepEqual(result, {
    ok: true,
    summary: { deployment_id: '5', status: 'active', app_version: 7, name: 'named' },
  });
  assert.equal(calls.length, 2, 'idempotent PATCH retries a 500 once and succeeds');
  assert.equal(sleeps.length, 1);
  for (const call of calls) {
    assert.equal(call.url, EXPECTED_DEPLOYMENT_URL);
    assert.equal(call.method, 'PATCH');
    assert.equal(call.headers['X-API-Key'], TEST_KEY);
    assert.equal(call.headers['Content-Type'], 'application/json');
    assert.deepEqual(JSON.parse(call.body), { app_version: 7 });
  }
  assert.ok(!JSON.stringify(result).includes(TEST_KEY));
  assert.ok(!JSON.stringify(result).includes('boom raw body'));
});

test('1f. port setStatus PUTs {action} to the status path for pause and resume, retrying safe PUT on 500', async () => {
  for (const action of ['pause', 'resume']) {
    const { fetchImpl, calls } = makeFakeFetch([
      { status: 500, body: { error: 'raw failure ' + TEST_KEY } },
      { status: 200, body: { deployment_id: 'dep/1', status: action === 'pause' ? 'paused' : 'active', app_version: 4 } },
    ]);
    const { sleep, sleeps } = makeSleepRecorder();
    const port = createSarvamDeploymentPort({ apiKey: TEST_KEY, fetchImpl, sleep });
    const result = await port.setStatus(TEST_TARGET, action);
    assert.deepEqual(result, {
      ok: true,
      summary: {
        deployment_id: 'dep/1',
        status: action === 'pause' ? 'paused' : 'active',
        app_version: 4,
        name: null,
      },
    });
    assert.equal(calls.length, 2, `PUT ${action} safe retry`);
    assert.equal(sleeps.length, 1);
    for (const call of calls) {
      assert.equal(call.url, EXPECTED_STATUS_URL);
      assert.equal(call.method, 'PUT');
      assert.equal(call.headers['X-API-Key'], TEST_KEY);
      assert.deepEqual(JSON.parse(call.body), { action });
    }
    assert.ok(!JSON.stringify(result).includes(TEST_KEY));
  }
});

test('1g. port maps 500, 429, timeout and network throws to provider_error without leaking key or raw body', async () => {
  const cases = [
    {
      label: '500 x3',
      makePort: () => {
        const fake = makeFakeFetch([{ status: 500, body: { raw: 'secret-body-' + TEST_KEY } }]);
        const { sleep } = makeSleepRecorder();
        return {
          port: createSarvamDeploymentPort({ apiKey: TEST_KEY, fetchImpl: fake.fetchImpl, sleep }),
          calls: fake.calls,
          expectedCalls: 3,
        };
      },
    },
    {
      label: '429 x3',
      makePort: () => {
        const fake = makeFakeFetch([{ status: 429, body: 'rate limited raw body' }]);
        const { sleep } = makeSleepRecorder();
        return {
          port: createSarvamDeploymentPort({ apiKey: TEST_KEY, fetchImpl: fake.fetchImpl, sleep }),
          calls: fake.calls,
          expectedCalls: 3,
        };
      },
    },
    {
      label: 'network throw',
      makePort: () => {
        const fake = makeFakeFetch([new Error('network boom ' + TEST_KEY)]);
        return {
          port: createSarvamDeploymentPort({ apiKey: TEST_KEY, fetchImpl: fake.fetchImpl }),
          calls: fake.calls,
          expectedCalls: 1,
        };
      },
    },
    {
      label: 'timeout',
      makePort: () => {
        const calls = [];
        const fetchImpl = (url, init) => {
          calls.push({ url });
          return new Promise((_resolve, reject) => {
            init.signal.addEventListener('abort', () => reject(new Error('aborted ' + TEST_KEY)));
          });
        };
        return {
          port: createSarvamDeploymentPort({
            apiKey: TEST_KEY,
            fetchImpl,
            timeoutMs: 5,
          }),
          calls,
          expectedCalls: 1,
        };
      },
    },
  ];
  for (const testCase of cases) {
    const { port, calls, expectedCalls } = testCase.makePort();
    const result = await port.getDeployment(TEST_TARGET);
    assert.deepEqual(result, { ok: false, error: 'provider_error' }, testCase.label);
    assert.equal(calls.length, expectedCalls, testCase.label);
    const serialized = JSON.stringify(result);
    assert.ok(!serialized.includes(TEST_KEY), testCase.label + ' no key leak');
    assert.ok(!serialized.includes('secret-body'), testCase.label);
    assert.ok(!serialized.includes('raw body'), testCase.label);
    assert.ok(!serialized.includes('network boom'), testCase.label);
    assert.ok(!serialized.includes('aborted'), testCase.label);
  }
});

test('1h. port rejects invalid inputs before any fetch and never exposes key or raw transport errors', async () => {
  const { fetchImpl, calls } = makeFakeFetch([{ status: 200, body: { deployment_id: 'dep/1', status: 'active' } }]);
  const port = createSarvamDeploymentPort({ apiKey: TEST_KEY, fetchImpl });

  const invalidInputs = [
    null,
    undefined,
    'dep/1',
    [],
    {},
    { org: '', workspace: 'ws', deploymentId: 'dep' },
    { org: 'org', workspace: '   ', deploymentId: 'dep' },
    { org: 'org', workspace: 'ws', deploymentId: '  ' },
    { org: 1, workspace: 'ws', deploymentId: 'dep' },
    { org: 'org', workspace: 'ws' },
  ];
  for (const input of invalidInputs) {
    assert.deepEqual(await port.getDeployment(input), { ok: false, error: 'invalid_request' });
    assert.deepEqual(await port.updateVersion(input, 3), { ok: false, error: 'invalid_request' });
    assert.deepEqual(await port.setStatus(input, 'pause'), { ok: false, error: 'invalid_request' });
  }
  for (const badVersion of [0, -1, 1.5, '3', null, undefined, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.deepEqual(
      await port.updateVersion(TEST_TARGET, badVersion),
      { ok: false, error: 'invalid_request' },
    );
  }
  for (const badAction of ['stop', '', null, undefined, 'PAUSE', 1]) {
    assert.deepEqual(
      await port.setStatus(TEST_TARGET, badAction),
      { ok: false, error: 'invalid_request' },
    );
  }
  assert.equal(calls.length, 0, 'no fetch for invalid inputs');

  const blankKeyPort = createSarvamDeploymentPort({ apiKey: '', fetchImpl });
  const blankKeyResult = await blankKeyPort.getDeployment(TEST_TARGET);
  assert.deepEqual(blankKeyResult, { ok: false, error: 'provider_error' });
  assert.equal(calls.length, 0, 'missing key fails before fetch');
});

test('1i. deployment-sarvam.ts is pure erasable TypeScript over the shared sarvamRequest transport', () => {
  const rel = 'supabase/functions/_shared/deployment-sarvam.ts';
  assert.ok(existsSync(path.join(root, rel)));
  const source = read(rel);
  for (const forbidden of [
    'node:',
    'process.env',
    'Deno.',
    'fetch(',
    'globalThis.fetch',
    'console.',
    'enum ',
    'namespace ',
    '.from(',
    '.rpc(',
    'Deno.serve',
    'new Response(',
    'Request(',
    '${',
  ]) {
    assert.ok(!source.includes(forbidden), `deployment-sarvam.ts must not contain ${forbidden}`);
  }
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source), 'no sk_ literal');
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source), 'no bearer literal');
  assert.ok(source.includes("from './sarvam.ts'"), 'imports shared transport module');
  assert.ok(/sarvamRequest(?:<[^>]*>)?\(/.test(source), 'routes calls through sarvamRequest');
  assert.ok(source.includes('idempotent: true'), 'updateVersion PATCH marked idempotent');
  assert.ok(source.includes('export function parseDeploymentSummary'));
  assert.ok(source.includes('export function deploymentPath'));
  assert.ok(source.includes('export function deploymentStatusPath'));
  assert.ok(source.includes('export function createSarvamDeploymentPort'));
  assert.ok(!source.includes('createDeployment'), 'no create-deployment helper');
  assert.ok(!source.includes('POST'), 'no POST provider route');
});

// ---------------------------------------------------------------------------
// Task 2: deployment handlers (sync, pause, resume, guarded release/rollback)
// ---------------------------------------------------------------------------

const ACTOR_ID = '00000000-0000-4000-8000-000000000608';
const MANAGER_ID = '00000000-0000-4000-8000-000000000609';
const HANDLER_TOKEN = 'tok-synthetic-phase6-deployment-1';
const HANDLER_KEY = 'synthetic-sarvam-key-value-0002';
const HANDLER_NOW_MS = Date.UTC(2026, 11, 20, 10, 0, 0);
const PII_PHONE = '+919000000608';
const RAW_PROVIDER_MARKER = 'raw-provider-body-marker';

const CONFIGURED_SETTINGS = Object.freeze({
  sarvam_org_id: 'org one',
  sarvam_workspace_id: 'ws/two',
  deployment_id: 'dep/1',
  deployment_status: 'active',
  deployment_app_version: 3,
  deployment_synced_at: '2026-12-20T09:00:00.000Z',
  active_version_patch_verified: false,
  catalog_version: 5,
  published_catalog_version: 4,
  start_hook_mode: 'off',
  ticket_tool_mode: 'on',
});

const EXPECTED_TARGET = { org: 'org one', workspace: 'ws/two', deploymentId: 'dep/1' };
const STEP_KEYS = [
  'step',
  'status',
  'deployment_id',
  'strategy',
  'from_app_version',
  'to_app_version',
  'observed_app_version',
  'from_status',
  'to_status',
  'observed_status',
  'current_call_count',
  'error_code',
  'note',
];

function settingsWith(overrides = {}) {
  return { ...CONFIGURED_SETTINGS, ...overrides };
}

function makeAuth(options = {}) {
  const calls = [];
  const profile =
    options.profile !== undefined
      ? options.profile
      : { id: ACTOR_ID, role: 'admin', active: true, full_name: 'Synthetic Admin' };
  return {
    calls,
    async verifyAccessToken(token) {
      calls.push({ op: 'verifyAccessToken', token });
      if (options.verifyThrows) {
        throw new Error('verify boom ' + HANDLER_TOKEN + ' ' + HANDLER_KEY);
      }
      if (options.verifyNull) return null;
      if (options.verifyResult !== undefined) return options.verifyResult;
      const id = profile && typeof profile.id === 'string' ? profile.id : ACTOR_ID;
      return { id };
    },
    async loadProfile(userId) {
      calls.push({ op: 'loadProfile', userId });
      if (options.profileThrows) {
        throw new Error('profile boom ' + HANDLER_TOKEN + ' ' + HANDLER_KEY);
      }
      if (profile === null) return null;
      if (options.profileRaw !== undefined) return options.profileRaw;
      return profile;
    },
  };
}

function makeStore(options = {}) {
  const calls = [];
  const store = {
    async getReleaseSettings() {
      calls.push({ method: 'getReleaseSettings', args: [] });
      if (typeof options.getReleaseSettings === 'function') {
        return options.getReleaseSettings();
      }
      if (options.getReleaseSettings !== undefined) return options.getReleaseSettings;
      const settings = options.settings !== undefined ? options.settings : settingsWith();
      return { ok: true, settings };
    },
    async getCurrentCallCount(nowMs) {
      calls.push({ method: 'getCurrentCallCount', args: [nowMs] });
      if (typeof options.getCurrentCallCount === 'function') {
        return options.getCurrentCallCount(nowMs);
      }
      if (options.getCurrentCallCount !== undefined) return options.getCurrentCallCount;
      return { ok: true, count: options.count !== undefined ? options.count : 2 };
    },
    async getAgentVersion(appVersion) {
      calls.push({ method: 'getAgentVersion', args: [appVersion] });
      if (typeof options.getAgentVersion === 'function') {
        return options.getAgentVersion(appVersion);
      }
      if (options.getAgentVersion !== undefined) return options.getAgentVersion;
      if (options.version !== undefined) return { ok: true, version: options.version };
      return {
        ok: true,
        version: {
          id: 1,
          agent_id: 'agent-fixture',
          app_version: appVersion,
          catalog_version: 5,
          hook_mode: 'off',
          note: null,
          changed_by: ACTOR_ID,
          created_at: '2026-12-20T08:00:00.000Z',
        },
      };
    },
    async hasStagingTest(appVersion) {
      calls.push({ method: 'hasStagingTest', args: [appVersion] });
      if (typeof options.hasStagingTest === 'function') {
        return options.hasStagingTest(appVersion);
      }
      if (options.hasStagingTest !== undefined) return options.hasStagingTest;
      return { ok: true, tested: options.tested !== undefined ? options.tested : true };
    },
    async applyDeploymentStep(actor, step) {
      calls.push({ method: 'applyDeploymentStep', args: [actor, step] });
      if (typeof options.applyDeploymentStep === 'function') {
        return options.applyDeploymentStep(actor, step);
      }
      if (options.applyDeploymentStep !== undefined) return options.applyDeploymentStep;
      return {
        ok: true,
        data: {
          ok: true,
          step: step.step,
          status: step.status,
          deployment: {
            status: 'active',
            app_version: 4,
            synced_at: '2026-12-20T10:00:00.000Z',
          },
        },
      };
    },
  };
  return { store, calls };
}

function makeSarvam(options = {}) {
  const calls = [];
  let currentVersion = options.initialVersion !== undefined ? options.initialVersion : 3;
  let currentStatus = 'active';

  function summary() {
    return {
      deployment_id: 'dep/1',
      status: currentStatus,
      app_version: currentVersion,
      name: 'staging',
      user_contact: PII_PHONE,
      transcript: 'synthetic transcript should not leak',
      api_key: HANDLER_KEY,
      extra: RAW_PROVIDER_MARKER,
    };
  }

  function resolveOverride(key, args, fallback) {
    const override = options[key];
    if (typeof override !== 'function' && override === undefined) return fallback();
    const value = typeof override === 'function' ? override(...args) : override;
    if (value instanceof Error) throw value;
    return value;
  }

  return {
    calls,
    sarvam: {
      async getDeployment(target) {
        calls.push({ method: 'getDeployment', target });
        return resolveOverride('getDeployment', [target], () => ({ ok: true, summary: summary() }));
      },
      async updateVersion(target, appVersion) {
        calls.push({ method: 'updateVersion', target, appVersion });
        return resolveOverride('updateVersion', [target, appVersion], () => {
          currentVersion = appVersion;
          return { ok: true, summary: summary() };
        });
      },
      async setStatus(target, action) {
        calls.push({ method: 'setStatus', target, action });
        return resolveOverride('setStatus', [target, action], () => {
          currentStatus = action === 'pause' ? 'paused' : 'active';
          return { ok: true, summary: summary() };
        });
      },
    },
  };
}

function makeDeps(options = {}) {
  const auth = makeAuth(options.authOptions);
  const storeBundle = makeStore(options.storeOptions);
  const sarvamBundle = makeSarvam(options.sarvamOptions);
  const now = options.now !== undefined ? options.now : () => HANDLER_NOW_MS;
  return {
    deps: { auth, store: storeBundle.store, sarvam: sarvamBundle.sarvam, now },
    auth,
    storeCalls: storeBundle.calls,
    sarvamCalls: sarvamBundle.calls,
  };
}

function makeHandlerRequest({ body, method = 'POST', headers, rawBody } = {}) {
  const finalHeaders =
    headers !== undefined
      ? headers
      : {
          authorization: 'Bearer ' + HANDLER_TOKEN,
          'content-type': 'application/json',
        };
  const init = { method, headers: finalHeaders };
  if (method !== 'GET' && method !== 'HEAD') {
    if (rawBody !== undefined) {
      init.body = rawBody;
    } else if (body !== undefined) {
      init.body = typeof body === 'string' ? body : JSON.stringify(body);
    }
  }
  return new Request('https://example.test/functions/v1/deployment-test', init);
}

async function readHandlerJson(response) {
  const text = await response.text();
  return { text, body: JSON.parse(text) };
}

const HANDLER_DEFS = [
  {
    name: 'deployment-sync',
    create: createDeploymentSyncHandler,
    validBody: () => ({}),
  },
  {
    name: 'deployment-pause',
    create: createDeploymentPauseHandler,
    validBody: () => ({}),
  },
  {
    name: 'deployment-resume',
    create: createDeploymentResumeHandler,
    validBody: () => ({}),
  },
  {
    name: 'deployment-release',
    create: createDeploymentReleaseHandler,
    validBody: () => ({ action: 'release', target_app_version:4, confirm: true }),
  },
];

function appliedSteps(storeCalls) {
  return storeCalls
    .filter((call) => call.method === 'applyDeploymentStep')
    .map((call) => ({ actor: call.args[0], step: call.args[1] }));
}

function storeMethodNames(storeCalls) {
  return storeCalls.map((call) => call.method);
}

function assertStepShape(step) {
  assert.deepEqual(Object.keys(step).sort(), [...STEP_KEYS].sort());
}

function assertNoLeak(text, label) {
  for (const marker of [HANDLER_KEY, HANDLER_TOKEN, PII_PHONE, RAW_PROVIDER_MARKER]) {
    assert.ok(!text.includes(marker), label + ' must not leak ' + marker);
  }
}

test('2a. deployment-handlers.ts stays pure, imports auth/editor helpers and exports four factories', () => {
  const rel = 'supabase/functions/_shared/deployment-handlers.ts';
  assert.ok(existsSync(path.join(root, rel)));
  const source = read(rel);
  for (const forbidden of [
    'node:',
    'process.env',
    'Deno.',
    'Deno.serve',
    'fetch(',
    'globalThis.fetch',
    'console.',
    'enum ',
    'namespace ',
    '.from(',
    '.rpc(',
    'new Response(',
    'new Request(',
    'admin-store-supabase',
    'dashboard-auth-supabase',
    'body.actor',
    'body.role',
    'actor_id',
    '${',
  ]) {
    assert.ok(!source.includes(forbidden), `deployment-handlers.ts must not contain ${forbidden}`);
  }
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source), 'no sk_ literal');
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source), 'no bearer literal');

  assert.ok(source.includes("from './dashboard-auth.ts'"));
  for (const helper of [
    'authenticateDashboardRequest',
    'jsonResponse',
    'methodNotAllowed',
    'preflightResponse',
    'readJsonBody',
  ]) {
    assert.ok(source.includes(helper), `imports/uses ${helper}`);
  }
  assert.ok(source.includes("from './editor-rules.ts'"));
  assert.ok(source.includes('validateReleaseInput'));
  assert.ok(source.includes('mapAdminStoreFailure'));

  assert.ok(source.includes('export interface DeploymentStore'));
  assert.ok(source.includes('export interface SarvamDeploymentPort'));
  assert.ok(source.includes('export function createDeploymentSyncHandler'));
  assert.ok(source.includes('export function createDeploymentPauseHandler'));
  assert.ok(source.includes('export function createDeploymentResumeHandler'));
  assert.ok(source.includes('export function createDeploymentReleaseHandler'));
  assert.ok(
    source.includes("preflightResponse(['POST'])") &&
      source.indexOf("preflightResponse(['POST'])") < source.indexOf("methodNotAllowed(['POST'])"),
    'OPTIONS preflight is checked before the non-POST 405 check',
  );
  assert.ok(source.includes("roles: RELEASE_ROLES"));
  assert.ok(source.includes("const RELEASE_ROLES: DashboardRole[] = ['admin', 'manager'];"));
  assert.ok(source.includes("active_version_patch_verified !== true"));
  assert.ok(!source.includes('createDeploymentRequest'), 'no create deployment call');
});

test('2b. all four handlers answer OPTIONS 204 CORS preflight before any auth/store/Sarvam call and non-POST 405', async () => {
  for (const def of HANDLER_DEFS) {
    const run = makeDeps();
    const handler = def.create(run.deps);

    const preflight = await handler(makeHandlerRequest({ method: 'OPTIONS', headers: {} }));
    assert.equal(preflight.status, 204, def.name);
    assert.equal(preflight.headers.get('access-control-allow-origin'), '*', def.name);
    assert.equal(preflight.headers.get('access-control-allow-methods'), 'POST, OPTIONS', def.name);
    assert.equal(
      preflight.headers.get('access-control-allow-headers'),
      'authorization, apikey, content-type',
      def.name,
    );
    assert.equal(run.auth.calls.length, 0, def.name);
    assert.equal(run.storeCalls.length, 0, def.name);
    assert.equal(run.sarvamCalls.length, 0, def.name);

    for (const method of ['GET', 'PUT', 'DELETE']) {
      const methodRun = makeDeps();
      const methodHandler = def.create(methodRun.deps);
      const response = await methodHandler(
        makeHandlerRequest({
          method,
          body: method === 'GET' || method === 'DELETE' ? undefined : def.validBody(),
        }),
      );
      const { body } = await readHandlerJson(response);
      assert.equal(response.status, 405, `${def.name} ${method}`);
      assert.equal(response.headers.get('allow'), 'POST', `${def.name} ${method}`);
      assert.equal(response.headers.get('access-control-allow-origin'), '*', `${def.name} ${method}`);
      assert.deepEqual(body, { ok: false, error: 'method_not_allowed' }, `${def.name} ${method}`);
      assert.equal(methodRun.auth.calls.length, 0, `${def.name} ${method}`);
      assert.equal(methodRun.storeCalls.length, 0, `${def.name} ${method}`);
      assert.equal(methodRun.sarvamCalls.length, 0, `${def.name} ${method}`);
    }
  }
});

test('2c. all four handlers enforce 401/403 roles before body/store/Sarvam; agent/viewer denied; manager allowed', async () => {
  const authCases = [
    {
      label: 'missing authorization header',
      authOptions: {},
      headers: { 'content-type': 'application/json' },
      rawBody: '{not-json',
      status: 401,
      error: 'unauthorized',
      authCalls: 0,
    },
    {
      label: 'non-bearer authorization header',
      authOptions: {},
      headers: { authorization: 'Basic synthetic', 'content-type': 'application/json' },
      rawBody: '{not-json',
      status: 401,
      error: 'unauthorized',
      authCalls: 0,
    },
    {
      label: 'verify null',
      authOptions: { verifyNull: true },
      headers: undefined,
      rawBody: '{not-json',
      status: 401,
      error: 'unauthorized',
      authCalls: 1,
    },
    {
      label: 'verify throws',
      authOptions: { verifyThrows: true },
      headers: undefined,
      rawBody: '{not-json',
      status: 401,
      error: 'unauthorized',
      authCalls: 1,
    },
    {
      label: 'profile null',
      authOptions: { profile: null },
      headers: undefined,
      rawBody: '{not-json',
      status: 403,
      error: 'forbidden',
      authCalls: 2,
    },
    {
      label: 'profile throws',
      authOptions: { profileThrows: true },
      headers: undefined,
      rawBody: '{not-json',
      status: 403,
      error: 'forbidden',
      authCalls: 2,
    },
    {
      label: 'inactive profile',
      authOptions: {
        profile: { id: ACTOR_ID, role: 'admin', active: false, full_name: 'Synthetic Admin' },
      },
      headers: undefined,
      rawBody: '{not-json',
      status: 403,
      error: 'forbidden',
      authCalls: 2,
    },
    {
      label: 'invalid role',
      authOptions: {
        profile: { id: ACTOR_ID, role: 'owner', active: true, full_name: 'Synthetic Owner' },
      },
      headers: undefined,
      rawBody: '{not-json',
      status: 403,
      error: 'forbidden',
      authCalls: 2,
    },
    {
      label: 'agent role',
      authOptions: {
        profile: { id: ACTOR_ID, role: 'agent', active: true, full_name: 'Synthetic Agent' },
      },
      headers: undefined,
      rawBody: '{not-json',
      status: 403,
      error: 'forbidden',
      authCalls: 2,
    },
    {
      label: 'viewer role',
      authOptions: {
        profile: { id: ACTOR_ID, role: 'viewer', active: true, full_name: 'Synthetic Viewer' },
      },
      headers: undefined,
      rawBody: '{not-json',
      status: 403,
      error: 'forbidden',
      authCalls: 2,
    },
  ];

  for (const def of HANDLER_DEFS) {
    for (const authCase of authCases) {
      const run = makeDeps({ authOptions: authCase.authOptions });
      const handler = def.create(run.deps);
      const response = await handler(
        makeHandlerRequest({
          headers: authCase.headers,
          rawBody: authCase.rawBody,
        }),
      );
      const { text, body } = await readHandlerJson(response);
      const label = `${def.name} ${authCase.label}`;
      assert.equal(response.status, authCase.status, label);
      assert.deepEqual(body, { ok: false, error: authCase.error }, label);
      assert.equal(response.headers.get('access-control-allow-origin'), '*', label);
      assert.equal(run.auth.calls.length, authCase.authCalls, label);
      assert.equal(run.storeCalls.length, 0, label);
      assert.equal(run.sarvamCalls.length, 0, label);
      assertNoLeak(text, label);
    }

    const managerRun = makeDeps({
      authOptions: {
        profile: { id: MANAGER_ID, role: 'manager', active: true, full_name: 'Synthetic Manager' },
      },
    });
    const managerHandler = def.create(managerRun.deps);
    const managerResponse = await managerHandler(
      makeHandlerRequest({ body: def.validBody() }),
    );
    assert.equal(managerResponse.status, 200, `${def.name} manager allowed`);
    if (def.name === 'deployment-sync') {
      const steps = appliedSteps(managerRun.storeCalls);
      assert.equal(steps.length, 1);
      assert.equal(steps[0].actor, MANAGER_ID, 'actor is verified profile id');
    }
  }
});

test('2d. strict 64 KiB/plain-object body rules for sync/pause/resume and release validation', async () => {
  for (const def of HANDLER_DEFS.slice(0, 3)) {
    for (const body of [{ extra: true }, { actor_id: ACTOR_ID }, { role: 'admin' }]) {
      const run = makeDeps();
      const handler = def.create(run.deps);
      const response = await handler(makeHandlerRequest({ body }));
      const { body: parsed } = await readHandlerJson(response);
      assert.equal(response.status, 400, `${def.name} non-empty body`);
      assert.deepEqual(parsed, { ok: false, error: 'invalid_payload' });
      assert.equal(run.storeCalls.length, 0, def.name);
      assert.equal(run.sarvamCalls.length, 0, def.name);
    }

    const invalidJson = await def.create(makeDeps().deps)(
      makeHandlerRequest({ rawBody: '{bad', headers: { authorization: 'Bearer ' + HANDLER_TOKEN, 'content-type': 'application/json' } }),
    );
    const invalidJsonBody = await readHandlerJson(invalidJson);
    assert.equal(invalidJson.status, 400);
    assert.deepEqual(invalidJsonBody.body, { ok: false, error: 'invalid_json' });

    const arrayRun = makeDeps();
    const arrayResponse = await def.create(arrayRun.deps)(
      makeHandlerRequest({ rawBody: '[]' }),
    );
    assert.equal(arrayResponse.status, 400);
    const arrayBody = await readHandlerJson(arrayResponse);
    assert.deepEqual(arrayBody.body, { ok: false, error: 'invalid_json' });
    assert.equal(arrayRun.storeCalls.length, 0);

    const bigRun = makeDeps();
    const bigResponse = await def.create(bigRun.deps)(
      makeHandlerRequest({ rawBody: JSON.stringify({ pad: 'a'.repeat(70000) }) }),
    );
    const bigBody = await readHandlerJson(bigResponse);
    assert.equal(bigResponse.status, 413, `${def.name} over 64 KiB`);
    assert.deepEqual(bigBody.body, { ok: false, error: 'payload_too_large' });
    assert.equal(bigRun.storeCalls.length, 0);
    assert.equal(bigRun.sarvamCalls.length, 0);
  }

  const release = createDeploymentReleaseHandler;
  const invalidReleaseBodies = [
    {},
    { action: 'deploy', target_app_version: 4, confirm: true },
    { action: 'release', target_app_version: 0, confirm: true },
    { action: 'release', target_app_version: '4', confirm: true },
    { action: 'release', target_app_version: 4, strategy: 'fast', confirm: true },
    { action: 'release', target_app_version: 4, confirm: 'true' },
    { action: 'release', target_app_version: 4, confirm: true, extra: 1 },
    { action: 'release', target_app_version: 4, confirm: true, actor_id: ACTOR_ID },
  ];
  for (const body of invalidReleaseBodies) {
    const run = makeDeps();
    const handler = release(run.deps);
    const response = await handler(makeHandlerRequest({ body }));
    const { body: parsed } = await readHandlerJson(response);
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.deepEqual(parsed, { ok: false, error: 'invalid_payload' }, JSON.stringify(body));
    assert.equal(run.storeCalls.length, 0);
    assert.equal(run.sarvamCalls.length, 0);
  }
  for (const action of ['release', 'rollback']) {
    const run = makeDeps();
    const handler = release(run.deps);
    const response = await handler(
      makeHandlerRequest({
        body: { action, target_app_version: 4, strategy: 'pause_resume', confirm: false },
      }),
    );
    const { body } = await readHandlerJson(response);
    assert.equal(response.status, 400, action);
    assert.deepEqual(body, { ok: false, error: 'confirmation_required' }, action);
    assert.equal(run.storeCalls.length, 0, action);
    assert.equal(run.sarvamCalls.length, 0, action);
  }
});

test('2e. sync unconfigured returns honest not_configured 200 with current call count and zero Sarvam calls', async () => {
  const unconfigured = [
    settingsWith({ sarvam_org_id: '' }),
    settingsWith({ sarvam_workspace_id: '   ' }),
    settingsWith({ deployment_id: null }),
    settingsWith({ deployment_id: undefined }),
  ];
  for (const settings of unconfigured) {
    const run = makeDeps({ storeOptions: { settings } });
    const handler = createDeploymentSyncHandler(run.deps);
    const response = await handler(makeHandlerRequest({ body: {} }));
    const { body } = await readHandlerJson(response);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
    assert.deepEqual(body, {
      ok: true,
      configured: false,
      status: 'not_configured',
      deployment: {
        id: null,
        status: settings.deployment_status ?? null,
        app_version: settings.deployment_app_version ?? null,
        name: null,
      },
      current_call_count: 2,
      current_call_count_window_minutes: 15,
      catalog_version: settings.catalog_version ?? null,
      published_catalog_version: settings.published_catalog_version ?? null,
      active_version_patch_verified: false,
      deployment_synced_at: settings.deployment_synced_at ?? null,
    });
    assert.equal(run.sarvamCalls.length, 0, 'zero Sarvam calls when unconfigured');
    assert.deepEqual(storeMethodNames(run.storeCalls), ['getReleaseSettings', 'getCurrentCallCount']);
    assert.deepEqual(run.storeCalls[1].args, [HANDLER_NOW_MS]);
  }
});

test('2f. sync configured calls provider, logs exact succeeded step and returns observed status/version/count', async () => {
  const run = makeDeps();
  const handler = createDeploymentSyncHandler(run.deps);
  const response = await handler(makeHandlerRequest({ body: {} }));
  const { text, body } = await readHandlerJson(response);
  assert.equal(response.status, 200);
  assert.deepEqual(body, {
    ok: true,
    configured: true,
    deployment: { id: 'dep/1', status: 'active', app_version: 3, name: 'staging' },
    current_call_count: 2,
    current_call_count_window_minutes: 15,
    catalog_version: 5,
    published_catalog_version: 4,
    active_version_patch_verified: false,
    deployment_synced_at: '2026-12-20T10:00:00.000Z',
  });
  assertNoLeak(text, 'sync success response');
  assert.deepEqual(storeMethodNames(run.storeCalls), [
    'getReleaseSettings',
    'getCurrentCallCount',
    'applyDeploymentStep',
  ]);
  assert.deepEqual(run.storeCalls[1].args, [HANDLER_NOW_MS]);
  assert.deepEqual(run.sarvamCalls, [{ method: 'getDeployment', target: EXPECTED_TARGET }]);
  const steps = appliedSteps(run.storeCalls);
  assert.equal(steps.length, 1);
  assert.equal(steps[0].actor, ACTOR_ID);
  assertStepShape(steps[0].step);
  assert.deepEqual(steps[0].step, {
    step: 'sync',
    status: 'succeeded',
    deployment_id: 'dep/1',
    strategy: null,
    from_app_version: 3,
    to_app_version: null,
    observed_app_version: 3,
    from_status: 'active',
    to_status: null,
    observed_status: 'active',
    current_call_count: 2,
    error_code: null,
    note: null,
  });
  assertNoLeak(JSON.stringify(steps), 'sync logged step');
});

test('2g. sync provider failure or invalid port result maps to 502 provider_error, logs failed step and never leaks', async () => {
  const sarvamVariants = [
    { label: 'ok false', getDeployment: () => ({ ok: false, error: 'provider_error' }) },
    { label: 'throw', getDeployment: () => new Error('provider boom ' + HANDLER_KEY) },
    { label: 'invalid summary', getDeployment: () => ({ ok: true, summary: 'bad-summary' }) },
    { label: 'invalid result', getDeployment: () => [] },
  ];
  for (const variant of sarvamVariants) {
    const run = makeDeps({ sarvamOptions: { getDeployment: variant.getDeployment } });
    const handler = createDeploymentSyncHandler(run.deps);
    const response = await handler(makeHandlerRequest({ body: {} }));
    const { text, body } = await readHandlerJson(response);
    assert.equal(response.status, 502, variant.label);
    assert.deepEqual(body, { ok: false, error: 'provider_error' }, variant.label);
    assertNoLeak(text, variant.label + ' response');
    assert.equal(run.sarvamCalls.length, 1, variant.label);
    const steps = appliedSteps(run.storeCalls);
    assert.equal(steps.length, 1, variant.label);
    assert.equal(steps[0].actor, ACTOR_ID);
    assertStepShape(steps[0].step);
    assert.deepEqual(steps[0].step, {
      step: 'sync',
      status: 'failed',
      deployment_id: 'dep/1',
      strategy: null,
      from_app_version: 3,
      to_app_version: null,
      observed_app_version: null,
      from_status: 'active',
      to_status: null,
      observed_status: null,
      current_call_count: 2,
      error_code: 'provider_error',
      note: null,
    });
    assertNoLeak(JSON.stringify(steps), variant.label + ' logged step');
  }
});

test('2h. sync store failures and invalid store shapes map safely with no success claim or leak', async () => {
  const cases = [
    {
      label: 'settings forbidden_actor',
      storeOptions: { getReleaseSettings: { ok: false, error: 'forbidden_actor' } },
      status: 403,
      error: 'forbidden',
      sarvamCalls: 0,
    },
    {
      label: 'settings store_error',
      storeOptions: { getReleaseSettings: { ok: false, error: 'store_error' } },
      status: 500,
      error: 'internal_error',
      sarvamCalls: 0,
    },
    {
      label: 'settings throw',
      storeOptions: {
        getReleaseSettings: () => {
          throw new Error('store boom ' + HANDLER_TOKEN + ' ' + HANDLER_KEY);
        },
      },
      status: 500,
      error: 'internal_error',
      sarvamCalls: 0,
    },
    {
      label: 'settings missing shape',
      storeOptions: { getReleaseSettings: { ok: true } },
      status: 500,
      error: 'invalid_response',
      sarvamCalls: 0,
    },
    {
      label: 'settings invalid result',
      storeOptions: { getReleaseSettings: 'bad' },
      status: 500,
      error: 'invalid_response',
      sarvamCalls: 0,
    },
    {
      label: 'count store_error',
      storeOptions: { getCurrentCallCount: { ok: false, error: 'store_error' } },
      status: 500,
      error: 'internal_error',
      sarvamCalls: 0,
    },
    {
      label: 'count negative',
      storeOptions: { getCurrentCallCount: { ok: true, count: -1 } },
      status: 500,
      error: 'invalid_response',
      sarvamCalls: 0,
    },
    {
      label: 'count non-number',
      storeOptions: { getCurrentCallCount: { ok: true, count: '2' } },
      status: 500,
      error: 'invalid_response',
      sarvamCalls: 0,
    },
    {
      label: 'count throw',
      storeOptions: {
        getCurrentCallCount: () => {
          throw new Error('count boom ' + HANDLER_TOKEN);
        },
      },
      status: 500,
      error: 'internal_error',
      sarvamCalls: 0,
    },
    {
      label: 'step invalid_payload',
      storeOptions: { applyDeploymentStep: { ok: false, error: 'invalid_payload' } },
      status: 400,
      error: 'invalid_payload',
      sarvamCalls: 1,
    },
    {
      label: 'step data ok false',
      storeOptions: { applyDeploymentStep: { ok: true, data: { ok: false } } },
      status: 500,
      error: 'invalid_response',
      sarvamCalls: 1,
    },
    {
      label: 'step data invalid',
      storeOptions: { applyDeploymentStep: { ok: true, data: [] } },
      status: 500,
      error: 'invalid_response',
      sarvamCalls: 1,
    },
    {
      label: 'step result non-object',
      storeOptions: { applyDeploymentStep: 'bad' },
      status: 500,
      error: 'invalid_response',
      sarvamCalls: 1,
    },
    {
      label: 'step throw',
      storeOptions: {
        applyDeploymentStep: () => {
          throw new Error('step boom ' + HANDLER_KEY);
        },
      },
      status: 500,
      error: 'internal_error',
      sarvamCalls: 1,
    },
  ];
  for (const testCase of cases) {
    const run = makeDeps({ storeOptions: testCase.storeOptions });
    const handler = createDeploymentSyncHandler(run.deps);
    const response = await handler(makeHandlerRequest({ body: {} }));
    const { text, body } = await readHandlerJson(response);
    assert.equal(response.status, testCase.status, testCase.label);
    assert.deepEqual(body, { ok: false, error: testCase.error }, testCase.label);
    assertNoLeak(text, testCase.label + ' response');
    assert.equal(run.sarvamCalls.length, testCase.sarvamCalls, testCase.label);
  }
});

test('2i. pause and resume success log exact succeeded steps and return action/deployment/count', async () => {
  const pauseRun = makeDeps();
  const pauseResponse = await createDeploymentPauseHandler(pauseRun.deps)(
    makeHandlerRequest({ body: {} }),
  );
  const pauseParsed = await readHandlerJson(pauseResponse);
  assert.equal(pauseResponse.status, 200);
  assert.deepEqual(pauseParsed.body, {
    ok: true,
    action: 'pause',
    deployment: { id: 'dep/1', status: 'paused', app_version: 3, name: 'staging' },
    current_call_count: 2,
  });
  assertNoLeak(pauseParsed.text, 'pause response');
  assert.deepEqual(storeMethodNames(pauseRun.storeCalls), [
    'getReleaseSettings',
    'getCurrentCallCount',
    'applyDeploymentStep',
  ]);
  assert.deepEqual(pauseRun.sarvamCalls, [
    { method: 'setStatus', target: EXPECTED_TARGET, action: 'pause' },
  ]);
  const pauseSteps = appliedSteps(pauseRun.storeCalls);
  assert.equal(pauseSteps.length, 1);
  assert.equal(pauseSteps[0].actor, ACTOR_ID);
  assertStepShape(pauseSteps[0].step);
  assert.deepEqual(pauseSteps[0].step, {
    step: 'pause',
    status: 'succeeded',
    deployment_id: 'dep/1',
    strategy: null,
    from_app_version: 3,
    to_app_version: null,
    observed_app_version: 3,
    from_status: 'active',
    to_status: 'paused',
    observed_status: 'paused',
    current_call_count: 2,
    error_code: null,
    note: null,
  });
  assertNoLeak(JSON.stringify(pauseSteps), 'pause logged step');

  const resumeRun = makeDeps({ storeOptions: { settings: settingsWith({ deployment_status: 'paused' }) } });
  const resumeResponse = await createDeploymentResumeHandler(resumeRun.deps)(
    makeHandlerRequest({ body: {} }),
  );
  const resumeParsed = await readHandlerJson(resumeResponse);
  assert.equal(resumeResponse.status, 200);
  assert.deepEqual(resumeParsed.body, {
    ok: true,
    action: 'resume',
    deployment: { id: 'dep/1', status: 'active', app_version: 3, name: 'staging' },
    current_call_count: 2,
  });
  assert.deepEqual(resumeRun.sarvamCalls, [
    { method: 'setStatus', target: EXPECTED_TARGET, action: 'resume' },
  ]);
  const resumeSteps = appliedSteps(resumeRun.storeCalls);
  assert.equal(resumeSteps.length, 1);
  assertStepShape(resumeSteps[0].step);
  assert.deepEqual(resumeSteps[0].step, {
    step: 'resume',
    status: 'succeeded',
    deployment_id: 'dep/1',
    strategy: null,
    from_app_version: 3,
    to_app_version: null,
    observed_app_version: 3,
    from_status: 'paused',
    to_status: 'active',
    observed_status: 'active',
    current_call_count: 2,
    error_code: null,
    note: null,
  });
  assertNoLeak(JSON.stringify(resumeSteps), 'resume logged step');
});

test('2j. pause/resume provider failures log failed steps with pause_failed/resume_failed and return 502', async () => {
  const cases = [
    {
      label: 'pause throw',
      create: createDeploymentPauseHandler,
      action: 'pause',
      errorCode: 'pause_failed',
      sarvamOptions: {
        setStatus: () => {
          throw new Error('provider boom ' + HANDLER_KEY);
        },
      },
    },
    {
      label: 'resume ok false',
      create: createDeploymentResumeHandler,
      action: 'resume',
      errorCode: 'resume_failed',
      sarvamOptions: { setStatus: { ok: false, error: 'provider_error' } },
    },
  ];
  for (const testCase of cases) {
    const run = makeDeps({ sarvamOptions: testCase.sarvamOptions });
    const handler = testCase.create(run.deps);
    const response = await handler(makeHandlerRequest({ body: {} }));
    const { text, body } = await readHandlerJson(response);
    assert.equal(response.status, 502, testCase.label);
    assert.deepEqual(body, { ok: false, error: 'provider_error' }, testCase.label);
    assertNoLeak(text, testCase.label);
    assert.equal(run.sarvamCalls.length, 1, testCase.label);
    const steps = appliedSteps(run.storeCalls);
    assert.equal(steps.length, 1, testCase.label);
    assert.equal(steps[0].actor, ACTOR_ID, testCase.label);
    assertStepShape(steps[0].step);
    assert.deepEqual(steps[0].step, {
      step: testCase.action,
      status: 'failed',
      deployment_id: 'dep/1',
      strategy: null,
      from_app_version: 3,
      to_app_version: null,
      observed_app_version: null,
      from_status: 'active',
      to_status: null,
      observed_status: null,
      current_call_count: 2,
      error_code: testCase.errorCode,
      note: null,
    });
    assertNoLeak(JSON.stringify(steps), testCase.label + ' logged step');
  }
});

test('2k. pause/resume unconfigured returns 409 deployment_not_configured with zero provider calls', async () => {
  for (const [name, create] of [
    ['deployment-pause', createDeploymentPauseHandler],
    ['deployment-resume', createDeploymentResumeHandler],
  ]) {
    const run = makeDeps({
      storeOptions: { settings: settingsWith({ sarvam_workspace_id: '' }) },
    });
    const handler = create(run.deps);
    const response = await handler(makeHandlerRequest({ body: {} }));
    const { body } = await readHandlerJson(response);
    assert.equal(response.status, 409, name);
    assert.deepEqual(body, { ok: false, error: 'deployment_not_configured' }, name);
    assert.equal(run.sarvamCalls.length, 0, name);
    assert.deepEqual(storeMethodNames(run.storeCalls), ['getReleaseSettings'], name);
  }
});

test('2l. pause/resume store failures map safely and log failures never pretend success', async () => {
  const cases = [
    {
      label: 'settings forbidden',
      storeOptions: { getReleaseSettings: { ok: false, error: 'forbidden_actor' } },
      status: 403,
      error: 'forbidden',
      sarvamCalls: 0,
    },
    {
      label: 'settings throw',
      storeOptions: {
        getReleaseSettings: () => {
          throw new Error('settings boom ' + HANDLER_TOKEN);
        },
      },
      status: 500,
      error: 'internal_error',
      sarvamCalls: 0,
    },
    {
      label: 'count error',
      storeOptions: { getCurrentCallCount: { ok: false, error: 'store_error' } },
      status: 500,
      error: 'internal_error',
      sarvamCalls: 0,
    },
    {
      label: 'step failure',
      storeOptions: { applyDeploymentStep: { ok: false, error: 'invalid_payload' } },
      status: 400,
      error: 'invalid_payload',
      sarvamCalls: 1,
    },
    {
      label: 'step invalid shape',
      storeOptions: { applyDeploymentStep: { ok: true, data: { ok: false } } },
      status: 500,
      error: 'invalid_response',
      sarvamCalls: 1,
    },
    {
      label: 'step throw',
      storeOptions: {
        applyDeploymentStep: () => {
          throw new Error('step boom ' + HANDLER_KEY);
        },
      },
      status: 500,
      error: 'internal_error',
      sarvamCalls: 1,
    },
  ];
  for (const testCase of cases) {
    const run = makeDeps({ storeOptions: testCase.storeOptions });
    const handler = createDeploymentPauseHandler(run.deps);
    const response = await handler(makeHandlerRequest({ body: {} }));
    const { text, body } = await readHandlerJson(response);
    assert.equal(response.status, testCase.status, testCase.label);
    assert.deepEqual(body, { ok: false, error: testCase.error }, testCase.label);
    assertNoLeak(text, testCase.label);
    assert.equal(run.sarvamCalls.length, testCase.sarvamCalls, testCase.label);
  }
});

test('2m. release guards: unconfigured, active_patch unverified, target not recorded, staging test required, rollback current', async () => {
  const baseBody = { action: 'release', target_app_version: 4, strategy: 'pause_resume', confirm: true };

  for (const action of ['release', 'rollback']) {
    const run = makeDeps({ storeOptions: { settings: settingsWith({ sarvam_org_id: '' }) } });
    const response = await createDeploymentReleaseHandler(run.deps)(
      makeHandlerRequest({ body: { ...baseBody, action } }),
    );
    const { body } = await readHandlerJson(response);
    assert.equal(response.status, 409, `unconfigured ${action}`);
    assert.deepEqual(body, { ok: false, error: 'deployment_not_configured' }, `unconfigured ${action}`);
    assert.equal(run.sarvamCalls.length, 0);
    assert.deepEqual(storeMethodNames(run.storeCalls), ['getReleaseSettings']);
  }

  const activePatchSettingsVariants = [
    settingsWith({ active_version_patch_verified: false }),
    settingsWith({ active_version_patch_verified: undefined }),
    settingsWith({ active_version_patch_verified: 'true' }),
  ];
  for (const settings of activePatchSettingsVariants) {
    for (const action of ['release', 'rollback']) {
      const run = makeDeps({ storeOptions: { settings } });
      const response = await createDeploymentReleaseHandler(run.deps)(
        makeHandlerRequest({
          body: { action, target_app_version: 4, strategy: 'active_patch', confirm: true },
        }),
      );
      const { body } = await readHandlerJson(response);
      assert.equal(response.status, 409, `active_patch ${action}`);
      assert.deepEqual(body, { ok: false, error: 'active_patch_not_verified' }, `active_patch ${action}`);
      assert.equal(run.sarvamCalls.length, 0);
      assert.deepEqual(storeMethodNames(run.storeCalls), ['getReleaseSettings']);
    }
  }

  const versionMissingRun = makeDeps({ storeOptions: { version: null } });
  const versionMissingResponse = await createDeploymentReleaseHandler(versionMissingRun.deps)(
    makeHandlerRequest({ body: { ...baseBody, strategy: undefined } }),
  );
  const versionMissingBody = await readHandlerJson(versionMissingResponse);
  assert.equal(versionMissingResponse.status, 409);
  assert.deepEqual(versionMissingBody.body, { ok: false, error: 'target_version_not_recorded' });
  assert.deepEqual(storeMethodNames(versionMissingRun.storeCalls), [
    'getReleaseSettings',
    'getAgentVersion',
  ]);
  assert.deepEqual(versionMissingRun.storeCalls[1].args, [4]);
  assert.equal(versionMissingRun.sarvamCalls.length, 0);

  const stagingRun = makeDeps({ storeOptions: { tested: false } });
  const stagingResponse = await createDeploymentReleaseHandler(stagingRun.deps)(
    makeHandlerRequest({ body: baseBody }),
  );
  const stagingBody = await readHandlerJson(stagingResponse);
  assert.equal(stagingResponse.status, 409);
  assert.deepEqual(stagingBody.body, { ok: false, error: 'staging_test_required' });
  assert.deepEqual(storeMethodNames(stagingRun.storeCalls), [
    'getReleaseSettings',
    'getAgentVersion',
    'hasStagingTest',
  ]);
  assert.deepEqual(stagingRun.storeCalls[2].args, [4]);
  assert.equal(stagingRun.sarvamCalls.length, 0);

  const rollbackVersionMissingRun = makeDeps({ storeOptions: { version: null } });
  const rollbackVersionMissingResponse = await createDeploymentReleaseHandler(
    rollbackVersionMissingRun.deps,
  )(
    makeHandlerRequest({ body: { ...baseBody, action: 'rollback', target_app_version: 4 } }),
  );
  const rollbackVersionMissingBody = await readHandlerJson(rollbackVersionMissingResponse);
  assert.equal(rollbackVersionMissingResponse.status, 409);
  assert.deepEqual(rollbackVersionMissingBody.body, {
    ok: false,
    error: 'target_version_not_recorded',
  });
  assert.deepEqual(storeMethodNames(rollbackVersionMissingRun.storeCalls), [
    'getReleaseSettings',
    'getAgentVersion',
  ]);
  assert.deepEqual(rollbackVersionMissingRun.storeCalls[1].args, [4]);
  assert.equal(rollbackVersionMissingRun.sarvamCalls.length, 0);

  const rollbackStagingRun = makeDeps({ storeOptions: { tested: false } });
  const rollbackStagingResponse = await createDeploymentReleaseHandler(rollbackStagingRun.deps)(
    makeHandlerRequest({ body: { ...baseBody, action: 'rollback', target_app_version: 4 } }),
  );
  const rollbackStagingBody = await readHandlerJson(rollbackStagingResponse);
  assert.equal(rollbackStagingResponse.status, 409);
  assert.deepEqual(rollbackStagingBody.body, { ok: false, error: 'staging_test_required' });
  assert.deepEqual(storeMethodNames(rollbackStagingRun.storeCalls), [
    'getReleaseSettings',
    'getAgentVersion',
    'hasStagingTest',
  ]);
  assert.deepEqual(rollbackStagingRun.storeCalls[2].args, [4]);
  assert.equal(rollbackStagingRun.sarvamCalls.length, 0);

  const rollbackCurrentRun = makeDeps({
    storeOptions: { settings: settingsWith({ deployment_app_version: 3 }) },
  });
  const rollbackCurrentResponse = await createDeploymentReleaseHandler(rollbackCurrentRun.deps)(
    makeHandlerRequest({ body: { ...baseBody, action: 'rollback', target_app_version: 3 } }),
  );
  const rollbackCurrentBody = await readHandlerJson(rollbackCurrentResponse);
  assert.equal(rollbackCurrentResponse.status, 409);
  assert.deepEqual(rollbackCurrentBody.body, { ok: false, error: 'already_on_version' });
  assert.deepEqual(storeMethodNames(rollbackCurrentRun.storeCalls), ['getReleaseSettings']);
  assert.equal(rollbackCurrentRun.sarvamCalls.length, 0);
});

test('2n. release guard store failures and invalid helper shapes map safely', async () => {
  const releaseBody = { action: 'release', target_app_version: 4, strategy: 'pause_resume', confirm: true };
  const cases = [
    {
      label: 'settings error',
      storeOptions: { getReleaseSettings: { ok: false, error: 'store_error' } },
      body: releaseBody,
      status: 500,
      error: 'internal_error',
      storeMethods: ['getReleaseSettings'],
    },
    {
      label: 'version store_error',
      storeOptions: { getAgentVersion: { ok: false, error: 'store_error' } },
      body: releaseBody,
      status: 500,
      error: 'internal_error',
      storeMethods: ['getReleaseSettings', 'getAgentVersion'],
    },
    {
      label: 'version forbidden_actor',
      storeOptions: { getAgentVersion: { ok: false, error: 'forbidden_actor' } },
      body: releaseBody,
      status: 403,
      error: 'forbidden',
      storeMethods: ['getReleaseSettings', 'getAgentVersion'],
    },
    {
      label: 'version invalid shape',
      storeOptions: { getAgentVersion: { ok: true, version: 'bad' } },
      body: releaseBody,
      status: 500,
      error: 'invalid_response',
      storeMethods: ['getReleaseSettings', 'getAgentVersion'],
    },
    {
      label: 'version throw',
      storeOptions: {
        getAgentVersion: () => {
          throw new Error('version boom ' + HANDLER_TOKEN);
        },
      },
      body: releaseBody,
      status: 500,
      error: 'internal_error',
      storeMethods: ['getReleaseSettings', 'getAgentVersion'],
    },
    {
      label: 'staging store_error',
      storeOptions: { hasStagingTest: { ok: false, error: 'store_error' } },
      body: releaseBody,
      status: 500,
      error: 'internal_error',
      storeMethods: ['getReleaseSettings', 'getAgentVersion', 'hasStagingTest'],
    },
    {
      label: 'staging forbidden_actor',
      storeOptions: { hasStagingTest: { ok: false, error: 'forbidden_actor' } },
      body: releaseBody,
      status: 403,
      error: 'forbidden',
      storeMethods: ['getReleaseSettings', 'getAgentVersion', 'hasStagingTest'],
    },
    {
      label: 'staging non-boolean',
      storeOptions: { hasStagingTest: { ok: true, tested: 'true' } },
      body: releaseBody,
      status: 500,
      error: 'invalid_response',
      storeMethods: ['getReleaseSettings', 'getAgentVersion', 'hasStagingTest'],
    },
    {
      label: 'staging throw',
      storeOptions: {
        hasStagingTest: () => {
          throw new Error('staging boom ' + HANDLER_KEY);
        },
      },
      body: releaseBody,
      status: 500,
      error: 'internal_error',
      storeMethods: ['getReleaseSettings', 'getAgentVersion', 'hasStagingTest'],
    },
    {
      label: 'count failure',
      storeOptions: { getCurrentCallCount: { ok: false, error: 'store_error' } },
      body: releaseBody,
      status: 500,
      error: 'internal_error',
      storeMethods: [
        'getReleaseSettings',
        'getAgentVersion',
        'hasStagingTest',
        'getCurrentCallCount',
      ],
    },
    {
      label: 'count invalid shape',
      storeOptions: { getCurrentCallCount: { ok: true, count: 1.5 } },
      body: releaseBody,
      status: 500,
      error: 'invalid_response',
      storeMethods: [
        'getReleaseSettings',
        'getAgentVersion',
        'hasStagingTest',
        'getCurrentCallCount',
      ],
    },
  ];
  for (const testCase of cases) {
    const run = makeDeps({ storeOptions: testCase.storeOptions });
    const response = await createDeploymentReleaseHandler(run.deps)(
      makeHandlerRequest({ body: testCase.body }),
    );
    const { text, body } = await readHandlerJson(response);
    assert.equal(response.status, testCase.status, testCase.label);
    assert.deepEqual(body, { ok: false, error: testCase.error }, testCase.label);
    assert.equal(response.headers.get('access-control-allow-origin'), '*', testCase.label);
    assertNoLeak(text, testCase.label);
    assert.deepEqual(storeMethodNames(run.storeCalls), testCase.storeMethods, testCase.label);
    assert.equal(run.sarvamCalls.length, 0, testCase.label);
  }
});

test('2o. guarded release pause_resume success runs pause -> update -> resume and logs four exact steps', async () => {
  const run = makeDeps();
  const response = await createDeploymentReleaseHandler(run.deps)(
    makeHandlerRequest({
      body: { action: 'release', target_app_version: 4, confirm: true },
    }),
  );
  const { text, body } = await readHandlerJson(response);
  assert.equal(response.status, 200);
  assert.deepEqual(body, {
    ok: true,
    action: 'release',
    strategy: 'pause_resume',
    from_app_version: 3,
    to_app_version: 4,
    current_call_count: 2,
    deployment: { id: 'dep/1', status: 'active', app_version: 4, name: 'staging' },
  });
  assertNoLeak(text, 'release success response');

  assert.deepEqual(storeMethodNames(run.storeCalls), [
    'getReleaseSettings',
    'getAgentVersion',
    'hasStagingTest',
    'getCurrentCallCount',
    'applyDeploymentStep',
    'applyDeploymentStep',
    'applyDeploymentStep',
    'applyDeploymentStep',
  ]);
  assert.deepEqual(run.storeCalls[1].args, [4]);
  assert.deepEqual(run.storeCalls[2].args, [4]);
  assert.deepEqual(run.storeCalls[3].args, [HANDLER_NOW_MS]);
  assert.deepEqual(run.sarvamCalls, [
    { method: 'setStatus', target: EXPECTED_TARGET, action: 'pause' },
    { method: 'updateVersion', target: EXPECTED_TARGET, appVersion: 4 },
    { method: 'setStatus', target: EXPECTED_TARGET, action: 'resume' },
  ]);

  const steps = appliedSteps(run.storeCalls);
  assert.equal(steps.length, 4);
  for (const entry of steps) {
    assert.equal(entry.actor, ACTOR_ID);
    assertStepShape(entry.step);
  }
  assert.deepEqual(
    steps.map((entry) => entry.step),
    [
      {
        step: 'pause',
        status: 'succeeded',
        deployment_id: 'dep/1',
        strategy: 'pause_resume',
        from_app_version: 3,
        to_app_version: null,
        observed_app_version: 3,
        from_status: 'active',
        to_status: 'paused',
        observed_status: 'paused',
        current_call_count: 2,
        error_code: null,
        note: null,
      },
      {
        step: 'update_version',
        status: 'succeeded',
        deployment_id: 'dep/1',
        strategy: 'pause_resume',
        from_app_version: 3,
        to_app_version: 4,
        observed_app_version: 4,
        from_status: 'paused',
        to_status: null,
        observed_status: 'paused',
        current_call_count: 2,
        error_code: null,
        note: null,
      },
      {
        step: 'resume',
        status: 'succeeded',
        deployment_id: 'dep/1',
        strategy: 'pause_resume',
        from_app_version: 3,
        to_app_version: null,
        observed_app_version: 4,
        from_status: 'paused',
        to_status: 'active',
        observed_status: 'active',
        current_call_count: 2,
        error_code: null,
        note: null,
      },
      {
        step: 'release',
        status: 'succeeded',
        deployment_id: 'dep/1',
        strategy: 'pause_resume',
        from_app_version: 3,
        to_app_version: 4,
        observed_app_version: 4,
        from_status: 'active',
        to_status: 'active',
        observed_status: 'active',
        current_call_count: 2,
        error_code: null,
        note: null,
      },
    ],
  );
  assertNoLeak(JSON.stringify(steps), 'release logged steps');
});

test('2p. guarded rollback pause_resume success checks recorded and staging guards, uses same order and final rollback step', async () => {
  const run = makeDeps({
    storeOptions: { settings: settingsWith({ deployment_app_version: 3 }) },
  });
  const response = await createDeploymentReleaseHandler(run.deps)(
    makeHandlerRequest({
      body: {
        action: 'rollback',
        target_app_version: 2,
        strategy: 'pause_resume',
        confirm: true,
      },
    }),
  );
  const { body } = await readHandlerJson(response);
  assert.equal(response.status, 200);
  assert.deepEqual(body, {
    ok: true,
    action: 'rollback',
    strategy: 'pause_resume',
    from_app_version: 3,
    to_app_version: 2,
    current_call_count: 2,
    deployment: { id: 'dep/1', status: 'active', app_version: 2, name: 'staging' },
  });
  assert.deepEqual(storeMethodNames(run.storeCalls), [
    'getReleaseSettings',
    'getAgentVersion',
    'hasStagingTest',
    'getCurrentCallCount',
    'applyDeploymentStep',
    'applyDeploymentStep',
    'applyDeploymentStep',
    'applyDeploymentStep',
  ]);
  assert.deepEqual(run.storeCalls[1].args, [2]);
  assert.deepEqual(run.storeCalls[2].args, [2]);
  assert.deepEqual(run.sarvamCalls, [
    { method: 'setStatus', target: EXPECTED_TARGET, action: 'pause' },
    { method: 'updateVersion', target: EXPECTED_TARGET, appVersion: 2 },
    { method: 'setStatus', target: EXPECTED_TARGET, action: 'resume' },
  ]);
  const steps = appliedSteps(run.storeCalls);
  assert.equal(steps.length, 4);
  assert.deepEqual(
    steps.map((entry) => entry.step.step),
    ['pause', 'update_version', 'resume', 'rollback'],
  );
  for (const entry of steps) {
    assert.equal(entry.step.strategy, 'pause_resume');
    assert.equal(entry.step.current_call_count, 2);
    assertStepShape(entry.step);
  }
  assert.equal(steps[3].step.status, 'succeeded');
  // The rollback action step records the target version and observed version.
  assert.equal(steps[3].step.to_app_version, 2);
  assert.equal(steps[3].step.observed_app_version, 2);
});

test('2q. guarded rollback with unknown current app version runs recorded and staging guards and is not rejected as already_on_version', async () => {
  const run = makeDeps({
    storeOptions: { settings: settingsWith({ deployment_app_version: null }) },
  });
  const response = await createDeploymentReleaseHandler(run.deps)(
    makeHandlerRequest({
      body: { action: 'rollback', target_app_version: 3, confirm: true },
    }),
  );
  const { body } = await readHandlerJson(response);
  assert.equal(response.status, 200);
  assert.equal(body.from_app_version, null);
  assert.equal(body.to_app_version, 3);
  assert.equal(body.strategy, 'pause_resume');
  assert.deepEqual(storeMethodNames(run.storeCalls), [
    'getReleaseSettings',
    'getAgentVersion',
    'hasStagingTest',
    'getCurrentCallCount',
    'applyDeploymentStep',
    'applyDeploymentStep',
    'applyDeploymentStep',
    'applyDeploymentStep',
  ]);
  assert.deepEqual(run.storeCalls[1].args, [3]);
  assert.deepEqual(run.storeCalls[2].args, [3]);
  assert.deepEqual(run.sarvamCalls, [
    { method: 'setStatus', target: EXPECTED_TARGET, action: 'pause' },
    { method: 'updateVersion', target: EXPECTED_TARGET, appVersion: 3 },
    { method: 'setStatus', target: EXPECTED_TARGET, action: 'resume' },
  ]);
});

test('2r. active_patch runs only when operator-verified and updates version without pause/resume', async () => {
  const run = makeDeps({
    storeOptions: {
      settings: settingsWith({ active_version_patch_verified: true }),
    },
  });
  const response = await createDeploymentReleaseHandler(run.deps)(
    makeHandlerRequest({
      body: {
        action: 'release',
        target_app_version: 4,
        strategy: 'active_patch',
        confirm: true,
      },
    }),
  );
  const { text, body } = await readHandlerJson(response);
  assert.equal(response.status, 200);
  assert.deepEqual(body, {
    ok: true,
    action: 'release',
    strategy: 'active_patch',
    from_app_version: 3,
    to_app_version: 4,
    current_call_count: 2,
    deployment: { id: 'dep/1', status: 'active', app_version: 4, name: 'staging' },
  });
  assertNoLeak(text, 'active_patch response');
  assert.deepEqual(run.sarvamCalls, [
    { method: 'updateVersion', target: EXPECTED_TARGET, appVersion: 4 },
  ]);
  const steps = appliedSteps(run.storeCalls);
  assert.equal(steps.length, 2);
  assert.deepEqual(
    steps.map((entry) => entry.step.step),
    ['update_version', 'release'],
  );
  for (const entry of steps) {
    assert.equal(entry.actor, ACTOR_ID);
    assert.equal(entry.step.strategy, 'active_patch');
    assert.equal(entry.step.status, 'succeeded');
    assert.equal(entry.step.from_app_version, 3);
    assert.equal(entry.step.to_app_version, 4);
    assert.equal(entry.step.observed_app_version, 4);
    assert.equal(entry.step.current_call_count, 2);
    assert.equal(entry.step.error_code, null);
    assertStepShape(entry.step);
  }
});

test('2s. active_patch failure logs update and action failures and returns 502 with no pause calls', async () => {
  const run = makeDeps({
    storeOptions: { settings: settingsWith({ active_version_patch_verified: true }) },
    sarvamOptions: { updateVersion: { ok: false, error: 'provider_error' } },
  });
  const response = await createDeploymentReleaseHandler(run.deps)(
    makeHandlerRequest({
      body: {
        action: 'release',
        target_app_version: 4,
        strategy: 'active_patch',
        confirm: true,
      },
    }),
  );
  const { text, body } = await readHandlerJson(response);
  assert.equal(response.status, 502);
  assert.deepEqual(body, { ok: false, error: 'provider_error' });
  assertNoLeak(text, 'active_patch failure');
  assert.deepEqual(run.sarvamCalls, [
    { method: 'updateVersion', target: EXPECTED_TARGET, appVersion: 4 },
  ]);
  const steps = appliedSteps(run.storeCalls);
  assert.equal(steps.length, 2);
  assert.deepEqual(
    steps.map((entry) => entry.step.step),
    ['update_version', 'release'],
  );
  for (const entry of steps) {
    assert.equal(entry.step.status, 'failed');
    assert.equal(entry.step.strategy, 'active_patch');
    assert.equal(entry.step.error_code, 'update_failed');
    assert.equal(entry.step.observed_app_version, null);
    assertStepShape(entry.step);
  }
});

test('2t. pause_resume pause failure logs pause + action failed, never updates version, returns 502', async () => {
  const run = makeDeps({
    sarvamOptions: {
      setStatus: () => {
        throw new Error('provider boom ' + HANDLER_KEY);
      },
    },
  });
  const response = await createDeploymentReleaseHandler(run.deps)(
    makeHandlerRequest({
      body: { action: 'release', target_app_version: 4, confirm: true },
    }),
  );
  const { text, body } = await readHandlerJson(response);
  assert.equal(response.status, 502);
  assert.deepEqual(body, { ok: false, error: 'provider_error' });
  assertNoLeak(text, 'pause failure release');
  assert.deepEqual(run.sarvamCalls, [
    { method: 'setStatus', target: EXPECTED_TARGET, action: 'pause' },
  ]);
  const steps = appliedSteps(run.storeCalls);
  assert.equal(steps.length, 2);
  assertStepShape(steps[0].step);
  assertStepShape(steps[1].step);
  assert.equal(steps[0].step.step, 'pause');
  assert.equal(steps[0].step.status, 'failed');
  assert.equal(steps[0].step.error_code, 'pause_failed');
  assert.equal(steps[0].step.strategy, 'pause_resume');
  assert.equal(steps[1].step.step, 'release');
  assert.equal(steps[1].step.status, 'failed');
  assert.equal(steps[1].step.error_code, 'pause_failed');
  assert.equal(steps[1].step.to_app_version, 4);
});

test('2u. pause_resume update failure attempts recovery resume and logs resume outcome + failed action', async () => {
  // Recovery resume succeeds: action error_code update_failed.
  const recoverRun = makeDeps({
    sarvamOptions: { updateVersion: { ok: false, error: 'provider_error' } },
  });
  const recoverResponse = await createDeploymentReleaseHandler(recoverRun.deps)(
    makeHandlerRequest({
      body: { action: 'release', target_app_version: 4, confirm: true },
    }),
  );
  const recoverParsed = await readHandlerJson(recoverResponse);
  assert.equal(recoverResponse.status, 502);
  assert.deepEqual(recoverParsed.body, { ok: false, error: 'provider_error' });
  assertNoLeak(recoverParsed.text, 'update failure recover run');
  assert.deepEqual(recoverRun.sarvamCalls, [
    { method: 'setStatus', target: EXPECTED_TARGET, action: 'pause' },
    { method: 'updateVersion', target: EXPECTED_TARGET, appVersion: 4 },
    { method: 'setStatus', target: EXPECTED_TARGET, action: 'resume' },
  ]);
  const recoverSteps = appliedSteps(recoverRun.storeCalls);
  assert.deepEqual(
    recoverSteps.map((entry) => [
      entry.step.step,
      entry.step.status,
      entry.step.error_code,
    ]),
    [
      ['pause', 'succeeded', null],
      ['update_version', 'failed', 'update_failed'],
      ['resume', 'succeeded', null],
      ['release', 'failed', 'update_failed'],
    ],
  );
  for (const entry of recoverSteps) assertStepShape(entry.step);
  assert.equal(recoverSteps[2].step.to_app_version, null);
  assert.equal(recoverSteps[2].step.to_status, 'active');
  assert.equal(recoverSteps[2].step.from_status, 'paused');

  // Recovery resume also fails: action error_code update_and_resume_failed.
  const bothFailRun = makeDeps({
    sarvamOptions: {
      updateVersion: { ok: false, error: 'provider_error' },
      setStatus: (target, action) => {
        if (action === 'pause') {
          return {
            ok: true,
            summary: { deployment_id: 'dep/1', status: 'paused', app_version: 3, name: 'staging' },
          };
        }
        return { ok: false, error: 'provider_error' };
      },
    },
  });
  const bothFailResponse = await createDeploymentReleaseHandler(bothFailRun.deps)(
    makeHandlerRequest({
      body: { action: 'release', target_app_version: 4, confirm: true },
    }),
  );
  const bothFailParsed = await readHandlerJson(bothFailResponse);
  assert.equal(bothFailResponse.status, 502);
  assert.deepEqual(bothFailParsed.body, { ok: false, error: 'provider_error' });
  assert.deepEqual(bothFailRun.sarvamCalls, [
    { method: 'setStatus', target: EXPECTED_TARGET, action: 'pause' },
    { method: 'updateVersion', target: EXPECTED_TARGET, appVersion: 4 },
    { method: 'setStatus', target: EXPECTED_TARGET, action: 'resume' },
  ]);
  const bothFailSteps = appliedSteps(bothFailRun.storeCalls);
  assert.deepEqual(
    bothFailSteps.map((entry) => [
      entry.step.step,
      entry.step.status,
      entry.step.error_code,
    ]),
    [
      ['pause', 'succeeded', null],
      ['update_version', 'failed', 'update_failed'],
      ['resume', 'failed', 'resume_failed'],
      ['release', 'failed', 'update_and_resume_failed'],
    ],
  );
  for (const entry of bothFailSteps) assertStepShape(entry.step);
});

test('2v. pause_resume resume failure after update success logs resume + action failed and returns 502', async () => {
  const run = makeDeps({
    sarvamOptions: {
      setStatus: (target, action) => {
        if (action === 'pause') {
          return {
            ok: true,
            summary: { deployment_id: 'dep/1', status: 'paused', app_version: 3, name: 'staging' },
          };
        }
        return { ok: false, error: 'provider_error' };
      },
    },
  });
  const response = await createDeploymentReleaseHandler(run.deps)(
    makeHandlerRequest({
      body: { action: 'release', target_app_version: 4, confirm: true },
    }),
  );
  const { text, body } = await readHandlerJson(response);
  assert.equal(response.status, 502);
  assert.deepEqual(body, { ok: false, error: 'provider_error' });
  assertNoLeak(text, 'resume failure release');
  assert.deepEqual(run.sarvamCalls, [
    { method: 'setStatus', target: EXPECTED_TARGET, action: 'pause' },
    { method: 'updateVersion', target: EXPECTED_TARGET, appVersion: 4 },
    { method: 'setStatus', target: EXPECTED_TARGET, action: 'resume' },
  ]);
  const steps = appliedSteps(run.storeCalls);
  assert.deepEqual(
    steps.map((entry) => [entry.step.step, entry.step.status, entry.step.error_code]),
    [
      ['pause', 'succeeded', null],
      ['update_version', 'succeeded', null],
      ['resume', 'failed', 'resume_failed'],
      ['release', 'failed', 'resume_failed'],
    ],
  );
  for (const entry of steps) assertStepShape(entry.step);
  assert.equal(steps[1].step.to_app_version, 4);
  assert.equal(steps[1].step.observed_app_version, 4);
});

test('2w. release pause-log failures map safely and attempt recovery resume without updating the version', async () => {
  const cases = [
    {
      label: 'step invalid_payload',
      apply: { ok: false, error: 'invalid_payload' },
      status: 400,
      error: 'invalid_payload',
    },
    {
      label: 'step ok false data',
      apply: { ok: true, data: { ok: false } },
      status: 500,
      error: 'invalid_response',
    },
    {
      label: 'step invalid data',
      apply: { ok: true, data: [] },
      status: 500,
      error: 'invalid_response',
    },
    {
      label: 'step result bad',
      apply: 'bad',
      status: 500,
      error: 'invalid_response',
    },
    {
      label: 'step throw',
      apply: () => {
        throw new Error('step boom ' + HANDLER_TOKEN + ' ' + HANDLER_KEY);
      },
      status: 500,
      error: 'internal_error',
    },
  ];
  for (const testCase of cases) {
    const run = makeDeps({ storeOptions: { applyDeploymentStep: testCase.apply } });
    const response = await createDeploymentReleaseHandler(run.deps)(
      makeHandlerRequest({
        body: { action: 'release', target_app_version: 4, confirm: true },
      }),
    );
    const { text, body } = await readHandlerJson(response);
    assert.equal(response.status, testCase.status, testCase.label);
    assert.deepEqual(body, { ok: false, error: testCase.error }, testCase.label);
    assertNoLeak(text, testCase.label);
    assert.deepEqual(
      run.sarvamCalls,
      [
        { method: 'setStatus', target: EXPECTED_TARGET, action: 'pause' },
        { method: 'setStatus', target: EXPECTED_TARGET, action: 'resume' },
      ],
      testCase.label + ' attempts recovery resume after failed pause log without update',
    );
    const steps = appliedSteps(run.storeCalls);
    assert.deepEqual(
      steps.map((entry) => [entry.step.step, entry.step.status]),
      [
        ['pause', 'succeeded'],
        ['resume', 'succeeded'],
      ],
      testCase.label + ' logs pause succeeded and best-effort recovery resume attempts',
    );
    for (const entry of steps) assertStepShape(entry.step);
  }
});

test('2x. pause_resume audit-write failures attempt recovery resume and preserve original error responses', async () => {
  function makeApplyStep(behaviors) {
    let index = 0;
    return (actor, step) => {
      const behavior = behaviors[index];
      index += 1;
      if (behavior === 'fail_invalid_payload') return { ok: false, error: 'invalid_payload' };
      void actor;
      return {
        ok: true,
        data: {
          ok: true,
          step: step.step,
          status: step.status,
          deployment: {
            status: 'active',
            app_version: 4,
            synced_at: '2026-12-20T10:00:00.000Z',
          },
        },
      };
    };
  }

  // (a) pause-log fails once but the recovery resume log succeeds.
  const pauseLogRun = makeDeps({
    storeOptions: {
      applyDeploymentStep: makeApplyStep(['fail_invalid_payload', 'ok']),
    },
  });
  const pauseLogResponse = await createDeploymentReleaseHandler(pauseLogRun.deps)(
    makeHandlerRequest({
      body: { action: 'release', target_app_version: 4, confirm: true },
    }),
  );
  const pauseLogParsed = await readHandlerJson(pauseLogResponse);
  assert.equal(pauseLogResponse.status, 400);
  assert.deepEqual(pauseLogParsed.body, { ok: false, error: 'invalid_payload' });
  assertNoLeak(pauseLogParsed.text, 'pause log failure recovery');
  assert.deepEqual(pauseLogRun.sarvamCalls, [
    { method: 'setStatus', target: EXPECTED_TARGET, action: 'pause' },
    { method: 'setStatus', target: EXPECTED_TARGET, action: 'resume' },
  ]);
  const pauseLogSteps = appliedSteps(pauseLogRun.storeCalls);
  assert.deepEqual(
    pauseLogSteps.map((entry) => [entry.step.step, entry.step.status]),
    [
      ['pause', 'succeeded'],
      ['resume', 'succeeded'],
    ],
  );
  for (const entry of pauseLogSteps) assertStepShape(entry.step);
  assert.equal(pauseLogSteps[1].step.strategy, 'pause_resume');
  assert.equal(pauseLogSteps[1].step.from_status, 'paused');
  assert.equal(pauseLogSteps[1].step.to_status, 'active');
  assert.equal(pauseLogSteps[1].step.observed_status, 'active');
  assert.equal(pauseLogSteps[1].step.error_code, null);

  // (b) update-version success log fails after pause + update succeeded.
  const updateLogRun = makeDeps({
    storeOptions: {
      applyDeploymentStep: makeApplyStep(['ok', 'fail_invalid_payload', 'ok']),
    },
  });
  const updateLogResponse = await createDeploymentReleaseHandler(updateLogRun.deps)(
    makeHandlerRequest({
      body: { action: 'release', target_app_version: 4, confirm: true },
    }),
  );
  const updateLogParsed = await readHandlerJson(updateLogResponse);
  assert.equal(updateLogResponse.status, 400);
  assert.deepEqual(updateLogParsed.body, { ok: false, error: 'invalid_payload' });
  assertNoLeak(updateLogParsed.text, 'update log failure recovery');
  assert.deepEqual(updateLogRun.sarvamCalls, [
    { method: 'setStatus', target: EXPECTED_TARGET, action: 'pause' },
    { method: 'updateVersion', target: EXPECTED_TARGET, appVersion: 4 },
    { method: 'setStatus', target: EXPECTED_TARGET, action: 'resume' },
  ]);
  const updateLogSteps = appliedSteps(updateLogRun.storeCalls);
  assert.deepEqual(
    updateLogSteps.map((entry) => [entry.step.step, entry.step.status]),
    [
      ['pause', 'succeeded'],
      ['update_version', 'succeeded'],
      ['resume', 'succeeded'],
    ],
  );
  for (const entry of updateLogSteps) assertStepShape(entry.step);
  assert.equal(updateLogSteps[1].step.to_app_version, 4);
  assert.equal(updateLogSteps[1].step.observed_app_version, 4);
  assert.equal(updateLogSteps[2].step.from_status, 'paused');
  assert.equal(updateLogSteps[2].step.to_status, 'active');
  assert.equal(updateLogSteps[2].step.observed_app_version, 4);
  assert.equal(updateLogSteps[2].step.observed_status, 'active');
  assert.equal(updateLogSteps[2].step.error_code, null);

  // (c) provider update failure with failed-step log failure still resumes.
  const updateFailRun = makeDeps({
    sarvamOptions: { updateVersion: { ok: false, error: 'provider_error' } },
    storeOptions: {
      applyDeploymentStep: makeApplyStep(['ok', 'fail_invalid_payload', 'ok', 'ok']),
    },
  });
  const updateFailResponse = await createDeploymentReleaseHandler(updateFailRun.deps)(
    makeHandlerRequest({
      body: { action: 'release', target_app_version: 4, confirm: true },
    }),
  );
  const updateFailParsed = await readHandlerJson(updateFailResponse);
  assert.equal(updateFailResponse.status, 400);
  assert.deepEqual(updateFailParsed.body, { ok: false, error: 'invalid_payload' });
  assertNoLeak(updateFailParsed.text, 'update provider failure with failed log');
  assert.deepEqual(updateFailRun.sarvamCalls, [
    { method: 'setStatus', target: EXPECTED_TARGET, action: 'pause' },
    { method: 'updateVersion', target: EXPECTED_TARGET, appVersion: 4 },
    { method: 'setStatus', target: EXPECTED_TARGET, action: 'resume' },
  ]);
  const updateFailSteps = appliedSteps(updateFailRun.storeCalls);
  assert.deepEqual(
    updateFailSteps.map((entry) => [entry.step.step, entry.step.status]),
    [
      ['pause', 'succeeded'],
      ['update_version', 'failed'],
      ['resume', 'succeeded'],
      ['release', 'failed'],
    ],
  );
  for (const entry of updateFailSteps) assertStepShape(entry.step);
  assert.equal(updateFailSteps[3].step.error_code, 'update_failed');
});

// ---------------------------------------------------------------------------
// Task 3: thin Deno entries (deployment-sync/pause/resume/release)
// ---------------------------------------------------------------------------

const ENTRY_DEFS = [
  {
    file: 'supabase/functions/deployment-sync/index.ts',
    name: 'deployment-sync',
    handlerName: 'createDeploymentSyncHandler',
  },
  {
    file: 'supabase/functions/deployment-pause/index.ts',
    name: 'deployment-pause',
    handlerName: 'createDeploymentPauseHandler',
  },
  {
    file: 'supabase/functions/deployment-resume/index.ts',
    name: 'deployment-resume',
    handlerName: 'createDeploymentResumeHandler',
  },
  {
    file: 'supabase/functions/deployment-release/index.ts',
    name: 'deployment-release',
    handlerName: 'createDeploymentReleaseHandler',
  },
];

const ALL_ENTRY_HANDLER_NAMES = ENTRY_DEFS.map((entry) => entry.handlerName);

function entryEnvReads(source) {
  return [...source.matchAll(/Deno\.env\.get\('([^']+)'\)/g)]
    .map((match) => match[1])
    .sort();
}

test('3a. all four deployment entries exist, pin supabase-js 2.120.1 and import their own handler plus shared adapters/port', () => {
  for (const entry of ENTRY_DEFS) {
    assert.ok(existsSync(path.join(root, entry.file)), `${entry.name} entry must exist`);
    const source = read(entry.file);

    assert.ok(
      source.includes("import { createClient } from 'npm:@supabase/supabase-js@2.120.1';"),
      `${entry.name} imports pinned createClient`,
    );
    const versions = [...source.matchAll(/npm:@supabase\/supabase-js@([^']+)/g)].map(
      (match) => match[1],
    );
    assert.deepEqual(versions, ['2.120.1'], `${entry.name} imports only the pinned version`);
    assert.ok(!/supabase-js@3/.test(source), `${entry.name} must not use supabase-js v3`);
    assert.ok(
      !/npm:@supabase\/supabase-js@[^'\s]*next/.test(source),
      `${entry.name} must not use a pre-release next supabase-js`,
    );

    assert.ok(
      source.includes(
        "import { createSupabaseDashboardAuth } from '../_shared/dashboard-auth-supabase.ts';",
      ),
      `${entry.name} imports createSupabaseDashboardAuth`,
    );
    assert.ok(
      source.includes(
        "import { createSupabaseAdminStore } from '../_shared/admin-store-supabase.ts';",
      ),
      `${entry.name} imports createSupabaseAdminStore`,
    );
    assert.ok(
      source.includes(
        "import { createSarvamDeploymentPort } from '../_shared/deployment-sarvam.ts';",
      ),
      `${entry.name} imports createSarvamDeploymentPort`,
    );
    assert.ok(
      source.includes(
        `import { ${entry.handlerName} } from '../_shared/deployment-handlers.ts';`,
      ),
      `${entry.name} imports ${entry.handlerName}`,
    );

    for (const other of ALL_ENTRY_HANDLER_NAMES) {
      if (other === entry.handlerName) continue;
      assert.ok(!source.includes(other), `${entry.name} must not reference ${other}`);
    }
  }
});

test('3b. entry env reads are exactly SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and SARVAM_API_KEY via Deno.env.get', () => {
  const forbiddenEnvNames = [
    'TOOL_SECRET',
    'CRON_SECRET',
    'SARVAM_WEBHOOK_SIGNING_SECRET',
    'SUPABASE_ANON_KEY',
    'NEXT_PUBLIC_',
    'START_HOOK_MODE',
    'TICKET_TOOL_MODE',
    '.env.local',
    'api_key',
  ];
  for (const entry of ENTRY_DEFS) {
    const source = read(entry.file);
    assert.deepEqual(
      entryEnvReads(source),
      ['SARVAM_API_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_URL'],
      `${entry.name} reads only the three allowed env names`,
    );
    assert.equal(
      (source.match(/Deno\.env\b/g) ?? []).length,
      3,
      `${entry.name} has exactly three Deno.env accesses`,
    );
    for (const envName of ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SARVAM_API_KEY']) {
      assert.ok(
        source.includes(`Deno.env.get('${envName}')`),
        `${entry.name} reads ${envName}`,
      );
    }
    assert.ok(
      source.includes("const supabaseUrl = Deno.env.get('SUPABASE_URL');"),
      `${entry.name} reads SUPABASE_URL into supabaseUrl`,
    );
    assert.ok(
      source.includes("const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');"),
      `${entry.name} reads SUPABASE_SERVICE_ROLE_KEY into serviceRoleKey`,
    );
    assert.ok(
      source.includes("const sarvamApiKey = Deno.env.get('SARVAM_API_KEY');"),
      `${entry.name} reads SARVAM_API_KEY into sarvamApiKey`,
    );
    for (const forbidden of forbiddenEnvNames) {
      assert.ok(!source.includes(forbidden), `${entry.name} must not mention ${forbidden}`);
    }
  }
});

test('3c. entries stay thin and secret-free: no console/fetch/process.env/direct access/secret literals/interpolation', () => {
  const forbiddenPatterns = [
    'console.',
    'process.env',
    'fetch(',
    'globalThis.fetch',
    'verifyJwt',
    'supabase.auth.getUser',
    '.from(',
    '.rpc(',
    '.env.local',
    'require(',
    'import(',
    'JSON.parse',
    'request.json',
    'readJsonBody',
    'node:',
    'Deno.readTextFile',
    'Deno.env.set',
    'new Request(',
    'new Response(',
    '${',
  ];
  for (const entry of ENTRY_DEFS) {
    const source = read(entry.file);
    for (const forbidden of forbiddenPatterns) {
      if (forbidden === 'new Response(') continue;
      assert.ok(
        !source.includes(forbidden),
        `${entry.name} must not contain ${forbidden}`,
      );
    }
    assert.equal(
      (source.match(/new Response\(/g) ?? []).length,
      1,
      `${entry.name} has one Response construction (the misconfigured guard)`,
    );
    assert.equal(
      (source.match(/createClient\(/g) ?? []).length,
      1,
      `${entry.name} creates the client once`,
    );
    assert.equal(
      (source.match(/createSarvamDeploymentPort\(/g) ?? []).length,
      1,
      `${entry.name} creates the deployment port once`,
    );
    assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source), `${entry.name} no sk_ literal`);
    assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source), `${entry.name} no whsec_ literal`);
    assert.ok(
      !/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source),
      `${entry.name} no bearer token literal`,
    );
  }
});

test('3d. misconfigured guard is constant, OPTIONS-aware with CORS headers, non-interpolated and wired to Deno.serve', () => {
  for (const entry of ENTRY_DEFS) {
    const source = read(entry.file);
    assert.ok(
      source.includes("JSON.stringify({ ok: false, error: 'server_misconfigured' })"),
      `${entry.name} guard returns the constant misconfigured body`,
    );
    assert.ok(source.includes('status: 500'), `${entry.name} guard uses status 500`);
    assert.ok(source.includes('status: 204'), `${entry.name} guard returns 204 for OPTIONS`);
    assert.ok(
      source.includes('Deno.serve((req) => misconfiguredResponse(req))'),
      `${entry.name} serves the constant guard when misconfigured`,
    );
    assert.ok(
      source.includes('Deno.serve((req) => handler(req))'),
      `${entry.name} delegates requests to the handler`,
    );
    assert.ok(source.includes("req.method === 'OPTIONS'"), `${entry.name} guard handles OPTIONS`);
    assert.ok(
      source.includes("'access-control-allow-origin': '*'"),
      `${entry.name} guard sets allow-origin`,
    );
    assert.ok(
      source.includes("'access-control-allow-methods': 'POST, OPTIONS'"),
      `${entry.name} guard sets allow-methods`,
    );
    assert.ok(
      source.includes("'access-control-allow-headers': 'authorization, apikey, content-type'"),
      `${entry.name} guard sets allow-headers`,
    );

    const guardLine = source
      .split(/\r?\n/)
      .find((line) => line.includes("error: 'server_misconfigured'"));
    assert.ok(guardLine, `${entry.name} guard line exists`);
    for (const envValueName of ['supabaseUrl', 'serviceRoleKey', 'sarvamApiKey']) {
      assert.ok(
        !guardLine.includes(envValueName),
        `${entry.name} guard line must not reference ${envValueName}`,
      );
    }
    const responseLine = source
      .split(/\r?\n/)
      .find((line) => line.includes('new Response('));
    assert.ok(responseLine, `${entry.name} response line exists`);
    for (const envValueName of ['supabaseUrl', 'serviceRoleKey', 'sarvamApiKey']) {
      assert.ok(
        !responseLine.includes(envValueName),
        `${entry.name} response line must not reference ${envValueName}`,
      );
    }
  }
});

test('3e. entry comments document route, requirements, auth, secrets names only and guarded release/active-PATCH gating', () => {
  for (const entry of ENTRY_DEFS) {
    const source = read(entry.file);
    const normalised = source.replace(/[*\s]+/g, ' ').toLowerCase();
    assert.ok(source.includes('--no-verify-jwt'), `${entry.name} documents --no-verify-jwt`);
    assert.ok(source.includes('Authorization'), `${entry.name} documents Authorization header`);
    assert.ok(source.includes('Bearer'), `${entry.name} documents Bearer token`);
    assert.ok(source.includes('active profile'), `${entry.name} documents active profile check`);
    assert.ok(source.includes('getUser'), `${entry.name} documents Supabase Auth getUser`);
    assert.ok(
      source.includes(`Route: POST /functions/v1/${entry.name}`),
      `${entry.name} documents its route`,
    );
    assert.ok(
      source.includes('invokeDashboardFunction'),
      `${entry.name} documents the browser invoke helper`,
    );
    assert.ok(source.includes('publishable apikey'), `${entry.name} documents apikey header`);
    assert.ok(
      source.includes('handler-side'),
      `${entry.name} documents handler-side verification`,
    );
    for (const requirement of ['KNOW-04', 'OPS-02', 'UI-10']) {
      assert.ok(
        source.includes(requirement),
        `${entry.name} links requirement ${requirement}`,
      );
    }
    for (const term of [
      'guarded release/rollback',
      'pause -> update -> resume',
      'active_version_patch_verified',
      'active patch',
      'procedural operator gate',
    ]) {
      assert.ok(
        normalised.includes(term),
        `${entry.name} documents guarded release term ${term}`,
      );
    }
    assert.ok(
      normalised.includes('never logged, echoed, interpolated'),
      `${entry.name} documents secret values are never logged or interpolated`,
    );
  }
});

test('3f. entries wire pinned client, adapters, deployment port and matching handler with disabled session persistence', () => {
  for (const entry of ENTRY_DEFS) {
    const source = read(entry.file);
    for (const guardCheck of [
      "typeof supabaseUrl !== 'string'",
      'supabaseUrl.trim().length === 0',
      "typeof serviceRoleKey !== 'string'",
      'serviceRoleKey.trim().length === 0',
      "typeof sarvamApiKey !== 'string'",
      'sarvamApiKey.trim().length === 0',
    ]) {
      assert.ok(source.includes(guardCheck), `${entry.name} guard checks ${guardCheck}`);
    }
    assert.ok(
      source.includes('createClient(supabaseUrl, serviceRoleKey, {'),
      `${entry.name} creates the service client from env names only`,
    );
    assert.ok(source.includes('persistSession: false'), `${entry.name} disables session persistence`);
    assert.ok(
      source.includes('autoRefreshToken: false'),
      `${entry.name} disables auto refresh`,
    );
    assert.ok(
      source.includes('createSarvamDeploymentPort({ apiKey: sarvamApiKey })'),
      `${entry.name} creates the Sarvam deployment port with the server-side key`,
    );
    assert.ok(
      source.includes(`const handler = ${entry.handlerName}({`),
      `${entry.name} creates its matching handler with injected adapters`,
    );
    assert.ok(
      source.includes('auth: createSupabaseDashboardAuth(client)'),
      `${entry.name} wires the Supabase auth adapter`,
    );
    assert.ok(
      source.includes('store: createSupabaseAdminStore(client)'),
      `${entry.name} wires the Supabase admin store adapter`,
    );
    assert.ok(source.includes('    sarvam,'), `${entry.name} injects the deployment port into the handler`);
  }
});
