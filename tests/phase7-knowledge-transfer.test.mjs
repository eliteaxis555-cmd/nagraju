// Zero-dependency tests for the additive Phase 7 knowledge-publish transfer
// config wiring (FOLLOW-01, KNOW-02, KNOW-03, T-7-20).
// Run with: node --test tests/phase7-knowledge-transfer.test.mjs
//
// Real createKnowledgePublishHandler with fake auth/store/transfer store
// adapters, Request/Response and synthetic rows only; no network, database,
// credentials or env-file reads.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createKnowledgePublishHandler } from '../supabase/functions/_shared/knowledge-publish-handler.ts';
import { buildKnowledgeBlock } from '../supabase/functions/_shared/knowledge-block.ts';
import {
  buildTransferConfig,
  formatTransferHours,
} from '../supabase/functions/_shared/transfer-gate.ts';
import { createSupabaseTransferStore } from '../supabase/functions/_shared/transfer-store-supabase.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const HANDLER_PATH = 'supabase/functions/_shared/knowledge-publish-handler.ts';
const ENTRY_PATH = 'supabase/functions/knowledge-publish/index.ts';

const TOKEN = 'tok-synthetic-knowledge-transfer-1';
const USER_ID = '00000000-0000-4000-8000-000000000901';
const PUBLICATION_ID = 51;
const TEST_PHONE = '+919000000111';
const TRANSFER_NUMBER = '+919000000123';
const TRANSFER_NUMBER_DISPLAY = '+91 90000 00123';

const TRANSFER_SETTINGS = {
  transfer_enabled: true,
  transfer_number: TRANSFER_NUMBER,
  transfer_start: '09:00',
  transfer_end: '18:00',
  transfer_days: [1, 2, 3, 4, 5],
};
const EXPECTED_TRANSFER = buildTransferConfig(TRANSFER_SETTINGS);
const EXPECTED_HOURS = formatTransferHours(TRANSFER_SETTINGS);

const DEFAULT_PUBLICATION = {
  id: PUBLICATION_ID,
  catalog_version: 8,
  created_at: '2026-12-20T00:00:00.000Z',
  apply_method: null,
  applied_app_id: null,
  applied_agent_version: null,
  applied_at: null,
  staging_tested_at: null,
  staging_tested_note: null,
  note: 'Synthetic publish note',
};

const PREVIEW_KEYS = [
  'catalog_version',
  'confirmed_only',
  'excluded',
  'included',
  'knowledge_text',
  'ok',
  'out_of_date',
  'preview',
  'published_catalog_version',
  'warnings',
];
const PUBLISH_KEYS = [
  'changed',
  'excluded',
  'included',
  'knowledge_text',
  'ok',
  'preview',
  'publication',
  'warnings',
];

function fixtureDataset(settingsOverrides = {}) {
  return {
    branches: [
      {
        code: 'synth_main',
        name: 'Synthetic Main Branch',
        sells: ['switches'],
        phone_e164: TEST_PHONE,
        address: 'Synthetic Address One',
        landmark: 'Synthetic Landmark One',
        hours: '9 AM to 6 PM',
        is_head_office: true,
        needs_confirmation: false,
        active: true,
        sort: 1,
      },
    ],
    catalog_items: [
      {
        category: 'switches',
        brand: 'Synthetic Switch',
        series: 'Alpha',
        price: 125.5,
        price_unit: 'per piece',
        price_approx: false,
        pack_sizes: null,
        recommended: false,
        on_request: false,
        notes: null,
        needs_confirmation: false,
        active: true,
      },
    ],
    business_hours: [
      { day_of_week: 1, open_time: '09:00', close_time: '18:00', closed: false },
    ],
    holidays: [],
    settings: {
      catalog_version: 8,
      published_catalog_version: 7,
      languages: ['Telugu'],
      transfer_enabled: true,
      start_hook_mode: 'off',
      timezone: 'Asia/Kolkata',
      ...settingsOverrides,
    },
  };
}

