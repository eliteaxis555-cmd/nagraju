// Static-source tests for the Phase 4 thin Deno Edge entry `live-call`
// (LIVE-01, LIVE-04, LIVE-06, OPS-05).
// Run with: node --test tests/phase4-live-entries.test.mjs
//
// No Deno runtime is required: the entry is checked as source text for the
// pinned supabase-js import, env names only, thin wiring to the tested shared
// handler/store, the tool and warm routes, no secrets/logging/JWT checks and
// no direct table access. Env assertions use a required subset plus forbidden
// names so Plan 04-02 can add START_HOOK_MODE to the same entry without
// breaking this test.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const ENTRY_PATH = 'supabase/functions/live-call/index.ts';
const source = read(ENTRY_PATH);

function envReads(src) {
  return [...src.matchAll(/Deno\.env\.get\('([^']+)'\)/g)]
    .map((match) => match[1])
    .sort();
}

test('1. live-call entry exists and imports pinned supabase-js plus the shared handler/store', () => {
  assert.ok(existsSync(path.join(root, ENTRY_PATH)), 'live-call entry must exist');
  assert.ok(
    source.includes("import { createClient } from 'npm:@supabase/supabase-js@2.120.1';"),
    'entry imports pinned createClient',
  );
  const versions = [...source.matchAll(/npm:@supabase\/supabase-js@([^']+)/g)].map(
    (match) => match[1],
  );
  assert.deepEqual(versions, ['2.120.1'], 'only the pinned supabase-js version is imported');
  assert.ok(!/supabase-js@3/.test(source));
  assert.ok(!/supabase-js@2\.120\.1-/.test(source));

  assert.ok(
    source.includes("from '../_shared/live-tool-handler.ts'"),
    'entry imports the shared live tool handler',
  );
  assert.ok(
    source.includes("from '../_shared/live-store-supabase.ts'"),
    'entry imports the shared Supabase live store',
  );
  assert.ok(source.includes('createTicketToolHandler'));
  assert.ok(source.includes('createTicketToolHandler({'));
  assert.ok(source.includes('createSupabaseLiveStore'));
  assert.ok(source.includes('createSupabaseLiveStore(client)'));
  assert.ok(source.includes('Deno.serve('));
  assert.match(source, /createClient\(supabaseUrl, serviceRoleKey,\s*\{/);
  assert.ok(source.includes('persistSession: false'));
  assert.ok(source.includes('autoRefreshToken: false'));
});

test('2. env reads use only allowed names via Deno.env.get and never cross-secret or log values', () => {
  const names = envReads(source);
  for (const required of [
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'TOOL_SECRET',
    'TICKET_TOOL_MODE',
  ]) {
    assert.ok(
      source.includes(`Deno.env.get('${required}')`),
      `live-call reads ${required} via Deno.env.get`,
    );
    assert.ok(names.includes(required), `env read list includes ${required}`);
  }
  assert.ok(!names.includes('SARVAM_WEBHOOK_SIGNING_SECRET'));
  assert.ok(!names.includes('CRON_SECRET'));
  assert.ok(!source.includes('SARVAM_WEBHOOK_SIGNING_SECRET'));
  assert.ok(!source.includes('CRON_SECRET'));
  // START_HOOK_MODE is intentionally NOT asserted absent: Plan 04-02 adds it.
  assert.ok(!source.includes('api_key'));
  assert.ok(!source.includes('SUPABASE_ANON_KEY'));
});

test('3. routes: warm is auth-free constant and evaluated before the tool route; tool route delegates to handler', () => {
  assert.ok(source.includes('/warm'));
  assert.ok(source.includes('/tool-create-ticket'));
  assert.ok(source.includes('--no-verify-jwt'));
  assert.ok(source.includes('x-tool-secret'));

  const warmIndex = source.indexOf("'/warm'");
  const toolIndex = source.indexOf("'/tool-create-ticket'");
  const warmConstIndex = source.indexOf('warm: true');
  const handlerCallIndex = source.indexOf('toolHandler(req)');
  assert.ok(warmIndex > 0 && toolIndex > warmIndex, 'warm route checked before tool route');
  assert.ok(warmConstIndex > warmIndex && warmConstIndex < handlerCallIndex);
  assert.ok(handlerCallIndex > toolIndex);
  assert.ok(source.includes('jsonResponse(200, { ok: true, warm: true })'));
  assert.ok(source.includes('return toolHandler(req);'));
  assert.ok(source.includes('404'));
});

test('4. entry stays thin: no console, fetch, process.env, JWT checks, direct table access or env files', () => {
  assert.ok(!source.includes('console.'));
  assert.ok(!source.includes('process.env'));
  assert.ok(!source.includes('fetch('));
  assert.ok(!source.includes('verifyJwt'));
  assert.ok(!source.includes('supabase.auth.getUser'));
  assert.ok(!source.includes('.from('));
  assert.ok(!source.includes('.env.local'));
  assert.ok(!source.includes('Node'));
  assert.ok(!source.includes('node:'));
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source));
});

test('5. misconfigured guard is a constant response with no env interpolation', () => {
  assert.ok(source.includes("error: 'server_misconfigured'"));
  assert.ok(source.includes("jsonResponse(500, { ok: false, error: 'server_misconfigured' })"));

  const guardLine = source
    .split(/\r?\n/)
    .find((line) => line.includes("error: 'server_misconfigured'"));
  assert.ok(guardLine, 'guard body line exists');
  for (const envValueName of [
    'supabaseUrl',
    'serviceRoleKey',
    'toolSecret',
    'ticketToolMode',
    'ticketToolModeRaw',
  ]) {
    assert.ok(
      !guardLine.includes(envValueName),
      `guard line must not reference ${envValueName}`,
    );
  }

  assert.ok(!source.includes('${'), 'entry must not use string interpolation');
  const responses = source.match(/new Response\(/g) ?? [];
  assert.equal(responses.length, 1, 'entry has one Response construction helper');
  const responseLine = source
    .split(/\r?\n/)
    .find((line) => line.includes('new Response('));
  for (const envValueName of [
    'supabaseUrl',
    'serviceRoleKey',
    'toolSecret',
    'ticketToolMode',
    'ticketToolModeRaw',
  ]) {
    assert.ok(
      !responseLine.includes(envValueName),
      `response construction line must not reference ${envValueName}`,
    );
  }
});
