// Zero-dependency tests for Phase 8 Plan 03: migration 019 report aggregation
// RPCs, rolled-back reports verification SQL, shared report rules/handlers/
// store and six role-checked report Edge entries (UI-12, PIPE-15, OPS-03,
// SEC-03, PRIV-04, T-8-13..T-8-17).
// Run with: node --test tests/phase8-reports-edge.test.mjs
//
// No database, network, credentials or env-file reads. Static contract tests
// read the SQL/TS files; runtime tests use fake auth/store/client and Web
// Request/Response only. Synthetic tokens, phones and fixture values only.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createReportHandler } from '../supabase/functions/_shared/report-handlers.ts';
import { createSupabaseReportStore } from '../supabase/functions/_shared/report-store-supabase.ts';
import {
  REPORT_ALLOWED_ROLES,
  REPORT_CAPACITY_THRESHOLD_PERCENT,
  REPORT_NAMES,
  REPORT_RESPONSE_KEYS,
  REPORT_RPC_NAMES,
  isReportAllowedRole,
  mapReportError,
  normaliseReportErrorCode,
  stripReportForRole,
  validateReportRangeInput,
} from '../supabase/functions/_shared/report-rules.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const MIGRATION_PATH = 'supabase/migrations/019_phase8_reports.sql';
const VERIFICATION_PATH = 'supabase/tests/phase8_reports_verification.sql';
const RULES_PATH = 'supabase/functions/_shared/report-rules.ts';
const HANDLERS_PATH = 'supabase/functions/_shared/report-handlers.ts';
const STORE_PATH = 'supabase/functions/_shared/report-store-supabase.ts';
const ENTRY_DIRS = [
  'report-volume',
  'report-intents',
  'report-products',
  'report-outcomes',
  'report-unanswered',
  'report-capacity',
];
const ENTRY_FILES = ENTRY_DIRS.map((name) => `supabase/functions/${name}/index.ts`);

const migration = read(MIGRATION_PATH);
const verification = read(VERIFICATION_PATH);
const stripSqlComments = (sql) => sql.replace(/--.*$/gm, '');
const cleanedMigration = stripSqlComments(migration);
const cleanedVerification = stripSqlComments(verification);

const TOKEN = 'synthetic-report-token-0001';
const USER_ID = '00000000-0000-4000-8000-000000000831';
const PHONE = '+919000000999';
const RAW_DB = 'raw-db-report-secret-Synthetic-P8';
const STORE_BOOM = 'store boom ' + TOKEN + ' ' + PHONE + ' ' + RAW_DB;

const FORBIDDEN_SECRET_PATTERNS = [
  /sk_[A-Za-z0-9]{10,}/,
  /whsec_[A-Za-z0-9]{10,}/,
  /Bearer\s+[A-Za-z0-9._-]{10,}/,
];

const REPORT_DATA = {
  'report-volume': {
    from: '2026-01-01',
    to: '2026-01-07',
    generated_at: '2026-01-08T00:00:00Z',
    total_calls: 3,
    by_hour: [{ hour: 0, count: 1 }],
    by_weekday: [{ weekday: 1, count: 3 }],
    busiest: { hour: 0, count: 1 },
  },
  'report-intents': {
    from: '2026-01-01',
    to: '2026-01-07',
    generated_at: '2026-01-08T00:00:00Z',
    total_calls: 3,
    intents: [{ intent: 'branch_info', count: 3 }],
  },
  'report-products': {
    from: '2026-01-01',
    to: '2026-01-07',
    generated_at: '2026-01-08T00:00:00Z',
    brands: [{ brand: 'SynthBrand', series: 'SynthSeries', product_category: 'switches', count: 1 }],
    price: { price_enquiries: 1, quoted_calls: 1, mismatch_count: 0 },
    mismatches: [],
    estimates: { inside_vizag: 0, outside_vizag: 1, unknown: 0, not_recorded: 0 },
    outside_estimates: [
      {
        call_id: '00000000-0000-4000-8000-000000001111',
        started_at: '2026-01-02T04:00:00Z',
        place: 'Synth Place',
        requirements: 'Synth Requirements',
        contact_id: '00000000-0000-4000-8000-000000001112',
      },
    ],
    visits: [{ visit_branch: 'head_office', count: 1 }],
  },
  'report-outcomes': {
    from: '2026-01-01',
    to: '2026-01-07',
    generated_at: '2026-01-08T00:00:00Z',
    outcomes: [{ outcome: 'info_given', count: 3 }],
    outcome_groups_by_day: [
      { date: '2026-01-01', handled_by_ai: 3, request: 0, handed_over: 0, cut_off: 0 },
    ],
    aht: { average_sec: 90, included_calls: 2, total_duration_sec: 180 },
    sentiment: [{ sentiment: 'positive', count: 3 }],
    repeat: { repeat_callers: 1, calls_from_repeat_callers: 2, total_callers: 2 },
    cost: {
      avg_charge: 10,
      total_charge: 20,
      billed_calls: 2,
      billed_minutes: 4,
      unbilled_calls: 1,
      daily_spend: [{ date: '2026-01-01', amount: 20, billed_calls: 2, avg_charge: 10 }],
    },
  },
  'report-unanswered': {
    from: '2026-01-01',
    to: '2026-01-07',
    generated_at: '2026-01-08T00:00:00Z',
    total: 1,
    groups: [
      {
        question: 'Synth question?',
        count: 1,
        last_seen: '2026-01-02T04:00:00Z',
        latest_call_id: '00000000-0000-4000-8000-000000001111',
        latest_contact_id: null,
        intent: 'other',
        brand: '',
        series: '',
      },
    ],
  },
  'report-capacity': {
    from: '2026-01-01',
    to: '2026-01-07',
    generated_at: '2026-01-08T00:00:00Z',
    peak: { concurrent: 2, at: '2026-01-02T04:31:00Z', hour: 10 },
    limit: { purchased: 10 },
    threshold_percent: 70,
    threshold_value: 7,
    daily_peaks: [{ date: '2026-01-01', peak_concurrent: 2 }],
    weeks: [
      {
        week_start: '2025-11-10',
        week_end: '2025-11-16',
        peak_concurrent: 0,
        peak_at: null,
        peak_hour: null,
        status: 'within',
      },
    ],
  },
};

