// Static-source tests for the five Phase 5 thin Deno contacts Edge entries
// (UI-04, UI-14, PRIV-05, CALLER-06, T-5-16).
// Run with: node --test tests/phase5-contacts-entries.test.mjs
//
// No Deno runtime is required: each entry is checked as source text for the
// pinned supabase-js import, env allowlist, thin wiring to the matching
// contacts handler plus shared auth/store adapters, the constant
// misconfigured guard, documented --no-verify-jwt + handler-side Bearer
// verification and the absence of logs, secrets or inline request logic.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const ENTRIES = [
  {
    file: 'supabase/functions/contacts-update/index.ts',
    name: 'contacts-update',
    handlerName: 'createContactsUpdateHandler',
    requirements: ['UI-04', 'UI-14'],
  },
  {
    file: 'supabase/functions/contact-block/index.ts',
    name: 'contact-block',
    handlerName: 'createContactBlockHandler',
    requirements: ['UI-04'],
  },
  {
    file: 'supabase/functions/contact-notes/index.ts',
    name: 'contact-notes',
    handlerName: 'createContactNoteHandler',
    requirements: ['UI-04'],
  },
  {
    file: 'supabase/functions/lead-score-override/index.ts',
    name: 'lead-score-override',
    handlerName: 'createLeadScoreOverrideHandler',
    requirements: ['UI-04', 'CALLER-06'],
  },
  {
    file: 'supabase/functions/contact-erase/index.ts',
    name: 'contact-erase',
    handlerName: 'createContactEraseHandler',
    requirements: ['PRIV-05', 'UI-04'],
  },
];

const ALL_HANDLER_NAMES = ENTRIES.map((entry) => entry.handlerName);

const FORBIDDEN_ENV_NAMES = [
  'SARVAM_API_KEY',
  'TOOL_SECRET',
  'CRON_SECRET',
  'SARVAM_WEBHOOK_SIGNING_SECRET',
  'TICKET_TOOL_MODE',
  'START_HOOK_MODE',
];

const FORBIDDEN_PATTERNS = [
  'console.',
  'process.env',
  'fetch(',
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
];

function envReads(source) {
  return [...source.matchAll(/Deno\.env\.get\('([^']+)'\)/g)]
    .map((match) => match[1])
    .sort();
}

test('1. all five contacts-domain entries exist and import only the pinned supabase-js version', () => {
  for (const entry of ENTRIES) {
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
  }
});

test('2. each entry imports its own handler and the shared auth/store adapter factories only', () => {
  for (const entry of ENTRIES) {
    const source = read(entry.file);

    assert.ok(
      source.includes(
        `import { ${entry.handlerName} } from '../_shared/contacts-handlers.ts';`,
      ),
      `${entry.name} imports ${entry.handlerName}`,
    );
    assert.ok(
      source.includes(
        "import { createSupabaseDashboardAuth } from '../_shared/dashboard-auth-supabase.ts';",
      ),
      `${entry.name} imports createSupabaseDashboardAuth`,
    );
    assert.ok(
      source.includes(
        "import { createSupabaseDashboardStore } from '../_shared/dashboard-store-supabase.ts';",
      ),
      `${entry.name} imports createSupabaseDashboardStore`,
    );
    assert.ok(
      source.includes(`${entry.handlerName}({`),
      `${entry.name} calls its handler factory`,
    );

    for (const other of ALL_HANDLER_NAMES) {
      if (other === entry.handlerName) continue;
      assert.ok(!source.includes(other), `${entry.name} must not reference ${other}`);
    }
  }
});

test('3. env reads use only SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY via Deno.env.get', () => {
  for (const entry of ENTRIES) {
    const source = read(entry.file);
    assert.deepEqual(
      envReads(source),
      ['SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_URL'],
      `${entry.name} reads only the two allowed env names`,
    );
    assert.equal(
      (source.match(/Deno\.env\b/g) ?? []).length,
      2,
      `${entry.name} has exactly two Deno.env accesses`,
    );
    for (const envName of ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']) {
      assert.ok(
        source.includes(`Deno.env.get('${envName}')`),
        `${entry.name} reads ${envName}`,
      );
    }
    for (const forbidden of FORBIDDEN_ENV_NAMES) {
      assert.ok(!source.includes(forbidden), `${entry.name} must not mention ${forbidden}`);
    }
  }
});

test('4. entries stay thin and secret-free: no logs, fetch, direct table access, env files or inline parsing', () => {
  for (const entry of ENTRIES) {
    const source = read(entry.file);
    for (const forbidden of FORBIDDEN_PATTERNS) {
      assert.ok(
        !source.includes(forbidden),
        `${entry.name} must not contain ${forbidden}`,
      );
    }
    assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source), `${entry.name} no sk_ literal`);
    assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source), `${entry.name} no whsec_ literal`);
    assert.ok(
      !/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source),
      `${entry.name} no bearer token literal`,
    );
    assert.ok(!source.includes('${'), `${entry.name} must not use string interpolation`);
  }
});

