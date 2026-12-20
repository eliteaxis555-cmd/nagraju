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