function generatorInputFromDataset(dataset, transfer) {
  const settings = dataset && dataset.settings ? dataset.settings : {};
  return {
    branches: dataset && dataset.branches ? dataset.branches : [],
    catalog_items: dataset && dataset.catalog_items ? dataset.catalog_items : [],
    business_hours: dataset && dataset.business_hours ? dataset.business_hours : [],
    holidays: dataset && dataset.holidays ? dataset.holidays : [],
    settings: {
      catalog_version: settings.catalog_version,
      languages: settings.languages,
      transfer_enabled: settings.transfer_enabled,
      start_hook_mode: settings.start_hook_mode,
      timezone: settings.timezone,
    },
    transfer,
  };
}

function makeAuth() {
  const calls = [];
  const profile = { id: USER_ID, role: 'admin', active: true, full_name: 'Synthetic Admin' };
  return {
    calls,
    async verifyAccessToken(token) {
      calls.push({ op: 'verifyAccessToken', token });
      return { id: profile.id };
    },
    async loadProfile(userId) {
      calls.push({ op: 'loadProfile', userId });
      return profile;
    },
  };
}

function makeStore(overrides = {}) {
  const calls = [];
  const store = {
    async getKnowledgeDataset(...args) {
      calls.push({ method: 'getKnowledgeDataset', args });
      if (overrides.getKnowledgeDataset instanceof Error) throw overrides.getKnowledgeDataset;
      if (typeof overrides.getKnowledgeDataset === 'function') {
        return overrides.getKnowledgeDataset(...args);
      }
      if (overrides.getKnowledgeDataset !== undefined) return overrides.getKnowledgeDataset;
      return { ok: true, dataset: fixtureDataset() };
    },
    async publishKnowledgeBlock(...args) {
      calls.push({ method: 'publishKnowledgeBlock', args });
      if (overrides.publishKnowledgeBlock instanceof Error) {
        throw overrides.publishKnowledgeBlock;
      }
      if (typeof overrides.publishKnowledgeBlock === 'function') {
        return overrides.publishKnowledgeBlock(...args);
      }
      if (overrides.publishKnowledgeBlock !== undefined) return overrides.publishKnowledgeBlock;
      return {
        ok: true,
        data: {
          ok: true,
          changed: true,
          publication: { ...DEFAULT_PUBLICATION },
        },
      };
    },
    async recordKnowledgeApplied(...args) {
      calls.push({ method: 'recordKnowledgeApplied', args });
      return { ok: true, data: { ok: true, changed: true } };
    },
    async markKnowledgeStagingTested(...args) {
      calls.push({ method: 'markKnowledgeStagingTested', args });
      return { ok: true, data: { ok: true, changed: true } };
    },
    async getAgentAppId(...args) {
      calls.push({ method: 'getAgentAppId', args });
      return { ok: true, app_id: 'synthetic-agent-app' };
    },
  };
  return { store, calls };
}

function makeTransferStore(options = {}) {
  const calls = [];
  const transferStore = {
    async getTransferConfig() {
      calls.push({ method: 'getTransferConfig', args: [] });
      if (options.throws) {
        throw new Error(
          'transfer store boom ' + TOKEN + ' ' + TEST_PHONE + ' Synthetic Main Branch',
        );
      }
      if (typeof options.result === 'function') return options.result();
      if (options.result !== undefined) return options.result;
      return { ok: true, transfer: { ...EXPECTED_TRANSFER } };
    },
  };
  return { transferStore, calls };
}

