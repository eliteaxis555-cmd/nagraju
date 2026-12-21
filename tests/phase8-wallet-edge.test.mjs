// Zero-dependency tests for Phase 8 wallet Edge handlers, rules, store adapter
// and /credit tracer wiring (WALLET-01, WALLET-03, WALLET-04, UI-11, SEC-03,
// SEC-04, T-8-01..T-8-05).
// Run with: node --test tests/phase8-wallet-edge.test.mjs
//
// Fake auth/store adapters, fixed injected clock and Web Request/Response
// only; no network, database, credentials or env-file reads. Synthetic data.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createWalletSummaryHandler,
  createWalletTopupHandler,
} from '../supabase/functions/_shared/wallet-handlers.ts';
import {
  normaliseWalletErrorCode,
  shapeWalletSummaryResult,
  shapeWalletTopupResult,
  validateWalletSummaryBody,
  validateWalletTopupBody,
} from '../supabase/functions/_shared/wallet-rules.ts';
import { createSupabaseWalletStore } from '../supabase/functions/_shared/wallet-store-supabase.ts';
import * as formatModule from '../src/lib/format.mjs';
import * as creditModule from '../src/lib/credit.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const TOKEN = 'tok-synthetic-p8-01';
const USER_ID = '00000000-0000-4000-8000-000000000811';
const RAW_DB_TEXT = 'raw-db-detail-Synthetic-Secret-P8';
const PHONE = '+919000000811';
const FIXED_NOW = '2026-12-21T04:10:00.000Z';

const SUMMARY_OK = {
  ok: true,
  balance: 1500.5,
  currency: 'INR',
  rate_in_force: {
    client_rate_per_min: 4.25,
    increment_sec: 60,
    effective_from: '2026-12-01',
  },
  days_of_credit_left: 12.5,
  average_daily_usage: { amount: 120, window_days: 7 },
  alert_state: {
    level: 'ok',
    low_credit_level: 500,
    negative_grace: 200,
    reached_grace_limit: false,
  },
};

const TOPUP_RESULT = {
  ok: true,
  entry_id: 91,
  recorded_at: '2026-12-21T04:10:00.000Z',
  balance_after: 2500.5,
};

const VALID_TOPUP_BODY = {
  amount: 1000,
  gst_amount: 180,
  reference: '  UTR-P8-001  ',
  note: '  Synthetic note  ',
  idempotency_key: '  idem-p8-0001  ',
};

function makeRequest({ method = 'POST', headers = {}, body, url } = {}) {
  const h = { ...headers };
  let payload;
  if (body !== undefined) {
    if (!h['content-type']) h['content-type'] = 'application/json';
    payload = typeof body === 'string' ? body : JSON.stringify(body);
  }
  return new Request(url || 'http://localhost/functions/v1/wallet-test', {
    method,
    headers: h,
    body: payload,
  });
}

async function readJson(response) {
  const text = await response.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  return { text, body };
}

function assertNoLeak(text, extra = []) {
  for (const needle of [TOKEN, RAW_DB_TEXT, PHONE, 'provider_cost', 'provider_margin', ...extra]) {
    assert.ok(!text.includes(needle), `response must not leak ${needle}`);
  }
}

function makeAuth(options = {}) {
  const calls = [];
  const profile =
    options.profile !== undefined
      ? options.profile
      : { id: USER_ID, role: 'admin', active: true, full_name: 'Synthetic Admin' };
  return {
    calls,
    async verifyAccessToken(token) {
      calls.push({ op: 'verifyAccessToken', token });
      if (options.verifyThrows) throw new Error(`verify boom ${TOKEN} ${PHONE}`);
      if (options.verifyNull) return null;
      if (options.verifyResult !== undefined) return options.verifyResult;
      const id = profile && typeof profile.id === 'string' ? profile.id : USER_ID;
      return { id };
    },
    async loadProfile(userId) {
      calls.push({ op: 'loadProfile', userId });
      if (options.profileThrows) throw new Error(`profile boom ${TOKEN} ${RAW_DB_TEXT}`);
      if (options.profileRaw !== undefined) return options.profileRaw;
      return profile;
    },
  };
}

function makeStore(overrides = {}) {
  const calls = [];
  const defaults = {
    getWalletSummary: () => ({ ok: true, data: { ...SUMMARY_OK } }),
    recordTopup: () => ({ ok: true, data: { ...TOPUP_RESULT } }),
  };
  return {
    calls,
    async getWalletSummary(nowIso) {
      calls.push({ method: 'getWalletSummary', args: [nowIso] });
      const fn = overrides.getWalletSummary || defaults.getWalletSummary;
      return typeof fn === 'function' ? fn(nowIso) : fn;
    },
    async recordTopup(actor, payload) {
      calls.push({ method: 'recordTopup', args: [actor, payload] });
      const fn = overrides.recordTopup || defaults.recordTopup;
      return typeof fn === 'function' ? fn(actor, payload) : fn;
    },
  };
}

function createSummaryBundle(options = {}) {
  const auth = makeAuth(options.auth);
  const store = makeStore(options.store);
  const now = options.now !== undefined ? options.now : () => FIXED_NOW;
  const handler = createWalletSummaryHandler({ auth, store, now });
  return { auth, store, handler };
}

function createTopupBundle(options = {}) {
  const auth = makeAuth(options.auth);
  const store = makeStore(options.store);
  const handler = createWalletTopupHandler({ auth, store });
  return { auth, store, handler };
}

const authHeaders = (token = TOKEN) => ({ Authorization: `Bearer ${token}` });

// ---------------------------------------------------------------------------
// Static source contracts
// ---------------------------------------------------------------------------

