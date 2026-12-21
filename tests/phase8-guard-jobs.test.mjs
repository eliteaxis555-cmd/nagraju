// Zero-dependency tests for Phase 8 Plan 05: migration 021 guard jobs
// (wallet-guard, ticket-sla, capacity-watch), shared guard handlers/store,
// three cron-only Edge entries and rolled-back verification SQL
// (JOB-04, JOB-05, JOB-06, WALLET-03, TICKET-04, OPS-03, T-8-25..T-8-29).
// Run with: node --test tests/phase8-guard-jobs.test.mjs
//
// No database, network, credentials or env-file reads. Static contract tests
// read the SQL/TS files; runtime tests use fake store/client/auth/clock,
// Web Request/Response only and synthetic fixture values.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createGuardJobHandler } from '../supabase/functions/_shared/guard-jobs-handlers.ts';
import { createSupabaseGuardStore } from '../supabase/functions/_shared/guard-store-supabase.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const MIGRATION_PATH = 'supabase/migrations/021_phase8_guard_jobs.sql';
const VERIFICATION_PATH = 'supabase/tests/phase8_guards_verification.sql';
const HANDLER_PATH = 'supabase/functions/_shared/guard-jobs-handlers.ts';
const STORE_PATH = 'supabase/functions/_shared/guard-store-supabase.ts';
const ENTRY_FILES = {
  'wallet-guard': 'supabase/functions/wallet-guard/index.ts',
  'ticket-sla': 'supabase/functions/ticket-sla/index.ts',
  'capacity-watch': 'supabase/functions/capacity-watch/index.ts',
};

const NEW_FILES = [
  MIGRATION_PATH,
  VERIFICATION_PATH,
  HANDLER_PATH,
  STORE_PATH,
  ...Object.values(ENTRY_FILES),
];

const migration = read(MIGRATION_PATH);
const verification = read(VERIFICATION_PATH);
const handlerSource = read(HANDLER_PATH);
const storeSource = read(STORE_PATH);
const jobCronAuthSource = read('supabase/functions/_shared/job-cron-auth.ts');

const stripSqlComments = (sql) => sql.replace(/--.*$/gm, '');
const cleanedMigration = stripSqlComments(migration);
const cleanedVerification = stripSqlComments(verification);

const FORBIDDEN_SECRET_PATTERNS = [
  /sk_[A-Za-z0-9]{10,}/,
  /whsec_[A-Za-z0-9]{10,}/,
  /Bearer\s+[A-Za-z0-9._-]{10,}/,
];

const CRON_SECRET = 'synthetic-cron-secret-p8-05';
const RAW_DB = 'raw-db-error-text-Synthetic-P8-05';
const RAW_PROVIDER = 'raw-provider-error-text-Synthetic-P8-05';
const PHONE = '+919000000851';
const FIXED_NOW_ISO = '2026-12-21T04:00:00.000Z';

function fnBlock(sql, name) {
  const marker = `create or replace function public.${name}(`;
  const idx = sql.indexOf(marker);
  assert.ok(idx >= 0, `function ${name} must be declared`);
  const tail = sql.slice(idx);
  const endIdx = tail.indexOf('\n$$;');
  return endIdx === -1 ? tail : tail.slice(0, endIdx + 4);
}