function makeRequest({ body, method = 'POST', headers } = {}) {
  const finalHeaders =
    headers !== undefined
      ? headers
      : { authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json' };
  const init = { method, headers: finalHeaders };
  if (method !== 'GET' && method !== 'HEAD' && body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  return new Request('https://example.test/functions/v1/knowledge-publish', init);
}

async function readJson(response) {
  const text = await response.text();
  return { text, body: JSON.parse(text) };
}

function makeHandler({ auth, store, transferStore } = {}) {
  const deps = { auth, store };
  if (transferStore !== undefined) deps.transferStore = transferStore;
  return createKnowledgePublishHandler(deps);
}

// ---------------------------------------------------------------------------
// Static source assertions
// ---------------------------------------------------------------------------

test('1. knowledge-publish handler accepts optional transferStore additively without network/logging/env', () => {
  assert.ok(existsSync(path.join(root, HANDLER_PATH)), 'handler must exist');
  const source = read(HANDLER_PATH);

  for (const forbidden of [
    'node:',
    'process.env',
    'Deno.env',
    'fetch(',
    'console.',
    'enum ',
    'namespace ',
    '.from(',
    '.rpc(',
    '.insert(',
    '.update(',
    '.delete(',
    '.upsert(',
    'Deno.serve',
    'getUser',
    'writeFile',
    'require(',
    'SARVAM',
    'api_key',
    'mcp.sarvam.ai',
    'api.sarvam.ai',
    'sk_',
    'whsec_',
  ]) {
    assert.ok(!source.includes(forbidden), 'handler must not contain ' + forbidden);
  }
  assert.ok(!source.includes('${'), 'handler must not use string interpolation');
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source), 'no bearer literal');

  assert.ok(source.includes('KnowledgeTransferStore'), 'declares optional transfer store port');
  assert.ok(source.includes('transferStore?:'), 'transferStore dependency is optional');
  assert.ok(source.includes('getTransferConfig()'), 'reads transfer config via store port');
  assert.ok(source.includes('transferStore?: KnowledgeTransferStore'), 'loadContext accepts optional transfer store');
  assert.ok(source.includes('preflightResponse([\'POST\'])'), 'OPTIONS preflight preserved');
  assert.ok(source.includes("roles: ['admin', 'manager']"), 'admin/manager role restriction preserved');
  assert.ok(source.includes("from './knowledge-block.ts'"), 'imports knowledge-block generator');
  assert.ok(source.includes('buildKnowledgeBlock('), 'uses buildKnowledgeBlock');
  assert.ok(source.includes('export function createKnowledgePublishHandler('), 'exports factory');
});