test('1. wallet entries pin the Supabase client, env reads, OPTIONS-aware guard and safe wiring', () => {
  for (const [name, handlerName] of [
    ['wallet-summary', 'createWalletSummaryHandler'],
    ['wallet-topup', 'createWalletTopupHandler'],
  ]) {
    const source = read(`supabase/functions/${name}/index.ts`);
    assert.ok(source.includes("npm:@supabase/supabase-js@2.120.1"), `${name} pins supabase-js`);
    assert.ok(source.includes('createSupabaseDashboardAuth'), `${name} uses shared auth adapter`);
    assert.ok(source.includes('createSupabaseWalletStore'), `${name} uses wallet store`);
    assert.ok(source.includes(handlerName), `${name} calls ${handlerName}`);
    assert.ok(source.includes('--no-verify-jwt'), `${name} documents JWT verification off`);
    assert.ok(source.includes('Deno.serve'), `${name} serves via Deno`);

    const envReads = [...source.matchAll(/Deno\.env\.get\('([^']+)'\)/g)].map((m) => m[1]);
    assert.deepEqual(envReads, ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'], name);

    assert.ok(source.includes("req.method === 'OPTIONS'"), `${name} OPTIONS-aware guard`);
    assert.ok(source.includes('server_misconfigured'), `${name} misconfigured guard`);
    assert.ok(source.includes('status: 204'), `${name} preflight guard 204`);
    assert.ok(source.includes('status: 500'), `${name} misconfigured 500`);

    for (const forbidden of [
      'console.',
      'fetch(',
      'process.env',
      '.from(',
      '.rpc(',
      '.insert(',
      '.update(',
      '.delete(',
      '.upsert(',
      '.env.local',
    ]) {
      assert.ok(!source.includes(forbidden), `${name} must not contain ${forbidden}`);
    }
    assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source), `${name} has no sk_ literal`);
    assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source), `${name} has no whsec_ literal`);
    assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source), `${name} has no bearer literal`);
  }
});