function makeRequest({ method = 'POST', headers, body } = {}) {
  const finalHeaders =
    headers !== undefined
      ? headers
      : { authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json' };
  const init = { method, headers: finalHeaders };
  if (method !== 'GET' && method !== 'HEAD' && body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  return new Request('https://example.test/functions/v1/report-test', init);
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

function makeAuth(options = {}) {
  const calls = [];
  const role = options.role !== undefined ? options.role : 'admin';
  const profile =
    options.profile !== undefined
      ? options.profile
      : { id: USER_ID, role, active: options.active !== undefined ? options.active : true, full_name: 'Synthetic Report User' };
  return {
    calls,
    async verifyAccessToken(token) {
      calls.push({ op: 'verifyAccessToken', token });
      if (options.verifyThrows) throw new Error('verify boom ' + TOKEN + ' ' + PHONE);
      if (options.verifyNull) return null;
      if (options.verifyResult !== undefined) return options.verifyResult;
      return { id: USER_ID };
    },
    async loadProfile(userId) {
      calls.push({ op: 'loadProfile', userId });
      if (options.profileThrows) throw new Error('profile boom ' + TOKEN + ' ' + RAW_DB);
      if (options.profileRaw !== undefined) return options.profileRaw;
      return profile;
    },
  };
}

function makeStore(options = {}) {
  const calls = [];
  return {
    calls,
    async getReport(report, from, to) {
      calls.push({ report, from, to });
      if (options.throws) throw new Error(STORE_BOOM);
      if (options.error !== undefined) return { ok: false, error: options.error };
      if (options.result !== undefined) {
        return typeof options.result === 'function'
          ? options.result(report, from, to)
          : options.result;
      }
      if (options.data !== undefined) {
        return { ok: true, data: options.data };
      }
      return { ok: true, data: { ...REPORT_DATA[report] } };
    },
  };
}

function makeBundle(report, { auth: authOptions = {}, store: storeOptions = {} } = {}) {
  const auth = makeAuth(authOptions);
  const store = makeStore(storeOptions);
  const handler = createReportHandler({ report, auth, store });
  return { auth, store, handler };
}

function assertNoSensitive(text, extras = []) {
  for (const forbidden of [
    TOKEN,
    PHONE,
    RAW_DB,
    'Synthetic Report User',
    'synthetic transcript',
    'phone_e164',
    'provider_cost',
    'provider_margin',
    'raw_payload',
    'verify boom',
    'profile boom',
    'store boom',
    ...extras,
  ]) {
    assert.ok(!text.includes(forbidden), `text must not leak ${forbidden}`);
  }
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
    return { value: await fn(), lines };
  } finally {
    console.log = original.log;
    console.warn = original.warn;
    console.error = original.error;
    console.debug = original.debug;
  }
}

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

// ---------------------------------------------------------------------------
// 1. Migration 019 static contract
// ---------------------------------------------------------------------------

test('1. migration 019 is new, after frozen 001-018, re-runnable and header-complete', () => {
  assert.ok(existsSync(path.join(root, MIGRATION_PATH)), '019 migration must exist');
  const files = readdirSync(path.join(root, 'supabase/migrations'));
  for (let i = 1; i <= 18; i++) {
    const prefix = String(i).padStart(3, '0');
    const name = files.find((entry) => entry.startsWith(prefix + '_'));
    assert.ok(name, `frozen migration ${prefix} must exist`);
    const sql = read(`supabase/migrations/${name}`);
    for (const objectName of [
      'report_volume',
      'report_intents',
      'report_products',
      'report_outcomes',
      'report_unanswered',
      'report_capacity',
      'phase8_quoted_mismatch_reason',
      'phase8_capacity_peak',
      'purchased_concurrency_limit',
    ]) {
      assert.ok(
        !new RegExp(`\\b${objectName}\\b`).test(sql),
        `frozen migration ${name} must not contain Phase 8 report object ${objectName}`,
      );
    }
  }
  assert.ok(files.includes('019_phase8_reports.sql'));
  assert.ok(!files.includes('phase8_reports_verification.sql'));
  assert.ok(existsSync(path.join(root, VERIFICATION_PATH)));

  const header = migration
    .slice(0, migration.indexOf('alter table public.settings'))
    .replace(/--\s?/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  assert.match(header, /Phase 8/i);
  assert.match(header, /paste order:\s*19/i);
  assert.match(header, /after\s+018_phase8_jobs_alerts\.sql/i);
  assert.match(header, /frozen 001-018/i);
  assert.match(header, /re-runnable/i);
  assert.match(migration, /Expected result:\s*"Success\. No rows returned"/i);
  assert.match(header, /No .*pg_cron schedules|No new pg_cron schedules/i);
  assert.match(header, /no provider cost or margin/i);
  for (const req of ['UI-12', 'PIPE-15', 'OPS-03', 'PRIV-04']) {
    assert.ok(migration.includes(req), `019 header must map requirement ${req}`);
  }

  assert.match(
    cleanedMigration,
    /alter table public\.settings add column if not exists purchased_concurrency_limit int;/i,
  );
  for (const forbidden of [
    /\bcron\.schedule\b/i,
    /\bcron\.unschedule\b/i,
    /\bcreate\s+table\b/i,
    /\bdrop\s+table\b/i,
    /\btruncate\b/i,
    /\bcreate\s+extension\b/i,
    /\balter\s+publication\b/i,
    /\bcreate\s+(or\s+replace\s+)?policy\b/i,
    /provider_cost/i,
    /provider_margin/i,
    /select\s+\*/i,
    /'phone_e164'/i,
    /'transcript'/i,
    /'provider_margin'/i,
    /'raw_payload'/i,
  ]) {
    assert.ok(!forbidden.test(cleanedMigration), `019 must not match ${forbidden}`);
  }
  assert.ok(!/grant[^;]*on table public\.settings/i.test(cleanedMigration));
  for (const pattern of FORBIDDEN_SECRET_PATTERNS) {
    assert.ok(!pattern.test(migration), '019 has no secret literal');
  }
  assert.ok(!migration.includes("'variables'"), '019 output keys never include variables');
});

test('2. migration 019 defines every report function and helper SECURITY DEFINER service_role-only', () => {
  const functions = [
    ['report_volume', 'date, date'],
    ['report_intents', 'date, date'],
    ['report_products', 'date, date'],
    ['report_outcomes', 'date, date'],
    ['report_unanswered', 'date, date'],
    ['report_capacity', 'date, date'],
    ['phase8_quoted_mismatch_reason', 'text'],
    ['phase8_capacity_peak', 'timestamp with time zone, timestamp with time zone'],
  ];
  for (const [name, args] of functions) {
    const block = fnBlock(migration, name);
    assert.ok(block.includes('security definer'), `${name} must be SECURITY DEFINER`);
    assert.ok(block.includes("set search_path = ''"), `${name} must pin empty search_path`);
    assert.ok(block.includes('language plpgsql'), `${name} must be plpgsql`);
    assert.match(
      cleanedMigration,
      new RegExp(
        `revoke all on function public\\.${name}\\(${args.replace(/[()]/g, '\\$&')}\\) from public, anon, authenticated;`,
        'i',
      ),
      `${name} must revoke public/anon/authenticated`,
    );
    assert.match(
      cleanedMigration,
      new RegExp(
        `grant execute on function public\\.${name}\\(${args.replace(/[()]/g, '\\$&')}\\) to service_role;`,
        'i',
      ),
      `${name} must grant service_role only`,
    );
  }
  assert.ok(
    !/grant\s+execute[^;]*\bto\s+(public|anon|authenticated)\b/i.test(cleanedMigration),
    'no execute grant may reach public/anon/authenticated',
  );
  assert.ok(cleanedMigration.includes("at time zone 'Asia/Kolkata'"), 'uses Asia/Kolkata boundaries');
  assert.ok(cleanedMigration.includes('invalid_range'), 'range validation raises invalid_range');
  assert.ok(cleanedMigration.includes("(p_to - p_from) > 365"), 'range capped at 366 inclusive days');
  assert.ok(cleanedMigration.includes('phase8_quoted_mismatch_reason'), 'defines quoted reason helper');
  assert.ok(cleanedMigration.includes('quoted_item_unconfirmed_or_unitless'));
  assert.ok(cleanedMigration.includes('quoted_amount_not_published'));
  assert.ok(cleanedMigration.includes('phase8_capacity_peak'));
  assert.ok(cleanedMigration.includes('purchased_concurrency_limit'));
  assert.ok(cleanedMigration.includes("'threshold_percent', 70"));
  assert.ok(cleanedMigration.includes('v_limit * 0.70'));
  for (const status of ['unconfigured', 'at_limit', 'near', 'within']) {
    assert.ok(cleanedMigration.includes(`'${status}'`), `capacity status ${status} present`);
  }
  for (const token of [
    'info_given',
    'callback_requested',
    'visit_planned',
    'ticket_created',
    'message_taken',
    'transferred',
    'abandoned',
    'spam',
    'unspecified',
    'wallet_entries',
    'kind = ' + "'usage'",
    'abs(w.amount)',
    'phone_e164',
    'limit 50',
    "date_trunc('week'",
  ]) {
    assert.ok(cleanedMigration.includes(token), `019 must contain ${token}`);
  }
});

// ---------------------------------------------------------------------------
// 2. Rolled-back verification SQL static contract
// ---------------------------------------------------------------------------

test('3. phase8_reports_verification.sql is rollback-only DO-block verification', () => {
  assert.match(verification, /NOT A MIGRATION/i);
  assert.match(cleanedVerification, /^\s*begin\s*;/i);
  assert.match(cleanedVerification, /rollback\s*;\s*$/i);

  const withoutDo = cleanedVerification
    .replace(/do\s+\$\$[\s\S]*?\$\$\s*;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  assert.equal(withoutDo, 'begin; rollback;', 'no bare statements outside DO blocks');

  for (const token of [
    'report_volume',
    'report_intents',
    'report_products',
    'report_outcomes',
    'report_unanswered',
    'report_capacity',
    'phase8_quoted_mismatch_reason',
    'phase8_capacity_peak',
    'purchased_concurrency_limit',
    'invalid_range',
    'quoted_item_unconfirmed_or_unitless',
    'quoted_amount_not_published',
    '2099-03-10',
    '2099-03-21',
    '2099-06-01',
    '2099-06-08',
    '2099-06-15',
    '2099-04-01',
    'rollback;',
    'PASS:',
  ]) {
    assert.ok(verification.includes(token), `verification SQL must cover ${token}`);
  }
  assert.ok(verification.includes('+919000000901'), 'synthetic fixtures use fake phones');
  for (const pattern of FORBIDDEN_SECRET_PATTERNS) {
    assert.ok(!pattern.test(verification), 'verification SQL has no secret literal');
  }
  assert.ok(/raise exception 'FAIL/i.test(verification), 'verification includes failure assertions');
});

// ---------------------------------------------------------------------------
// 3. Rules: date-range validation, role maps, error mapping, stripping
// ---------------------------------------------------------------------------

test('4. validateReportRangeInput enforces strict exact body and date bounds', () => {
  assert.deepEqual(validateReportRangeInput({ from: '2026-12-21', to: '2026-12-21' }), {
    ok: true,
    value: { from: '2026-12-21', to: '2026-12-21' },
  });
  assert.deepEqual(
    validateReportRangeInput({ from: ' 2026-01-01 ', to: ' 2026-01-07 ' }),
    { ok: true, value: { from: '2026-01-01', to: '2026-01-07' } },
  );
  assert.deepEqual(validateReportRangeInput({ from: '2028-02-29', to: '2028-02-29' }), {
    ok: true,
    value: { from: '2028-02-29', to: '2028-02-29' },
  });
  // 366 inclusive days is allowed (leap year Jan 1 .. Dec 31).
  assert.equal(validateReportRangeInput({ from: '2028-01-01', to: '2028-12-31' }).ok, true);
  // 367 inclusive days is rejected.
  assert.deepEqual(validateReportRangeInput({ from: '2028-01-01', to: '2029-01-01' }), {
    ok: false,
    error: 'invalid_range',
  });
  assert.deepEqual(validateReportRangeInput({ from: '2026-01-07', to: '2026-01-01' }), {
    ok: false,
    error: 'invalid_range',
  });

  const invalidPayloadInputs = [
    null,
    undefined,
    'not-an-object',
    42,
    [],
    {},
    { from: '2026-01-01' },
    { to: '2026-01-01' },
    { from: '2026-01-01', to: '2026-01-01', extra: true },
    JSON.parse('{"from":"2026-01-01","to":"2026-01-01","__proto__":null}'),
    { from: 20260101, to: '2026-01-01' },
    { from: '2026-01-01', to: null },
    { from: '2026-1-01', to: '2026-01-02' },
    { from: '2026-02-29', to: '2026-03-01' },
    { from: '2026-13-01', to: '2026-12-31' },
    { from: '2026-00-10', to: '2026-01-10' },
    { from: '2026-04-31', to: '2026-05-01' },
    { from: '  ', to: '2026-01-01' },
    { from: '2026-01-01T00:00:00Z', to: '2026-01-02' },
  ];
  for (const input of invalidPayloadInputs) {
    const result = validateReportRangeInput(input);
    assert.deepEqual(result, { ok: false, error: 'invalid_payload' }, `input ${JSON.stringify(input)}`);
  }
});

test('5. report role maps and error mapping are exact and safe', async () => {
  assert.deepEqual(REPORT_NAMES, [
    'report-volume',
    'report-intents',
    'report-products',
    'report-outcomes',
    'report-unanswered',
    'report-capacity',
  ]);
  assert.equal(REPORT_CAPACITY_THRESHOLD_PERCENT, 70);
  for (const report of [
    'report-volume',
    'report-intents',
    'report-products',
    'report-outcomes',
    'report-unanswered',
  ]) {
    assert.deepEqual(REPORT_ALLOWED_ROLES[report], ['admin', 'manager', 'agent', 'viewer']);
  }
  assert.deepEqual(REPORT_ALLOWED_ROLES['report-capacity'], ['admin', 'manager', 'viewer']);
  for (const role of ['admin', 'manager', 'agent', 'viewer']) {
    assert.equal(isReportAllowedRole('report-volume', role), true);
    assert.equal(isReportAllowedRole('report-outcomes', role), true);
  }
  for (const role of ['admin', 'manager', 'viewer']) {
    assert.equal(isReportAllowedRole('report-capacity', role), true);
  }
  assert.equal(isReportAllowedRole('report-capacity', 'agent'), false);
  assert.equal(isReportAllowedRole('report-unknown', 'admin'), false);

  assert.deepEqual(REPORT_RPC_NAMES, {
    'report-volume': 'report_volume',
    'report-intents': 'report_intents',
    'report-products': 'report_products',
    'report-outcomes': 'report_outcomes',
    'report-unanswered': 'report_unanswered',
    'report-capacity': 'report_capacity',
  });
  for (const report of REPORT_NAMES) {
    assert.ok(Array.isArray(REPORT_RESPONSE_KEYS[report]));
  }
  assert.ok(!REPORT_RESPONSE_KEYS['report-volume'].includes('phone_e164'));

  assert.equal(normaliseReportErrorCode('forbidden_actor'), 'forbidden');
  assert.equal(normaliseReportErrorCode({ message: 'invalid_range' }), 'invalid_range');
  assert.equal(normaliseReportErrorCode({ message: 'invalid_payload' }), 'invalid_payload');
  assert.equal(normaliseReportErrorCode(RAW_DB), 'store_error');
  assert.equal(normaliseReportErrorCode(null), 'store_error');

  const mapCase = async (input, status, code) => {
    const response = mapReportError(input);
    assert.equal(response.status, status);
    const { text, body } = await readJson(response);
    assert.deepEqual(body, { ok: false, error: code });
    assert.ok(!text.includes(RAW_DB));
    assert.ok(!text.includes(TOKEN));
    assert.ok(!text.includes(PHONE));
  };
  await mapCase('forbidden_actor', 403, 'forbidden');
  await mapCase('forbidden', 403, 'forbidden');
  await mapCase('invalid_range', 400, 'invalid_range');
  await mapCase('invalid_payload', 400, 'invalid_payload');
  await mapCase('store_error', 500, 'internal_error');
  await mapCase('provider_error', 500, 'internal_error');
  await mapCase(RAW_DB, 500, 'internal_error');
  await mapCase({ message: RAW_DB }, 500, 'internal_error');
  await mapCase(
    {
      get message() {
        throw new Error(RAW_DB);
      },
    },
    500,
    'internal_error',
  );
});

test('6. stripReportForRole strips restricted keys and allowlists response fields', () => {
  const polluted = {
    ...REPORT_DATA['report-outcomes'],
    phone_e164: PHONE,
    transcript: 'synthetic transcript',
    variables: { secret: 'x' },
    provider_cost: 99,
    provider_margin: 10,
    raw_payload: 'raw',
    ok: true,
  };

  for (const role of ['admin', 'manager', 'viewer']) {
    const stripped = stripReportForRole('report-outcomes', role, polluted);
    assert.ok(stripped);
    assert.ok('cost' in stripped);
    for (const forbidden of [
      'phone_e164',
      'transcript',
      'variables',
      'provider_cost',
      'provider_margin',
      'raw_payload',
      'ok',
    ]) {
      assert.ok(!(forbidden in stripped), `${role} outcomes must not include ${forbidden}`);
    }
  }
  const agentOutcomes = stripReportForRole('report-outcomes', 'agent', polluted);
  assert.ok(agentOutcomes);
  assert.ok(!('cost' in agentOutcomes), 'agent outcomes must omit cost');
  assert.ok(!JSON.stringify(agentOutcomes).includes('"cost"'));

  const agentProducts = stripReportForRole('report-products', 'agent', REPORT_DATA['report-products']);
  assert.ok(agentProducts && 'outside_estimates' in agentProducts);
  const adminProducts = stripReportForRole('report-products', 'admin', REPORT_DATA['report-products']);
  assert.ok(adminProducts && 'outside_estimates' in adminProducts);
  const viewerProducts = stripReportForRole('report-products', 'viewer', REPORT_DATA['report-products']);
  assert.ok(viewerProducts);
  assert.ok(!('outside_estimates' in viewerProducts), 'viewer products must omit outside_estimates');
  assert.ok(!JSON.stringify(viewerProducts).includes('outside_estimates'));
  assert.ok('estimates' in viewerProducts);

  assert.equal(stripReportForRole('report-capacity', 'agent', REPORT_DATA['report-capacity']), null);
  for (const role of ['admin', 'manager', 'viewer']) {
    const stripped = stripReportForRole('report-capacity', role, REPORT_DATA['report-capacity']);
    assert.ok(stripped && 'weeks' in stripped);
  }
  assert.equal(stripReportForRole('report-unknown', 'admin', {}), null);
  assert.equal(stripReportForRole('report-volume', 'admin', null), null);
  assert.equal(stripReportForRole('report-volume', 'admin', []), null);
});

// ---------------------------------------------------------------------------
// 4. Handler runtime tests with fake auth/store
// ---------------------------------------------------------------------------

test('7. every report handler handles OPTIONS preflight and 405 before auth/store', async () => {
  for (const report of REPORT_NAMES) {
    const { handler, auth, store } = makeBundle(report);

    const preflight = await handler(makeRequest({ method: 'OPTIONS', headers: {} }));
    assert.equal(preflight.status, 204);
    assert.equal((await preflight.text()).length, 0);
    assert.equal(preflight.headers.get('access-control-allow-origin'), '*');
    assert.equal(preflight.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
    assert.equal(
      preflight.headers.get('access-control-allow-headers'),
      'authorization, apikey, content-type',
    );
    assert.equal(auth.calls.length, 0, `${report} OPTIONS must not auth`);
    assert.equal(store.calls.length, 0, `${report} OPTIONS must not call store`);

    for (const method of ['GET', 'PUT', 'DELETE', 'PATCH']) {
      const res = await handler(makeRequest({ method, headers: {} }));
      assert.equal(res.status, 405);
      assert.equal(res.headers.get('Allow'), 'POST');
      const { body } = await readJson(res);
      assert.deepEqual(body, { ok: false, error: 'method_not_allowed' });
      assert.equal(auth.calls.length, 0, `${report} ${method} must not auth`);
      assert.equal(store.calls.length, 0, `${report} ${method} must not call store`);
    }
  }
});

test('8. every report handler enforces missing/invalid token, inactive and unknown roles before store', async () => {
  for (const report of REPORT_NAMES) {
    const validBody = { from: '2026-01-01', to: '2026-01-07' };

    {
      const { handler, store } = makeBundle(report);
      const res = await handler(makeRequest({ headers: {}, body: validBody }));
      assert.equal(res.status, 401);
      const { body } = await readJson(res);
      assert.deepEqual(body, { ok: false, error: 'unauthorized' });
      assert.equal(store.calls.length, 0);
    }
    {
      const { handler, store } = makeBundle(report);
      const res = await handler(
        makeRequest({ headers: { authorization: 'Token ' + TOKEN }, body: validBody }),
      );
      assert.equal(res.status, 401);
      assert.equal(store.calls.length, 0);
    }
    {
      const { handler, store } = makeBundle(report, { auth: { verifyNull: true } });
      const res = await handler(makeRequest({ body: validBody }));
      assert.equal(res.status, 401);
      const { text, body } = await readJson(res);
      assert.deepEqual(body, { ok: false, error: 'unauthorized' });
      assertNoSensitive(text);
      assert.equal(store.calls.length, 0);
    }
    {
      const { handler, store } = makeBundle(report, { auth: { verifyThrows: true } });
      const res = await handler(makeRequest({ body: validBody }));
      assert.equal(res.status, 401);
      const { text } = await readJson(res);
      assertNoSensitive(text);
      assert.equal(store.calls.length, 0);
    }
    {
      const { handler, store } = makeBundle(report, { auth: { profile: null } });
      const res = await handler(makeRequest({ body: validBody }));
      assert.equal(res.status, 403);
      const { body } = await readJson(res);
      assert.deepEqual(body, { ok: false, error: 'forbidden' });
      assert.equal(store.calls.length, 0);
    }
    {
      const { handler, store } = makeBundle(report, { auth: { active: false } });
      const res = await handler(makeRequest({ body: validBody }));
      assert.equal(res.status, 403);
      assert.equal(store.calls.length, 0);
    }
    {
      const { handler, store } = makeBundle(report, { auth: { role: 'owner' } });
      const res = await handler(makeRequest({ body: validBody }));
      assert.equal(res.status, 403);
      const { body } = await readJson(res);
      assert.deepEqual(body, { ok: false, error: 'forbidden' });
      assert.equal(store.calls.length, 0);
    }
    {
      const { handler, store } = makeBundle(report, { auth: { profileThrows: true } });
      const res = await handler(makeRequest({ body: validBody }));
      assert.equal(res.status, 403);
      const { text } = await readJson(res);
      assertNoSensitive(text);
      assert.equal(store.calls.length, 0);
    }
  }
});

test('9. report-capacity denies agent with 403 forbidden before any store call', async () => {
  const { handler, store, auth } = makeBundle('report-capacity', { auth: { role: 'agent' } });
  const res = await handler(makeRequest({ body: { from: '2026-01-01', to: '2026-01-07' } }));
  assert.equal(res.status, 403);
  const { text, body } = await readJson(res);
  assert.deepEqual(body, { ok: false, error: 'forbidden' });
  assertNoSensitive(text);
  assert.equal(store.calls.length, 0, 'agent capacity must never reach the store');
  assert.ok(auth.calls.some((c) => c.op === 'loadProfile'));
});

test('10. every report handler rejects invalid bodies with zero store calls', async () => {
  for (const report of REPORT_NAMES) {
    const { handler, store } = makeBundle(report);
    const cases = [
      [{ from: '2026-01-01', to: '2026-01-07', extra: 'x' }, 400, 'invalid_payload'],
      [{ from: '2026-01-01' }, 400, 'invalid_payload'],
      [{}, 400, 'invalid_payload'],
      [{ from: '2026-02-30', to: '2026-03-01' }, 400, 'invalid_payload'],
      [{ from: 'not-a-date', to: '2026-01-01' }, 400, 'invalid_payload'],
      [{ from: '2026-01-07', to: '2026-01-01' }, 400, 'invalid_range'],
      [{ from: '2028-01-01', to: '2029-01-01' }, 400, 'invalid_range'],
    ];
    for (const [payload, status, code] of cases) {
      const res = await handler(makeRequest({ body: payload }));
      assert.equal(res.status, status, `${report} ${JSON.stringify(payload)}`);
      const { text, body } = await readJson(res);
      assert.deepEqual(body, { ok: false, error: code });
      assert.ok(!text.includes(RAW_DB));
    }

    const badJson = await handler(makeRequest({ body: 'not json' }));
    assert.equal(badJson.status, 400);
    assert.deepEqual((await readJson(badJson)).body, { ok: false, error: 'invalid_json' });

    const arrayBody = await handler(makeRequest({ body: [{ from: '2026-01-01', to: '2026-01-02' }] }));
    assert.equal(arrayBody.status, 400);
    assert.deepEqual((await readJson(arrayBody)).body, { ok: false, error: 'invalid_json' });

    const bigBody =
      '{"from":"2026-01-01","to":"2026-01-07","pad":"' + 'a'.repeat(70000) + '"}';
    const tooLarge = await handler(makeRequest({ body: bigBody }));
    assert.equal(tooLarge.status, 413);
    assert.deepEqual((await readJson(tooLarge)).body, {
      ok: false,
      error: 'payload_too_large',
    });

    assert.equal(store.calls.length, 0, `${report} invalid bodies must never call the store`);
  }
});

test('11. auth runs before body validation; validation errors never reach the store', async () => {
  const { handler, store } = makeBundle('report-volume', { auth: { verifyNull: true } });
  const res = await handler(makeRequest({ body: { from: 'bad', to: 'bad', extra: 1 } }));
  assert.equal(res.status, 401);
  assert.deepEqual((await readJson(res)).body, { ok: false, error: 'unauthorized' });
  assert.equal(store.calls.length, 0);
});

test('12. all allowed roles receive allowlisted ok responses and restricted keys are absent', async () => {
  const pollutedExtras = {
    phone_e164: PHONE,
    transcript: 'synthetic transcript',
    variables: { secret: 'x' },
    provider_cost: 99,
    provider_margin: 10,
    raw_payload: 'raw',
    unexpected_key: 'drop-me',
  };

  for (const report of REPORT_NAMES) {
    for (const role of REPORT_ALLOWED_ROLES[report]) {
      const data = { ...REPORT_DATA[report], ...pollutedExtras };
      const { handler, store } = makeBundle(report, {
        auth: { role },
        store: { data },
      });
      const res = await handler(
        makeRequest({ body: { from: ' 2026-01-01 ', to: '2026-01-07' } }),
      );
      assert.equal(res.status, 200, `${report} ${role}`);
      const { text, body } = await readJson(res);
      assert.equal(body.ok, true);
      assert.equal(body.from, '2026-01-01');
      assert.equal(body.to, '2026-01-07');
      assert.equal(store.calls.length, 1);
      assert.deepEqual(store.calls[0], {
        report,
        from: '2026-01-01',
        to: '2026-01-07',
      });
      assertNoSensitive(text);

      const allowedKeys = new Set(['ok', ...REPORT_RESPONSE_KEYS[report]]);
      for (const key of Object.keys(body)) {
        assert.ok(allowedKeys.has(key), `${report} ${role} returned unexpected key ${key}`);
      }

      if (report === 'report-outcomes' && role === 'agent') {
        assert.ok(!('cost' in body), 'agent outcomes response must not include cost');
        assert.ok(!text.includes('"cost"'), 'agent outcomes JSON must not include cost');
      } else if (report === 'report-outcomes') {
        assert.ok('cost' in body, `${role} outcomes must include cost`);
      }
      if (report === 'report-products' && role === 'viewer') {
        assert.ok(!('outside_estimates' in body), 'viewer products must omit outside_estimates');
        assert.ok(!text.includes('outside_estimates'));
        assert.ok('estimates' in body);
      } else if (report === 'report-products') {
        assert.ok('outside_estimates' in body, `${role} products must include outside_estimates`);
      }
    }
  }
});

test('13. handler store failures and malformed store results map to safe fixed errors', async () => {
  for (const report of REPORT_NAMES) {
    const failures = [
      ['forbidden', 403, 'forbidden'],
      ['forbidden_actor', 403, 'forbidden'],
      ['invalid_range', 400, 'invalid_range'],
      ['invalid_payload', 400, 'invalid_payload'],
      ['store_error', 500, 'internal_error'],
      ['provider_error', 500, 'internal_error'],
      [RAW_DB, 500, 'internal_error'],
    ];
    for (const [error, status, code] of failures) {
      const { handler, store } = makeBundle(report, { store: { error } });
      const res = await handler(makeRequest({ body: { from: '2026-01-01', to: '2026-01-07' } }));
      assert.equal(res.status, status, `${report} ${error}`);
      const { text, body } = await readJson(res);
      assert.deepEqual(body, { ok: false, error: code });
      assertNoSensitive(text);
      assert.equal(store.calls.length, 1);
    }

    for (const storeOptions of [
      { throws: true },
      { result: null },
      { result: 'nope' },
      { result: { ok: true, data: null } },
      { result: { ok: true, data: [] } },
      { result: { ok: 'yes', data: {} } },
    ]) {
      const { handler } = makeBundle(report, { store: storeOptions });
      const res = await handler(makeRequest({ body: { from: '2026-01-01', to: '2026-01-07' } }));
      assert.equal(res.status, 500, `${report} ${JSON.stringify(storeOptions)}`);
      const { text, body } = await readJson(res);
      assert.deepEqual(body, { ok: false, error: 'internal_error' });
      assertNoSensitive(text);
    }
  }
});

test('14. handlers never log and never echo tokens, bodies, PII or raw DB text', async () => {
  const { handler } = makeBundle('report-products', {
    auth: { role: 'viewer' },
    store: { data: { ...REPORT_DATA['report-products'], phone_e164: PHONE, transcript: 'synthetic transcript' } },
  });
  const { value: response, lines } = await captureLogs(async () =>
    handler(
      makeRequest({
        body: { from: '2026-01-01', to: '2026-01-07' },
      }),
    ),
  );
  assert.equal(response.status, 200);
  const { text } = await readJson(response);
  assertNoSensitive(text);
  assert.equal(lines.length, 0, 'handlers must not log');

  const { handler: failHandler } = makeBundle('report-outcomes', { store: { error: RAW_DB } });
  const { value: failed, lines: failLines } = await captureLogs(async () =>
    failHandler(makeRequest({ body: { from: '2026-01-01', to: '2026-01-07' } })),
  );
  assert.equal(failed.status, 500);
  assertNoSensitive((await readJson(failed)).text);
  assert.equal(failLines.length, 0, 'failing handlers must not log');
});

// ---------------------------------------------------------------------------
// 5. Store adapter
// ---------------------------------------------------------------------------

test('15. report store adapter wraps each report RPC once and maps errors safely', async () => {
  const rpcCalls = [];
  const client = {
    async rpc(name, params) {
      rpcCalls.push({ name, params });
      return { data: { from: params.p_from, to: params.p_to, ok: true }, error: null };
    },
  };
  const store = createSupabaseReportStore(client);
  for (const report of REPORT_NAMES) {
    const res = await store.getReport(report, ' 2026-01-01 ', '2026-01-07');
    assert.equal(res.ok, true);
    assert.deepEqual(rpcCalls[rpcCalls.length - 1], {
      name: REPORT_RPC_NAMES[report],
      params: { p_from: '2026-01-01', p_to: '2026-01-07' },
    });
  }
  assert.equal(rpcCalls.length, 6);

  const makeStoreWith = (rpcImpl) =>
    createSupabaseReportStore({
      rpc: (...args) => rpcImpl(...args),
    });
  const expectError = async (storeInstance, report, from, to, expected) => {
    const res = await storeInstance.getReport(report, from, to);
    assert.deepEqual(res, { ok: false, error: expected });
  };

  await expectError(
    makeStoreWith(async () => ({ error: { message: 'forbidden_actor' } })),
    'report-volume',
    '2026-01-01',
    '2026-01-07',
    'forbidden',
  );
  await expectError(
    makeStoreWith(async () => ({ error: { message: 'invalid_range' } })),
    'report-volume',
    '2026-01-01',
    '2026-01-07',
    'invalid_range',
  );
  await expectError(
    makeStoreWith(async () => ({ error: { message: RAW_DB } })),
    'report-volume',
    '2026-01-01',
    '2026-01-07',
    'store_error',
  );
  await expectError(
    makeStoreWith(async () => ({ data: null, error: null })),
    'report-volume',
    '2026-01-01',
    '2026-01-07',
    'store_error',
  );
  await expectError(
    makeStoreWith(async () => ({ data: [], error: null })),
    'report-volume',
    '2026-01-01',
    '2026-01-07',
    'store_error',
  );
  await expectError(
    makeStoreWith(async () => {
      throw new Error(STORE_BOOM);
    }),
    'report-volume',
    '2026-01-01',
    '2026-01-07',
    'store_error',
  );
  await expectError(
    makeStoreWith(async () => ({ error: 'invalid_payload' })),
    'report-volume',
    '2026-01-01',
    '2026-01-07',
    'invalid_payload',
  );

  let called = 0;
  const trackingStore = createSupabaseReportStore({
    rpc: async () => {
      called += 1;
      return { data: {}, error: null };
    },
  });
  await expectError(trackingStore, 'report-unknown', '2026-01-01', '2026-01-07', 'invalid_payload');
  await expectError(trackingStore, 'report-volume', '', '2026-01-07', 'invalid_payload');
  await expectError(trackingStore, 'report-volume', '2026-01-01', '  ', 'invalid_payload');
  assert.equal(called, 0, 'invalid store calls must not touch the RPC');

  const noClientStore = createSupabaseReportStore(null);
  await expectError(noClientStore, 'report-volume', '2026-01-01', '2026-01-07', 'store_error');
});

// ---------------------------------------------------------------------------
// 6. Shared module purity and entry static contracts
// ---------------------------------------------------------------------------

test('16. shared report modules are pure, injected and free of env/network/table writes', () => {
  const rules = read(RULES_PATH);
  for (const token of [
    'validateReportRangeInput',
    'REPORT_ALLOWED_ROLES',
    'REPORT_RESPONSE_KEYS',
    'normaliseReportErrorCode',
    'mapReportError',
    'stripReportForRole',
    'invalid_range',
    'invalid_payload',
  ]) {
    assert.ok(rules.includes(token), `report-rules must include ${token}`);
  }
  for (const forbidden of [
    'console.',
    'process.env',
    'Deno.env',
    'Deno.serve',
    'fetch(',
    'node:',
    'enum ',
    'namespace ',
    '.from(',
    '.rpc(',
    '.insert(',
    '.update(',
    '.delete(',
    'React',
    'localStorage',
    'Date.now',
  ]) {
    assert.ok(!rules.includes(forbidden), `report-rules must not contain ${forbidden}`);
  }

  const handlers = read(HANDLERS_PATH);
  for (const token of [
    'createReportHandler',
    "from './dashboard-auth.ts'",
    "from './report-rules.ts'",
    'authenticateDashboardRequest',
    'preflightResponse',
    'methodNotAllowed',
    'readJsonBody',
    'jsonResponse',
    'validateReportRangeInput',
    'mapReportError',
    'stripReportForRole',
    'REPORT_ALLOWED_ROLES',
  ]) {
    assert.ok(handlers.includes(token), `report-handlers must include ${token}`);
  }
  for (const forbidden of [
    'console.',
    'process.env',
    'Deno.env',
    'Deno.serve',
    'fetch(',
    'node:',
    'enum ',
    'namespace ',
    '.from(',
    '.rpc(',
    '.insert(',
    '.update(',
    '.delete(',
    '.upsert(',
    'React',
    'localStorage',
    'Date.now',
  ]) {
    assert.ok(!handlers.includes(forbidden), `report-handlers must not contain ${forbidden}`);
  }

  const store = read(STORE_PATH);
  for (const token of [
    'createSupabaseReportStore',
    'REPORT_RPC_NAMES',
    'normaliseReportErrorCode',
    'client.rpc',
  ]) {
    assert.ok(store.includes(token), `report-store must include ${token}`);
  }
  for (const forbidden of [
    'console.',
    'process.env',
    'Deno.env',
    'Deno.serve',
    'fetch(',
    'node:',
    'enum ',
    'namespace ',
    '.from(',
    '.insert(',
    '.update(',
    '.delete(',
    '.upsert(',
    'React',
    'localStorage',
    'Date.now',
  ]) {
    assert.ok(!store.includes(forbidden), `report-store must not contain ${forbidden}`);
  }
});

test('17. six report entries pin supabase-js, read exactly two env names and guard misconfiguration', () => {
  for (const dir of ENTRY_DIRS) {
    const source = read(`supabase/functions/${dir}/index.ts`);
    assert.ok(source.includes("npm:@supabase/supabase-js@2.120.1"), `${dir} pins supabase-js`);
    assert.ok(source.includes('createSupabaseDashboardAuth'), `${dir} uses shared auth adapter`);
    assert.ok(source.includes('createSupabaseReportStore'), `${dir} uses report store`);
    assert.ok(source.includes('createReportHandler'), `${dir} calls createReportHandler`);
    assert.ok(source.includes(`report: '${dir}'`), `${dir} wires its report name`);
    assert.ok(source.includes('--no-verify-jwt'), `${dir} documents JWT verification off`);
    assert.ok(source.includes('Deno.serve'), `${dir} serves via Deno`);

    assert.deepEqual(
      envReads(source),
      ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'],
      `${dir} env reads must be exactly two names`,
    );

    assert.ok(source.includes("req.method === 'OPTIONS'"), `${dir} OPTIONS-aware guard`);
    assert.ok(source.includes('server_misconfigured'), `${dir} misconfigured guard`);
    assert.ok(source.includes('status: 204'), `${dir} preflight guard 204`);
    assert.ok(source.includes('status: 500'), `${dir} misconfigured 500`);
    assert.ok(source.includes("'access-control-allow-origin': '*'"));
    assert.ok(source.includes("'access-control-allow-methods': 'POST, OPTIONS'"));
    assert.ok(
      source.includes("'access-control-allow-headers': 'authorization, apikey, content-type'"),
    );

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
      assert.ok(!source.includes(forbidden), `${dir} must not contain ${forbidden}`);
    }
    for (const pattern of FORBIDDEN_SECRET_PATTERNS) {
      assert.ok(!pattern.test(source), `${dir} has no secret literal`);
    }
    assert.ok(
      !/Deno\.env\.get\((?!'SUPABASE_URL'|'SUPABASE_SERVICE_ROLE_KEY')/.test(source),
      `${dir} reads no other env name`,
    );
  }
});

test('18. entry headers document role matrix specifics (agent cost, viewer outside list, capacity 403)', () => {
  const outcomes = read('supabase/functions/report-outcomes/index.ts');
  assert.match(outcomes, /agent/i);
  assert.match(outcomes, /cost/i);
  assert.match(outcomes, /stripped|omitted/i);

  const products = read('supabase/functions/report-products/index.ts');
  assert.match(products, /viewer/i);
  assert.match(products, /outside_estimates/);

  const capacity = read('supabase/functions/report-capacity/index.ts');
  assert.match(capacity, /admin, manager and viewer only/i);
  assert.match(capacity, /agent/i);
  assert.match(capacity, /403/);
  assert.match(capacity, /purchased concurrency limit|purchased_concurrency_limit/i);
  assert.match(capacity, /70 percent/);
});

test('19. zero new dependencies and no dependency additions in package.json', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.deepEqual(pkg.dependencies, {
    '@supabase/supabase-js': '2.120.1',
    next: '16.5.3',
    react: '19.3.1',
    'react-dom': '19.3.1',
  });
  assert.equal(pkg.devDependencies, undefined);
  assert.equal(pkg.optionalDependencies, undefined);

  for (const rel of [
    RULES_PATH,
    HANDLERS_PATH,
    STORE_PATH,
    ...ENTRY_FILES,
  ]) {
    const source = read(rel);
    for (const match of source.matchAll(/from\s+'([^']+)'/g)) {
      const spec = match[1];
      assert.ok(
        spec.startsWith('./') ||
          spec.startsWith('../') ||
          spec === 'npm:@supabase/supabase-js@2.120.1',
        `${rel} must not import new dependency ${spec}`,
      );
    }
  }
});
