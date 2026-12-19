// Zero-dependency fake-client tests for the Phase 3 Supabase webhook store
// adapter (PIPE-01/02/03/09/11, T-3-17).
// Run with: node --test tests/phase3-webhook-store.test.mjs
//
// A hand-written chainable fake supabase-js client records every table, column
// and RPC call; no network, database, credentials or env file reads are used.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSupabaseWebhookStore } from '../supabase/functions/_shared/webhook-store-supabase.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const TEST_PHONE = '+919000000001';
const TEST_PHONE_DIGITS = '9000000001';

function makeFakeClient(responses = []) {
  const calls = [];
  let index = 0;

  const next = () => {
    const entry = responses[index];
    index += 1;
    const resolved = typeof entry === 'function' ? entry(calls) : entry;
    if (resolved instanceof Error) throw resolved;
    if (resolved === undefined) return { data: null, error: null };
    return resolved;
  };

  const record = (table, op, args) => {
    calls.push({ table, op, args });
  };

  const makeChain = (table) => {
    const chain = {
      select(...args) {
        record(table, 'select', args);
        return chain;
      },
      insert(...args) {
        record(table, 'insert', args);
        return chain;
      },
      update(...args) {
        record(table, 'update', args);
        return chain;
      },
      order(...args) {
        record(table, 'order', args);
        return chain;
      },
      eq(...args) {
        record(table, 'eq', args);
        return chain;
      },
      or(...args) {
        record(table, 'or', args);
        return chain;
      },
      lt(...args) {
        record(table, 'lt', args);
        return chain;
      },
      limit(...args) {
        record(table, 'limit', args);
        return chain;
      },
      single(...args) {
        record(table, 'single', args);
        return Promise.resolve().then(() => next());
      },
      maybeSingle(...args) {
        record(table, 'maybeSingle', args);
        return Promise.resolve().then(() => next());
      },
      then(resolve, reject) {
        return Promise.resolve()
          .then(() => next())
          .then(resolve, reject);
      },
    };
    return chain;
  };

  return {
    calls,
    from(table) {
      return makeChain(table);
    },
    async rpc(name, params) {
      calls.push({ table: null, op: 'rpc', args: [name, params] });
      return await Promise.resolve().then(() => next());
    },
  };
}

async function assertSanitisedError(promise, fragment) {
  await assert.rejects(promise, (err) => {
    assert.ok(err instanceof Error);
    assert.ok(err.message.length <= 500);
    assert.ok(!err.message.includes(TEST_PHONE_DIGITS));
    assert.ok(!err.message.includes(TEST_PHONE));
    if (fragment) assert.ok(err.message.includes(fragment), `expected ${fragment} in ${err.message}`);
    return true;
  });
}

// ---------------------------------------------------------------------------
// insertRawEvent
// ---------------------------------------------------------------------------

test('1. insertRawEvent inserts webhook_events with signature_ok true and state received', async () => {
  const payload = { interaction_id: '20261219/store-1' };
  const client = makeFakeClient([{ data: { id: 7 }, error: null }]);
  const store = createSupabaseWebhookStore(client);
  const result = await store.insertRawEvent({
    source: 'sarvam',
    interaction_id: '20261219/store-1',
    payload,
  });
  assert.deepEqual(result, { id: 7 });

  assert.equal(client.calls.length, 3);
  assert.equal(client.calls[0].table, 'webhook_events');
  assert.equal(client.calls[0].op, 'insert');
  assert.deepEqual(client.calls[0].args[0], {
    source: 'sarvam',
    interaction_id: '20261219/store-1',
    payload,
    signature_ok: true,
    state: 'received',
  });
  assert.equal(client.calls[1].op, 'select');
  assert.deepEqual(client.calls[1].args, ['id']);
  assert.equal(client.calls[2].op, 'single');
  assert.deepEqual(client.calls[2].args, []);
});

test('2. insertRawEvent maps unique violation 23505 to duplicate', async () => {
  const client = makeFakeClient([
    {
      data: null,
      error: { code: '23505', message: 'duplicate key value violates unique constraint' },
    },
  ]);
  const store = createSupabaseWebhookStore(client);
  const result = await store.insertRawEvent({
    source: 'sarvam',
    interaction_id: '20261219/dup-1',
    payload: {},
  });
  assert.deepEqual(result, { duplicate: true });
});