test('2. wallet rules, handlers, store and page source contracts stay pure and allowlisted', () => {
  const rules = read('supabase/functions/_shared/wallet-rules.ts');
  assert.ok(rules.includes('validateWalletSummaryBody'));
  assert.ok(rules.includes('validateWalletTopupBody'));
  assert.ok(rules.includes('shapeWalletSummaryResult'));
  assert.ok(rules.includes('shapeWalletTopupResult'));
  assert.ok(rules.includes('normaliseWalletErrorCode'));
  assert.ok(rules.includes("invalid_amount"));
  assert.ok(rules.includes("invalid_reference"));
  assert.ok(rules.includes("invalid_payload"));
  for (const forbidden of ['console.', 'process.env', 'Deno.env', 'fetch(', 'node:', 'Date.now']) {
    assert.ok(!rules.includes(forbidden), `wallet-rules must not contain ${forbidden}`);
  }

  const handlers = read('supabase/functions/_shared/wallet-handlers.ts');
  assert.ok(handlers.includes('createWalletSummaryHandler'));
  assert.ok(handlers.includes('createWalletTopupHandler'));
  assert.ok(handlers.includes("from './dashboard-auth.ts'"));
  assert.ok(handlers.includes("from './wallet-rules.ts'"));
  assert.ok(handlers.includes('WALLET_SUMMARY_ROLES'));
  assert.ok(handlers.includes('WALLET_TOPUP_ROLES'));
  for (const helper of [
    'preflightResponse',
    'methodNotAllowed',
    'authenticateDashboardRequest',
    'readJsonBody',
    'jsonResponse',
  ]) {
    assert.ok(handlers.includes(helper), `handler uses ${helper}`);
  }
  const optionsChecks = handlers.match(/request\.method === 'OPTIONS'/g) || [];
  const nonPostChecks = handlers.match(/request\.method !== 'POST'/g) || [];
  assert.equal(optionsChecks.length, 2, 'both handlers check OPTIONS');
  assert.equal(nonPostChecks.length, 2, 'both handlers check non-POST');
  assert.ok(
    handlers.indexOf("request.method === 'OPTIONS'") < handlers.indexOf("request.method !== 'POST'"),
    'OPTIONS preflight is checked before the non-POST 405',
  );
  for (const forbidden of [
    'console.',
    'process.env',
    'Deno.env',
    'fetch(',
    'supabase-js',
    '.from(',
    '.insert(',
    '.update(',
    '.delete(',
    '.upsert(',
  ]) {
    assert.ok(!handlers.includes(forbidden), `wallet-handlers must not contain ${forbidden}`);
  }

  const store = read('supabase/functions/_shared/wallet-store-supabase.ts');
  assert.match(store, /rpc\('wallet_summary'/);
  assert.match(store, /rpc\('wallet_topup'/);
  for (const forbidden of [
    'console.',
    'process.env',
    'Deno.env',
    'fetch(',
    '.from(',
    '.insert(',
    '.update(',
    '.delete(',
    '.upsert(',
  ]) {
    assert.ok(!store.includes(forbidden), `wallet store must not contain ${forbidden}`);
  }

  const page = read('src/app/credit/page.jsx');
  assert.ok(page.startsWith("'use client';"), 'credit page is a client component');
  for (const needle of [
    'wallet-summary',
    'wallet-topup',
    'Loading Credit…',
    'Record a top-up',
    'id="main-content"',
    'Skip to main content',
    'All times shown in IST.',
    'If it keeps happening, contact your administrator or support.',
    'Calls are never stopped automatically when credit runs out.',
    'Only the client rate is stored. Provider cost and margin are not stored in the database and are never shown here.',
    'GST is recorded on the top-up entry and invoiced outside the dashboard; it is not added to the credit balance.',
    'Hold to record top-up',
    'Confirm and record',
    'Recording…',
    'role="meter"',
    'p8-skip-link',
    'aria-invalid',
    'aria-describedby',
    'title={formatDateTime(lastLoadedAt)}',
  ]) {
    assert.ok(page.includes(needle), `credit page must include ${needle}`);
  }
  for (const forbidden of [
    'console.',
    'localStorage',
    'sessionStorage',
    'dangerouslySetInnerHTML',
    'process.env',
    'error.message',
    'window.confirm',
    'next/image',
    '@supabase/supabase-js',
    'fetch(',
    '.insert(',
    '.update(',
    '.delete(',
    '.upsert(',
    '.rpc(',
    "select('*')",
    '/billing',
    '<img',
  ]) {
    assert.ok(!page.includes(forbidden), `credit page must not contain ${forbidden}`);
  }
  assert.ok(!/#[0-9a-fA-F]{6}\b/.test(page), 'credit page must not use raw hex colours');
  assert.ok(!/#[0-9a-fA-F]{3}\b/.test(page), 'credit page must not use raw hex colours');
  assert.ok(page.includes('invokeDashboardFunction(client, '), 'uses shared edge invoke helper');
  assert.ok(page.includes("'wallet-summary', {}"), 'summary body is an empty object');
  assert.ok(page.includes('invokeDashboardFunction(client, '), 'page uses shared Edge client');
});

test('3. credit page helper imports resolve to real files and every imported binding exists', () => {
  const pagePath = path.join(root, 'src/app/credit/page.jsx');
  const page = readFileSync(pagePath, 'utf8');
  const relativeImports = [...page.matchAll(/from\s+['"](\.\.\/\.\.\/lib\/[^'"]+)['"]/g)].map(
    (m) => m[1],
  );
  assert.ok(relativeImports.length >= 4, 'credit page imports lib helpers');
  for (const rel of relativeImports) {
    const resolved = path.resolve(path.dirname(pagePath), rel);
    assert.ok(existsSync(resolved), `credit page import ${rel} must resolve to an existing file`);
  }
  assert.ok(relativeImports.includes('../../lib/format.mjs'));
  assert.ok(relativeImports.includes('../../lib/credit.mjs'));

  const modulesByPath = {
    '../../lib/format.mjs': formatModule,
    '../../lib/credit.mjs': creditModule,
  };
  const constBindings = new Set(['HOLD_TO_CONFIRM_MS', 'TOAST_MS', 'IST_TIME_ZONE']);
  const namedImports = [
    ...page.matchAll(
      /import\s*\{([^}]+)\}\s*from\s*['"](\.\.\/\.\.\/lib\/(?:credit|format)\.mjs)['"]/g,
    ),
  ];
  assert.ok(namedImports.length >= 2, 'page imports named helpers from format and credit');
  for (const match of namedImports) {
    const mod = modulesByPath[match[2]];
    assert.ok(mod, `module ${match[2]} loaded`);
    const bindings = match[1]
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const pieces = part.split(/\s+as\s+/);
        return pieces[pieces.length - 1].trim();
      });
    for (const binding of bindings) {
      assert.ok(binding in mod, `${match[2]} must export ${binding}`);
      if (constBindings.has(binding)) {
        assert.ok(
          typeof mod[binding] === 'number' || typeof mod[binding] === 'string',
          `${binding} must be a value constant`,
        );
      } else {
        assert.equal(typeof mod[binding], 'function', `${binding} must be a function`);
      }
    }
  }

  for (const fn of [
    'formatRupees',
    'formatDateTime',
    'formatRelativeTime',
    'formatDuration',
    'formatRequestNumber',
    'formatShare',
    'formatCount',
  ]) {
    assert.equal(typeof formatModule[fn], 'function', `format.mjs exports ${fn}`);
  }
  assert.equal(formatModule.IST_TIME_ZONE, 'Asia/Kolkata');
  for (const fn of [
    'creditViewMode',
    'canRecordTopup',
    'canSeeCreditAlerts',
    'canSeeCreditGuard',
    'canSeeCreditLedger',
    'validateTopupForm',
    'buildWalletTopupBody',
    'generateIdempotencyKey',
    'buildTopupConsequence',
    'mapWalletError',
    'walletAlertState',
    'formatDaysCredit',
    'groupUsageByIstDay',
    'buildCreditViewModel',
  ]) {
    assert.equal(typeof creditModule[fn], 'function', `credit.mjs exports ${fn}`);
  }
  assert.equal(creditModule.HOLD_TO_CONFIRM_MS, 1500);
  assert.equal(creditModule.TOAST_MS, 6000);
});

// ---------------------------------------------------------------------------
// Handler pipeline: OPTIONS, methods, auth and role matrix
// ---------------------------------------------------------------------------

test('4. OPTIONS preflight returns 204 CORS headers before auth with zero calls for both handlers', async () => {
  for (const bundle of [
    { name: 'wallet-summary', ...createSummaryBundle() },
    { name: 'wallet-topup', ...createTopupBundle() },
  ]) {
    const response = await bundle.handler(makeRequest({ method: 'OPTIONS', headers: {} }));
    assert.equal(response.status, 204, bundle.name);
    assert.equal(response.headers.get('access-control-allow-origin'), '*', bundle.name);
    assert.equal(response.headers.get('access-control-allow-methods'), 'POST, OPTIONS', bundle.name);
    assert.equal(
      response.headers.get('access-control-allow-headers'),
      'authorization, apikey, content-type',
      bundle.name,
    );
    assert.equal(response.headers.get('Allow'), 'POST', bundle.name);
    assert.equal(bundle.auth.calls.length, 0, `${bundle.name} no auth calls`);
    assert.equal(bundle.store.calls.length, 0, `${bundle.name} no store calls`);
  }
});

test('5. non-POST requests return 405 with Allow: POST and zero auth/store calls', async () => {
  for (const bundle of [
    { name: 'wallet-summary', ...createSummaryBundle() },
    { name: 'wallet-topup', ...createTopupBundle() },
  ]) {
    for (const method of ['GET', 'PUT', 'DELETE']) {
      const response = await bundle.handler(makeRequest({ method, headers: authHeaders() }));
      const { body, text } = await readJson(response);
      assert.equal(response.status, 405, `${bundle.name} ${method}`);
      assert.equal(response.headers.get('Allow'), 'POST', `${bundle.name} ${method}`);
      assert.deepEqual(body, { ok: false, error: 'method_not_allowed' });
      assert.equal(bundle.auth.calls.length, 0);
      assert.equal(bundle.store.calls.length, 0);
      assertNoLeak(text);
    }
  }
});

test('6. wallet-summary allows all four active roles and rejects missing/invalid auth with 401/403', async () => {
  for (const role of ['admin', 'manager', 'agent', 'viewer']) {
    const bundle = createSummaryBundle({
      auth: { profile: { id: USER_ID, role, active: true, full_name: 'Synthetic Role' } },
    });
    const response = await bundle.handler(makeRequest({ headers: authHeaders(), body: {} }));
    const { body, text } = await readJson(response);
    assert.equal(response.status, 200, role);
    assert.deepEqual(body, SUMMARY_OK, role);
    assert.equal(bundle.store.calls.length, 1, role);
    assertNoLeak(text);
  }

  const failures = [
    { label: 'no header', request: makeRequest({ body: {} }), status: 401, error: 'unauthorized' },
    {
      label: 'basic header',
      request: makeRequest({ headers: { Authorization: 'Basic abc' }, body: {} }),
      status: 401,
      error: 'unauthorized',
    },
    {
      label: 'empty bearer',
      request: makeRequest({ headers: { Authorization: 'Bearer    ' }, body: {} }),
      status: 401,
      error: 'unauthorized',
    },
    {
      label: 'verify throws',
      options: { auth: { verifyThrows: true } },
      status: 401,
      error: 'unauthorized',
    },
    { label: 'verify null', options: { auth: { verifyNull: true } }, status: 401, error: 'unauthorized' },
    {
      label: 'verify bad id',
      options: { auth: { verifyResult: { id: '   ' } } },
      status: 401,
      error: 'unauthorized',
    },
    { label: 'profile null', options: { auth: { profileRaw: null } }, status: 403, error: 'forbidden' },
    {
      label: 'profile throws',
      options: { auth: { profileThrows: true } },
      status: 403,
      error: 'forbidden',
    },
    {
      label: 'inactive admin',
      options: { auth: { profile: { id: USER_ID, role: 'admin', active: false } } },
      status: 403,
      error: 'forbidden',
    },
    {
      label: 'unknown role',
      options: { auth: { profile: { id: USER_ID, role: 'owner', active: true } } },
      status: 403,
      error: 'forbidden',
    },
  ];
  for (const c of failures) {
    const bundle = createSummaryBundle(c.options || {});
    const response = await bundle.handler(c.request || makeRequest({ headers: authHeaders(), body: {} }));
    const { body, text } = await readJson(response);
    assert.equal(response.status, c.status, c.label);
    assert.deepEqual(body, { ok: false, error: c.error }, c.label);
    assert.equal(bundle.store.calls.length, 0, `${c.label} zero store calls`);
    assertNoLeak(text);
  }
});

test('7. wallet-topup is admin-only and rejects inactive/unknown/manager/agent/viewer/401 paths', async () => {
  {
    const bundle = createTopupBundle();
    const response = await bundle.handler(
      makeRequest({ headers: authHeaders(), body: VALID_TOPUP_BODY }),
    );
    const { body, text } = await readJson(response);
    assert.equal(response.status, 200);
    assert.deepEqual(body, TOPUP_RESULT);
    assert.equal(bundle.store.calls.length, 1);
    assertNoLeak(text);
  }

  for (const role of ['manager', 'agent', 'viewer']) {
    const bundle = createTopupBundle({
      auth: { profile: { id: USER_ID, role, active: true } },
    });
    const response = await bundle.handler(
      makeRequest({ headers: authHeaders(), body: VALID_TOPUP_BODY }),
    );
    const { body, text } = await readJson(response);
    assert.equal(response.status, 403, role);
    assert.deepEqual(body, { ok: false, error: 'forbidden' });
    assert.equal(bundle.store.calls.length, 0, `${role} zero store calls`);
    assertNoLeak(text);
  }

  const failures = [
    { options: { auth: { profile: { id: USER_ID, role: 'admin', active: false } } }, status: 403 },
    { options: { auth: { profile: { id: USER_ID, role: 'owner', active: true } } }, status: 403 },
    { options: { auth: { profileRaw: null } }, status: 403 },
    { options: { auth: { profileThrows: true } }, status: 403 },
    { options: { auth: { verifyNull: true } }, status: 401 },
    { options: { auth: { verifyThrows: true } }, status: 401 },
    { request: makeRequest({ body: VALID_TOPUP_BODY }), status: 401 },
  ];
  for (const c of failures) {
    const bundle = createTopupBundle(c.options || {});
    const response = await bundle.handler(
      c.request || makeRequest({ headers: authHeaders(), body: VALID_TOPUP_BODY }),
    );
    const { body, text } = await readJson(response);
    assert.equal(response.status, c.status);
    assert.ok(body && body.ok === false);
    assert.equal(bundle.store.calls.length, 0);
    assertNoLeak(text);
  }
});

// ---------------------------------------------------------------------------
// Summary body, success shape, allowlist and error mapping
// ---------------------------------------------------------------------------

test('8. wallet-summary requires strict {} body, caps bodies and calls store with injected now', async () => {
  const bundle = createSummaryBundle({ now: () => FIXED_NOW });
  const response = await bundle.handler(
    makeRequest({ headers: authHeaders(), body: {} }),
  );
  const { body, text } = await readJson(response);
  assert.equal(response.status, 200);
  assert.deepEqual(body, SUMMARY_OK);
  assert.deepEqual(Object.keys(body).sort(), [
    'alert_state',
    'average_daily_usage',
    'balance',
    'currency',
    'days_of_credit_left',
    'ok',
    'rate_in_force',
  ]);
  assert.deepEqual(Object.keys(body.rate_in_force).sort(), [
    'client_rate_per_min',
    'effective_from',
    'increment_sec',
  ]);
  assert.deepEqual(Object.keys(body.alert_state).sort(), [
    'level',
    'low_credit_level',
    'negative_grace',
    'reached_grace_limit',
  ]);
  assert.deepEqual(bundle.store.calls, [{ method: 'getWalletSummary', args: [FIXED_NOW] }]);
  assertNoLeak(text);

  // Date objects from the injected clock normalise to ISO strings.
  const dateBundle = createSummaryBundle({ now: () => new Date(FIXED_NOW) });
  const dateResponse = await dateBundle.handler(
    makeRequest({ headers: authHeaders(), body: {} }),
  );
  assert.equal(dateResponse.status, 200);
  assert.deepEqual(dateBundle.store.calls, [{ method: 'getWalletSummary', args: [FIXED_NOW] }]);

  const invalidCases = [
    { label: 'unknown key', body: { extra: 1 }, status: 400, error: 'invalid_payload' },
    { label: 'array body', body: '[]', status: 400, error: 'invalid_json' },
    { label: 'scalar body', body: '42', status: 400, error: 'invalid_json' },
    { label: 'malformed json', body: '{', status: 400, error: 'invalid_json' },
    { label: 'empty body', body: '', status: 400, error: 'invalid_json' },
  ];
  for (const c of invalidCases) {
    const b = createSummaryBundle();
    const res = await b.handler(makeRequest({ headers: authHeaders(), body: c.body }));
    const parsed = await readJson(res);
    assert.equal(res.status, c.status, c.label);
    assert.deepEqual(parsed.body, { ok: false, error: c.error }, c.label);
    assert.equal(b.store.calls.length, 0, `${c.label} zero store calls`);
    assertNoLeak(parsed.text);
  }

  const tooLongHeader = createSummaryBundle();
  const declaredResponse = await tooLongHeader.handler(
    makeRequest({
      headers: { ...authHeaders(), 'content-length': '65537' },
      body: {},
    }),
  );
  assert.equal(declaredResponse.status, 413);
  assert.deepEqual((await readJson(declaredResponse)).body, {
    ok: false,
    error: 'payload_too_large',
  });
  assert.equal(tooLongHeader.store.calls.length, 0);

  const oversizeBundle = createSummaryBundle();
  const oversizeBody = JSON.stringify({ pad: 'a'.repeat(70000) });
  const oversizeResponse = await oversizeBundle.handler(
    makeRequest({ headers: authHeaders(), body: oversizeBody }),
  );
  assert.equal(oversizeResponse.status, 413);
  assert.equal(oversizeBundle.store.calls.length, 0);
});

test('9. wallet-summary strips extra store fields and maps failures/malformed data to safe 500/403', async () => {
  {
    const polluted = {
      ...SUMMARY_OK,
      provider_cost: 99,
      provider_margin: 12,
      phone_e164: PHONE,
      transcript: 'Synthetic transcript',
      raw_error: RAW_DB_TEXT,
    };
    const bundle = createSummaryBundle({
      store: { getWalletSummary: () => ({ ok: true, data: polluted }) },
    });
    const response = await bundle.handler(makeRequest({ headers: authHeaders(), body: {} }));
    const { body, text } = await readJson(response);
    assert.equal(response.status, 200);
    assert.deepEqual(body, SUMMARY_OK);
    assert.equal('provider_cost' in body, false);
    assert.equal('phone_e164' in body, false);
    assertNoLeak(text, ['Synthetic transcript']);
  }

  const malformedData = [
    null,
    {},
    { ...SUMMARY_OK, ok: false },
    { ...SUMMARY_OK, currency: 'USD' },
    { ...SUMMARY_OK, balance: '1500' },
    { ...SUMMARY_OK, days_of_credit_left: '12' },
    { ...SUMMARY_OK, rate_in_force: { client_rate_per_min: '4', increment_sec: 60, effective_from: '2026-12-01' } },
    { ...SUMMARY_OK, average_daily_usage: { amount: '120', window_days: 7 } },
    { ...SUMMARY_OK, alert_state: { ...SUMMARY_OK.alert_state, level: 'unknown' } },
    { ...SUMMARY_OK, alert_state: { ...SUMMARY_OK.alert_state, reached_grace_limit: 'no' } },
    { ...SUMMARY_OK, alert_state: null },
  ];
  for (const data of malformedData) {
    const bundle = createSummaryBundle({
      store: { getWalletSummary: () => ({ ok: true, data }) },
    });
    const response = await bundle.handler(makeRequest({ headers: authHeaders(), body: {} }));
    const { body, text } = await readJson(response);
    assert.equal(response.status, 500);
    assert.deepEqual(body, { ok: false, error: 'invalid_response' });
    assertNoLeak(text);
  }

  const failures = [
    { store: { getWalletSummary: () => ({ ok: false, error: 'forbidden_actor' }) }, status: 403, error: 'forbidden' },
    { store: { getWalletSummary: () => ({ ok: false, error: 'invalid_payload' }) }, status: 400, error: 'invalid_payload' },
    { store: { getWalletSummary: () => ({ ok: false, error: `raw ${RAW_DB_TEXT}` }) }, status: 500, error: 'internal_error' },
    { store: { getWalletSummary: () => null }, status: 500, error: 'invalid_response' },
    { store: { getWalletSummary: () => 'nope' }, status: 500, error: 'invalid_response' },
    { store: { getWalletSummary: () => { throw new Error(`boom ${RAW_DB_TEXT}`); } }, status: 500, error: 'internal_error' },
  ];
  for (const c of failures) {
    const bundle = createSummaryBundle({ store: c.store });
    const response = await bundle.handler(makeRequest({ headers: authHeaders(), body: {} }));
    const { body, text } = await readJson(response);
    assert.equal(response.status, c.status);
    assert.deepEqual(body, { ok: false, error: c.error });
    assertNoLeak(text);
  }
});

// ---------------------------------------------------------------------------
// Topup validation, actor binding, response allowlist and error mapping
// ---------------------------------------------------------------------------

test('10. wallet-topup validates strictly, trims fields and binds the verified actor', async () => {
  const bundle = createTopupBundle();
  const response = await bundle.handler(
    makeRequest({ headers: authHeaders(), body: VALID_TOPUP_BODY }),
  );
  const { body, text } = await readJson(response);
  assert.equal(response.status, 200);
  assert.deepEqual(body, TOPUP_RESULT);
  assert.deepEqual(bundle.store.calls, [
    {
      method: 'recordTopup',
      args: [
        USER_ID,
        {
          amount: 1000,
          gst_amount: 180,
          reference: 'UTR-P8-001',
          note: 'Synthetic note',
          idempotency_key: 'idem-p8-0001',
        },
      ],
    },
  ]);
  assertNoLeak(text);

  // Optional note key and null/blank notes normalise to null.
  for (const bodyInput of [
    { amount: 5, gst_amount: 0, reference: 'R-1', idempotency_key: 'idem-key-01' },
    { amount: 5, gst_amount: 0, reference: 'R-1', note: null, idempotency_key: 'idem-key-01' },
    { amount: 5, gst_amount: 0, reference: 'R-1', note: '   ', idempotency_key: 'idem-key-01' },
  ]) {
    const b = createTopupBundle();
    const res = await b.handler(makeRequest({ headers: authHeaders(), body: bodyInput }));
    assert.equal(res.status, 200);
    assert.equal(b.store.calls.length, 1);
    assert.equal(b.store.calls[0].args[1].note, null);
  }

  // Duplicate idempotency result still returns the existing entry shape once.
  const dupBundle = createTopupBundle({
    store: {
      recordTopup: () => ({
        ok: true,
        data: { ok: true, entry_id: 91, recorded_at: '2026-12-21T04:10:00.000Z', balance_after: 3500.5 },
      }),
    },
  });
  const dupResponse = await dupBundle.handler(
    makeRequest({ headers: authHeaders(), body: VALID_TOPUP_BODY }),
  );
  const dupParsed = await readJson(dupResponse);
  assert.equal(dupResponse.status, 200);
  assert.deepEqual(dupParsed.body, {
    ok: true,
    entry_id: 91,
    recorded_at: '2026-12-21T04:10:00.000Z',
    balance_after: 3500.5,
  });
  assert.equal(dupBundle.store.calls.length, 1);
});

test('11. wallet-topup rejects invalid bodies/keys/types/bounds with pinned safe codes and zero store calls', async () => {
  const valid = { ...VALID_TOPUP_BODY };
  const cases = [
    ['unknown actor key', { ...valid, actor: USER_ID }, 'invalid_payload'],
    ['unknown kind key', { ...valid, kind: 'topup' }, 'invalid_payload'],
    ['unknown created_by key', { ...valid, created_by: USER_ID }, 'invalid_payload'],
    ['unknown call_id key', { ...valid, call_id: null }, 'invalid_payload'],
    ['missing amount', (({ amount, ...rest }) => rest)(valid), 'invalid_payload'],
    ['missing gst', (({ gst_amount, ...rest }) => rest)(valid), 'invalid_payload'],
    ['missing reference', (({ reference, ...rest }) => rest)(valid), 'invalid_payload'],
    ['missing idempotency', (({ idempotency_key, ...rest }) => rest)(valid), 'invalid_payload'],
    ['amount zero', { ...valid, amount: 0 }, 'invalid_amount'],
    ['amount negative', { ...valid, amount: -1 }, 'invalid_amount'],
    ['amount over max', { ...valid, amount: 9999999.01 }, 'invalid_amount'],
    ['amount 3 decimals', { ...valid, amount: 1.234 }, 'invalid_amount'],
    ['amount 1.005', { ...valid, amount: 1.005 }, 'invalid_amount'],
    ['amount string', { ...valid, amount: '1000' }, 'invalid_amount'],
    ['amount null', { ...valid, amount: null }, 'invalid_amount'],
    ['gst negative', { ...valid, gst_amount: -1 }, 'invalid_amount'],
    ['gst greater than amount', { ...valid, amount: 1000, gst_amount: 1000.01 }, 'invalid_amount'],
    ['gst 3 decimals', { ...valid, gst_amount: 18.001 }, 'invalid_amount'],
    ['gst string', { ...valid, gst_amount: '180' }, 'invalid_amount'],
    ['reference blank', { ...valid, reference: '   ' }, 'invalid_reference'],
    ['reference over 120', { ...valid, reference: 'x'.repeat(121) }, 'invalid_reference'],
    ['reference number', { ...valid, reference: 42 }, 'invalid_reference'],
    ['note over 500', { ...valid, note: 'n'.repeat(501) }, 'invalid_payload'],
    ['note object', { ...valid, note: { text: 'x' } }, 'invalid_payload'],
    ['idempotency short', { ...valid, idempotency_key: 'short' }, 'invalid_payload'],
    ['idempotency over 100', { ...valid, idempotency_key: 'x'.repeat(101) }, 'invalid_payload'],
    ['idempotency space', { ...valid, idempotency_key: 'has space key' }, 'invalid_payload'],
    ['idempotency slash', { ...valid, idempotency_key: 'bad/slash-key' }, 'invalid_payload'],
    ['idempotency number', { ...valid, idempotency_key: 12345678 }, 'invalid_payload'],
  ];
  for (const [label, body, error] of cases) {
    const bundle = createTopupBundle();
    const response = await bundle.handler(makeRequest({ headers: authHeaders(), body }));
    const { body: parsed, text } = await readJson(response);
    assert.equal(response.status, 400, label);
    assert.deepEqual(parsed, { ok: false, error }, label);
    assert.equal(bundle.store.calls.length, 0, `${label} zero store calls`);
    assertNoLeak(text);
    assert.ok(!text.includes('Synthetic note'), `${label} does not echo note`);
    assert.ok(!text.includes('UTR-P8-001'), `${label} does not echo reference`);
  }

  // Valid boundaries accepted.
  for (const [label, bodyInput] of [
    ['max amount', { ...valid, amount: 9999999, gst_amount: 9999999, reference: 'x'.repeat(120), note: 'n'.repeat(500) }],
    ['min amount', { ...valid, amount: 0.01, gst_amount: 0 }],
    ['gst equals amount', { ...valid, amount: 100, gst_amount: 100 }],
    ['note omitted', (({ note, ...rest }) => rest)(valid)],
  ]) {
    const b = createTopupBundle();
    const res = await b.handler(makeRequest({ headers: authHeaders(), body: bodyInput }));
    assert.equal(res.status, 200, label);
    assert.equal(b.store.calls.length, 1, label);
  }

  const malformed = createTopupBundle();
  const malformedResponse = await malformed.handler(
    makeRequest({ headers: authHeaders(), body: '[]' }),
  );
  assert.equal(malformedResponse.status, 400);
  assert.equal(malformed.store.calls.length, 0);

  const oversize = createTopupBundle();
  const oversizeResponse = await oversize.handler(
    makeRequest({
      headers: { ...authHeaders(), 'content-length': '65537' },
      body: VALID_TOPUP_BODY,
    }),
  );
  assert.equal(oversizeResponse.status, 413);
  assert.equal(oversize.store.calls.length, 0);
});

test('12. wallet-topup response allowlist strips extras, optional balance_after and safe errors', async () => {
  {
    const polluted = {
      ...TOPUP_RESULT,
      reference: 'UTR-SECRET',
      note: 'Synthetic private note',
      provider_cost: 55,
      provider_margin: 7,
      phone_e164: PHONE,
      created_by: USER_ID,
    };
    const bundle = createTopupBundle({
      store: { recordTopup: () => ({ ok: true, data: polluted }) },
    });
    const response = await bundle.handler(
      makeRequest({ headers: authHeaders(), body: VALID_TOPUP_BODY }),
    );
    const { body, text } = await readJson(response);
    assert.equal(response.status, 200);
    assert.deepEqual(body, TOPUP_RESULT);
    assert.deepEqual(Object.keys(body).sort(), [
      'balance_after',
      'entry_id',
      'ok',
      'recorded_at',
    ]);
    assertNoLeak(text, ['UTR-SECRET', 'Synthetic private note']);
  }

  {
    const bundle = createTopupBundle({
      store: {
        recordTopup: () => ({
          ok: true,
          data: { ok: true, entry_id: 'entry-91', recorded_at: '2026-12-21T04:10:00.000Z' },
        }),
      },
    });
    const response = await bundle.handler(
      makeRequest({ headers: authHeaders(), body: VALID_TOPUP_BODY }),
    );
    const { body } = await readJson(response);
    assert.equal(response.status, 200);
    assert.deepEqual(body, {
      ok: true,
      entry_id: 'entry-91',
      recorded_at: '2026-12-21T04:10:00.000Z',
    });
    assert.equal('balance_after' in body, false);
  }

  const malformedData = [
    null,
    {},
    { ...TOPUP_RESULT, ok: false },
    { ...TOPUP_RESULT, entry_id: '' },
    { ...TOPUP_RESULT, entry_id: null },
    { ...TOPUP_RESULT, recorded_at: '' },
    { ...TOPUP_RESULT, balance_after: '2500' },
  ];
  for (const data of malformedData) {
    const bundle = createTopupBundle({
      store: { recordTopup: () => ({ ok: true, data }) },
    });
    const response = await bundle.handler(
      makeRequest({ headers: authHeaders(), body: VALID_TOPUP_BODY }),
    );
    const { body, text } = await readJson(response);
    assert.equal(response.status, 500);
    assert.deepEqual(body, { ok: false, error: 'invalid_response' });
    assertNoLeak(text);
  }

  const failures = [
    { store: { recordTopup: () => ({ ok: false, error: 'invalid_amount' }) }, status: 400, error: 'invalid_amount' },
    { store: { recordTopup: () => ({ ok: false, error: 'invalid_reference' }) }, status: 400, error: 'invalid_reference' },
    { store: { recordTopup: () => ({ ok: false, error: 'invalid_payload' }) }, status: 400, error: 'invalid_payload' },
    { store: { recordTopup: () => ({ ok: false, error: 'forbidden_actor' }) }, status: 403, error: 'forbidden' },
    { store: { recordTopup: () => ({ ok: false, error: 'forbidden' }) }, status: 403, error: 'forbidden' },
    { store: { recordTopup: () => ({ ok: false, error: `raw ${RAW_DB_TEXT}` }) }, status: 500, error: 'internal_error' },
    { store: { recordTopup: () => null }, status: 500, error: 'invalid_response' },
    { store: { recordTopup: () => 'nope' }, status: 500, error: 'invalid_response' },
    { store: { recordTopup: () => { throw new Error(`boom ${RAW_DB_TEXT}`); } }, status: 500, error: 'internal_error' },
  ];
  for (const c of failures) {
    const bundle = createTopupBundle({ store: c.store });
    const response = await bundle.handler(
      makeRequest({ headers: authHeaders(), body: VALID_TOPUP_BODY }),
    );
    const { body, text } = await readJson(response);
    assert.equal(response.status, c.status);
    assert.deepEqual(body, { ok: false, error: c.error });
    assertNoLeak(text);
  }
});

// ---------------------------------------------------------------------------
// Rules direct checks and Supabase store adapter
// ---------------------------------------------------------------------------

test('13. wallet rules directly enforce body allowlists, shapers and safe error normalisation', () => {
  assert.deepEqual(validateWalletSummaryBody({}), { ok: true });
  assert.deepEqual(validateWalletSummaryBody({ a: 1 }), { ok: false, error: 'invalid_payload' });
  assert.deepEqual(validateWalletSummaryBody(null), { ok: false, error: 'invalid_payload' });

  const validated = validateWalletTopupBody({
    amount: 100.5,
    gst_amount: 18.09,
    reference: '  REF-1  ',
    note: '  note  ',
    idempotency_key: '  key-12345  ',
  });
  assert.deepEqual(validated, {
    ok: true,
    payload: {
      amount: 100.5,
      gst_amount: 18.09,
      reference: 'REF-1',
      note: 'note',
      idempotency_key: 'key-12345',
    },
  });
  assert.deepEqual(
    validateWalletTopupBody({ amount: '100', gst_amount: 0, reference: 'R', idempotency_key: 'key-12345' }),
    { ok: false, error: 'invalid_amount' },
  );
  assert.deepEqual(
    validateWalletTopupBody({ amount: 100, gst_amount: 0, reference: ' ', idempotency_key: 'key-12345' }),
    { ok: false, error: 'invalid_reference' },
  );

  assert.deepEqual(shapeWalletSummaryResult({ ...SUMMARY_OK, extra: 'x' }), {
    ok: true,
    data: SUMMARY_OK,
  });
  assert.deepEqual(shapeWalletSummaryResult({ ...SUMMARY_OK, balance: 'x' }), {
    ok: false,
    error: 'invalid_response',
  });
  assert.deepEqual(shapeWalletTopupResult(TOPUP_RESULT), { ok: true, data: TOPUP_RESULT });
  assert.deepEqual(shapeWalletTopupResult({ ...TOPUP_RESULT, entry_id: null }), {
    ok: false,
    error: 'invalid_response',
  });

  assert.equal(normaliseWalletErrorCode('forbidden_actor'), 'forbidden');
  assert.equal(normaliseWalletErrorCode('invalid_amount'), 'invalid_amount');
  assert.equal(normaliseWalletErrorCode('invalid_reference'), 'invalid_reference');
  assert.equal(normaliseWalletErrorCode('invalid_payload'), 'invalid_payload');
  assert.equal(normaliseWalletErrorCode(`raw ${RAW_DB_TEXT}`), 'store_error');
  assert.equal(normaliseWalletErrorCode({ message: 'invalid_amount detail' }), 'invalid_amount');
});

test('14. Supabase wallet store calls the two RPCs once and maps results/errors safely', async () => {
  function makeClient(options = {}) {
    const rpcCalls = [];
    return {
      rpcCalls,
      async rpc(name, params) {
        rpcCalls.push({ name, params });
        if (options.throws) throw new Error(`rpc boom ${RAW_DB_TEXT}`);
        if (options.response !== undefined) return options.response;
        if (name === 'wallet_summary') {
          return { data: { ...SUMMARY_OK }, error: null };
        }
        return { data: { ...TOPUP_RESULT }, error: null };
      },
    };
  }

  {
    const client = makeClient();
    const store = createSupabaseWalletStore(client);
    const result = await store.getWalletSummary(FIXED_NOW);
    assert.deepEqual(result, { ok: true, data: SUMMARY_OK });
    assert.deepEqual(client.rpcCalls, [{ name: 'wallet_summary', params: { p_now: FIXED_NOW } }]);
  }

  {
    const client = makeClient();
    const store = createSupabaseWalletStore(client);
    const payload = { amount: 100, gst_amount: 18, reference: 'R', note: null, idempotency_key: 'key-12345' };
    const result = await store.recordTopup(USER_ID, payload);
    assert.deepEqual(result, { ok: true, data: TOPUP_RESULT });
    assert.deepEqual(client.rpcCalls, [
      { name: 'wallet_topup', params: { p_actor: USER_ID, p_payload: payload } },
    ]);
  }

  // Validation guards avoid any RPC call.
  {
    const client = makeClient();
    const store = createSupabaseWalletStore(client);
    assert.deepEqual(await store.getWalletSummary(''), { ok: false, error: 'invalid_payload' });
    assert.equal((await store.getWalletSummary(null)).ok, false);
    assert.deepEqual(await store.recordTopup('', { a: 1 }), { ok: false, error: 'invalid_payload' });
    assert.deepEqual(await store.recordTopup(USER_ID, null), { ok: false, error: 'invalid_payload' });
    assert.equal(client.rpcCalls.length, 0);
  }

  const errorCases = [
    { response: { data: null, error: { message: 'invalid_amount' } }, expected: 'invalid_amount' },
    { response: { data: null, error: { message: 'invalid_reference' } }, expected: 'invalid_reference' },
    { response: { data: null, error: { message: 'invalid_payload' } }, expected: 'invalid_payload' },
    { response: { data: null, error: { message: 'forbidden_actor' } }, expected: 'forbidden' },
    { response: { data: null, error: { message: `raw ${RAW_DB_TEXT}` } }, expected: 'store_error' },
    { response: { data: { ok: false, error: 'invalid_amount' }, error: null }, expected: 'invalid_amount' },
    { response: { data: { ok: false, error: `raw ${RAW_DB_TEXT}` }, error: null }, expected: 'store_error' },
    { response: { data: null, error: null }, expected: 'invalid_rpc_response' },
    { response: null, expected: 'invalid_rpc_response' },
  ];
  for (const c of errorCases) {
    const store = createSupabaseWalletStore(makeClient({ response: c.response }));
    const result = await store.getWalletSummary(FIXED_NOW);
    assert.deepEqual(result, { ok: false, error: c.expected });
  }
  {
    const store = createSupabaseWalletStore(makeClient({ throws: true }));
    assert.deepEqual(await store.getWalletSummary(FIXED_NOW), { ok: false, error: 'store_error' });
    assert.deepEqual(await store.recordTopup(USER_ID, { a: 1 }), { ok: false, error: 'store_error' });
  }
});
