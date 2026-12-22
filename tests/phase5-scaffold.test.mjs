// Zero-dependency static + pure contract tests for the Phase 5 frontend scaffold.
// Run with: node --test tests/phase5-scaffold.test.mjs
// This file only imports pure modules that load with no node_modules.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { normaliseBrowserConfig, getBrowserConfig } from '../src/lib/browser-config.mjs';
import {
  ROLES,
  CAPABILITIES,
  can,
  isValidRole,
  signInWithPassword,
  loadOwnProfile,
  checkSession,
  signOut,
  createSessionGuard,
} from '../src/lib/session.mjs';
import { invokeDashboardFunction } from '../src/lib/edge-client.mjs';
import { fetchAllRows, DEFAULT_PAGE_SIZE, MAX_PAGES } from '../src/lib/paging.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');
const exists = (rel) => existsSync(path.join(root, rel));

function walkFiles(relDir) {
  const absDir = path.join(root, relDir);
  if (!existsSync(absDir)) return [];
  const out = [];
  for (const entry of readdirSync(absDir)) {
    const abs = path.join(absDir, entry);
    const rel = path.join(relDir, entry).replace(/\\/g, '/');
    if (statSync(abs).isDirectory()) out.push(...walkFiles(rel));
    else out.push(rel);
  }
  return out;
}

const ALLOWED_ENV_NAMES = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'];
const FORBIDDEN_ENV_NAMES = ['SUPABASE_SERVICE_ROLE_KEY', 'SARVAM_API_KEY', 'TOOL_SECRET', 'CRON_SECRET'];

// ---------------------------------------------------------------------------
// Task 1 - static scaffold and guardrail assertions
// ---------------------------------------------------------------------------

test('package.json pins exact STACK versions, scripts and has no devDependencies', () => {
  assert.ok(exists('package.json'), 'package.json must exist');
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.name, 'ai-inbound-call-dashboard');
  assert.equal(pkg.private, true);
  assert.equal(pkg.version, '0.0.0');
  assert.deepEqual(pkg.scripts, { dev: 'next dev', build: 'next build' });
  assert.deepEqual(pkg.dependencies, {
    '@supabase/supabase-js': '2.120.1',
    next: '16.5.3',
    react: '19.3.1',
    'react-dom': '19.3.1',
  });
  assert.equal(pkg.devDependencies, undefined);
  assert.equal(pkg.peerDependencies, undefined);
  assert.equal(pkg.optionalDependencies, undefined);
  for (const [name, version] of Object.entries(pkg.dependencies)) {
    assert.match(version, /^\d+\.\d+\.\d+$/, `${name} must be an exact pinned version`);
  }
});

test('next.config.mjs configures host-neutral static export without unsupported flags', () => {
  assert.ok(exists('next.config.mjs'), 'next.config.mjs must exist');
  const config = read('next.config.mjs');
  assert.match(config, /output:\s*'export'/);
  assert.match(config, /trailingSlash:\s*true/);
  assert.match(config, /images:\s*\{\s*unoptimized:\s*true\s*\}/);
  assert.ok(!/\brewrites\s*:/.test(config), 'next config must not define rewrites');
  assert.ok(!/\bredirects\s*:/.test(config), 'next config must not define redirects');
  assert.ok(!/\bheaders\s*:/.test(config), 'next config must not define headers');
  assert.ok(!/\bbasePath\s*:/.test(config), 'next config must not define basePath');
  assert.ok(!/\bdistDir\s*:/.test(config), 'next config must not define distDir');
  assert.ok(!/\brevalidate\b/.test(config), 'next config must not use ISR/revalidate');
  assert.ok(!/next\/image/.test(config), 'next config must not reference next/image');
});

test('browser-config.mjs is the sole env reader with only the two allowed NEXT_PUBLIC names', () => {
  const srcFiles = walkFiles('src');
  assert.ok(srcFiles.includes('src/lib/browser-config.mjs'), 'browser-config.mjs must exist');
  const browserConfig = read('src/lib/browser-config.mjs');

  // Only browser-config.mjs among all frontend source files reads process.env.
  const envReaders = srcFiles.filter((file) => read(file).includes('process.env'));
  assert.deepEqual(envReaders, ['src/lib/browser-config.mjs'], 'only browser-config.mjs may read process.env');

  // Across all frontend source, only the two allowed NEXT_PUBLIC_* names appear.
  const nextPublicNames = new Set();
  for (const file of srcFiles) {
    const source = read(file);
    for (const match of source.matchAll(/NEXT_PUBLIC_[A-Z0-9_]+/g)) {
      nextPublicNames.add(match[0]);
    }
  }
  assert.deepEqual([...nextPublicNames].sort(), [...ALLOWED_ENV_NAMES].sort());

  // The two direct literals are the only process.env property reads in browser-config.mjs.
  const directReads = [...browserConfig.matchAll(/process\.env\.([A-Za-z0-9_]+)/g)]
    .map((match) => match[1])
    .sort();
  assert.deepEqual(directReads, [...ALLOWED_ENV_NAMES].sort());

  // Forbidden secret names and secret-shaped literals never appear in frontend source.
  for (const file of srcFiles) {
    const source = read(file);
    for (const name of FORBIDDEN_ENV_NAMES) {
      assert.ok(!source.includes(name), `${file} must not reference ${name}`);
    }
    assert.ok(!/service_role/i.test(source), `${file} must not reference service_role`);
    assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source), `${file} must not contain sk_ secret literals`);
    assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source), `${file} must not contain whsec_ secret literals`);
    assert.ok(!/Bearer [A-Za-z0-9._~-]{10,}/.test(source), `${file} must not contain hardcoded Bearer tokens`);
  }
});