test('3. other insert errors and thrown failures return sanitised capped error text', async () => {
  const longMessage = `insert failed for ${TEST_PHONE} ${'x'.repeat(600)}`;
  const client = makeFakeClient([
    { data: null, error: { code: '23502', message: longMessage } },
  ]);
  const store = createSupabaseWebhookStore(client);
  const result = await store.insertRawEvent({
    source: 'sarvam',
    interaction_id: 'id',
    payload: {},
  });
  assert.ok(typeof result.error === 'string');
  assert.ok(result.error.length <= 500);
  assert.ok(!result.error.includes(TEST_PHONE_DIGITS));
  assert.ok(!result.error.includes(TEST_PHONE));
  assert.ok(result.error.includes('****'));
  assert.ok(result.error.includes('insert failed'));

  const throwClient = makeFakeClient([new Error(`boom ${TEST_PHONE}`)]);
  const throwStore = createSupabaseWebhookStore(throwClient);
  const thrown = await throwStore.insertRawEvent({
    source: 'sarvam',
    interaction_id: 'id',
    payload: {},
  });
  assert.ok(typeof thrown.error === 'string');
  assert.ok(!thrown.error.includes(TEST_PHONE_DIGITS));
  assert.ok(thrown.error.includes('boom'));
});

// ---------------------------------------------------------------------------
// Allowlisted context reads
// ---------------------------------------------------------------------------

test('4. getSettings selects allowlisted columns, returns null for no data and throws sanitised errors', async () => {
  const settings = {
    deployment_id: 'dep-A',
    mask_pii: true,
    scoring: { weights: {} },
    languages: ['English'],
    published_catalog_version: 2,
  };
  const client = makeFakeClient([{ data: settings, error: null }]);
  const store = createSupabaseWebhookStore(client);
  const result = await store.getSettings();
  assert.deepEqual(result, settings);

  assert.deepEqual(client.calls.map((call) => call.op), [
    'select',
    'eq',
    'limit',
    'maybeSingle',
  ]);
  assert.ok(client.calls.every((call) => call.table === 'settings'));
  assert.deepEqual(client.calls[0].args, [
    'deployment_id, mask_pii, scoring, languages, published_catalog_version',
  ]);
  assert.deepEqual(client.calls[1].args, ['id', 1]);
  assert.deepEqual(client.calls[2].args, [1]);
  assert.deepEqual(client.calls[3].args, []);

  const nullStore = createSupabaseWebhookStore(makeFakeClient([{ data: null, error: null }]));
  assert.equal(await nullStore.getSettings(), null);

  const errorClient = makeFakeClient([
    { data: null, error: { message: `settings failed ${TEST_PHONE}` } },
  ]);
  const errorStore = createSupabaseWebhookStore(errorClient);
  await assertSanitisedError(errorStore.getSettings(), 'settings failed');
});

test('5. getContactByPhone selects id and last_call_at filtered by phone_e164', async () => {
  const row = { id: 'contact-1', last_call_at: '2026-12-18T10:00:00+05:30' };
  const client = makeFakeClient([{ data: row, error: null }]);
  const store = createSupabaseWebhookStore(client);
  const result = await store.getContactByPhone(TEST_PHONE);
  assert.deepEqual(result, row);

  assert.deepEqual(client.calls.map((call) => call.op), [
    'select',
    'eq',
    'limit',
    'maybeSingle',
  ]);
  assert.ok(client.calls.every((call) => call.table === 'contacts'));
  assert.deepEqual(client.calls[0].args, ['id, last_call_at']);
  assert.deepEqual(client.calls[1].args, ['phone_e164', TEST_PHONE]);
  assert.deepEqual(client.calls[2].args, [1]);

  const nullStore = createSupabaseWebhookStore(makeFakeClient([{ data: null, error: null }]));
  assert.equal(await nullStore.getContactByPhone(TEST_PHONE), null);

  const errorClient = makeFakeClient([
    { data: null, error: { message: `contacts failed ${TEST_PHONE}` } },
  ]);
  const errorStore = createSupabaseWebhookStore(errorClient);
  await assertSanitisedError(errorStore.getContactByPhone(TEST_PHONE), 'contacts failed');
});

test('6. getRates selects the three allowlisted columns ordered ascending by effective_from', async () => {
  const rates = [
    { effective_from: '2026-12-19', client_rate_per_min: 7, increment_sec: 60 },
  ];
  const client = makeFakeClient([{ data: rates, error: null }]);
  const store = createSupabaseWebhookStore(client);
  assert.deepEqual(await store.getRates(), rates);

  assert.deepEqual(client.calls.map((call) => call.op), ['select', 'order']);
  assert.ok(client.calls.every((call) => call.table === 'rates'));
  assert.deepEqual(client.calls[0].args, [
    'effective_from, client_rate_per_min, increment_sec',
  ]);
  assert.deepEqual(client.calls[1].args, ['effective_from', { ascending: true }]);

  const nullStore = createSupabaseWebhookStore(makeFakeClient([{ data: null, error: null }]));
  assert.deepEqual(await nullStore.getRates(), []);

  const errorClient = makeFakeClient([
    { data: null, error: { message: `rates down ${TEST_PHONE}` } },
  ]);
  const errorStore = createSupabaseWebhookStore(errorClient);
  await assertSanitisedError(errorStore.getRates(), 'rates down');
});

