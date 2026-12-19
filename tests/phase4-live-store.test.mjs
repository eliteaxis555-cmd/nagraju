// Zero-dependency fake-client tests for the Phase 4 Supabase live store
// adapter (LIVE-01, LIVE-02, LIVE-04, T-4-03, T-4-05).
// Run with: node --test tests/phase4-live-store.test.mjs
//
// A hand-written fake supabase-js client records every RPC call; no network,
// database, credentials or env file reads are used.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSupabaseLiveStore } from '../supabase/functions/_shared/live-store-supabase.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const TEST_PHONE = '+919000000009';
const TEST_PHONE_DIGITS = '9000000009';
const TICKET_ID = '22222222-2222-4222-8222-222222222222';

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

  return {
    calls,
    async rpc(name, params) {
      calls.push({ op: 'rpc', args: [name, params] });
      return await Promise.resolve().then(() => next());
    },
  };
}

const INPUT = {
  tool: 'create_ticket',
  interaction_id: '20261218/synthetic-live-store-1',
  args: {
    caller_number: TEST_PHONE,
    ticket_type: 'callback',
    priority: 'normal',
    summary: 'Synthetic store summary',
  },
  argsDigest: 'phase4-digest-store-1',
};

test('1. applyTicketTool calls apply_ticket_tool with exact params and returns only allowlisted fields', async () => {
  const client = makeFakeClient([
    {
      data: {
        ok: true,
        ticket_id: TICKET_ID,
        ticket_number: 'T-0012',
        reply: 'T-0012',
        duplicate: false,
        extra_secret: 'must-not-cross',
        phone_e164: TEST_PHONE,
      },
      error: null,
    },
  ]);
  const store = createSupabaseLiveStore(client);
  const result = await store.applyTicketTool(INPUT);

  assert.deepEqual(result, {
    ok: true,
    ticket_id: TICKET_ID,
    ticket_number: 'T-0012',
    reply: 'T-0012',
    duplicate: false,
  });
  assert.deepEqual(Object.keys(result).sort(), [
    'duplicate',
    'ok',
    'reply',
    'ticket_id',
    'ticket_number',
  ]);
  assert.equal(client.calls.length, 1);
  assert.equal(client.calls[0].op, 'rpc');
  assert.deepEqual(client.calls[0].args, [
    'apply_ticket_tool',
    {
      p_tool: 'create_ticket',
      p_interaction_id: '20261218/synthetic-live-store-1',
      p_args: INPUT.args,
      p_args_digest: 'phase4-digest-store-1',
    },
  ]);
});

test('2. applyTicketTool passes duplicate true through and normalises other duplicate values to false', async () => {
  const dupClient = makeFakeClient([
    {
      data: {
        ok: true,
        ticket_id: TICKET_ID,
        ticket_number: 'T-0012',
        reply: 'T-0012',
        duplicate: true,
      },
      error: null,
    },
  ]);
  const dup = await createSupabaseLiveStore(dupClient).applyTicketTool(INPUT);
  assert.equal(dup.ok, true);
  assert.equal(dup.duplicate, true);

  const oddClient = makeFakeClient([
    {
      data: {
        ok: true,
        ticket_id: TICKET_ID,
        ticket_number: 'T-0012',
        reply: 'T-0012',
        duplicate: 'yes',
      },
      error: null,
    },
  ]);
  const odd = await createSupabaseLiveStore(oddClient).applyTicketTool(INPUT);
  assert.equal(odd.ok, true);
  assert.equal(odd.duplicate, false);
});

test('3. applyTicketTool sanitises RPC errors, ok:false data and thrown errors without throwing', async () => {
  const longMessage = `rpc failed for ${TEST_PHONE} ${'x'.repeat(600)}`;

  const rpcErr = await createSupabaseLiveStore(
    makeFakeClient([{ data: null, error: { code: 'P0001', message: longMessage } }]),
  ).applyTicketTool(INPUT);
  assert.equal(rpcErr.ok, false);
  assert.ok(typeof rpcErr.error === 'string');
  assert.ok(rpcErr.error.length <= 500);
  assert.ok(!rpcErr.error.includes(TEST_PHONE_DIGITS));
  assert.ok(!rpcErr.error.includes(TEST_PHONE));
  assert.ok(rpcErr.error.includes('****'));
  assert.ok(rpcErr.error.includes('rpc failed'));

  const dataErr = await createSupabaseLiveStore(
    makeFakeClient([
      { data: { ok: false, error: `apply failed for ${TEST_PHONE} ${'y'.repeat(600)}` }, error: null },
    ]),
  ).applyTicketTool(INPUT);
  assert.equal(dataErr.ok, false);
  assert.ok(dataErr.error.length <= 500);
  assert.ok(!dataErr.error.includes(TEST_PHONE_DIGITS));
  assert.ok(dataErr.error.includes('****'));
  assert.ok(dataErr.error.includes('apply failed'));

  const defaultErr = await createSupabaseLiveStore(
    makeFakeClient([{ data: { ok: false }, error: null }]),
  ).applyTicketTool(INPUT);
  assert.deepEqual(defaultErr, { ok: false, error: 'unknown' });

  const thrownErr = await createSupabaseLiveStore(
    makeFakeClient([new Error(`boom ${TEST_PHONE}`)]),
  ).applyTicketTool(INPUT);
  assert.equal(thrownErr.ok, false);
  assert.ok(!thrownErr.error.includes(TEST_PHONE_DIGITS));
  assert.ok(thrownErr.error.includes('boom'));
});