test('pure modules imported by zero-dep tests have no framework imports; static-export guardrails hold', () => {
  const pureModules = ['src/lib/browser-config.mjs', 'src/lib/session.mjs', 'src/lib/edge-client.mjs'];
  for (const file of pureModules) {
    assert.ok(exists(file), `${file} must exist`);
    const source = read(file);
    assert.ok(!/@supabase\/supabase-js/.test(source), `${file} must not import supabase-js`);
    assert.ok(!/from\s+['"]react['"]/.test(source), `${file} must not import react`);
    assert.ok(!/from\s+['"]next(\/|['"])/.test(source), `${file} must not import next`);
    assert.ok(!/from\s+['"]node:/.test(source), `${file} must not import Node builtins`);
  }

  const edge = read('src/lib/edge-client.mjs');
  assert.match(edge, /import\s*\{\s*getBrowserConfig\s*\}\s*from\s*['"]\.\/browser-config\.mjs['"]/);
  assert.ok(!edge.includes('supabase-js'), 'edge-client must not reference supabase-js');
  assert.ok(!edge.includes('supabase-client'), 'edge-client must not import supabase-client');
  assert.match(edge, /const\s*\{\s*data\s*\}\s*=\s*await\s+client\.auth\.getSession\(\)/);
  assert.match(edge, /data\?\.session\?\.access_token/);
  assert.ok(!/(?<!data\?\.)session\?\.access_token/.test(edge), 'must not read session?.access_token directly');
  assert.match(edge, /Authorization:\s*'Bearer '\s*\+\s*token/);

  // Static-export / hygiene guardrails across all frontend source.
  const srcFiles = walkFiles('src');
  for (const file of srcFiles) {
    const source = read(file);
    assert.ok(!source.includes("'use server'"), `${file} must not use Server Actions`);
    assert.ok(!/\bcookies\s*\(/.test(source), `${file} must not call cookies()`);
    assert.ok(!source.includes('next/image'), `${file} must not use next/image`);
    assert.ok(!/console\s*\./.test(source), `${file} must not contain console output`);
    assert.ok(!source.includes('localStorage'), `${file} must not use localStorage`);
    assert.ok(!source.includes('sessionStorage'), `${file} must not use sessionStorage`);
    assert.ok(!source.includes('dangerouslySetInnerHTML'), `${file} must not use dangerouslySetInnerHTML`);
    assert.ok(!/service_role/i.test(source), `${file} must not reference service_role`);
  }
});

// ---------------------------------------------------------------------------
// Task 1 - browser-config pure tests
// ---------------------------------------------------------------------------

test('normaliseBrowserConfig validates, trims and normalises url/key without leaking values', () => {
  assert.deepEqual(
    normaliseBrowserConfig({ url: 'https://abc.supabase.co/', key: '  publishable-test-key  ' }),
    { ok: true, config: { url: 'https://abc.supabase.co', publishableKey: 'publishable-test-key' } },
  );
  assert.deepEqual(
    normaliseBrowserConfig({ url: 'http://localhost:54321///', key: 'key-test' }),
    { ok: true, config: { url: 'http://localhost:54321', publishableKey: 'key-test' } },
  );

  const invalidInputs = [
    undefined,
    null,
    {},
    { url: '', key: 'key' },
    { url: 'https://abc.supabase.co', key: '   ' },
    { url: 123, key: 'key' },
    { url: 'https://abc.supabase.co', key: 456 },
    { url: 'ftp://abc.supabase.co', key: 'key' },
    { url: 'not a url', key: 'key' },
  ];
  for (const input of invalidInputs) {
    assert.deepEqual(normaliseBrowserConfig(input), { ok: false, error: 'missing_config' });
  }
});

test('getBrowserConfig reads only the two env values and fails safe when missing', () => {
  const savedUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const savedKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  try {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    assert.deepEqual(getBrowserConfig(), { ok: false, error: 'missing_config' });

    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co/';
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'publishable-test-key';
    assert.deepEqual(getBrowserConfig(), {
      ok: true,
      config: { url: 'https://example.supabase.co', publishableKey: 'publishable-test-key' },
    });
  } finally {
    if (savedUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = savedUrl;
    if (savedKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = savedKey;
  }
});

// ---------------------------------------------------------------------------
// Task 1 - session / role / active-profile guard pure tests
// ---------------------------------------------------------------------------

test('ROLES and CAPABILITIES match the 05-UI-SPEC role matrix exactly', () => {
  assert.deepEqual(ROLES, ['admin', 'manager', 'agent', 'viewer']);
  assert.deepEqual(Object.keys(CAPABILITIES).sort(), [
    'addNotes',
    'blockContact',
    'eraseContact',
    'lockScore',
    'readManagerAlerts',
    'reviewCalls',
    'streamAudio',
    'updateAnyTicket',
    'updateAssignedTicket',
    'writeContacts',
  ]);
  assert.deepEqual(CAPABILITIES.writeContacts, ['admin', 'manager']);
  assert.deepEqual(CAPABILITIES.addNotes, ['admin', 'manager', 'agent']);
  assert.deepEqual(CAPABILITIES.blockContact, ['admin', 'manager']);
  assert.deepEqual(CAPABILITIES.lockScore, ['admin', 'manager']);
  assert.deepEqual(CAPABILITIES.eraseContact, ['admin', 'manager']);
  assert.deepEqual(CAPABILITIES.reviewCalls, ['admin', 'manager', 'agent']);
  assert.deepEqual(CAPABILITIES.streamAudio, ['admin', 'manager', 'agent']);
  assert.deepEqual(CAPABILITIES.updateAnyTicket, ['admin', 'manager']);
  assert.deepEqual(CAPABILITIES.updateAssignedTicket, ['agent']);
  assert.deepEqual(CAPABILITIES.readManagerAlerts, ['admin', 'manager']);

  assert.equal(can('viewer', 'streamAudio'), false);
  assert.equal(can('agent', 'addNotes'), true);
  assert.equal(can('agent', 'writeContacts'), false);
  assert.equal(can('admin', 'eraseContact'), true);
  assert.equal(can('agent', 'updateAssignedTicket'), true);
  assert.equal(can('manager', 'updateAnyTicket'), true);
  assert.equal(can('viewer', 'readManagerAlerts'), false);
  assert.equal(can('unknown', 'addNotes'), false);
  assert.equal(can('agent', 'not-a-capability'), false);

  assert.equal(isValidRole('admin'), true);
  assert.equal(isValidRole('viewer'), true);
  assert.equal(isValidRole('superuser'), false);
  assert.equal(isValidRole(null), false);
});

function makeProfileClient({ row, error = null, userId = 'u1' } = {}) {
  const calls = { table: null, select: [], eq: [], maybeSingle: 0 };
  const builder = {
    select(columns) {
      calls.select.push(columns);
      return builder;
    },
    eq(column, value) {
      calls.eq.push([column, value]);
      return builder;
    },
    async maybeSingle() {
      calls.maybeSingle += 1;
      return { data: row ?? null, error };
    },
  };
  return {
    calls,
    client: {
      from(table) {
        calls.table = table;
        return builder;
      },
    },
  };
}

test('loadOwnProfile reads own profile under RLS and fails closed for missing, inactive, unknown-role and mismatched rows', async () => {
  const active = makeProfileClient({ row: { id: 'u1', role: 'agent', active: true, full_name: 'Asha' } });
  assert.deepEqual(await loadOwnProfile(active.client, 'u1'), {
    ok: true,
    profile: { id: 'u1', role: 'agent', active: true, full_name: 'Asha' },
  });
  assert.equal(active.calls.table, 'profiles');
  assert.equal(active.calls.select[0], 'id, role, active, full_name');
  assert.deepEqual(active.calls.eq[0], ['id', 'u1']);

  const inactive = makeProfileClient({ row: { id: 'u1', role: 'agent', active: false, full_name: 'Asha' } });
  assert.deepEqual(await loadOwnProfile(inactive.client, 'u1'), { ok: false, reason: 'inactive' });

  const nullActive = makeProfileClient({ row: { id: 'u1', role: 'agent', active: null, full_name: 'Asha' } });
  assert.deepEqual(await loadOwnProfile(nullActive.client, 'u1'), { ok: false, reason: 'inactive' });

  const missing = makeProfileClient({ row: null });
  assert.deepEqual(await loadOwnProfile(missing.client, 'u1'), { ok: false, reason: 'missing' });

  const unknownRole = makeProfileClient({ row: { id: 'u1', role: 'superuser', active: true, full_name: 'Asha' } });
  assert.deepEqual(await loadOwnProfile(unknownRole.client, 'u1'), { ok: false, reason: 'missing' });

  const mismatch = makeProfileClient({ row: { id: 'u2', role: 'agent', active: true, full_name: 'Other' } });
  assert.deepEqual(await loadOwnProfile(mismatch.client, 'u1'), { ok: false, reason: 'missing' });

  const errored = makeProfileClient({ row: null, error: { message: 'rls denied' } });
  assert.deepEqual(await loadOwnProfile(errored.client, 'u1'), { ok: false, reason: 'error' });

  assert.deepEqual(await loadOwnProfile(missing.client, ''), { ok: false, reason: 'missing' });
});

test('signInWithPassword trims email, never returns credentials and maps errors safely', async () => {
  let captured = null;
  const client = {
    auth: {
      async signInWithPassword(args) {
        captured = args;
        return { data: { user: { id: 'u1' } }, error: null };
      },
    },
  };
  const result = await signInWithPassword(client, '  staff@example.com  ', 'synthetic-password');
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(captured, { email: 'staff@example.com', password: 'synthetic-password' });
  const serialised = JSON.stringify(result);
  assert.ok(!serialised.includes('synthetic-password'));
  assert.ok(!serialised.includes('staff@example.com'));

  const errorClient = {
    auth: {
      async signInWithPassword() {
        return { data: null, error: { message: 'Invalid login credentials' } };
      },
    },
  };
  assert.deepEqual(await signInWithPassword(errorClient, 'staff@example.com', 'wrong'), {
    ok: false,
    error: 'invalid_credentials',
  });

  const throwingClient = {
    auth: {
      async signInWithPassword() {
        throw new Error('network down');
      },
    },
  };
  assert.deepEqual(await signInWithPassword(throwingClient, 'staff@example.com', 'pw'), {
    ok: false,
    error: 'auth_unavailable',
  });

  let called = 0;
  const untouched = {
    auth: {
      async signInWithPassword() {
        called += 1;
        return { error: null };
      },
    },
  };
  assert.deepEqual(await signInWithPassword(untouched, '   ', 'pw'), {
    ok: false,
    error: 'invalid_credentials',
  });
  assert.equal(called, 0);
});

function makeCheckClient({ sessionPresent = true, profileRow, profileError = null, getUserResult = undefined } = {}) {
  const counts = { getSession: 0, getUser: 0, profileMaybeSingle: 0 };
  const builder = {
    select() {
      return builder;
    },
    eq() {
      return builder;
    },
    async maybeSingle() {
      counts.profileMaybeSingle += 1;
      return { data: profileRow ?? null, error: profileError };
    },
  };
  return {
    counts,
    client: {
      auth: {
        async getSession() {
          counts.getSession += 1;
          return sessionPresent
            ? { data: { session: { user: { id: 'u1' }, access_token: 'session-token-test' } }, error: null }
            : { data: { session: null }, error: null };
        },
        async getUser() {
          counts.getUser += 1;
          if (typeof getUserResult === 'function') return getUserResult();
          return getUserResult ?? { data: { user: { id: 'u1' } }, error: null };
        },
      },
      from() {
        return builder;
      },
    },
  };
}

test('checkSession resolves signed_out, active and inactive states using v2 {data:{session}} shape', async () => {
  const signedOut = makeCheckClient({ sessionPresent: false, profileRow: null });
  assert.deepEqual(await checkSession(signedOut.client), { status: 'signed_out' });
  assert.equal(signedOut.counts.getUser, 0);
  assert.equal(signedOut.counts.profileMaybeSingle, 0);

  const active = makeCheckClient({
    profileRow: { id: 'u1', role: 'manager', active: true, full_name: 'Ravi' },
  });
  const activeResult = await checkSession(active.client);
  assert.equal(activeResult.status, 'active');
  assert.deepEqual(activeResult.profile, { id: 'u1', role: 'manager', active: true, full_name: 'Ravi' });
  assert.deepEqual(activeResult.user, { id: 'u1' });
  assert.equal(active.counts.getSession, 1);
  assert.equal(active.counts.getUser, 1);
  assert.equal(active.counts.profileMaybeSingle, 1);

  // Legacy `session?.access_token` shape is ignored by getSession consumers.
  assert.equal('session' in activeResult, false);

  const inactive = makeCheckClient({
    profileRow: { id: 'u1', role: 'agent', active: false, full_name: 'Asha' },
  });
  assert.deepEqual(await checkSession(inactive.client), { status: 'inactive' });

  const missingProfile = makeCheckClient({ profileRow: null });
  assert.deepEqual(await checkSession(missingProfile.client), { status: 'inactive' });

  // getUser failure falls back to session.user.id.
  const fallbackUserId = makeCheckClient({
    profileRow: { id: 'u1', role: 'agent', active: true, full_name: 'Asha' },
    getUserResult: () => {
      throw new Error('user fetch failed');
    },
  });
  assert.equal((await checkSession(fallbackUserId.client)).status, 'active');
});

function makeGuardHarness() {
  const counts = { getSession: 0, getUser: 0, signOut: 0, unsubscribe: 0 };
  let row = { id: 'u1', role: 'agent', active: true, full_name: 'Asha' };
  let profileError = null;
  let sessionPresent = true;
  const timerState = { nextId: 1, timeouts: [], clearedTimeouts: [], intervals: [], clearedIntervals: [] };
  const listeners = { focus: [], visibilitychange: [], removed: [] };
  let authCb = null;
  let intervalCb = null;

  const builder = {
    select() {
      return builder;
    },
    eq() {
      return builder;
    },
    async maybeSingle() {
      return { data: row, error: profileError };
    },
  };
  const client = {
    auth: {
      async getSession() {
        counts.getSession += 1;
        return sessionPresent
          ? { data: { session: { user: { id: 'u1' }, access_token: 'session-token-test' } }, error: null }
          : { data: { session: null }, error: null };
      },
      async getUser() {
        counts.getUser += 1;
        return { data: { user: { id: 'u1' } }, error: null };
      },
      onAuthStateChange(cb) {
        authCb = cb;
        return {
          data: {
            subscription: {
              unsubscribe() {
                counts.unsubscribe += 1;
              },
            },
          },
        };
      },
      async signOut() {
        counts.signOut += 1;
        return { error: null };
      },
    },
    from() {
      return builder;
    },
  };

  return {
    client,
    counts,
    timerState,
    listeners,
    setRow(next) {
      row = next;
    },
    setSessionPresent(value) {
      sessionPresent = value;
    },
    triggerAuth() {
      assert.ok(authCb, 'auth callback must be registered');
      authCb();
    },
    tickInterval() {
      assert.ok(intervalCb, 'interval callback must be registered');
      intervalCb();
    },
    timerImpls: {
      setIntervalImpl(fn, ms) {
        intervalCb = fn;
        const id = timerState.nextId++;
        timerState.intervals.push({ id, fn, ms });
        return id;
      },
      clearIntervalImpl(id) {
        timerState.clearedIntervals.push(id);
      },
      setTimeoutImpl(fn, ms) {
        const id = timerState.nextId++;
        timerState.timeouts.push({ id, fn, ms });
        return id;
      },
      clearTimeoutImpl(id) {
        timerState.clearedTimeouts.push(id);
      },
      addEventListenerImpl(type, fn) {
        if (!listeners[type]) listeners[type] = [];
        listeners[type].push(fn);
      },
      removeEventListenerImpl(type, fn) {
        listeners.removed.push([type, fn]);
      },
    },
  };
}

const flushMicrotasks = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

test('createSessionGuard checks immediately, emits active once per check and deactivates on next tick', async () => {
  const h = makeGuardHarness();
  const events = [];
  let deactivated = 0;
  const guard = createSessionGuard(h.client, {
    onChange: (event) => events.push(event),
    onDeactivated: () => {
      deactivated += 1;
    },
    ...h.timerImpls,
  });

  assert.equal(h.timerState.intervals.length, 1);
  assert.equal(h.timerState.intervals[0].ms, 30000);
  assert.equal(h.listeners.focus.length, 1);
  assert.equal(h.listeners.visibilitychange.length, 1);

  const first = await guard.tick();
  assert.equal(first.status, 'active');
  assert.equal(h.counts.getSession, 1);
  assert.equal(events.length, 1);
  assert.equal(events[0].status, 'active');
  assert.deepEqual(events[0].profile, { id: 'u1', role: 'agent', active: true, full_name: 'Asha' });

  // Overlapping checks are coalesced onto the same in-flight promise.
  const p1 = guard.tick();
  const p2 = guard.tick();
  assert.equal(p1, p2);
  await p1;
  assert.equal(h.counts.getSession, 2);
  assert.equal(events.length, 2);

  // Interval callback triggers another check.
  h.tickInterval();
  await flushMicrotasks();
  await guard.tick();
  assert.equal(h.counts.getSession, 3);
  assert.equal(events.length, 3);

  // Turning active false makes the next check sign out, call onDeactivated and emit inactive.
  h.setRow({ id: 'u1', role: 'agent', active: false, full_name: 'Asha' });
  await guard.tick();
  assert.equal(h.counts.getSession, 4);
  assert.equal(h.counts.signOut, 1);
  assert.equal(deactivated, 1);
  assert.equal(events.length, 4);
  assert.deepEqual(events[3], { status: 'inactive' });

  guard.stop();
});

test('createSessionGuard defers auth events via 0ms timer (no synchronous check) and coalesces', async () => {
  const h = makeGuardHarness();
  const events = [];
  const guard = createSessionGuard(h.client, {
    onChange: (event) => events.push(event),
    ...h.timerImpls,
  });

  await guard.tick();
  assert.equal(h.counts.getSession, 1);
  assert.equal(h.timerState.timeouts.length, 0);

  h.triggerAuth();
  assert.equal(h.timerState.timeouts.length, 1);
  const deferred = h.timerState.timeouts[0];
  assert.equal(deferred.ms, 0);

  // No check runs synchronously or on plain microtask flush before the deferred callback fires.
  await flushMicrotasks();
  assert.equal(h.counts.getSession, 1);
  assert.equal(events.length, 1);

  deferred.fn();
  await guard.tick();
  assert.equal(h.counts.getSession, 2);
  assert.equal(events.length, 2);

  // Multiple auth events before the timer fires replace the pending timer.
  h.triggerAuth();
  const firstTimerId = h.timerState.timeouts[h.timerState.timeouts.length - 1].id;
  h.triggerAuth();
  assert.ok(h.timerState.clearedTimeouts.includes(firstTimerId), 'prior deferred timer must be cleared');
  const latest = h.timerState.timeouts[h.timerState.timeouts.length - 1];
  latest.fn();
  await guard.tick();
  assert.equal(h.counts.getSession, 3);

  guard.stop();
});

test('createSessionGuard stop clears interval, listeners, auth subscription and pending deferred timer', async () => {
  const h = makeGuardHarness();
  const events = [];
  const guard = createSessionGuard(h.client, {
    onChange: (event) => events.push(event),
    ...h.timerImpls,
  });

  await guard.tick();
  assert.equal(h.counts.getSession, 1);

  h.triggerAuth();
  const pendingTimer = h.timerState.timeouts[h.timerState.timeouts.length - 1];
  const focusListener = h.listeners.focus[0];
  const visibilityListener = h.listeners.visibilitychange[0];
  const intervalCb = h.timerState.intervals[0].fn;

  guard.stop();

  assert.deepEqual(h.timerState.clearedIntervals, [h.timerState.intervals[0].id]);
  assert.ok(h.timerState.clearedTimeouts.includes(pendingTimer.id), 'pending deferred timer must be cleared');
  assert.equal(h.counts.unsubscribe, 1);
  const removedTypes = h.listeners.removed.map(([type]) => type).sort();
  assert.deepEqual(removedTypes, ['focus', 'visibilitychange']);

  // Firing stale callbacks/listeners after stop does nothing.
  pendingTimer.fn();
  focusListener();
  visibilityListener();
  intervalCb();
  await flushMicrotasks();
  assert.equal(h.counts.getSession, 1);
  assert.equal(events.length, 1);

  // Second stop is a safe no-op.
  guard.stop();
  assert.equal(h.counts.unsubscribe, 1);
  assert.equal(h.listeners.removed.length, 2);

  const afterStop = await guard.tick();
  assert.equal(afterStop, null);
});

test('signOut calls auth.signOut and never throws', async () => {
  let calls = 0;
  const client = {
    auth: {
      async signOut() {
        calls += 1;
      },
    },
  };
  assert.deepEqual(await signOut(client), { ok: true });
  assert.equal(calls, 1);
  const throwing = {
    auth: {
      async signOut() {
        throw new Error('boom');
      },
    },
  };
  assert.deepEqual(await signOut(throwing), { ok: false });
});

// ---------------------------------------------------------------------------
// Task 1 - edge-client pure tests
// ---------------------------------------------------------------------------

const TEST_CONFIG = {
  ok: true,
  config: { url: 'https://example.supabase.co', publishableKey: 'publishable-key-test' },
};
const getTestConfig = () => TEST_CONFIG;

function sessionClient(getSessionResult) {
  return {
    auth: {
      async getSession() {
        return getSessionResult;
      },
    },
  };
}

function jsonResponse(status, payload) {
  return {
    status,
    async json() {
      return payload;
    },
  };
}

test('invokeDashboardFunction sends Bearer user token + publishable apikey to the named edge function', async () => {
  const fetchCalls = [];
  const fetchImpl = async (url, init) => {
    fetchCalls.push({ url, init });
    return jsonResponse(200, { ok: true, ticket_id: 't1' });
  };
  const client = sessionClient({ data: { session: { access_token: 'test-token' } }, error: null });
  const result = await invokeDashboardFunction(client, 'call-review', { action: 'star' }, { fetchImpl, getConfig: getTestConfig });

  assert.deepEqual(result, { ok: true, status: 200, data: { ok: true, ticket_id: 't1' } });
  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].url, 'https://example.supabase.co/functions/v1/call-review');
  assert.equal(fetchCalls[0].init.method, 'POST');
  assert.deepEqual(fetchCalls[0].init.headers, {
    'content-type': 'application/json',
    apikey: 'publishable-key-test',
    Authorization: 'Bearer test-token',
  });
  assert.equal(fetchCalls[0].init.headers.Authorization, 'Bearer ' + 'test-token');
  assert.deepEqual(JSON.parse(fetchCalls[0].init.body), { action: 'star' });
  assert.equal(JSON.stringify(result).includes('test-token'), false);
  assert.equal(JSON.stringify(result).includes('publishable-key-test'), false);

  // Default empty object body when body omitted.
  const secondCalls = [];
  await invokeDashboardFunction(client, 'tickets-update', undefined, {
    fetchImpl: async (url, init) => {
      secondCalls.push({ url, init });
      return jsonResponse(200, { ok: true });
    },
    getConfig: getTestConfig,
  });
  assert.deepEqual(JSON.parse(secondCalls[0].init.body), {});
});

test('invokeDashboardFunction fails closed on missing/invalid session token with zero fetch', async () => {
  let fetchCalls = 0;
  const fetchImpl = async () => {
    fetchCalls += 1;
    return jsonResponse(200, { ok: true });
  };
  const baseOptions = { fetchImpl, getConfig: getTestConfig };

  for (const getSessionResult of [
    { data: { session: null }, error: null },
    { data: null, error: null },
    { data: { session: {} }, error: null },
    { data: { session: { access_token: '   ' } }, error: null },
    { data: { session: { access_token: null } }, error: null },
    // Legacy non-v2 shape must NOT be read.
    { session: { access_token: 'legacy-token-test' } },
    null,
  ]) {
    const result = await invokeDashboardFunction(sessionClient(getSessionResult), 'call-review', {}, baseOptions);
    assert.deepEqual(result, { ok: false, status: 401, data: { ok: false, error: 'unauthorized' } });
    assert.equal(JSON.stringify(result).includes('legacy-token-test'), false);
  }
  assert.equal(fetchCalls, 0);
});

test('invokeDashboardFunction validates function name and config before any fetch', async () => {
  let fetchCalls = 0;
  let getSessionCalls = 0;
  const fetchImpl = async () => {
    fetchCalls += 1;
    return jsonResponse(200, { ok: true });
  };
  const client = {
    auth: {
      async getSession() {
        getSessionCalls += 1;
        return { data: { session: { access_token: 'test-token' } }, error: null };
      },
    },
  };

  for (const name of ['../x', 'UPPER', '', '-leading', 'has space', 'name_with_underscore', null, 42]) {
    const result = await invokeDashboardFunction(client, name, {}, { fetchImpl, getConfig: getTestConfig });
    assert.deepEqual(result, { ok: false, status: 0, data: { ok: false, error: 'invalid_function' } });
  }
  assert.equal(fetchCalls, 0);
  assert.equal(getSessionCalls, 0);

  const missingConfig = await invokeDashboardFunction(client, 'call-review', {}, {
    fetchImpl,
    getConfig: () => ({ ok: false, error: 'missing_config' }),
  });
  assert.deepEqual(missingConfig, { ok: false, status: 0, data: { ok: false, error: 'missing_config' } });
  assert.equal(fetchCalls, 0);
  assert.equal(getSessionCalls, 0);
});

test('invokeDashboardFunction sanitises non-JSON bodies, network errors and non-2xx statuses', async () => {
  const client = sessionClient({ data: { session: { access_token: 'test-token' } }, error: null });
  const options = (fetchImpl) => ({ fetchImpl, getConfig: getTestConfig });

  const nonJson = await invokeDashboardFunction(client, 'call-review', {}, options(async () => ({
    status: 502,
    async json() {
      throw new SyntaxError('Unexpected token');
    },
  })));
  assert.deepEqual(nonJson, { ok: false, status: 502, data: {} });

  const networkError = await invokeDashboardFunction(client, 'call-review', {}, options(async () => {
    throw new Error('offline');
  }));
  assert.deepEqual(networkError, { ok: false, status: 0, data: { ok: false, error: 'network_error' } });

  const serverError = await invokeDashboardFunction(client, 'call-review', {}, options(async () => jsonResponse(500, { ok: true })));
  assert.deepEqual(serverError, { ok: false, status: 500, data: { ok: true } });

  const logicalFailure = await invokeDashboardFunction(client, 'call-review', {}, options(async () => jsonResponse(200, { ok: false, error: 'forbidden' })));
  assert.deepEqual(logicalFailure, { ok: false, status: 200, data: { ok: false, error: 'forbidden' } });

  const nonObjectBody = await invokeDashboardFunction(client, 'call-review', {}, options(async () => jsonResponse(200, 'plain-text')));
  assert.deepEqual(nonObjectBody, { ok: false, status: 200, data: {} });

  for (const result of [nonJson, networkError, serverError, logicalFailure, nonObjectBody]) {
    assert.equal(JSON.stringify(result).includes('test-token'), false);
  }
});

// ---------------------------------------------------------------------------
// Task 2 - React shell, browser client, login, tokens and minimal Today
// ---------------------------------------------------------------------------

test('React shell files exist and supabase-client is the only static supabase-js import', () => {
  for (const file of [
    'src/lib/supabase-client.mjs',
    'src/lib/session-context.jsx',
    'src/app/layout.jsx',
    'src/app/globals.css',
    'src/app/login/page.jsx',
    'src/app/page.jsx',
  ]) {
    assert.ok(exists(file), `${file} must exist`);
  }

  const supabaseClient = read('src/lib/supabase-client.mjs');
  assert.match(supabaseClient, /import\s*\{\s*createClient\s*\}\s*from\s*['"]@supabase\/supabase-js['"]/);
  assert.match(supabaseClient, /import\s*\{\s*getBrowserConfig\s*\}\s*from\s*['"]\.\/browser-config\.mjs['"]/);
  assert.match(supabaseClient, /export\s*\{\s*getBrowserConfig\s*\}/);
  assert.match(supabaseClient, /persistSession:\s*true/);
  assert.match(supabaseClient, /autoRefreshToken:\s*true/);
  assert.match(supabaseClient, /detectSessionInUrl:\s*false/);
  assert.ok(!supabaseClient.includes('process.env'), 'supabase-client must not read env');

  const srcFiles = walkFiles('src');
  const supabaseImporters = srcFiles.filter((file) => read(file).includes('@supabase/supabase-js'));
  assert.deepEqual(supabaseImporters, ['src/lib/supabase-client.mjs'], 'only supabase-client.mjs may reference supabase-js');

  const libFiles = walkFiles('src/lib');
  const envReaders = libFiles.filter((file) => read(file).includes('process.env'));
  assert.deepEqual(envReaders, ['src/lib/browser-config.mjs'], 'browser-config remains sole env reader');
});

test('session-context uses checkSession/createSessionGuard and signs out deactivated users', () => {
  const source = read('src/lib/session-context.jsx');
  assert.ok(source.includes("'use client'"));
  assert.match(source, /import\s*\{[^}]*createDashboardClient[^}]*getBrowserConfig[^}]*\}\s*from\s*['"]\.\/supabase-client\.mjs['"]/);
  assert.match(source, /import\s*\{[^}]*createSessionGuard[^}]*\}\s*from\s*['"]\.\/session\.mjs['"]/);
  assert.ok(source.includes('checkSession('), 'session-context must call checkSession');
  assert.ok(source.includes('createSessionGuard('), 'session-context must call createSessionGuard');
  assert.ok(source.includes('signInWithPassword('), 'session-context must call signInWithPassword');
  assert.ok(source.includes('DashboardSessionProvider'));
  assert.ok(source.includes('useDashboardSession'));
  assert.ok(source.includes('onDeactivated'));
  assert.ok(source.includes('removeAllChannels'));
  assert.ok(source.includes('signed_out'));
  assert.ok(source.includes('inactive'));
  assert.ok(source.includes('config_error'));
  assert.ok(!source.includes('createClient('), 'session-context must not create a raw client');
  assert.ok(!source.includes('console'), 'session-context must not log');
});

test('layout.jsx provides protected shell, role-gated nav, role badge, IST label and sign out', () => {
  const source = read('src/app/layout.jsx');
  assert.ok(source.includes("'use client'"));
  assert.match(source, /import\s*\{\s*DashboardSessionProvider\s*,\s*useDashboardSession\s*\}\s*from\s*['"]\.\.\/lib\/session-context\.jsx['"]/);
  assert.match(source, /import\s*['"]\.\/globals\.css['"]/);
  assert.ok(source.includes('DashboardSessionProvider'));
  assert.ok(source.includes('@supabase') === false);
  assert.ok(source.includes("href: '/'"));
  assert.ok(source.includes("href: '/calls'"));
  assert.ok(source.includes("href: '/contacts'"));
  assert.ok(source.includes("href: '/tickets'"));
  assert.ok(source.includes('AI Inbound Call Dashboard'));
  assert.ok(source.includes('Signed in as'));
  assert.ok(source.includes('Times shown in IST'));
  assert.ok(source.includes('Sign out'));
  assert.ok(source.includes('Checking session'));
  assert.match(source, /role="status"[\s\S]{0,80}aria-live="polite"|aria-live="polite"[\s\S]{0,80}role="status"/);
  assert.ok(source.includes('status !== \'active\''));
  assert.ok(!source.includes('signInWithPassword'));
  assert.ok(!source.includes('createDashboardClient'));
  assert.ok(!source.includes('getBrowserConfig'));
  assert.ok(!source.includes('.auth.'));
});

test('globals.css defines 05-UI-SPEC tokens and utility classes with no external assets', () => {
  const css = read('src/app/globals.css');
  for (const token of [
    '--bg',
    '--surface',
    '--text',
    '--muted',
    '--border',
    '--primary',
    '--primary-ink',
    '--danger',
    '--warn-bg',
    '--warn-ink',
    '--ok-bg',
    '--ok-ink',
    '--radius',
    '--space-1',
    '--space-2',
    '--space-3',
    '--space-4',
    '--space-5',
    '--space-6',
  ]) {
    assert.ok(css.includes(token), `globals.css must define ${token}`);
  }
  for (const cls of [
    '.app-shell',
    '.app-nav',
    '.nav-link',
    '.nav-link-active',
    '.page',
    '.page-head',
    '.card',
    '.card-head',
    '.stack',
    '.row',
    '.wrap',
    '.grid-2',
    '.grid-3',
    '.muted',
    '.pill',
    '.pill-hot',
    '.pill-warm',
    '.pill-cold',
    '.pill-closed',
    '.pill-open',
    '.pill-in_progress',
    '.pill-waiting_customer',
    '.pill-resolved',
    '.pill-urgent',
    '.pill-high',
    '.pill-normal',
    '.pill-low',
    '.btn',
    '.btn-primary',
    '.btn-danger',
    '.btn-ghost',
    '.input',
    '.select',
    '.textarea',
    '.label',
    '.field',
    '.table-wrap',
    '.table',
    '.notice',
    '.notice-warn',
    '.notice-error',
    '.notice-ok',
    '.timeline',
    '.timeline-item',
    '.section-title',
    '.count-badge',
  ]) {
    assert.ok(css.includes(cls), `globals.css must define ${cls}`);
  }
  assert.ok(css.includes(':focus-visible'));
  assert.ok(css.includes('@media'));
  assert.ok(css.includes('max-width: 820px'));
  assert.ok(css.includes('-apple-system'));
  assert.ok(css.includes('Segoe UI'));
  assert.ok(css.includes('Noto Sans'));
  assert.ok(css.includes('font-size: 15px'));
  assert.ok(!/https?:\/\//.test(css), 'no external URLs in CSS');
  assert.ok(!/@import/.test(css), 'no CSS imports');
  assert.ok(
    !/url\((?!["']?\/fonts\/)/.test(css),
    'CSS may only reference local bundled /fonts/ assets',
  );
  assert.ok(css.includes('url("/fonts/geist-latin.woff2")'), 'bundled Geist font is declared');
});

test('login page has labelled email/password form, no self-signup, inactive handling and no direct auth calls', () => {
  const source = read('src/app/login/page.jsx');
  assert.ok(source.includes("'use client'"));
  assert.ok(source.includes('htmlFor="login-email"'));
  assert.ok(source.includes('htmlFor="login-password"'));
  assert.ok(source.includes('type="email"'));
  assert.ok(source.includes('type="password"'));
  assert.ok(source.includes('autoComplete="username"'));
  assert.ok(source.includes('autoComplete="current-password"'));
  assert.ok(source.includes('useDashboardSession'));
  assert.match(source, /\bsignIn\(/, 'login page must call context signIn');
  assert.ok(source.includes('This account is not active. Contact an administrator.'));
  assert.ok(source.includes('Sign-in failed. Check your email and password.'));
  assert.ok(source.includes('disabled={submitting}'));
  assert.ok(!/sign\s*-?\s*up/i.test(source), 'no self-signup link');
  assert.ok(!/register/i.test(source), 'no registration link');
  assert.ok(!source.includes('console.'), 'no console output');
  assert.ok(!source.includes('.auth.'), 'no direct auth calls');
  assert.ok(!source.includes('createClient('), 'no direct client creation');
  assert.ok(!source.includes('signInWithPassword('), 'no direct signInWithPassword call');
});

test('Today page reads masked views and RLS tables with lightweight columns only', () => {
  const source = read('src/app/page.jsx');
  assert.ok(source.includes("'use client'"));
  assert.ok(source.includes('useDashboardSession'));
  assert.match(source, /import\s*\{\s*buildTodayViewModel\s*\}\s*from\s*['"]\.\.\/lib\/today\.mjs['"]/);
  assert.match(source, /import\s*\{\s*formatIst\s*\}\s*from\s*['"]\.\.\/lib\/ist\.mjs['"]/);
  assert.match(source, /import\s*\{\s*useLiveRefresh\s*\}\s*from\s*['"]\.\.\/lib\/use-live-refresh\.mjs['"]/);

  assert.ok(source.includes(".from('tickets')"));
  assert.ok(source.includes(".from('v_calls_masked')"));
  assert.ok(source.includes(".from('v_followups_masked')"));
  assert.ok(source.includes("client.from('v_wallet')"));
  assert.ok(source.includes("client.from('settings')"));
  assert.ok(!source.includes(".from('calls')"), 'calls must be read through v_calls_masked');
  assert.ok(!source.includes(".from('followups')"), 'followups must be read through v_followups_masked');
  assert.ok(!source.includes(".from('contacts')"), 'Today must not read contacts');
  assert.ok(!source.includes('transcript'), 'Today must not select transcript');
  assert.ok(!source.includes('variables'), 'Today must not select variables');
  assert.ok(!source.includes('phone'), 'Today must not handle phone numbers or mask in React');

  const callsSelectMatch = source.match(/\.from\('v_calls_masked'\)\s*\.select\('([^']+)'\)/);
  assert.ok(callsSelectMatch, 'Today must select lightweight columns from v_calls_masked');
  for (const column of ['started_at', 'sentiment', 'review_flags', 'outcome', 'transferred', 'transfer_answered', 'unanswered_question', 'visit_planned', 'visit_branch', 'visit_time_text', 'summary']) {
    assert.ok(callsSelectMatch[1].includes(column), `v_calls_masked select must include ${column}`);
  }
  assert.ok(!callsSelectMatch[1].includes('transcript'));
  assert.ok(!callsSelectMatch[1].includes('variables'));
  assert.ok(!callsSelectMatch[1].includes('phone'));

  const followupsSelectMatch = source.match(/\.from\('v_followups_masked'\)\s*\.select\('([^']+)'\)/);
  assert.ok(followupsSelectMatch, 'Today must select lightweight columns from v_followups_masked');
  for (const column of ['kind', 'status', 'mode', 'requested_text', 'due_at', 'created_at']) {
    assert.ok(followupsSelectMatch[1].includes(column), `v_followups_masked select must include ${column}`);
  }

  assert.ok(source.includes('.in(\'status\', [\'open\', \'in_progress\', \'waiting_customer\'])'));
  assert.ok(source.includes('.gte(\'started_at\', cutoffIso)'));
  assert.ok(source.includes('.from(\'settings\').select(\'sla_hours, low_balance_amount\').eq(\'id\', 1).maybeSingle()'));
});

test('Today page builds view model once and renders sections in returned order without re-sorting', () => {
  const source = read('src/app/page.jsx');
  assert.ok(source.includes('buildTodayViewModel('));
  assert.match(source, /buildTodayViewModel\([\s\S]*?\{\s*now:\s*new Date\(\)\s*\}/);
  assert.match(source, /view\.sections\.map\(/);
  assert.ok(!source.includes('.sort('), 'Today must not re-sort the view model inline');
  assert.ok(!source.includes('.reverse('), 'Today must not reorder the view model inline');
  assert.ok(source.includes('{view.sections.map((section) => ('));

  assert.ok(source.includes('SECTION_DESCRIPTIONS'));
  assert.ok(source.includes('No callbacks due'));
  assert.ok(source.includes('No visits planned'));
  assert.ok(source.includes('No conversations yet'));
  assert.ok(source.includes('Times shown in IST'));
  assert.ok(source.includes('Wallet balance'));
  assert.ok(source.includes('formatIst('));
  assert.ok(!source.includes('toLocaleString('), 'timestamps must use IST helpers');
  assert.ok(source.includes("new Intl.NumberFormat('en-IN')"));
  assert.ok(source.includes('/call?id='));
  assert.ok(source.includes('/contacts?id='));
  assert.ok(source.includes('href="/tickets"'));
  assert.ok(source.includes('TRANSFER_REASON_LABELS'));
  assert.ok(source.includes('marked_not_answered'));
  assert.ok(source.includes('rerang_within_30m'));
  assert.ok(source.includes('Abandoned call'));
  assert.ok(source.includes('Missed call'));
  assert.ok(source.includes('No time set'));
  assert.ok(source.includes('Auto'));
  assert.ok(source.includes('Manual'));
});

test('Today page renders loading, error/Retry, empty and low-balance/SLA conditional states accessibly', () => {
  const source = read('src/app/page.jsx');

  assert.match(source, /role="status"[^>]*>[\s\S]{0,120}Loading Today/);
  assert.ok(source.includes('aria-live="polite"'));
  assert.ok(source.includes('role="alert"'));
  assert.ok(source.includes('Retry'));
  assert.ok(source.includes('onClick={() => load()}'));

  assert.ok(source.includes('useLiveRefresh(client, [\'calls\', \'tickets\', \'followups\', \'wallet_entries\'], load)'));
  assert.ok(source.includes('useLiveRefresh('));
  assert.ok(!source.includes('.channel('), 'page must use useLiveRefresh rather than opening channels directly');
  assert.ok(!source.includes('postgres_changes'), 'page must not subscribe directly');
  assert.ok(!source.includes('payload'), 'page must not read Realtime payloads');

  assert.ok(source.includes('aria-labelledby={`today-${section.key}`}'));
  assert.ok(source.includes('id={`today-${section.key}`}'));
  assert.ok(source.includes('className="section-title"'));
  assert.ok(source.includes('className="count-badge"'));
  assert.ok(source.includes('className="today-list"'));
  assert.ok(source.includes('className="today-item"'));
  assert.ok(source.includes('className="clip-2"'));
  assert.ok(source.includes('>Overview</h1>'));
  assert.ok(source.includes('>Welcome to CallDesk</h1>'));
  assert.ok(source.includes('<h2 '));
  assert.ok(source.includes('type="button"'));

  // Low-balance warning only when threshold configured and balance <= threshold.
  assert.match(source, /Number\.isFinite\(view\.balance\)/);
  assert.match(source, /view\.balance <= view\.lowBalanceThreshold/);
  assert.ok(source.includes('notice-warn'));
  assert.ok(source.includes('Low balance:'));
  assert.ok(source.includes('is at or below the alert threshold'));

  // Due badges only when SLA configured and due_at non-null; overdue uses item.overdue.
  assert.match(source, /view\.slaConfigured && item\.due_at/);
  assert.match(source, /view\.slaConfigured && item\.due_at && item\.overdue/);
  assert.ok(source.includes('>Overdue<'));
  assert.ok(source.includes('Due {formatIst(item.due_at)}'));

  // Error state is generic, never raw error text.
  assert.ok(source.includes('Could not load Today. Please try again.'));
  assert.ok(!source.includes('error.message'));
});

test('fetchAllRows pages until a short page, advances ranges and guards invalid or endless queries', async () => {
  assert.equal(DEFAULT_PAGE_SIZE, 500);
  assert.equal(MAX_PAGES, 1000);

  const ranges = [];
  const pages = [[1, 2], [3, 4], [5]];
  let pageIndex = 0;
  let builderCalls = 0;
  const result = await fetchAllRows(
    () => {
      builderCalls += 1;
      const page = pages[pageIndex] ?? [];
      pageIndex += 1;
      return {
        async range(from, to) {
          ranges.push([from, to]);
          return { data: page, error: null };
        },
      };
    },
    { pageSize: 2 },
  );
  assert.deepEqual(result, { data: [1, 2, 3, 4, 5], error: null });
  assert.equal(builderCalls, 3);
  assert.deepEqual(ranges, [[0, 1], [2, 3], [4, 5]]);

  assert.deepEqual(await fetchAllRows(null), { data: [], error: 'invalid_query' });
  assert.deepEqual(
    await fetchAllRows(() => {
      throw new Error('boom');
    }),
    { data: [], error: 'invalid_query' },
  );
  assert.deepEqual(await fetchAllRows(() => ({})), { data: [], error: 'invalid_query' });
  assert.deepEqual(
    await fetchAllRows(() => ({
      async range() {
        throw new Error('network');
      },
    })),
    { data: [], error: 'query_failed' },
  );
  assert.deepEqual(
    await fetchAllRows(() => ({
      async range() {
        return { data: [], error: { code: 'rls' } };
      },
    })),
    { data: [], error: { code: 'rls' } },
  );

  const endlessRanges = [];
  const endless = await fetchAllRows(
    () => ({
      async range(from, to) {
        endlessRanges.push([from, to]);
        return { data: [from], error: null };
      },
    }),
    { pageSize: 1, maxPages: 3 },
  );
  assert.deepEqual(endless, { data: [], error: 'pagination_limit_exceeded' });
  assert.deepEqual(endlessRanges, [[0, 0], [1, 1], [2, 2]]);
});

test('Today, Tickets and Call pages use complete range paging without hard .limit truncation', () => {
  for (const file of [
    'src/app/page.jsx',
    'src/app/tickets/page.jsx',
    'src/app/call/page.jsx',
  ]) {
    const source = read(file);
    assert.ok(source.includes('fetchAllRows'), `${file} must use fetchAllRows paging`);
    assert.ok(source.includes('from \'../lib/paging.mjs\'') || source.includes('from \'../../lib/paging.mjs\''), `${file} must import paging.mjs`);
    assert.ok(!source.includes('.limit(1000)'), `${file} must not truncate with .limit(1000)`);
    assert.ok(!source.includes('.limit(500)'), `${file} must not truncate with .limit(500)`);
  }
  const tickets = read('src/app/tickets/page.jsx');
  assert.match(tickets, /fetchAllRows\(\(\) =>\s*client\s*\.from\('tickets'\)/);
  const today = read('src/app/page.jsx');
  assert.match(today, /fetchAllRows\(\(\) =>\s*client\s*\.from\('v_calls_masked'\)/);
  const call = read('src/app/call/page.jsx');
  assert.match(call, /fetchAllRows\(\(\) =>\s*client\s*\.from\('catalog_items'\)/);
  const paging = read('src/lib/paging.mjs');
  assert.ok(!paging.includes('console.'));
  assert.ok(!paging.includes('process.env'));
  assert.ok(!paging.includes('@supabase'));
  assert.ok(!paging.includes('fetch('));
});

test('Today page separates initial loading from background Realtime refresh', () => {
  const source = read('src/app/page.jsx');
  assert.ok(source.includes('const loadedRef = useRef(false);'));
  assert.match(
    source,
    /const initial = !loadedRef\.current;\s*if \(initial\) \{\s*setLoading\(true\);/,
  );
  assert.equal((source.match(/setLoading\(true\)/g) || []).length, 1);
  assert.ok(source.includes('loadedRef.current = true;'));
  assert.ok(source.includes("useLiveRefresh(client, ['calls', 'tickets', 'followups', 'wallet_entries'], load)"));
});

test('Today page and globals.css keep write-free, secret-free, static-export-safe hygiene', () => {
  const source = read('src/app/page.jsx');
  assert.ok(!source.includes('console.'));
  assert.ok(!source.includes('localStorage'));
  assert.ok(!source.includes('sessionStorage'));
  assert.ok(!source.includes('dangerouslySetInnerHTML'));
  assert.ok(!source.includes('process.env'));
  assert.ok(!source.includes('@supabase/supabase-js'));
  assert.ok(!source.includes('dangerouslySetInnerHTML'));
  for (const writeCall of ['.insert(', '.update(', '.delete(', '.upsert(', '.rpc(']) {
    assert.ok(!source.includes(writeCall), `page must not call ${writeCall}`);
  }
  assert.ok(source.includes('role="status"') || source.includes('aria-live="polite"'));

  const css = read('src/app/globals.css');
  for (const token of ['--primary', '@media', ':focus-visible', '.pill', '.notice-warn', '.table-wrap', '.today-list', '.today-item', '.clip-2']) {
    assert.ok(css.includes(token), `globals.css must contain ${token}`);
  }
  assert.ok(!/https?:\/\//.test(css));
  assert.ok(!/@import/.test(css));
  assert.ok(!/url\((?!["']?\/fonts\/)/.test(css));
});