test('7. getConfirmedCatalog selects all catalog columns without filters for quote checking', async () => {
  const catalog = [
    {
      category: 'switches',
      brand: 'Legrand',
      series: 'Allzy',
      price: 23,
      price_approx: false,
      price_unit: 'per module',
      needs_confirmation: false,
      active: true,
    },
    {
      category: 'switches',
      brand: 'Schneider',
      series: 'Zencelo',
      price: 220,
      price_approx: false,
      price_unit: null,
      needs_confirmation: true,
      active: false,
    },
  ];
  const client = makeFakeClient([{ data: catalog, error: null }]);
  const store = createSupabaseWebhookStore(client);
  assert.deepEqual(await store.getConfirmedCatalog(), catalog);

  assert.deepEqual(client.calls.map((call) => call.op), ['select']);
  assert.ok(client.calls.every((call) => call.table === 'catalog_items'));
  assert.deepEqual(client.calls[0].args, [
    'category, brand, series, price, price_approx, price_unit, needs_confirmation, active',
  ]);
  assert.ok(
    !client.calls.some((call) => call.op === 'eq'),
    'catalog query must not filter out unconfirmed/inactive rows before quote-check',
  );

  const nonArrayStore = createSupabaseWebhookStore(
    makeFakeClient([{ data: 'not-an-array', error: null }]),
  );
  assert.deepEqual(await nonArrayStore.getConfirmedCatalog(), []);

  const errorClient = makeFakeClient([
    { data: null, error: { message: `catalog down ${TEST_PHONE}` } },
  ]);
  const errorStore = createSupabaseWebhookStore(errorClient);
  await assertSanitisedError(errorStore.getConfirmedCatalog(), 'catalog down');
});

// ---------------------------------------------------------------------------
// RPCs
// ---------------------------------------------------------------------------

test('8. applyEvent calls apply_inbound_result with exact params and sanitises error/throw paths', async () => {
  const envelope = { interaction_id: '20261219/store-1', phone_e164: null };
  const client = makeFakeClient([
    { data: { ok: true, event_state: 'processed' }, error: null },
  ]);
  const store = createSupabaseWebhookStore(client);
  const ok = await store.applyEvent(42, envelope);
  assert.deepEqual(ok, {
    ok: true,
    summary: { ok: true, event_state: 'processed' },
  });
  assert.equal(client.calls.length, 1);
  assert.equal(client.calls[0].op, 'rpc');
  assert.equal(client.calls[0].table, null);
  assert.deepEqual(client.calls[0].args, [
    'apply_inbound_result',
    { p_event_id: 42, p_result: envelope },
  ]);

  const errClient = makeFakeClient([
    { data: null, error: { message: `rpc failed ${TEST_PHONE}` } },
  ]);
  const errResult = await createSupabaseWebhookStore(errClient).applyEvent(42, envelope);
  assert.equal(errResult.ok, false);
  assert.ok(!errResult.error.includes(TEST_PHONE_DIGITS));
  assert.ok(errResult.error.length <= 500);
  assert.ok(errResult.error.includes('rpc failed'));

  const throwClient = makeFakeClient([new Error(`rpc threw ${TEST_PHONE}`)]);
  const throwResult = await createSupabaseWebhookStore(throwClient).applyEvent(
    42,
    envelope,
  );
  assert.equal(throwResult.ok, false);
  assert.ok(!throwResult.error.includes(TEST_PHONE_DIGITS));
  assert.ok(throwResult.error.includes('rpc threw'));
});