test('2. knowledge-publish entry additively wires createSupabaseTransferStore with unchanged env and guard contract', () => {
  assert.ok(existsSync(path.join(root, ENTRY_PATH)), 'entry must exist');
  const source = read(ENTRY_PATH);

  assert.ok(
    source.includes("import { createClient } from 'npm:@supabase/supabase-js@2.120.1';"),
    'imports pinned createClient',
  );
  const versions = [...source.matchAll(/npm:@supabase\/supabase-js@([^']+)/g)].map(
    (match) => match[1],
  );
  assert.deepEqual(versions, ['2.120.1'], 'pinned supabase-js only');
  assert.equal((source.match(/npm:@supabase\/supabase-js@/g) ?? []).length, 1);

  assert.ok(
    source.includes(
      "import { createSupabaseTransferStore } from '../_shared/transfer-store-supabase.ts';",
    ),
    'imports createSupabaseTransferStore',
  );
  assert.ok(
    source.includes('transferStore: createSupabaseTransferStore(client)'),
    'passes transferStore into createKnowledgePublishHandler',
  );
  assert.ok(source.includes('store: createSupabaseAdminStore(client)'), 'admin store wiring unchanged');
  assert.ok(source.includes('auth: createSupabaseDashboardAuth(client)'), 'auth wiring unchanged');
  assert.ok(source.includes('createClient(supabaseUrl, serviceRoleKey, {'), 'service client unchanged');
  assert.ok(source.includes('persistSession: false'), 'session persistence disabled');
  assert.ok(source.includes('autoRefreshToken: false'), 'token refresh disabled');
  assert.ok(source.includes('Deno.serve((req) => handler(req))'), 'delegates to handler');
  assert.ok(
    source.includes('Deno.serve((req) => misconfiguredResponse(req))'),
    'records misconfigured guard path',
  );

  const envNames = [...source.matchAll(/Deno\.env\.get\('([^']+)'\)/g)]
    .map((match) => match[1])
    .sort();
  assert.deepEqual(envNames, ['SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_URL']);
  assert.equal((source.match(/Deno\.env\b/g) ?? []).length, 2, 'exactly two Deno.env accesses');
  assert.ok(!source.includes('SARVAM_API_KEY'), 'no new env name added');

  assert.ok(
    source.includes("JSON.stringify({ ok: false, error: 'server_misconfigured' })"),
    'constant misconfigured body preserved',
  );
  assert.ok(source.includes('status: 500'), 'guard 500 preserved');
  assert.ok(source.includes('status: 204'), 'guard OPTIONS 204 preserved');
  assert.equal((source.match(/new Response\(/g) ?? []).length, 1, 'one guard Response');
  assert.ok(source.includes("req.method === 'OPTIONS'"), 'OPTIONS-aware guard preserved');
  assert.ok(source.includes("'access-control-allow-origin': '*'"), 'guard allow-origin preserved');
  assert.ok(
    source.includes("'access-control-allow-methods': 'POST, OPTIONS'"),
    'guard allow-methods preserved',
  );
  assert.ok(
    source.includes("'access-control-allow-headers': 'authorization, apikey, content-type'"),
    'guard allow-headers preserved',
  );
  assert.ok(source.includes('TRANSFER_OFF'), 'documents TRANSFER_OFF behavior');
  assert.ok(source.includes('transfer settings'), 'documents server-side transfer settings read');

  for (const forbidden of [
    'console.',
    'process.env',
    'fetch(',
    'verifyJwt',
    'getUser',
    '.from(',
    '.rpc(',
    '.env.local',
    'require(',
    'import(',
    'JSON.parse',
    'request.json',
    'readJsonBody',
    "from 'node:",
    'node:',
    'api.sarvam.ai',
    'mcp.sarvam.ai',
  ]) {
    assert.ok(!source.includes(forbidden), 'entry must not contain ' + forbidden);
  }
  assert.ok(!source.includes('${'), 'entry must not interpolate strings');
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source), 'no sk_ literal');
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source), 'no whsec_ literal');
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source), 'no bearer literal');
});

// ---------------------------------------------------------------------------
// Complete transfer config renders Transfers ON
// ---------------------------------------------------------------------------