function envReads(src) {
  return [...src.matchAll(/Deno\.env\.get\('([^']+)'\)/g)].map((m) => m[1]);
}

function makeRequest({ method = 'POST', headers = {}, body, url } = {}) {
  const init = { method, headers: { ...headers } };
  if (method !== 'GET' && method !== 'HEAD' && body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  return new Request(url || 'https://project.test/functions/v1/guard-test', init);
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

async function captureLogs(fn) {
  const lines = [];
  const original = {
    log: console.log,
    warn: console.warn,
    error: console.error,
    debug: console.debug,
  };
  const sink = (...args) => {
    lines.push(args.map((arg) => (typeof arg === 'string' ? arg : String(arg))).join(' '));
  };
  console.log = sink;
  console.warn = sink;
  console.error = sink;
  console.debug = sink;
  try {
    const value = await fn();
    return { value, lines };
  } finally {
    console.log = original.log;
    console.warn = original.warn;
    console.error = original.error;
    console.debug = original.debug;
  }
}

function assertNoLeak(text, extras = []) {
  for (const forbidden of [
    CRON_SECRET,
    RAW_DB,
    RAW_PROVIDER,
    PHONE,
    'store_error',
    ...extras,
  ]) {
    assert.ok(!text.includes(forbidden), `text must not leak ${forbidden}`);
  }
}

// ---------------------------------------------------------------------------
// 1. Migration 021 header, frozen migrations, no forbidden constructs
// ---------------------------------------------------------------------------

test('1. migration 021 is new, after frozen 001-020, re-runnable and header-complete', () => {
  assert.ok(existsSync(path.join(root, MIGRATION_PATH)));
  const files = readdirSync(path.join(root, 'supabase/migrations'));
  const guardTokens = [
    'phase8_sla_gate_open',
    'phase8_wallet_guard_cycle',
    'phase8_ticket_sla_cycle',
    'phase8_capacity_watch_cycle',
    'sla_escalated_for_due_at',
  ];
  for (let i = 1; i <= 20; i++) {
    const prefix = String(i).padStart(3, '0');
    const name = files.find((entry) => entry.startsWith(prefix + '_'));
    assert.ok(name, `frozen migration ${prefix} must exist`);
    const sql = read(`supabase/migrations/${name}`);
    for (const token of guardTokens) {
      assert.ok(
        !sql.includes(token),
        `frozen migration ${name} must not contain Phase 8 guard object ${token}`,
      );
    }
  }
  assert.ok(files.includes('021_phase8_guard_jobs.sql'));
  assert.ok(!files.includes('phase8_guards_verification.sql'));
  assert.ok(existsSync(path.join(root, VERIFICATION_PATH)));

  const header = migration
    .slice(0, migration.indexOf('alter table public.tickets'))
    .replace(/--\s?/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  assert.match(header, /Phase 8/i);
  assert.match(header, /paste order:\s*21/i);
  assert.match(header, /after\s+020_phase8_pipeline_jobs\.sql/i);
  assert.match(header, /frozen 001-020/i);
  assert.match(header, /no earlier migration is edited/i);
  assert.match(header, /re-runnable/i);
  assert.match(migration, /Expected result:\s*"Success\. No rows returned"/i);
  assert.match(header, /no new pg_cron schedules|no pg_cron schedules/i);
  assert.match(header, /provider cost or margin/i);
  assert.match(header, /no secret literals/i);
  for (const req of ['JOB-04', 'JOB-05', 'JOB-06', 'WALLET-03', 'TICKET-04', 'OPS-03']) {
    assert.ok(header.includes(req), `021 header maps requirement ${req}`);
  }

  for (const forbidden of [
    /\bcron\.schedule\b/i,
    /\bcron\.unschedule\b/i,
    /\bcreate\s+extension\b/i,
    /\balter\s+publication\b/i,
    /\bdrop\s+table\b/i,
    /\btruncate\b/i,
    /provider_cost/i,
    /provider_margin/i,
  ]) {
    assert.ok(!forbidden.test(cleanedMigration), `021 must not match ${forbidden}`);
  }
  assert.ok(
    !/grant\s+execute[^;]*\bto\s+(public|anon|authenticated)\b/i.test(cleanedMigration),
    'no execute grant reaches public/anon/authenticated',
  );

  for (const file of NEW_FILES) {
    const content = read(file);
    for (const pattern of FORBIDDEN_SECRET_PATTERNS) {
      assert.ok(!pattern.test(content), `${file} must not contain a secret literal`);
    }
    assert.ok(!content.includes('.env.local'), `${file} must not reference .env.local`);
  }
});

// ---------------------------------------------------------------------------
// 2. Migration 021 schema, function security and grants
// ---------------------------------------------------------------------------

test('2. migration 021 adds the SLA marker column and four pinned SECURITY DEFINER service_role-only functions', () => {
  assert.match(
    cleanedMigration,
    /alter table public\.tickets\s+add column if not exists sla_escalated_for_due_at timestamptz;/i,
  );

  const signatures = [
    ['phase8_sla_gate_open', 'public.phase8_sla_gate_open()'],
    ['phase8_wallet_guard_cycle', 'public.phase8_wallet_guard_cycle(timestamp with time zone)'],
    ['phase8_ticket_sla_cycle', 'public.phase8_ticket_sla_cycle(timestamp with time zone)'],
    ['phase8_capacity_watch_cycle', 'public.phase8_capacity_watch_cycle(timestamp with time zone)'],
  ];

  for (const [name, signature] of signatures) {
    const block = fnBlock(cleanedMigration, name);
    assert.match(block, /language plpgsql/i, `${name} is plpgsql`);
    assert.match(block, /security definer/i, `${name} is SECURITY DEFINER`);
    assert.match(block, /set search_path = ''/i, `${name} pins empty search_path`);

    const escapedSig = signature.replace(/[()]/g, '\\$&');
    assert.match(
      cleanedMigration,
      new RegExp(
        `revoke all on function ${escapedSig} from public, anon, authenticated;`,
        'i',
      ),
      `${name} revokes public/anon/authenticated`,
    );
    assert.match(
      cleanedMigration,
      new RegExp(`grant execute on function ${escapedSig} to service_role;`, 'i'),
      `${name} grants service_role execute only`,
    );
  }

  // Guard functions never mutate settings or wallet rows.
  for (const forbidden of [
    /update\s+public\.settings/i,
    /delete\s+from\s+public\.settings/i,
    /insert\s+into\s+public\.settings/i,
    /update\s+public\.wallet_entries/i,
    /delete\s+from\s+public\.wallet_entries/i,
    /insert\s+into\s+public\.wallet_entries/i,
  ]) {
    assert.ok(!forbidden.test(cleanedMigration), `021 must not mutate settings/wallet (${forbidden})`);
  }
  assert.ok(!/provider_cost|provider_margin/i.test(cleanedMigration));
});

// ---------------------------------------------------------------------------
// 3. SLA gate SQL static logic
// ---------------------------------------------------------------------------

test('3. phase8_sla_gate_open requires a JSON object with a positive numeric entry', () => {
  const block = fnBlock(cleanedMigration, 'phase8_sla_gate_open');
  assert.ok(block.includes("jsonb_typeof(v_sla) <> 'object'"));
  assert.ok(block.includes('from public.settings s'));
  assert.ok(block.includes('where s.id = 1'));
  assert.ok(block.includes('jsonb_each(v_sla)'));
  assert.ok(block.includes("(e.value #>> '{}')"));
  assert.ok(block.includes("'^[0-9]+(\\.[0-9]+)?$'"));
  assert.ok(block.includes('v_text::numeric > 0'));
  assert.ok(block.includes('return true;'));
  assert.ok(block.includes('return false;'));
});

// ---------------------------------------------------------------------------
// 4. Wallet guard SQL static logic
// ---------------------------------------------------------------------------

test('4. phase8_wallet_guard_cycle implements levels, constant bodies, 6-hour dedupe and no mutation', () => {
  const block = fnBlock(cleanedMigration, 'phase8_wallet_guard_cycle');
  assert.ok(block.includes('public.wallet_summary(v_now)'));
  assert.ok(block.includes("v_summary -> 'alert_state' ->> 'level'"));

  for (const level of ['low', 'one_day', 'zero', 'grace']) {
    assert.ok(block.includes(`'${level}'`), `wallet guard handles ${level}`);
  }
  for (const body of [
    'Credit balance is low',
    'About one day of credit left',
    'Credit balance is at or below zero; calls continue',
    'Credit balance reached the negative grace limit; calls continue',
  ]) {
    assert.ok(block.includes(body), `wallet guard constant body present: ${body}`);
  }
  assert.ok(block.includes("'wallet_alert'"));
  assert.ok(block.includes("'wallet_guard:'"));
  assert.ok(block.includes('21600'));
  assert.ok(block.includes('floor(extract(epoch from v_now) / 21600)::bigint'));
  assert.ok(block.includes("'pending'"));
  assert.ok(block.includes('on conflict (dedupe_key) where dedupe_key is not null do nothing'));
  assert.ok(block.includes('get diagnostics v_inserted = row_count'));
  assert.ok(block.includes("'alerts_created', v_inserted"));
  assert.ok(block.includes("'alerts_created', 0"));
  assert.ok(!block.includes('update public.settings'));
  assert.ok(!block.includes('wallet_entries'));
});

// ---------------------------------------------------------------------------
// 5. Ticket SLA SQL static logic
// ---------------------------------------------------------------------------

test('5. phase8_ticket_sla_cycle enforces the gate, 60-minute near window and once-per-due_at escalation', () => {
  const block = fnBlock(cleanedMigration, 'phase8_ticket_sla_cycle');
  const gateIdx = block.indexOf('public.phase8_sla_gate_open()');
  const returnIdx = block.indexOf("'gate_open', false");
  const loopIdx = block.indexOf('for v_ticket in');
  assert.ok(gateIdx >= 0, 'calls the SLA gate helper');
  assert.ok(returnIdx > gateIdx, 'returns early on closed gate');
  assert.ok(loopIdx > returnIdx, 'gate-closed return precedes the ticket loop');
  assert.ok(block.includes("'near', 0"));
  assert.ok(block.includes("'past', 0"));
  assert.ok(block.includes("'alerts_created', 0"));
  assert.ok(block.includes("'escalated', 0"));

  assert.ok(block.includes("in ('open', 'in_progress', 'waiting_customer')"));
  assert.ok(block.includes("t.due_at <= v_now + interval '60 minutes'"));
  assert.ok(block.includes("'ticket_due_near'"));
  assert.ok(block.includes("'ticket_due_past'"));
  assert.ok(block.includes("'ticket_due_near:'"));
  assert.ok(block.includes("'ticket_due_past:'"));
  assert.ok(block.includes('floor(extract(epoch from v_ticket.due_at))::bigint'));
  assert.ok(block.includes("' is due soon'"));
  assert.ok(block.includes("' is past its due time'"));
  assert.ok(block.includes("pg_catalog.lpad(v_ticket.number::text, 4, '0')"));
  assert.ok(block.includes("'ticket_due_past',"));
  assert.ok(block.includes('sla_escalated_for_due_at is distinct from v_ticket.due_at'));
  assert.ok(block.includes("when 'low' then 'normal'::public.ticket_priority"));
  assert.ok(block.includes("when 'normal' then 'high'::public.ticket_priority"));
  assert.ok(block.includes("when 'high' then 'urgent'::public.ticket_priority"));
  assert.ok(block.includes("else 'urgent'::public.ticket_priority"));
  assert.ok(block.includes('sla_escalated_for_due_at = v_ticket.due_at'));
  assert.ok(block.includes('updated_at = v_now'));
  assert.ok(block.includes('insert into public.ticket_events'));
  assert.ok(block.includes("'sla_escalated'"));
  assert.ok(block.includes('Request escalated after due time'));
  assert.ok(/null,\s*null,\s*v_now/.test(block), 'ticket_events created_by is null and created_at is p_now');
  assert.ok(block.includes("'pending'"));
  assert.ok(block.includes('on conflict (dedupe_key) where dedupe_key is not null do nothing'));
  assert.ok(block.includes('v_escalated := v_escalated + 1'));
  assert.ok(!/\+91|\+[1-9][0-9]{9,}/.test(block), 'no phone literals in ticket SLA function');
});

// ---------------------------------------------------------------------------
// 6. Capacity watch SQL static logic
// ---------------------------------------------------------------------------

test('6. phase8_capacity_watch_cycle implements unconfigured, 70% threshold, 15-minute dedupe and safe bodies', () => {
  const block = fnBlock(cleanedMigration, 'phase8_capacity_watch_cycle');
  assert.ok(block.includes('purchased_concurrency_limit'));
  assert.ok(block.includes('from public.settings s'));
  assert.ok(block.includes('if v_limit is null or v_limit <= 0 then'));
  assert.ok(block.includes("'configured', false"));
  assert.ok(block.includes("'peak', 0"));
  assert.ok(block.includes("'limit', null"));
  assert.ok(block.includes("'status', 'unconfigured'"));
  assert.ok(block.includes("'alerts_created', 0"));
  assert.ok(block.includes("v_now - interval '15 minutes'"));
  assert.ok(block.includes('public.phase8_capacity_peak(v_window_start, v_now)'));
  assert.ok(block.includes('v_peak_count >= v_limit'));
  assert.ok(block.includes('v_peak_count >= (v_limit * 0.7)'));
  assert.ok(block.includes("'at_limit'"));
  assert.ok(block.includes("'near'"));
  assert.ok(block.includes("'within'"));
  assert.ok(block.includes("'capacity_alert'"));
  assert.ok(block.includes("'capacity_alert:'"));
  assert.ok(block.includes('900'));
  assert.ok(block.includes('floor(extract(epoch from v_now) / 900)::bigint'));
  assert.ok(block.includes('Peak concurrent calls'));
  assert.ok(block.includes("|| ' against call limit '"));
  assert.ok(block.includes("'pending'"));
  assert.ok(block.includes('on conflict (dedupe_key) where dedupe_key is not null do nothing'));
  assert.ok(block.includes("'configured', true"));
  assert.ok(!block.includes('phone_e164'));
  assert.ok(!block.includes('provider_cost'));
  assert.ok(!block.includes('provider_margin'));
});

// ---------------------------------------------------------------------------
// 7. Rolled-back verification SQL static contract
// ---------------------------------------------------------------------------

test('7. phase8_guards_verification.sql is rollback-only, synthetic and covers every guard contract', () => {
  assert.match(verification, /NOT A MIGRATION/i);
  assert.match(verification, /BEGIN \.\.\. ROLLBACK/i);
  assert.match(verification, /AFTER pasting 021_phase8_guard_jobs\.sql/i);

  const trimmed = cleanedVerification.trim();
  assert.equal((trimmed.match(/\bbegin\s*;/gi) || []).length, 1, 'single begin');
  assert.equal((trimmed.match(/\brollback\s*;/gi) || []).length, 1, 'single rollback');
  assert.ok(!/\bcommit\s*;/i.test(trimmed), 'no commit statement');
  assert.ok(/\brollback\s*;\s*$/.test(trimmed), 'ends with rollback');

  assert.ok((verification.match(/do \$\$/g) || []).length >= 8, 'many DO blocks');

  for (const token of [
    'public.phase8_sla_gate_open()',
    'public.phase8_wallet_guard_cycle',
    'public.phase8_ticket_sla_cycle',
    'public.phase8_capacity_watch_cycle',
    'sla_escalated_for_due_at',
    'wallet_alert',
    'ticket_due_near',
    'ticket_due_past',
    'sla_escalated',
    'capacity_alert',
    'Credit balance is low',
    'About one day of credit left',
    'Credit balance is at or below zero; calls continue',
    'Credit balance reached the negative grace limit; calls continue',
    'Request escalated after due time',
    'Peak concurrent calls',
    'wallet_guard:low:',
    'capacity_alert:near:',
    'unconfigured',
    'near',
    'at_limit',
    '21600',
    '900',
    '60 minutes',
    '00000000-0000-4000-8000-0000000085',
  ]) {
    assert.ok(verification.includes(token), `verification covers ${token}`);
  }
  assert.ok(cleanedVerification.includes("not (v_res ? 'provider_cost')"));
  assert.ok(cleanedVerification.includes("not (v_res ? 'provider_margin')"));
  assert.ok(!/\+91[0-9]{7,}/.test(cleanedVerification), 'no real phone numbers');
  for (const pattern of FORBIDDEN_SECRET_PATTERNS) {
    assert.ok(!pattern.test(verification), 'no secret literal in verification');
  }
});

// ---------------------------------------------------------------------------
// Runtime fakes
// ---------------------------------------------------------------------------

const DEFAULT_RESULTS = {
  'wallet-guard': {
    ok: true,
    level: 'low',
    alerts_created: 1,
    secret: RAW_DB,
    body: PHONE,
  },
  'ticket-sla': {
    ok: true,
    gate_open: true,
    near: 2,
    past: 1,
    alerts_created: 3,
    escalated: 1,
    secret: RAW_DB,
  },
  'capacity-watch': {
    ok: true,
    configured: true,
    peak: 7,
    limit: 10,
    status: 'near',
    alerts_created: 1,
    secret: PHONE,
  },
};

const EXPECTED_RESPONSES = {
  'wallet-guard': { ok: true, level: 'low', alerts_created: 1 },
  'ticket-sla': {
    ok: true,
    gate_open: true,
    near: 2,
    past: 1,
    alerts_created: 3,
    escalated: 1,
  },
  'capacity-watch': {
    ok: true,
    configured: true,
    peak: 7,
    limit: 10,
    status: 'near',
    alerts_created: 1,
  },
};

const STORE_METHODS = {
  'wallet-guard': 'walletGuardCycle',
  'ticket-sla': 'ticketSlaCycle',
  'capacity-watch': 'capacityWatchCycle',
};

function makeFakeStore(job, options = {}) {
  const calls = [];
  const method = STORE_METHODS[job];
  const store = {
    calls,
    async [method](nowIso) {
      calls.push({ method, args: [nowIso] });
      if (options.throws) {
        throw new Error(`store boom ${RAW_DB} ${PHONE} ${CRON_SECRET}`);
      }
      if (options.result !== undefined) return options.result;
      return { ...DEFAULT_RESULTS[job] };
    },
  };
  return store;
}

function makeClock(value = FIXED_NOW_ISO) {
  const state = { calls: 0 };
  const clock = () => {
    state.calls += 1;
    return new Date(value);
  };
  clock.state = state;
  return clock;
}

function createBundle(job, options = {}) {
  const store = makeFakeStore(job, options);
  const clock = options.now !== undefined ? options.now : makeClock();
  const handler = createGuardJobHandler({
    job,
    auth: { cronSecret: options.cronSecret !== undefined ? options.cronSecret : CRON_SECRET },
    store,
    now: clock,
  });
  return { handler, store, clock };
}

const authHeaders = (secret = CRON_SECRET) => ({ 'x-cron-secret': secret });

// ---------------------------------------------------------------------------
// 8. Handler auth/methods/responses for all three jobs
// ---------------------------------------------------------------------------

test('8. guard handlers enforce POST-only x-cron-secret auth before any store call and return allowlisted counts', async () => {
  for (const job of ['wallet-guard', 'ticket-sla', 'capacity-watch']) {
    const { handler, store } = createBundle(job);

    for (const method of ['GET', 'OPTIONS', 'PUT', 'PATCH', 'DELETE']) {
      const res = await handler(makeRequest({ method, headers: authHeaders() }));
      const { text, body } = await readJson(res);
      assert.equal(res.status, 405, `${job} ${method} is 405`);
      assert.equal(res.headers.get('allow'), 'POST', `${job} ${method} Allow POST`);
      assert.equal(body?.error, 'method_not_allowed');
      assert.ok(!res.headers.get('access-control-allow-origin'), 'no CORS header');
      assert.ok(!text.includes(CRON_SECRET));
      assert.equal(store.calls.length, 0, `${job} ${method} never calls store`);
    }

    {
      const res = await handler(makeRequest({ method: 'POST' }));
      const { body } = await readJson(res);
      assert.equal(res.status, 401, `${job} missing secret is 401`);
      assert.deepEqual(body, { ok: false, error: 'unauthorized' });
      assert.equal(store.calls.length, 0);
    }

    for (const wrong of [`${CRON_SECRET}-wrong`, CRON_SECRET.slice(0, -1), CRON_SECRET.toUpperCase(), '']) {
      const res = await handler(makeRequest({ method: 'POST', headers: authHeaders(wrong) }));
      const { body } = await readJson(res);
      assert.equal(res.status, 401, `${job} wrong secret is 401`);
      assert.deepEqual(body, { ok: false, error: 'unauthorized' });
      assert.equal(store.calls.length, 0, `${job} wrong secret never calls store`);
    }

    {
      const res = await handler(
        makeRequest({ method: 'POST', headers: authHeaders(), body: { ignored: true } }),
      );
      const { text, body } = await readJson(res);
      assert.equal(res.status, 200, `${job} valid POST is 200`);
      assert.deepEqual(body, EXPECTED_RESPONSES[job], `${job} exact allowlisted response`);
      assert.deepEqual(
        Object.keys(body).sort(),
        Object.keys(EXPECTED_RESPONSES[job]).sort(),
        `${job} response keys are exact`,
      );
      assert.ok(!text.includes(RAW_DB));
      assert.ok(!text.includes(PHONE));
      assert.ok(!text.includes(CRON_SECRET));
      assert.ok(!('secret' in body));
      assert.ok(!res.headers.get('access-control-allow-origin'), 'no CORS on success');
      assert.match(res.headers.get('content-type') || '', /application\/json/);
      assert.equal(store.calls.length, 1, `${job} calls store once`);
      assert.equal(store.calls[0].method, STORE_METHODS[job]);
      assert.deepEqual(store.calls[0].args, [FIXED_NOW_ISO], `${job} passes exact ISO now`);
    }
  }
});

test('9. guard handlers map clock values to ISO and enforce configured secret and job name', async () => {
  for (const job of ['wallet-guard', 'ticket-sla', 'capacity-watch']) {
    const dateObj = createBundle(job, { now: () => new Date(FIXED_NOW_ISO) });
    let res = await dateObj.handler(makeRequest({ headers: authHeaders() }));
    assert.equal(res.status, 200);
    assert.deepEqual(dateObj.store.calls[0].args, [FIXED_NOW_ISO]);

    const isoString = createBundle(job, { now: () => FIXED_NOW_ISO });
    res = await isoString.handler(makeRequest({ headers: authHeaders() }));
    assert.equal(res.status, 200);
    assert.deepEqual(isoString.store.calls[0].args, [FIXED_NOW_ISO]);

    const epochMs = createBundle(job, { now: () => Date.parse(FIXED_NOW_ISO) });
    res = await epochMs.handler(makeRequest({ headers: authHeaders() }));
    assert.equal(res.status, 200);
    assert.deepEqual(epochMs.store.calls[0].args, [FIXED_NOW_ISO]);

    const blankSecret = createBundle(job, { cronSecret: '   ' });
    res = await blankSecret.handler(makeRequest({ headers: authHeaders() }));
    const blankBody = await readJson(res);
    assert.equal(res.status, 500);
    assert.deepEqual(blankBody.body, { ok: false, error: 'server_misconfigured' });
    assert.equal(blankSecret.store.calls.length, 0);

    const invalidClock = createBundle(job, { now: () => 'not-a-date' });
    res = await invalidClock.handler(makeRequest({ headers: authHeaders() }));
    const invalidBody = await readJson(res);
    assert.equal(res.status, 500);
    assert.deepEqual(invalidBody.body, { ok: false, error: 'internal_error' });
    assert.equal(invalidClock.store.calls.length, 0);

    const badJobStore = makeFakeStore(job);
    const badJobHandler = createGuardJobHandler({
      job: 'not-a-job',
      auth: { cronSecret: CRON_SECRET },
      store: badJobStore,
      now: () => FIXED_NOW_ISO,
    });
    res = await badJobHandler(makeRequest({ headers: authHeaders() }));
    const badJobBody = await readJson(res);
    assert.equal(res.status, 500);
    assert.deepEqual(badJobBody.body, { ok: false, error: 'internal_error' });
    assert.equal(badJobStore.calls.length, 0);
  }
});

test('10. guard handlers map store errors and malformed results to fixed safe 500 without leaks', async () => {
  const cases = [
    { name: 'throws', options: { throws: true } },
    { name: 'store_error', options: { result: { ok: false, error: 'store_error' } } },
    { name: 'null', options: { result: null } },
    { name: 'array', options: { result: [] } },
    { name: 'string', options: { result: 'boom' } },
    { name: 'not ok', options: { result: { level: 'low', alerts_created: 1 } } },
    { name: 'ok false', options: { result: { ok: false, error: 'invalid_payload' } } },
  ];

  for (const job of ['wallet-guard', 'ticket-sla', 'capacity-watch']) {
    for (const c of cases) {
      const { handler } = createBundle(job, c.options);
      const { value: response, lines } = await captureLogs(() =>
        handler(makeRequest({ headers: authHeaders() })),
      );
      const { text, body } = await readJson(response);
      assert.equal(response.status, 500, `${job} ${c.name} is 500`);
      assert.deepEqual(body, { ok: false, error: 'internal_error' });
      assertNoLeak(text);
      assert.ok(!text.includes('raw'));
      assert.equal(lines.length, 0, 'nothing logged');
    }

    const badShapes = {
      'wallet-guard': [
        { ok: true, level: 'bogus', alerts_created: 1 },
        { ok: true, alerts_created: 1 },
      ],
      'ticket-sla': [
        { ok: true, gate_open: 'yes', near: 1, past: 0, alerts_created: 0, escalated: 0 },
        { ok: true, near: 1, past: 0, alerts_created: 0, escalated: 0 },
      ],
      'capacity-watch': [
        { ok: true, configured: true, peak: 1, limit: 5, status: 'bogus', alerts_created: 0 },
        { ok: true, configured: true, peak: 1, limit: -1, status: 'near', alerts_created: 0 },
      ],
    };
    for (const result of badShapes[job]) {
      const bundle = createBundle(job, { result });
      const res = await bundle.handler(makeRequest({ headers: authHeaders() }));
      const { text, body } = await readJson(res);
      assert.equal(res.status, 500, `${job} malformed result is 500`);
      assert.deepEqual(body, { ok: false, error: 'internal_error' });
      assertNoLeak(text);
    }
  }

  // Capacity unconfigured keeps limit null.
  const unconfigured = createBundle('capacity-watch', {
    result: {
      ok: true,
      configured: false,
      peak: 0,
      limit: null,
      status: 'unconfigured',
      alerts_created: 0,
      extra: PHONE,
    },
  });
  const res = await unconfigured.handler(makeRequest({ headers: authHeaders() }));
  const { body } = await readJson(res);
  assert.equal(res.status, 200);
  assert.deepEqual(body, {
    ok: true,
    configured: false,
    peak: 0,
    limit: null,
    status: 'unconfigured',
    alerts_created: 0,
  });
});

test('11. guard handlers never log secrets or bodies during normal and error paths', async () => {
  for (const job of ['wallet-guard', 'ticket-sla', 'capacity-watch']) {
    const okBundle = createBundle(job);
    const { lines: okLines } = await captureLogs(async () => {
      await okBundle.handler(makeRequest({ headers: authHeaders() }));
      await okBundle.handler(makeRequest({ method: 'OPTIONS', headers: authHeaders() }));
      await okBundle.handler(makeRequest({ headers: authHeaders('wrong-secret') }));
    });
    assert.equal(okLines.length, 0);
    assert.ok(!okLines.join('\n').includes(CRON_SECRET));

    const errorBundle = createBundle(job, { throws: true });
    const { value: response, lines: errorLines } = await captureLogs(() =>
      errorBundle.handler(makeRequest({ headers: authHeaders() })),
    );
    const { text } = await readJson(response);
    assert.equal(errorLines.length, 0);
    assertNoLeak(text);
  }
});

// ---------------------------------------------------------------------------
// 12. Supabase store adapter
// ---------------------------------------------------------------------------

const STORE_RPC_DATA = {
  phase8_wallet_guard_cycle: {
    ok: true,
    level: 'one_day',
    alerts_created: 1,
    extra: PHONE,
  },
  phase8_ticket_sla_cycle: {
    ok: true,
    gate_open: true,
    near: 2,
    past: 1,
    alerts_created: 3,
    escalated: 1,
    extra: RAW_DB,
  },
  phase8_capacity_watch_cycle: {
    ok: true,
    configured: true,
    peak: 7,
    limit: 10,
    status: 'near',
    alerts_created: 1,
    extra: PHONE,
  },
};

function makeClient(options = {}) {
  const calls = [];
  return {
    calls,
    async rpc(name, params) {
      calls.push({ name, params });
      if (options.throws) throw new Error(`rpc boom ${RAW_DB} ${PHONE}`);
      if (options.result !== undefined) return options.result;
      return { data: { ...STORE_RPC_DATA[name] }, error: null };
    },
  };
}

test('12. guard store wraps only the three guard RPCs with p_now and safe shaped results', async () => {
  const client = makeClient();
  const store = createSupabaseGuardStore(client);

  const wallet = await store.walletGuardCycle(FIXED_NOW_ISO);
  assert.deepEqual(wallet, { ok: true, level: 'one_day', alerts_created: 1 });
  assert.deepEqual(Object.keys(wallet).sort(), ['alerts_created', 'level', 'ok']);

  const ticket = await store.ticketSlaCycle(FIXED_NOW_ISO);
  assert.deepEqual(ticket, {
    ok: true,
    gate_open: true,
    near: 2,
    past: 1,
    alerts_created: 3,
    escalated: 1,
  });

  const capacity = await store.capacityWatchCycle(FIXED_NOW_ISO);
  assert.deepEqual(capacity, {
    ok: true,
    configured: true,
    peak: 7,
    limit: 10,
    status: 'near',
    alerts_created: 1,
  });

  assert.equal(client.calls.length, 3);
  assert.deepEqual(client.calls[0], {
    name: 'phase8_wallet_guard_cycle',
    params: { p_now: FIXED_NOW_ISO },
  });
  assert.deepEqual(client.calls[1], {
    name: 'phase8_ticket_sla_cycle',
    params: { p_now: FIXED_NOW_ISO },
  });
  assert.deepEqual(client.calls[2], {
    name: 'phase8_capacity_watch_cycle',
    params: { p_now: FIXED_NOW_ISO },
  });

  // Unconfigured capacity preserves limit null.
  const unconfiguredClient = makeClient({
    result: {
      data: {
        ok: true,
        configured: false,
        peak: 0,
        limit: null,
        status: 'unconfigured',
        alerts_created: 0,
      },
      error: null,
    },
  });
  const unconfiguredStore = createSupabaseGuardStore(unconfiguredClient);
  const unconfigured = await unconfiguredStore.capacityWatchCycle(FIXED_NOW_ISO);
  assert.deepEqual(unconfigured, {
    ok: true,
    configured: false,
    peak: 0,
    limit: null,
    status: 'unconfigured',
    alerts_created: 0,
  });
});

test('13. guard store maps invalid input and RPC/response errors to fixed safe codes without leaks', async () => {
  const client = makeClient();
  const store = createSupabaseGuardStore(client);

  for (const bad of ['', '   ', null, undefined, 42]) {
    const res = await store.walletGuardCycle(bad);
    assert.deepEqual(res, { ok: false, error: 'invalid_payload' });
  }
  assert.equal(client.calls.length, 0);

  const errorCases = [
    { name: 'rpc error', options: { result: { data: null, error: { message: RAW_DB } } } },
    { name: 'throws', options: { throws: true } },
    { name: 'null result', options: { result: null } },
    { name: 'not object data', options: { result: { data: 'text', error: null } } },
    { name: 'data ok false', options: { result: { data: { ok: false, error: RAW_DB }, error: null } } },
  ];

  for (const c of errorCases) {
    const local = createSupabaseGuardStore(makeClient(c.options));
    for (const [method, arg] of [
      ['walletGuardCycle', FIXED_NOW_ISO],
      ['ticketSlaCycle', FIXED_NOW_ISO],
      ['capacityWatchCycle', FIXED_NOW_ISO],
    ]) {
      const res = await local[method](arg);
      assert.deepEqual(res, { ok: false, error: 'store_error' }, `${method} ${c.name}`);
      assert.ok(!JSON.stringify(res).includes(RAW_DB));
      assert.ok(!JSON.stringify(res).includes(PHONE));
    }
  }

  // Missing required data fields map to store_error.
  const missingLevel = createSupabaseGuardStore(
    makeClient({ result: { data: { ok: true, alerts_created: 1 }, error: null } }),
  );
  assert.deepEqual(await missingLevel.walletGuardCycle(FIXED_NOW_ISO), {
    ok: false,
    error: 'store_error',
  });

  const missingGate = createSupabaseGuardStore(
    makeClient({ result: { data: { ok: true, near: 1 }, error: null } }),
  );
  assert.deepEqual(await missingGate.ticketSlaCycle(FIXED_NOW_ISO), {
    ok: false,
    error: 'store_error',
  });

  const badStatus = createSupabaseGuardStore(
    makeClient({
      result: {
        data: { ok: true, configured: true, peak: 1, limit: 5, status: 'bogus' },
        error: null,
      },
    }),
  );
  assert.deepEqual(await badStatus.capacityWatchCycle(FIXED_NOW_ISO), {
    ok: false,
    error: 'store_error',
  });
});

// ---------------------------------------------------------------------------
// 14. Edge entries static contract
// ---------------------------------------------------------------------------

test('14. three cron-only guard entries read exactly three env names, pin supabase-js and guard misconfiguration', () => {
  const requirements = {
    'wallet-guard': ['JOB-04', 'WALLET-03'],
    'ticket-sla': ['JOB-05', 'TICKET-04'],
    'capacity-watch': ['JOB-06', 'OPS-03'],
  };

  for (const [name, file] of Object.entries(ENTRY_FILES)) {
    const source = read(file);
    assert.ok(source.includes(`Route: POST /functions/v1/${name}`), `${name} route header`);
    assert.match(source, /Phase 8/i, `${name} names Phase 8`);
    assert.match(source, /Cron-only/i, `${name} documents cron-only auth`);
    assert.ok(source.includes('x-cron-secret'), `${name} names x-cron-secret`);
    assert.ok(source.includes('--no-verify-jwt'), `${name} documents JWT verification off`);
    for (const req of requirements[name]) {
      assert.ok(source.includes(req), `${name} maps requirement ${req}`);
    }

    assert.deepEqual(
      envReads(source),
      ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'CRON_SECRET'],
      `${name} reads exactly three env names`,
    );
    assert.ok(source.includes("npm:@supabase/supabase-js@2.120.1"), `${name} pins supabase-js`);
    assert.ok(source.includes('createClient(supabaseUrl, serviceRoleKey'), `${name} creates service client`);
    assert.ok(source.includes('persistSession: false'), `${name} disables persisted session`);
    assert.ok(source.includes('autoRefreshToken: false'), `${name} disables token refresh`);
    assert.ok(source.includes('createSupabaseGuardStore(client)'), `${name} uses guard store`);
    assert.ok(source.includes('createGuardJobHandler'), `${name} uses guard handler`);
    assert.ok(source.includes(`job: '${name}'`), `${name} passes job name`);
    assert.ok(source.includes('auth: { cronSecret }'), `${name} passes cron secret via auth`);
    assert.ok(source.includes('Deno.serve'), `${name} serves via Deno.serve`);
    assert.ok(source.includes('server_misconfigured'), `${name} has misconfigured guard`);
    assert.ok(source.includes('status: 500'), `${name} misconfigured is 500`);
    assert.ok(source.includes('misconfiguredResponse'), `${name} wraps misconfigured response`);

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
      'Resend',
      'resend',
      'access-control',
      'OPTIONS',
      'status: 204',
      'provider_cost',
      'provider_margin',
    ]) {
      assert.ok(!source.includes(forbidden), `${name} must not contain ${forbidden}`);
    }
    for (const pattern of FORBIDDEN_SECRET_PATTERNS) {
      assert.ok(!pattern.test(source), `${name} has no secret literal`);
    }
  }
});

// ---------------------------------------------------------------------------
// 15. Shared module purity and zero dependencies
// ---------------------------------------------------------------------------

test('15. shared guard modules are pure erasable TS using only injected ports and job-cron-auth', () => {
  assert.ok(handlerSource.includes("from './job-cron-auth.ts'"));
  assert.ok(handlerSource.includes('guardCronRequest(request, cronSecret)'));
  assert.ok(handlerSource.includes('createGuardJobHandler'));
  assert.ok(storeSource.includes("'phase8_wallet_guard_cycle'"));
  assert.ok(storeSource.includes("'phase8_ticket_sla_cycle'"));
  assert.ok(storeSource.includes("'phase8_capacity_watch_cycle'"));
  assert.ok(storeSource.includes('{ p_now:'));
  assert.ok(storeSource.includes('client.rpc('));

  // Constant-time compare lives in the shared job cron auth module.
  assert.ok(jobCronAuthSource.includes('constantTimeEqualString'));
  assert.ok(jobCronAuthSource.includes('constantTimeEqualString(provided, cronSecret as string)'));
  assert.ok(!handlerSource.includes('.headers.get('));
  assert.ok(!handlerSource.includes('=== provided'));

  for (const [file, source] of [
    [HANDLER_PATH, handlerSource],
    [STORE_PATH, storeSource],
  ]) {
    for (const forbidden of [
      'console.',
      'process.env',
      'Deno.',
      'fetch(',
      'npm:',
      "from 'node:",
      'require(',
      'http://',
      'https://',
      '.from(',
      '.insert(',
      '.update(',
      '.delete(',
      '.upsert(',
      'provider_cost',
      'provider_margin',
    ]) {
      assert.ok(!source.includes(forbidden), `${file} must not contain ${forbidden}`);
    }
    for (const pattern of FORBIDDEN_SECRET_PATTERNS) {
      assert.ok(!pattern.test(source), `${file} has no secret literal`);
    }
  }
  assert.ok(!handlerSource.includes('.rpc('), 'handler does not call rpc directly');
  assert.ok(!/\benum\s|\bnamespace\s/.test(handlerSource), 'handler uses erasable TS only');
  assert.ok(!/\benum\s|\bnamespace\s/.test(storeSource), 'store uses erasable TS only');
});

test('16. zero new dependencies: package.json keeps the four pinned dependencies', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.deepEqual(Object.keys(pkg.dependencies || {}).sort(), [
    '@supabase/supabase-js',
    'next',
    'react',
    'react-dom',
  ]);
  assert.equal(pkg.dependencies['@supabase/supabase-js'], '2.120.1');
  assert.equal(pkg.dependencies.next, '16.5.3');
  assert.equal(pkg.dependencies.react, '19.3.1');
  assert.equal(pkg.dependencies['react-dom'], '19.3.1');
  assert.equal(pkg.devDependencies, undefined);
});