test('9. markEventFailed calls mark_webhook_event_failed with sanitised error, returns tries and never throws', async () => {
  const longError = `apply failed for ${TEST_PHONE} ${'q'.repeat(700)}`;
  const client = makeFakeClient([{ data: 3, error: null }]);
  const store = createSupabaseWebhookStore(client);
  const result = await store.markEventFailed(42, longError);
  assert.deepEqual(result, { tries: 3 });

  assert.equal(client.calls.length, 1);
  assert.equal(client.calls[0].op, 'rpc');
  const [name, params] = client.calls[0].args;
  assert.equal(name, 'mark_webhook_event_failed');
  assert.equal(params.p_event_id, 42);
  assert.ok(typeof params.p_error === 'string');
  assert.ok(params.p_error.length <= 500);
  assert.ok(!params.p_error.includes(TEST_PHONE_DIGITS));
  assert.ok(!params.p_error.includes(TEST_PHONE));
  assert.ok(params.p_error.includes('****'));

  const nullData = await createSupabaseWebhookStore(
    makeFakeClient([{ data: null, error: null }]),
  ).markEventFailed(42, 'x');
  assert.deepEqual(nullData, {});

  const errResult = await createSupabaseWebhookStore(
    makeFakeClient([{ data: null, error: { message: 'rpc error' } }]),
  ).markEventFailed(42, 'x');
  assert.deepEqual(errResult, {});

  const throwResult = await createSupabaseWebhookStore(
    makeFakeClient([new Error('rpc threw')]),
  ).markEventFailed(42, 'x');
  assert.deepEqual(throwResult, {});
});

test('10. markEventIgnored calls mark_webhook_event_ignored with reason capped at 200 chars and never throws', async () => {
  const reason = `unknown deployment ${TEST_PHONE} ${'r'.repeat(250)}`;
  const client = makeFakeClient([{ data: null, error: null }]);
  const store = createSupabaseWebhookStore(client);
  await store.markEventIgnored(42, reason);

  assert.equal(client.calls.length, 1);
  assert.equal(client.calls[0].op, 'rpc');
  const [name, params] = client.calls[0].args;
  assert.equal(name, 'mark_webhook_event_ignored');
  assert.equal(params.p_event_id, 42);
  assert.ok(typeof params.p_reason === 'string');
  assert.ok(params.p_reason.length <= 200);
  assert.ok(!params.p_reason.includes(TEST_PHONE_DIGITS));
  assert.ok(params.p_reason.includes('****'));

  await createSupabaseWebhookStore(
    makeFakeClient([{ data: null, error: { message: 'rpc error' } }]),
  ).markEventIgnored(42, 'x');
  await createSupabaseWebhookStore(
    makeFakeClient([new Error('rpc threw')]),
  ).markEventIgnored(42, 'x');
});

// ---------------------------------------------------------------------------
// Retry candidates
// ---------------------------------------------------------------------------

test('11. listRetryCandidates queries failed and stale received rows with 120s cutoff, merges, dedupes and sorts', async () => {
  const fixedMs = Date.UTC(2026, 11, 19, 4, 30, 0);
  const expectedCutoff = new Date(fixedMs - 120 * 1000).toISOString();
  const failedRows = [
    { id: 5, interaction_id: 'id-5', payload: { a: 5 }, tries: 1, state: 'failed' },
    { id: 3, interaction_id: 'id-3', payload: { a: 3 }, tries: null, state: 'failed' },
  ];
  const staleRows = [
    { id: 5, interaction_id: 'id-5', payload: { a: 5 }, tries: 1, state: 'failed' },
    { id: 1, interaction_id: 'id-1', payload: { a: 1 }, tries: 0, state: 'received' },
  ];
  const client = makeFakeClient([
    { data: failedRows, error: null },
    { data: staleRows, error: null },
  ]);
  const store = createSupabaseWebhookStore(client, { now: () => fixedMs });
  const result = await store.listRetryCandidates(10);

  assert.deepEqual(result.map((row) => row.id), [1, 3, 5]);
  assert.deepEqual(result[0], {
    id: 1,
    interaction_id: 'id-1',
    payload: { a: 1 },
    tries: 0,
    state: 'received',
  });
  assert.deepEqual(result[1], {
    id: 3,
    interaction_id: 'id-3',
    payload: { a: 3 },
    tries: null,
    state: 'failed',
  });
  assert.deepEqual(result[2], {
    id: 5,
    interaction_id: 'id-5',
    payload: { a: 5 },
    tries: 1,
    state: 'failed',
  });

  assert.deepEqual(client.calls.map((call) => call.op), [
    'select',
    'eq',
    'or',
    'order',
    'limit',
    'select',
    'eq',
    'or',
    'lt',
    'order',
    'limit',
  ]);
  for (const call of client.calls) assert.equal(call.table, 'webhook_events');
  assert.deepEqual(client.calls[0].args, ['id, interaction_id, payload, tries, state']);
  assert.deepEqual(client.calls[1].args, ['state', 'failed']);
  assert.deepEqual(client.calls[2].args, ['tries.is.null,tries.lt.5']);
  assert.deepEqual(client.calls[3].args, ['id', { ascending: true }]);
  assert.deepEqual(client.calls[4].args, [10]);
  assert.deepEqual(client.calls[5].args, ['id, interaction_id, payload, tries, state']);
  assert.deepEqual(client.calls[6].args, ['state', 'received']);
  assert.deepEqual(client.calls[7].args, ['tries.is.null,tries.lt.5']);
  assert.deepEqual(client.calls[8].args, ['received_at', expectedCutoff]);
  assert.deepEqual(client.calls[9].args, ['id', { ascending: true }]);
  assert.deepEqual(client.calls[10].args, [10]);
});