test('3. preview and publish with complete transfer config render Transfers ON, formatted hours/number and no TRANSFER_OFF', async () => {
  assert.equal(EXPECTED_TRANSFER.enabled, true);
  assert.equal(EXPECTED_TRANSFER.number, TRANSFER_NUMBER);
  assert.equal(EXPECTED_HOURS, 'Monday to Friday 09:00 to 18:00 IST');

  const expected = buildKnowledgeBlock(
    generatorInputFromDataset(fixtureDataset(), EXPECTED_TRANSFER),
  );
  assert.ok(expected.text.includes('Transfers are ON'));
  assert.ok(expected.text.includes(EXPECTED_HOURS));
  assert.ok(expected.text.includes(TRANSFER_NUMBER_DISPLAY));
  assert.ok(!expected.warnings.includes('TRANSFER_OFF'));
  assert.ok(!expected.preview.includes('TRANSFER_OFF'));

  {
    const auth = makeAuth();
    const { store, calls } = makeStore();
    const transfer = makeTransferStore();
    const handler = makeHandler({ auth, store, transferStore: transfer.transferStore });
    const response = await handler(makeRequest({ body: { action: 'preview' } }));
    const { body } = await readJson(response);

    assert.equal(response.status, 200);
    assert.deepEqual(Object.keys(body).sort(), PREVIEW_KEYS);
    assert.equal(body.ok, true);
    assert.equal(body.knowledge_text, expected.text);
    assert.equal(body.preview, expected.preview);
    assert.deepEqual(body.included, expected.included);
    assert.deepEqual(body.excluded, expected.excluded);
    assert.deepEqual(body.warnings, expected.warnings);
    assert.ok(body.knowledge_text.includes('Transfers are ON'));
    assert.ok(body.knowledge_text.includes(EXPECTED_HOURS));
    assert.ok(body.knowledge_text.includes(TRANSFER_NUMBER_DISPLAY));
    assert.ok(!body.knowledge_text.includes('Transfers are OFF'));
    assert.ok(!body.warnings.includes('TRANSFER_OFF'));
    assert.ok(!body.preview.includes('TRANSFER_OFF'));
    assert.deepEqual(calls.map((call) => call.method), ['getKnowledgeDataset']);
    assert.equal(transfer.calls.length, 1);
  }

  {
    const auth = makeAuth();
    const { store, calls } = makeStore();
    const transfer = makeTransferStore();
    const handler = makeHandler({ auth, store, transferStore: transfer.transferStore });
    const response = await handler(
      makeRequest({
        body: { action: 'publish', catalog_version: 8, note: 'Synthetic publish note' },
      }),
    );
    const { body } = await readJson(response);

    assert.equal(response.status, 200);
    assert.deepEqual(Object.keys(body).sort(), PUBLISH_KEYS);
    assert.equal(body.ok, true);
    assert.equal(body.changed, true);
    assert.equal(body.knowledge_text, expected.text);
    assert.equal(body.preview, expected.preview);
    assert.equal(body.preview, expected.preview);
    assert.deepEqual(body.included, expected.included);
    assert.deepEqual(body.excluded, expected.excluded);
    assert.deepEqual(body.warnings, expected.warnings);
    assert.ok(body.knowledge_text.includes('Transfers are ON'));
    assert.ok(body.knowledge_text.includes(EXPECTED_HOURS));
    assert.ok(body.knowledge_text.includes(TRANSFER_NUMBER_DISPLAY));
    assert.ok(!body.warnings.includes('TRANSFER_OFF'));
    assert.deepEqual(calls.map((call) => call.method), [
      'getKnowledgeDataset',
      'publishKnowledgeBlock',
    ]);
    assert.equal(calls[1].args[0], USER_ID);
    assert.equal(calls[1].args[1].catalog_version, 8);
    assert.equal(calls[1].args[1].knowledge_text, expected.text);
    assert.ok(calls[1].args[1].knowledge_text.includes('Transfers are ON'));
    assert.ok(!calls[1].args[1].warnings.includes('TRANSFER_OFF'));
    assert.equal(transfer.calls.length, 1);
  }
});

test('4. dataset passed to buildKnowledgeBlock includes the transfer config resolved from transferStore', async () => {
  // Same dataset but alternate complete config: different number/hours must show up.
  const alternateSettings = {
    transfer_enabled: true,
    transfer_number: '+919000000124',
    transfer_start: '10:30',
    transfer_end: '17:45',
    transfer_days: [0, 1, 2, 3, 4, 5, 6],
  };
  const alternateConfig = buildTransferConfig(alternateSettings);
  assert.equal(alternateConfig.hours, 'Every day 10:30 to 17:45 IST');

  const expected = buildKnowledgeBlock(
    generatorInputFromDataset(fixtureDataset(), alternateConfig),
  );
  assert.ok(expected.text.includes('Transfers are ON'));
  assert.ok(expected.text.includes('Every day 10:30 to 17:45 IST'));
  assert.ok(expected.text.includes('+91 90000 00124'));
  assert.notEqual(expected.text, buildKnowledgeBlock(generatorInputFromDataset(fixtureDataset(), null)).text);

  const auth = makeAuth();
  const { store } = makeStore();
  const transfer = makeTransferStore({ result: { ok: true, transfer: alternateConfig } });
  const handler = makeHandler({ auth, store, transferStore: transfer.transferStore });
  const response = await handler(makeRequest({ body: { action: 'preview' } }));
  const { body } = await readJson(response);
  assert.equal(response.status, 200);
  assert.equal(body.knowledge_text, expected.text);
  assert.ok(body.knowledge_text.includes('Every day 10:30 to 17:45 IST'));
  assert.ok(body.knowledge_text.includes('+91 90000 00124'));
  assert.ok(!body.warnings.includes('TRANSFER_OFF'));
  assert.deepEqual(body.warnings, expected.warnings);
});