test('4. applyTicketTool returns invalid_rpc_response for unexpected non-object data', async () => {
  for (const data of [null, undefined, 'text', 42, [1, 2]]) {
    const client = makeFakeClient([{ data, error: null }]);
    const result = await createSupabaseLiveStore(client).applyTicketTool(INPUT);
    assert.deepEqual(result, { ok: false, error: 'invalid_rpc_response' }, JSON.stringify(data));
  }
});

test('5. getCallerContextBundle calls caller_context_bundle with string/null phone, returns data and throws sanitised errors', async () => {
  const bundle = { contact: null, open_ticket: null, business_hours: [], holidays: [], staff_directory: [], settings: { transfer_enabled: false, timezone: 'Asia/Kolkata' } };
  const client = makeFakeClient([{ data: bundle, error: null }]);
  const store = createSupabaseLiveStore(client);
  const result = await store.getCallerContextBundle(TEST_PHONE);
  assert.deepEqual(result, bundle);
  assert.equal(client.calls.length, 1);
  assert.deepEqual(client.calls[0].args, [
    'caller_context_bundle',
    { p_phone_e164: TEST_PHONE },
  ]);

  const nullClient = makeFakeClient([{ data: bundle, error: null }]);
  await createSupabaseLiveStore(nullClient).getCallerContextBundle(null);
  assert.deepEqual(nullClient.calls[0].args, [
    'caller_context_bundle',
    { p_phone_e164: null },
  ]);

  const undefClient = makeFakeClient([{ data: bundle, error: null }]);
  await createSupabaseLiveStore(undefClient).getCallerContextBundle(undefined);
  assert.deepEqual(undefClient.calls[0].args, [
    'caller_context_bundle',
    { p_phone_e164: null },
  ]);

  const nullDataClient = makeFakeClient([{ data: null, error: null }]);
  assert.equal(await createSupabaseLiveStore(nullDataClient).getCallerContextBundle(null), null);

  const errStore = createSupabaseLiveStore(
    makeFakeClient([{ data: null, error: { message: `context failed ${TEST_PHONE}` } }]),
  );
  await assert.rejects(
    errStore.getCallerContextBundle(TEST_PHONE),
    (err) => {
      assert.ok(err instanceof Error);
      assert.ok(err.message.length <= 500);
      assert.ok(!err.message.includes(TEST_PHONE_DIGITS));
      assert.ok(err.message.includes('context failed'));
      assert.ok(err.message.includes('****'));
      return true;
    },
  );

  const throwStore = createSupabaseLiveStore(
    makeFakeClient([new Error('transport down')]),
  );
  await assert.rejects(throwStore.getCallerContextBundle(TEST_PHONE), /transport down/);
});

test('6. live-store-supabase.ts uses exactly two RPCs, imports redactPii, has no direct table access/logging/env', () => {
  const source = read('supabase/functions/_shared/live-store-supabase.ts');

  assert.ok(source.includes('apply_ticket_tool'));
  assert.ok(source.includes('caller_context_bundle'));
  assert.equal(
    (source.match(/client\.rpc\(/g) ?? []).length,
    2,
    'adapter must call exactly two RPCs',
  );

  assert.ok(!source.includes('.from('), 'adapter must not use direct table access');
  assert.ok(!source.includes('.insert('));
  assert.ok(!source.includes('.update('));
  assert.ok(!source.includes('.delete('));
  assert.ok(!source.includes('node:'));
  assert.ok(!source.includes('Deno.'));
  assert.ok(!source.includes('process.env'));
  assert.ok(!source.includes('console.'));
  assert.ok(!source.includes('fetch('));
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source));

  assert.match(
    source,
    /import\s*\{\s*redactPii\s*\}\s*from\s*'\.\/log\.ts'/,
  );
  assert.match(
    source,
    /import\s+type\s*\{\s*LiveCallStore\s*\}\s*from\s*'\.\/live-tool-handler\.ts'/,
  );
  assert.ok(source.includes('createSupabaseLiveStore'));
});