test('12. listRetryCandidates slices to limit and throws sanitised errors when either query fails', async () => {
  const fixedMs = Date.UTC(2026, 11, 19, 4, 30, 0);
  const failedRows = [
    { id: 9, interaction_id: 'id-9', payload: {}, tries: 0, state: 'failed' },
    { id: 2, interaction_id: 'id-2', payload: {}, tries: 0, state: 'failed' },
  ];
  const staleRows = [
    { id: 7, interaction_id: 'id-7', payload: {}, tries: 0, state: 'received' },
  ];
  const client = makeFakeClient([
    { data: failedRows, error: null },
    { data: staleRows, error: null },
  ]);
  const store = createSupabaseWebhookStore(client, { now: () => fixedMs });
  const result = await store.listRetryCandidates(2);
  assert.deepEqual(result.map((row) => row.id), [2, 7]);
  assert.deepEqual(client.calls[4].args, [2]);
  assert.deepEqual(client.calls[10].args, [2]);

  const failedErrClient = makeFakeClient([
    { data: null, error: { message: `failed query ${TEST_PHONE}` } },
  ]);
  const failedErrStore = createSupabaseWebhookStore(failedErrClient, {
    now: () => fixedMs,
  });
  await assertSanitisedError(failedErrStore.listRetryCandidates(10), 'failed query');

  const staleErrClient = makeFakeClient([
    { data: [], error: null },
    { data: null, error: { message: `stale query ${TEST_PHONE}` } },
  ]);
  const staleErrStore = createSupabaseWebhookStore(staleErrClient, {
    now: () => fixedMs,
  });
  await assertSanitisedError(staleErrStore.listRetryCandidates(10), 'stale query');
});

// ---------------------------------------------------------------------------
// Static source assertions and port completeness
// ---------------------------------------------------------------------------

test('13. createSupabaseWebhookStore exposes the complete WebhookStore port', () => {
  const store = createSupabaseWebhookStore(makeFakeClient([]));
  for (const method of [
    'insertRawEvent',
    'getSettings',
    'getContactByPhone',
    'getRates',
    'getConfirmedCatalog',
    'applyEvent',
    'markEventFailed',
    'markEventIgnored',
    'listRetryCandidates',
  ]) {
    assert.equal(typeof store[method], 'function', method);
  }
});

test('14. webhook-store-supabase.ts writes only webhook_events directly, uses the three RPCs and never logs', () => {
  const source = read('supabase/functions/_shared/webhook-store-supabase.ts');
  assert.ok(source.includes('apply_inbound_result'));
  assert.ok(source.includes('mark_webhook_event_failed'));
  assert.ok(source.includes('mark_webhook_event_ignored'));
  assert.ok(source.includes('23505'));

  assert.equal(
    (source.match(/\.insert\(/g) ?? []).length,
    1,
    'only one direct insert exists (webhook_events)',
  );
  assert.match(source, /from\('webhook_events'\)[\s\S]*?\.insert\(/);
  assert.ok(!source.includes("from('contacts').insert"));
  assert.ok(!source.includes("from('calls').insert"));
  assert.ok(!source.includes("from('tickets').insert"));
  assert.ok(!/\.update\(/.test(source));
  assert.ok(!/\.delete\(/.test(source));

  assert.ok(!source.includes('node:'));
  assert.ok(!source.includes('Deno.'));
  assert.ok(!source.includes('process.env'));
  assert.ok(!source.includes('console.'));
  assert.ok(!source.includes('fetch('));
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/Bearer [A-Za-z0-9._-]{10,}/.test(source));

  assert.match(
    source,
    /import\s*\{[^}]*\bredactPii\b[^}]*\}\s*from\s*'\.\/log\.ts'/,
  );
  assert.match(source, /from\s*'\.\/webhook-processor\.ts'/);
  assert.ok(source.includes('createSupabaseWebhookStore'));
});