// ---------------------------------------------------------------------------
// Off / incomplete / absent / failing transfer store fail safe
// ---------------------------------------------------------------------------

test('5. transfer disabled or incomplete config renders TRANSFER_OFF', async () => {
  const cases = [
    ['disabled', { ok: true, transfer: { enabled: false, number: '', hours: '' } }],
    [
      'enabled missing number',
      { ok: true, transfer: { enabled: true, number: '', hours: 'Every day 09:00 to 18:00 IST' } },
    ],
    [
      'enabled missing hours',
      { ok: true, transfer: { enabled: true, number: TRANSFER_NUMBER, hours: '' } },
    ],
    [
      'disabled with fields populated',
      { ok: true, transfer: { enabled: false, number: TRANSFER_NUMBER, hours: EXPECTED_HOURS } },
    ],
  ];
  for (const [label, result] of cases) {
    const auth = makeAuth();
    const { store } = makeStore();
    const transfer = makeTransferStore({ result });
    const handler = makeHandler({ auth, store, transferStore: transfer.transferStore });
    const response = await handler(makeRequest({ body: { action: 'preview' } }));
    const { body } = await readJson(response);
    assert.equal(response.status, 200, label);
    assert.equal(body.ok, true, label);
    assert.ok(body.knowledge_text.includes('Transfers are OFF'), label);
    assert.ok(!body.knowledge_text.includes('Transfers are ON'), label);
    assert.ok(body.warnings.includes('TRANSFER_OFF'), label);
    assert.ok(body.preview.includes('TRANSFER_OFF'), label);
    assert.equal(transfer.calls.length, 1, label);
  }

  // Dataset settings.transfer_enabled false still renders TRANSFER_OFF even
  // when the store returns an enabled config (generator keeps the second gate).
  const auth = makeAuth();
  const { store } = makeStore({
    getKnowledgeDataset: {
      ok: true,
      dataset: fixtureDataset({ transfer_enabled: false }),
    },
  });
  const transfer = makeTransferStore();
  const handler = makeHandler({ auth, store, transferStore: transfer.transferStore });
  const response = await handler(makeRequest({ body: { action: 'preview' } }));
  const { body } = await readJson(response);
  const expectedOff = buildKnowledgeBlock(
    generatorInputFromDataset(fixtureDataset({ transfer_enabled: false }), EXPECTED_TRANSFER),
  );
  assert.equal(response.status, 200);
  assert.equal(body.knowledge_text, expectedOff.text);
  assert.ok(body.knowledge_text.includes('Transfers are OFF'));
  assert.ok(body.warnings.includes('TRANSFER_OFF'));
});

test('6. transferStore absent preserves legacy transfer:null behavior exactly', async () => {
  const expectedOff = buildKnowledgeBlock(generatorInputFromDataset(fixtureDataset(), null));
  assert.ok(expectedOff.text.includes('Transfers are OFF'));
  assert.ok(expectedOff.warnings.includes('TRANSFER_OFF'));

  const auth = makeAuth();
  const { store, calls } = makeStore();
  const handler = createKnowledgePublishHandler({ auth, store });
  const preview = await handler(makeRequest({ body: { action: 'preview' } }));
  const { body: previewBody } = await readJson(preview);
  assert.equal(preview.status, 200);
  assert.deepEqual(Object.keys(previewBody).sort(), PREVIEW_KEYS);
  assert.equal(previewBody.knowledge_text, expectedOff.text);
  assert.equal(previewBody.preview, expectedOff.preview);
  assert.deepEqual(previewBody.included, expectedOff.included);
  assert.deepEqual(previewBody.excluded, expectedOff.excluded);
  assert.deepEqual(previewBody.warnings, expectedOff.warnings);
  assert.deepEqual(previewBody.warnings, ['NO_WIRE_NOTES_CONFIRMED', 'TRANSFER_OFF']);

  const publish = await handler(
    makeRequest({ body: { action: 'publish', catalog_version: 8, note: 'Synthetic note' } }),
  );
  const { body: publishBody } = await readJson(publish);
  const expectedPublish = buildKnowledgeBlock(generatorInputFromDataset(fixtureDataset(), null));
  assert.equal(publish.status, 200);
  assert.deepEqual(Object.keys(publishBody).sort(), PUBLISH_KEYS);
  assert.equal(publishBody.knowledge_text, expectedPublish.text);
  assert.deepEqual(publishBody.warnings, expectedPublish.warnings);
  assert.deepEqual(calls.map((call) => call.method), [
    'getKnowledgeDataset',
    'getKnowledgeDataset',
    'publishKnowledgeBlock',
  ]);
});

