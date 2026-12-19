// Static-source tests for the Phase 3 Deno Edge entries `webhook-sarvam` and
// `retry-events` (PIPE-01/11, T-3-13/T-3-16).
// Run with: node --test tests/phase3-edge-entries.test.mjs
//
// No Deno runtime is required: the entries are checked as source text for
// pinned imports, env names only, thin wiring to the tested shared handlers,
// no secrets in responses/logs, no direct table access and no Phase 8
// scheduling/alerting surface.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const ENTRY_PATHS = {
  webhook: 'supabase/functions/webhook-sarvam/index.ts',
  retry: 'supabase/functions/retry-events/index.ts',
};

function envReads(source) {
  return [...source.matchAll(/Deno\.env\.get\('([^']+)'\)/g)]
    .map((match) => match[1])
    .sort();
}

// Detect both entries exist and are thin wiring around the tested shared modules.
test('1. Detect both Deno Edge entries exist and import pinned supabase-js plus shared processor/store', () => {
  for (const [label, rel] of Object.entries(ENTRY_PATHS)) {
    assert.ok(existsSync(path.join(root, rel)), `${label} entry must exist`);
    const source = read(rel);

    assert.ok(
      source.includes("import { createClient } from 'npm:@supabase/supabase-js@2.120.1';"),
      `${label} imports pinned createClient`,
    );
    assert.match(source, /createClient\s*\(/, `${label} constructs a client`);
    assert.ok(
      source.includes("from '../_shared/webhook-processor.ts'"),
      `${label} imports the shared processor`,
    );
    assert.ok(
      source.includes("from '../_shared/webhook-store-supabase.ts'"),
      `${label} imports the shared Supabase store`,
    );
    assert.ok(source.includes('createSupabaseWebhookStore'));
    assert.ok(source.includes('Deno.serve('));
    assert.ok(!source.includes('npm:@supabase/supabase-js@2.120.0'));
  }
});

test('2. webhook-sarvam wires env names, createWebhookHandler and Deno.serve without JWT verification', () => {
  const source = read(ENTRY_PATHS.webhook);
  assert.deepEqual(envReads(source), [
    'SARVAM_WEBHOOK_SIGNING_SECRET',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SUPABASE_URL',
  ]);
  for (const envName of [
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SARVAM_WEBHOOK_SIGNING_SECRET',
  ]) {
    assert.ok(
      source.includes(`Deno.env.get('${envName}')`),
      `webhook reads ${envName} via Deno.env.get`,
    );
  }
  assert.ok(source.includes('createWebhookHandler'));
  assert.ok(source.includes('createWebhookHandler({'));
  assert.ok(source.includes('Deno.serve('));
  assert.ok(source.includes('handler(req)'));
  assert.ok(source.includes('--no-verify-jwt'));
  assert.ok(source.includes('Sarvam-Signature'));
  assert.ok(source.includes('createClient(supabaseUrl, serviceRoleKey'));
});

test('3. retry-events wires env names, createRetryHandler and Deno.serve without JWT verification', () => {
  const source = read(ENTRY_PATHS.retry);
  assert.deepEqual(envReads(source), [
    'CRON_SECRET',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SUPABASE_URL',
  ]);
  for (const envName of ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'CRON_SECRET']) {
    assert.ok(
      source.includes(`Deno.env.get('${envName}')`),
      `retry reads ${envName} via Deno.env.get`,
    );
  }
  assert.ok(source.includes('createRetryHandler'));
  assert.ok(source.includes('createRetryHandler({'));
  assert.ok(source.includes('Deno.serve('));
  assert.ok(source.includes('handler(req)'));
  assert.ok(source.includes('x-cron-secret'));
  assert.ok(source.includes('constant-time'));
  assert.ok(source.includes('createClient(supabaseUrl, serviceRoleKey'));
});

test('4. neither entry logs, fetches, calls tables directly, checks JWT identities or hardcodes secrets', () => {
  for (const [label, rel] of Object.entries(ENTRY_PATHS)) {
    const source = read(rel);
    assert.ok(!source.includes('verifyJwt'), `${label} must not use verifyJwt`);
    assert.ok(
      !source.includes('supabase.auth.getUser'),
      `${label} must not check a Supabase JWT identity`,
    );
    assert.ok(!source.includes('console.'), `${label} must not log to console`);
    assert.ok(!source.includes('process.env'), `${label} must not use process.env`);
    assert.ok(!source.includes('fetch('), `${label} must not call raw fetch`);
    assert.ok(!source.includes('.env.local'), `${label} must not read an env file`);
    assert.ok(!source.includes('.from('), `${label} must not query tables directly`);
    assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source), `${label} must not hardcode sk_ literals`);
    assert.ok(
      !/whsec_[A-Za-z0-9]{10,}/.test(source),
      `${label} must not hardcode whsec_ literals`,
    );
    assert.ok(
      !/Bearer [A-Za-z0-9._-]{10,}/.test(source),
      `${label} must not hardcode a Bearer token`,
    );
  }
});

test('5. webhook-sarvam and retry-events keep scope boundaries (no cross-secrets, no Phase 8 scheduling/alerting)', () => {
  const webhook = read(ENTRY_PATHS.webhook);
  const retry = read(ENTRY_PATHS.retry);

  assert.ok(!webhook.includes('CRON_SECRET'));
  assert.ok(!retry.includes('SARVAM_WEBHOOK_SIGNING_SECRET'));

  for (const token of [
    'pg_cron',
    'cron.schedule',
    'job_runs',
    'net.http_post',
    'nodemailer',
    'resend',
  ]) {
    assert.ok(!retry.includes(token), `retry-events must not contain ${token}`);
  }

  assert.ok(retry.includes('CRON_SECRET'));
  assert.ok(retry.includes('x-cron-secret'));
  assert.ok(!webhook.includes('pg_cron'));
});

test('6. missing-config Response construction is the constant misconfigured guard only, with no env value interpolation', () => {
  for (const [label, rel] of Object.entries(ENTRY_PATHS)) {
    const source = read(rel);
    const responses = source.match(/new Response\(/g) ?? [];
    assert.equal(
      responses.length,
      1,
      `${label} has exactly one Response construction (the missing-config guard)`,
    );
    assert.ok(
      source.includes("JSON.stringify({ ok: false, error: 'server_misconfigured' })"),
      `${label} guard returns the constant misconfigured body`,
    );
    assert.ok(!source.includes('${'), `${label} must not interpolate values into strings`);
    assert.ok(
      !/JSON\.stringify\(\{[^}]*\b(serviceRoleKey|signingSecret|cronSecret|supabaseUrl)\b/.test(
        source,
      ),
      `${label} must not put env values in a response body`,
    );

    const guardStart = source.indexOf('new Response(');
    const guardLineEnd = source.indexOf('\n', guardStart);
    const guardLine = source.slice(guardStart, guardLineEnd);
    for (const envValueName of [
      'supabaseUrl',
      'serviceRoleKey',
      'signingSecret',
      'cronSecret',
    ]) {
      assert.ok(
        !guardLine.includes(envValueName),
        `${label} guard line must not reference ${envValueName}`,
      );
    }

    assert.match(source, /Deno\.serve\(/, `${label} starts Deno.serve`);
    assert.ok(source.includes('handler(req)'), `${label} delegates to the shared handler`);
  }
});