test('5. entries document --no-verify-jwt, handler-side Bearer auth and the browser invoke contract', () => {
  for (const entry of ENTRIES) {
    const source = read(entry.file);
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
    for (const requirement of entry.requirements) {
      assert.ok(
        source.includes(requirement),
        `${entry.name} links requirement ${requirement}`,
      );
    }
  }
});

test('6. misconfigured guard is constant, non-interpolated and wired to adapters and Deno.serve', () => {
  for (const entry of ENTRIES) {
    const source = read(entry.file);
    assert.ok(
      source.includes("JSON.stringify({ ok: false, error: 'server_misconfigured' })"),
      `${entry.name} guard returns the constant misconfigured body`,
    );
    assert.ok(source.includes('status: 500'), `${entry.name} guard uses status 500`);
    assert.equal(
      (source.match(/new Response\(/g) ?? []).length,
      1,
      `${entry.name} has one Response construction (the misconfigured guard)`,
    );
    assert.ok(
      source.includes('Deno.serve((req) => misconfiguredResponse(req))'),
      `${entry.name} serves the constant guard when misconfigured`,
    );
    assert.ok(
      source.includes('Deno.serve((req) => handler(req))'),
      `${entry.name} delegates requests to the handler`,
    );
    assert.ok(source.includes("req.method === 'OPTIONS'"), `${entry.name} guard handles OPTIONS`);
    assert.ok(source.includes("'access-control-allow-origin': '*'"), `${entry.name} guard sets allow-origin`);
    assert.ok(source.includes("'access-control-allow-methods': 'POST, OPTIONS'"), `${entry.name} guard sets allow-methods`);
    assert.ok(
      source.includes("'access-control-allow-headers': 'authorization, apikey, content-type'"),
      `${entry.name} guard sets allow-headers`,
    );
    assert.ok(source.includes('status: 204'), `${entry.name} guard returns 204 for OPTIONS`);
    assert.ok(source.includes('status: 500'), `${entry.name} guard returns 500 for misconfigured requests`);
    assert.ok(
      source.includes("const supabaseUrl = Deno.env.get('SUPABASE_URL');"),
      `${entry.name} reads SUPABASE_URL`,
    );
    assert.ok(
      source.includes("const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');"),
      `${entry.name} reads SUPABASE_SERVICE_ROLE_KEY`,
    );

    const guardLine = source
      .split(/\r?\n/)
      .find((line) => line.includes("error: 'server_misconfigured'"));
    assert.ok(guardLine, `${entry.name} guard line exists`);
    for (const envName of ['supabaseUrl', 'serviceRoleKey']) {
      assert.ok(
        !guardLine.includes(envName),
        `${entry.name} guard line must not reference ${envName}`,
      );
    }
    const responseLine = source
      .split(/\r?\n/)
      .find((line) => line.includes('new Response('));
    assert.ok(responseLine, `${entry.name} response line exists`);
    for (const envName of ['supabaseUrl', 'serviceRoleKey']) {
      assert.ok(
        !responseLine.includes(envName),
        `${entry.name} response line must not reference ${envName}`,
      );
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
      source.includes('auth: createSupabaseDashboardAuth(client)'),
      `${entry.name} wires the Supabase auth adapter`,
    );
    assert.ok(
      source.includes('store: createSupabaseDashboardStore(client)'),
      `${entry.name} wires the Supabase store adapter`,
    );
    assert.ok(
      source.includes('const handler = ' + entry.handlerName + '({'),
      `${entry.name} creates its matching handler with injected adapters`,
    );
  }
});