test('7. transferStore error, throw or malformed result fails safe to TRANSFER_OFF without 500 or leak', async () => {
  const cases = [
    ['error result', { result: { ok: false, error: 'store_error raw ' + TOKEN } }],
    ['error result unknown code', { result: { ok: false, error: 'boom raw ' + TEST_PHONE } }],
    ['null result', { result: null }],
    ['array result', { result: [] }],
    ['ok true missing transfer', { result: { ok: true } }],
    ['transfer null', { result: { ok: true, transfer: null } }],
    ['transfer wrong types', { result: { ok: true, transfer: { enabled: 'yes', number: 123, hours: null } } }],
    ['throws', { throws: true }],
  ];
  for (const [label, options] of cases) {
    const expectedOff = buildKnowledgeBlock(generatorInputFromDataset(fixtureDataset(), null));
    const auth = makeAuth();
    const { store, calls } = makeStore();
    const transfer = makeTransferStore(options);
    const handler = makeHandler({ auth, store, transferStore: transfer.transferStore });
    const response = await handler(makeRequest({ body: { action: 'preview' } }));
    const { text, body } = await readJson(response);
    assert.equal(response.status, 200, label);
    assert.equal(body.ok, true, label);
    assert.equal(body.knowledge_text, expectedOff.text, label);
    assert.deepEqual(body.warnings, expectedOff.warnings, label);
    assert.ok(body.warnings.includes('TRANSFER_OFF'), label);
    assert.ok(body.knowledge_text.includes('Transfers are OFF'), label);
    assert.deepEqual(calls.map((call) => call.method), ['getKnowledgeDataset'], label);
    assert.equal(transfer.calls.length, 1, label);
    assert.ok(!text.includes(TOKEN), label + ' token leak');
    assert.ok(!text.includes(TEST_PHONE), label + ' phone leak');
    assert.ok(!text.includes('transfer store boom'), label + ' raw error leak');
    assert.ok(!text.includes('store_error raw'), label + ' raw error leak');
  }

  // Publish with a throwing transfer store also remains 200 with TRANSFER_OFF.
  const expectedOff = buildKnowledgeBlock(generatorInputFromDataset(fixtureDataset(), null));
  const auth = makeAuth();
  const { store, calls } = makeStore();
  const transfer = makeTransferStore({ throws: true });
  const handler = makeHandler({ auth, store, transferStore: transfer.transferStore });
  const response = await handler(
    makeRequest({ body: { action: 'publish', catalog_version: 8, note: 'Synthetic note' } }),
  );
  const { text, body } = await readJson(response);
  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.knowledge_text, expectedOff.text);
  assert.ok(body.warnings.includes('TRANSFER_OFF'));
  assert.deepEqual(calls.map((call) => call.method), [
    'getKnowledgeDataset',
    'publishKnowledgeBlock',
  ]);
  assert.ok(!text.includes(TOKEN));
  assert.ok(!text.includes(TEST_PHONE));
  assert.ok(!text.includes('transfer store boom'));
});

test('8. publish stale catalog_version still rejects with 409 before any publish write', async () => {
  const auth = makeAuth();
  const { store, calls } = makeStore();
  const transfer = makeTransferStore();
  const handler = makeHandler({ auth, store, transferStore: transfer.transferStore });
  const response = await handler(
    makeRequest({ body: { action: 'publish', catalog_version: 7 } }),
  );
  const { text, body } = await readJson(response);
  assert.equal(response.status, 409);
  assert.deepEqual(body, { ok: false, error: 'stale_catalog_version' });
  assert.deepEqual(calls.map((call) => call.method), ['getKnowledgeDataset']);
  assert.equal(transfer.calls.length, 1);
  assert.ok(!text.includes('Agent Knowledge Block'));
  assert.ok(!text.includes(TOKEN));
});

test('9. existing response shapes are unchanged for preview, publish, stale and legacy error responses', async () => {
  const auth = makeAuth();
  const { store } = makeStore();
  const transfer = makeTransferStore();
  const handler = makeHandler({ auth, store, transferStore: transfer.transferStore });

  const preview = await handler(makeRequest({ body: { action: 'preview' } }));
  const { body: previewBody } = await readJson(preview);
  assert.deepEqual(Object.keys(previewBody).sort(), PREVIEW_KEYS);

  const publish = await handler(
    makeRequest({ body: { action: 'publish', catalog_version: 8 } }),
  );
  const { body: publishBody } = await readJson(publish);
  assert.deepEqual(Object.keys(publishBody).sort(), PUBLISH_KEYS);

  const auth2 = makeAuth();
  const { store: errStore } = makeStore({
    getKnowledgeDataset: { ok: false, error: 'store_error' },
  });
  const transfer2 = makeTransferStore();
  const errHandler = makeHandler({
    auth: auth2,
    store: errStore,
    transferStore: transfer2.transferStore,
  });
  const errResponse = await errHandler(makeRequest({ body: { action: 'preview' } }));
  const { body: errBody } = await readJson(errResponse);
  assert.equal(errResponse.status, 500);
  assert.deepEqual(errBody, { ok: false, error: 'internal_error' });
  // Dataset read failed before transfer read, so transferStore is not touched.
  assert.equal(transfer2.calls.length, 0);
});

// ---------------------------------------------------------------------------
// Real transfer store adapter compatibility
// ---------------------------------------------------------------------------

function makeFakeTransferSettingsClient(row) {
  const calls = [];
  const client = {
    from(table) {
      calls.push({ op: 'from', table });
      const chain = {
        select(columns) {
          calls.push({ op: 'select', table, columns });
          return chain;
        },
        eq(column, value) {
          calls.push({ op: 'eq', table, column, value });
          return chain;
        },
        async maybeSingle() {
          calls.push({ op: 'maybeSingle', table });
          return { data: row, error: null };
        },
      };
      return chain;
    },
    async rpc() {
      return { data: { ok: true }, error: null };
    },
  };
  return { client, calls };
}

test('10. real createSupabaseTransferStore feeds complete settings row into handler preview', async () => {
  const fake = makeFakeTransferSettingsClient({
    transfer_enabled: true,
    transfer_number: TRANSFER_NUMBER,
    transfer_start: '09:00',
    transfer_end: '18:00',
    transfer_days: [1, 2, 3, 4, 5],
    large_order_rule_confirmed: false,
  });
  const transferStore = createSupabaseTransferStore(fake.client);
  const auth = makeAuth();
  const { store } = makeStore();
  const handler = makeHandler({ auth, store, transferStore });
  const response = await handler(makeRequest({ body: { action: 'preview' } }));
  const { body } = await readJson(response);
  const expected = buildKnowledgeBlock(
    generatorInputFromDataset(fixtureDataset(), EXPECTED_TRANSFER),
  );
  assert.equal(response.status, 200);
  assert.equal(body.knowledge_text, expected.text);
  assert.ok(body.knowledge_text.includes('Transfers are ON'));
  assert.ok(body.knowledge_text.includes(EXPECTED_HOURS));
  assert.ok(body.knowledge_text.includes(TRANSFER_NUMBER_DISPLAY));
  assert.ok(!body.warnings.includes('TRANSFER_OFF'));
  assert.equal(
    fake.calls.filter((call) => call.op === 'select' && call.table === 'settings').length,
    1,
  );
});
