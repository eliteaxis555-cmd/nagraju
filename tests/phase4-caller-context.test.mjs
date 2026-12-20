// Zero-dependency tests for the Phase 4 caller-context evaluator, start-hook
// HTTP handler and live-call entry route (LIVE-05, LIVE-06, CALLER-04,
// OPS-05, T-4-06..T-4-10).
// Run with: node --test tests/phase4-caller-context.test.mjs
//
// Mock stores only; no network, database, credentials or env file reads.
// Fixture secrets/phones are synthetic test literals only (no real PII).

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CALLER_CONTEXT_VARIABLE_NAMES,
  EMPTY_CALLER_CONTEXT,
  buildCallerContextVariables,
  computeBusinessStatus,
  formatOpenTicket,
  istPartsFromEpochMs,
  selectRotaTransfer,
} from '../supabase/functions/_shared/caller-context.ts';
import {
  HOOK_TIMEOUT_MS,
  createCallerContextHandler,
} from '../supabase/functions/_shared/live-hook-handler.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const TOOL_SECRET = 'synthetic_hook_secret_for_tests_only';
const OTHER_SECRET = 'synthetic_wrong_hook_secret_only';
const TEST_PHONE = '+919000000001';
const TEST_PHONE_DIGITS = '9000000001';
const TRANSFER_PHONE = '+919000000002';
const OTHER_TRANSFER_PHONE = '+919000000003';
const TEST_NAME = 'Synthetic Hook Caller';
const TEST_SUMMARY = 'Synthetic open ticket summary for hook tests';

// 2026-12-18 is Friday (IST day_of_week 5).
const FRI_0900_IST = Date.parse('2026-12-18T03:30:00Z'); // Friday 09:00 IST
const FRI_0859_IST = Date.parse('2026-12-18T03:29:00Z'); // Friday 08:59 IST
const FRI_1800_IST = Date.parse('2026-12-18T12:30:00Z'); // Friday 18:00 IST
const FRI_1730_IST = Date.parse('2026-12-18T12:00:00Z'); // Friday 17:30 IST
const SAT_0900_IST = Date.parse('2026-12-19T03:30:00Z'); // Saturday 09:00 IST

const FRIDAY_HOURS = [
  { day_of_week: 5, open_time: '09:00:00', close_time: '18:00:00', closed: false },
];
const FRIDAY_SETTINGS = { transfer_enabled: true, timezone: 'Asia/Kolkata' };

function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}

function makeStore(overrides = {}) {
  const calls = [];
  const impl =
    overrides.getCallerContextBundle ??
    (async () => ({
      contact: null,
      open_ticket: null,
      business_hours: [],
      holidays: [],
      staff_directory: [],
      settings: { transfer_enabled: false },
    }));
  return {
    calls,
    store: {
      applyTicketTool: async () => ({ ok: false, error: 'not_used' }),
      getCallerContextBundle: async (phone) => {
        calls.push({ method: 'getCallerContextBundle', phone });
        return impl(phone);
      },
    },
  };
}

function makeHandler(store, overrides = {}) {
  return createCallerContextHandler({
    store,
    toolSecret: TOOL_SECRET,
    mode: 'full',
    ...overrides,
  });
}

function hookRequest({ body, method = 'POST', secret = TOOL_SECRET } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (secret !== null && secret !== undefined) {
    headers['x-tool-secret'] = secret;
  }
  const sendBody =
    method === 'GET' || method === 'HEAD'
      ? undefined
      : typeof body === 'string'
        ? body
        : JSON.stringify(body);
  return new Request('https://project.test/functions/v1/live-call/caller-context', {
    method,
    headers,
    body: sendBody,
  });
}

async function readJson(response) {
  const text = await response.text();
  return { text, body: JSON.parse(text) };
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

function envReads(src) {
  return [...src.matchAll(/Deno\.env\.get\('([^']+)'\)/g)]
    .map((match) => match[1])
    .sort();
}

const NINE_KEYS = [
  'caller_name',
  'caller_known',
  'language',
  'previous_summary',
  'open_ticket',
  'business_status',
  'transfer_available',
  'transfer_number',
  'is_blocked',
];

// ---------------------------------------------------------------------------
// Pure evaluator
// ---------------------------------------------------------------------------

test('1. variable names and EMPTY_CALLER_CONTEXT are exact nine-key safe defaults', () => {
  assert.deepEqual([...CALLER_CONTEXT_VARIABLE_NAMES], NINE_KEYS);
  assert.equal(CALLER_CONTEXT_VARIABLE_NAMES.length, 9);
  assert.ok(Object.isFrozen(CALLER_CONTEXT_VARIABLE_NAMES));
  assert.deepEqual(EMPTY_CALLER_CONTEXT, {
    caller_name: '',
    caller_known: 'no',
    language: '',
    previous_summary: '',
    open_ticket: '',
    business_status: 'unknown',
    transfer_available: 'no',
    transfer_number: '',
    is_blocked: 'no',
  });
  assert.deepEqual(Object.keys(EMPTY_CALLER_CONTEXT), NINE_KEYS);
  assert.ok(Object.isFrozen(EMPTY_CALLER_CONTEXT));
  assert.equal('is_vip' in EMPTY_CALLER_CONTEXT, false);
});

test('2. computeBusinessStatus returns unknown when hours are missing/empty even with holidays', () => {
  const holidays = [{ day: '2026-12-18', name: 'Synthetic Holiday' }];
  assert.equal(computeBusinessStatus([], holidays, FRI_0900_IST), 'unknown');
  assert.equal(computeBusinessStatus(null, holidays, FRI_0900_IST), 'unknown');
  assert.equal(computeBusinessStatus(undefined, holidays, FRI_0900_IST), 'unknown');
  assert.equal(computeBusinessStatus({}, holidays, FRI_0900_IST), 'unknown');
});

test('3. computeBusinessStatus open/closed/holiday/unknown states and IST boundaries', () => {
  assert.equal(computeBusinessStatus(FRIDAY_HOURS, [], FRI_0859_IST), 'closed');
  assert.equal(computeBusinessStatus(FRIDAY_HOURS, [], FRI_0900_IST), 'open');
  assert.equal(computeBusinessStatus(FRIDAY_HOURS, [], FRI_1730_IST), 'open');
  assert.equal(computeBusinessStatus(FRIDAY_HOURS, [], FRI_1800_IST), 'closed');

  // closed flag wins inside the time window
  assert.equal(
    computeBusinessStatus(
      [{ day_of_week: 5, open_time: '09:00:00', close_time: '18:00:00', closed: true }],
      [],
      FRI_0900_IST,
    ),
    'closed',
  );

  // holiday date overrides an open weekday
  assert.equal(
    computeBusinessStatus(FRIDAY_HOURS, [{ day: '2026-12-18', name: 'Holiday' }], FRI_0900_IST),
    'holiday',
  );
  // holiday with timestamp-like day string (first 10 chars)
  assert.equal(
    computeBusinessStatus(
      FRIDAY_HOURS,
      [{ day: ' 2026-12-18T00:00:00Z ' }],
      FRI_0900_IST,
    ),
    'holiday',
  );

  // missing today's row -> unknown
  assert.equal(computeBusinessStatus(FRIDAY_HOURS, [], SAT_0900_IST), 'unknown');

  // null open/close -> unknown
  assert.equal(
    computeBusinessStatus(
      [{ day_of_week: 5, open_time: null, close_time: '18:00:00', closed: false }],
      [],
      FRI_0900_IST,
    ),
    'unknown',
  );
  assert.equal(
    computeBusinessStatus(
      [{ day_of_week: 5, open_time: '09:00:00', close_time: null, closed: false }],
      [],
      FRI_0900_IST,
    ),
    'unknown',
  );

  // equal open/close is treated as closed
  assert.equal(
    computeBusinessStatus(
      [{ day_of_week: 5, open_time: '09:00:00', close_time: '09:00:00', closed: false }],
      [],
      FRI_0900_IST,
    ),
    'closed',
  );

  // string day_of_week and HH:MM times accepted
  assert.equal(
    computeBusinessStatus(
      [{ day_of_week: '5', open_time: '09:00', close_time: '18:00', closed: false }],
      [],
      FRI_0900_IST,
    ),
    'open',
  );
});

test('4. computeBusinessStatus supports overnight windows and IST day boundaries', () => {
  const overnight = [
    { day_of_week: 5, open_time: '22:00:00', close_time: '02:00:00', closed: false },
  ];
  const fri_2300 = Date.parse('2026-12-18T17:30:00Z'); // Friday 23:00 IST
  const fri_0100 = Date.parse('2026-12-17T19:30:00Z'); // Friday 01:00 IST
  const fri_0200 = Date.parse('2026-12-17T20:30:00Z'); // Friday 02:00 IST
  const fri_1200 = Date.parse('2026-12-18T06:30:00Z'); // Friday 12:00 IST
  const sat_0100 = Date.parse('2026-12-18T19:30:00Z'); // Saturday 01:00 IST
  const sat_0300 = Date.parse('2026-12-18T21:30:00Z'); // Saturday 03:00 IST
  assert.equal(computeBusinessStatus(overnight, [], fri_2300), 'open');
  // The post-midnight half belongs to the day that STARTED the shift:
  // Friday 01:00 needs Thursday's row (none) -> closed, not open.
  assert.equal(computeBusinessStatus(overnight, [], fri_0100), 'closed');
  assert.equal(computeBusinessStatus(overnight, [], fri_0200), 'closed');
  assert.equal(computeBusinessStatus(overnight, [], fri_1200), 'closed');
  // Friday 22:00->02:00 continues into Saturday 00:00-02:00.
  assert.equal(computeBusinessStatus(overnight, [], sat_0100), 'open');
  // After the overnight close, Saturday has no row -> unknown.
  assert.equal(computeBusinessStatus(overnight, [], sat_0300), 'unknown');

  // Sunday -> Monday week boundary and closed-today precedence: an overnight
  // continuation from Sunday is open Monday 01:00 even when Monday's own row
  // is marked closed.
  const sundayOvernight = [
    { day_of_week: 0, open_time: '22:00:00', close_time: '02:00:00', closed: false },
  ];
  const sun_2300 = Date.parse('2026-12-20T17:30:00Z'); // Sunday 23:00 IST
  const mon_0100 = Date.parse('2026-12-20T19:30:00Z'); // Monday 01:00 IST
  const mon_1200 = Date.parse('2026-12-21T06:30:00Z'); // Monday 12:00 IST
  assert.equal(computeBusinessStatus(sundayOvernight, [], sun_2300), 'open');
  assert.equal(computeBusinessStatus(sundayOvernight, [], mon_0100), 'open');
  assert.equal(computeBusinessStatus(sundayOvernight, [], mon_1200), 'unknown');
  const closedMonday = [
    ...sundayOvernight,
    { day_of_week: 1, open_time: '09:00:00', close_time: '18:00:00', closed: true },
  ];
  assert.equal(computeBusinessStatus(closedMonday, [], mon_0100), 'open');
  assert.equal(computeBusinessStatus(closedMonday, [], mon_1200), 'closed');

  // IST midnight boundary: 18:29:59Z is 23:59:59 IST on the 18th,
  // 18:30:00Z is 00:00 IST on the 19th.
  const beforeMidnight = Date.parse('2026-12-18T18:29:59Z');
  const atMidnight = Date.parse('2026-12-18T18:30:00Z');
  assert.equal(istPartsFromEpochMs(beforeMidnight).date, '2026-12-18');
  assert.equal(istPartsFromEpochMs(beforeMidnight).dayOfWeek, 5);
  assert.equal(istPartsFromEpochMs(atMidnight).date, '2026-12-19');
  assert.equal(istPartsFromEpochMs(atMidnight).dayOfWeek, 6);

  const hours = [
    { day_of_week: 5, open_time: '09:00:00', close_time: '23:59:00', closed: false },
    { day_of_week: 6, open_time: '00:00:00', close_time: '18:00:00', closed: false },
  ];
  assert.equal(computeBusinessStatus(hours, [], beforeMidnight), 'closed');
  assert.equal(computeBusinessStatus(hours, [], atMidnight), 'open');
});

test('5. selectRotaTransfer gates on settings/status/blocked and picks lowest rank deterministically', () => {
  const baseBundle = {
    contact: null,
    settings: FRIDAY_SETTINGS,
    staff_directory: [
      {
        name: 'Front Desk',
        phone_e164: '+91 90000 00002',
        days: [5],
        from_time: '09:00:00',
        to_time: '18:00:00',
        rank: 2,
        active: true,
      },
      {
        name: 'Backup Desk',
        phone_e164: '+91 90000 00003',
        days: [5],
        from_time: '09:00:00',
        to_time: '18:00:00',
        rank: 1,
        active: true,
      },
    ],
  };

  const picked = selectRotaTransfer(baseBundle, FRI_0900_IST, 'open');
  assert.deepEqual(picked, { available: 'yes', number: OTHER_TRANSFER_PHONE });

  // transfers disabled -> no
  assert.deepEqual(
    selectRotaTransfer(
      { ...baseBundle, settings: { transfer_enabled: false } },
      FRI_0900_IST,
      'open',
    ),
    { available: 'no', number: '' },
  );
  // missing settings -> no
  assert.deepEqual(
    selectRotaTransfer({ ...baseBundle, settings: null }, FRI_0900_IST, 'open'),
    { available: 'no', number: '' },
  );

  // closed/holiday status -> no
  assert.deepEqual(
    selectRotaTransfer(baseBundle, FRI_0900_IST, 'closed'),
    { available: 'no', number: '' },
  );
  assert.deepEqual(
    selectRotaTransfer(baseBundle, FRI_0900_IST, 'holiday'),
    { available: 'no', number: '' },
  );

  // blocked contact -> no
  assert.deepEqual(
    selectRotaTransfer(
      { ...baseBundle, contact: { blocked: true } },
      FRI_0900_IST,
      'open',
    ),
    { available: 'no', number: '' },
  );

  // unknown business status with an enabled matching rota -> yes
  assert.deepEqual(selectRotaTransfer(baseBundle, FRI_0900_IST, 'unknown'), {
    available: 'yes',
    number: OTHER_TRANSFER_PHONE,
  });

  // from inclusive, to exclusive
  assert.equal(
    selectRotaTransfer(baseBundle, FRI_0900_IST, 'open').available,
    'yes',
  );
  assert.equal(
    selectRotaTransfer(baseBundle, FRI_1800_IST, 'open').available,
    'no',
  );
  // wrong day -> no
  assert.equal(
    selectRotaTransfer(baseBundle, SAT_0900_IST, 'open').available,
    'no',
  );
});

test('6. selectRotaTransfer ignores inactive/invalid rows, supports overnight and tie-breaks deterministically', () => {
  const now = FRI_1730_IST; // Friday 17:30 IST
  const overnightBundle = {
    contact: null,
    settings: FRIDAY_SETTINGS,
    staff_directory: [
      {
        name: 'Night Desk',
        phone_e164: '+91 90000 00002',
        days: [5],
        from_time: '17:00:00',
        to_time: '02:00:00',
        rank: 1,
        active: true,
      },
    ],
  };
  assert.deepEqual(selectRotaTransfer(overnightBundle, now, 'open'), {
    available: 'yes',
    number: TRANSFER_PHONE,
  });
  // Overnight shift listed on Friday ([5]) continues into Saturday 00:00-02:00.
  const sat_0100 = Date.parse('2026-12-18T19:30:00Z'); // Saturday 01:00 IST
  const sat_0200 = Date.parse('2026-12-18T20:30:00Z'); // Saturday 02:00 IST
  const fri_0100 = Date.parse('2026-12-17T19:30:00Z'); // Friday 01:00 IST
  assert.deepEqual(selectRotaTransfer(overnightBundle, sat_0100, 'open'), {
    available: 'yes',
    number: TRANSFER_PHONE,
  });
  // To is exclusive.
  assert.deepEqual(selectRotaTransfer(overnightBundle, sat_0200, 'open'), {
    available: 'no',
    number: '',
  });
  // Friday 01:00 belongs to Thursday's shift, not Friday's.
  assert.deepEqual(selectRotaTransfer(overnightBundle, fri_0100, 'open'), {
    available: 'no',
    number: '',
  });

  // inactive and invalid-phone rows ignored
  const filtered = {
    contact: null,
    settings: FRIDAY_SETTINGS,
    staff_directory: [
      {
        name: 'Inactive',
        phone_e164: '9000000002',
        days: [5],
        from_time: '09:00:00',
        to_time: '18:00:00',
        rank: 1,
        active: false,
      },
      {
        name: 'Bad Phone',
        phone_e164: 'withheld',
        days: [5],
        from_time: '09:00:00',
        to_time: '18:00:00',
        rank: 1,
        active: true,
      },
      {
        name: 'Right Day Wrong Time',
        phone_e164: '9000000003',
        days: [5],
        from_time: '18:00:00',
        to_time: '20:00:00',
        rank: 1,
        active: true,
      },
    ],
  };
  assert.deepEqual(selectRotaTransfer(filtered, FRI_1730_IST, 'open'), {
    available: 'no',
    number: '',
  });

  // tie-break: missing rank treated as 1; name ascending then phone ascending
  const tieBundle = {
    contact: null,
    settings: FRIDAY_SETTINGS,
    staff_directory: [
      {
        name: 'Zeta',
        phone_e164: '9000000002',
        days: [5],
        from_time: '09:00:00',
        to_time: '18:00:00',
        rank: 1,
        active: true,
      },
      {
        name: 'Alpha',
        phone_e164: '9000000003',
        days: [5],
        from_time: '09:00:00',
        to_time: '18:00:00',
        rank: 1,
        active: true,
      },
      {
        name: 'Alpha',
        phone_e164: '9000000004',
        days: [5],
        from_time: '09:00:00',
        to_time: '18:00:00',
        active: true,
      },
    ],
  };
  assert.deepEqual(selectRotaTransfer(tieBundle, FRI_0900_IST, 'open'), {
    available: 'yes',
    number: '+919000000003',
  });

  // non-finite/missing rank treated as 1 and loses to rank 0
  const rankZero = {
    contact: null,
    settings: FRIDAY_SETTINGS,
    staff_directory: [
      {
        name: 'Aaa',
        phone_e164: '9000000003',
        days: [5],
        from_time: '09:00:00',
        to_time: '18:00:00',
        active: true,
      },
      {
        name: 'Zzz',
        phone_e164: '9000000004',
        days: [5],
        from_time: '09:00:00',
        to_time: '18:00:00',
        rank: 0,
        active: true,
      },
    ],
  };
  assert.deepEqual(selectRotaTransfer(rankZero, FRI_0900_IST, 'open'), {
    available: 'yes',
    number: '+919000000004',
  });

  // non-object bundle -> safe default
  assert.deepEqual(selectRotaTransfer(null, FRI_0900_IST, 'open'), {
    available: 'no',
    number: '',
  });
});

test('7. formatOpenTicket formats, collapses whitespace, truncates to 120 chars and omits blank summary', () => {
  assert.equal(formatOpenTicket(null), '');
  assert.equal(formatOpenTicket('text'), '');
  assert.equal(formatOpenTicket([]), '');
  assert.equal(
    formatOpenTicket({ number: 7, type: 'complaint', status: 'open', summary: '' }),
    'Open ticket T-0007 (complaint, open)',
  );
  assert.equal(
    formatOpenTicket({ number: '7', type: 'complaint', status: 'open', summary: '   ' }),
    'Open ticket T-0007 (complaint, open)',
  );
  assert.equal(
    formatOpenTicket({
      number: 'T-0007',
      type: 'complaint',
      status: 'open',
      summary: 'Synthetic   summary\nwith   spaces',
    }),
    'Open ticket T-0007 (complaint, open): Synthetic summary with spaces',
  );
  // missing type/status fall back to other/open
  assert.equal(
    formatOpenTicket({ number: 3 }),
    'Open ticket T-0003 (other, open)',
  );
  // missing/invalid number -> ''
  assert.equal(formatOpenTicket({ type: 'complaint', status: 'open' }), '');
  assert.equal(formatOpenTicket({ number: 'abc', type: 'complaint' }), '');

  const longSummary = '  ' + 'word '.repeat(60) + '  ';
  const formatted = formatOpenTicket({
    number: 9,
    type: 'callback',
    status: 'in_progress',
    summary: longSummary,
  });
  const prefix = 'Open ticket T-0009 (callback, in_progress): ';
  assert.ok(formatted.startsWith(prefix));
  assert.equal(formatted.slice(prefix.length).length, 120);
  assert.ok(!formatted.includes('  '));
});

test('8. buildCallerContextVariables emits exactly nine ordered keys and never is_vip', () => {
  const bundle = {
    contact: {
      name: `  ${TEST_NAME}  `,
      language: ' Telugu ',
      last_summary: ' Previous synthetic call ',
      blocked: false,
      is_vip: true,
    },
    open_ticket: {
      number: 'T-0007',
      type: 'complaint',
      status: 'open',
      summary: TEST_SUMMARY,
    },
    business_hours: FRIDAY_HOURS,
    holidays: [],
    staff_directory: [
      {
        name: 'Front Desk',
        phone_e164: '+91 90000 00002',
        days: [5],
        from_time: '09:00:00',
        to_time: '18:00:00',
        rank: 1,
        active: true,
      },
    ],
    settings: FRIDAY_SETTINGS,
  };
  const frozen = deepFreeze(JSON.parse(JSON.stringify(bundle)));
  const vars = buildCallerContextVariables(frozen, FRI_0900_IST);
  assert.deepEqual(Object.keys(vars), NINE_KEYS);
  assert.deepEqual(vars, {
    caller_name: TEST_NAME,
    caller_known: 'yes',
    language: 'Telugu',
    previous_summary: 'Previous synthetic call',
    open_ticket: `Open ticket T-0007 (complaint, open): ${TEST_SUMMARY}`,
    business_status: 'open',
    transfer_available: 'yes',
    transfer_number: TRANSFER_PHONE,
    is_blocked: 'no',
  });
  assert.equal('is_vip' in vars, false);
  assert.deepEqual(frozen, bundle);
});

test('9. buildCallerContextVariables handles unknown contact, blocked caller and malformed bundles', () => {
  // Unknown contact: caller fields safe, business/transfer still computed.
  const vars = buildCallerContextVariables(
    {
      contact: null,
      open_ticket: null,
      business_hours: FRIDAY_HOURS,
      holidays: [],
      staff_directory: [],
      settings: FRIDAY_SETTINGS,
    },
    FRI_0900_IST,
  );
  assert.deepEqual(Object.keys(vars), NINE_KEYS);
  assert.equal(vars.caller_name, '');
  assert.equal(vars.caller_known, 'no');
  assert.equal(vars.language, '');
  assert.equal(vars.previous_summary, '');
  assert.equal(vars.open_ticket, '');
  assert.equal(vars.business_status, 'open');
  assert.equal(vars.transfer_available, 'no');
  assert.equal(vars.transfer_number, '');
  assert.equal(vars.is_blocked, 'no');

  // Blocked contact blocks transfers even with enabled matching rota.
  const blocked = buildCallerContextVariables(
    {
      contact: { name: 'Blocked', blocked: true, is_vip: true },
      business_hours: FRIDAY_HOURS,
      holidays: [],
      staff_directory: [
        {
          name: 'Front Desk',
          phone_e164: '9000000002',
          days: [5],
          from_time: '09:00:00',
          to_time: '18:00:00',
          rank: 1,
          active: true,
        },
      ],
      settings: FRIDAY_SETTINGS,
    },
    FRI_0900_IST,
  );
  assert.equal(blocked.is_blocked, 'yes');
  assert.equal(blocked.transfer_available, 'no');
  assert.equal(blocked.transfer_number, '');
  assert.equal(blocked.caller_known, 'yes');
  assert.equal('is_vip' in blocked, false);

  // Non-object / malformed bundle falls back to safe defaults.
  for (const bad of [null, undefined, 'text', 42, [], { contact: 'x' }]) {
    const safe = buildCallerContextVariables(bad, FRI_0900_IST);
    assert.deepEqual(Object.keys(safe), NINE_KEYS);
    assert.equal(safe.caller_known, 'no');
    assert.equal(safe.business_status, 'unknown');
    assert.equal(safe.transfer_available, 'no');
    assert.equal(safe.is_blocked, 'no');
  }

  // Holiday + closed flags propagate into business_status.
  const holiday = buildCallerContextVariables(
    {
      contact: null,
      business_hours: FRIDAY_HOURS,
      holidays: [{ day: '2026-12-18' }],
      staff_directory: [],
      settings: FRIDAY_SETTINGS,
    },
    FRI_0900_IST,
  );
  assert.equal(holiday.business_status, 'holiday');
  const closed = buildCallerContextVariables(
    { contact: null, business_hours: FRIDAY_HOURS, holidays: [] },
    FRI_1800_IST,
  );
  assert.equal(closed.business_status, 'closed');
});

// ---------------------------------------------------------------------------
// HTTP handler
// ---------------------------------------------------------------------------

test('10. handler returns constant 500 for misconfigured secret/mode and 405 for non-POST', async () => {
  const { store, calls } = makeStore();
  for (const deps of [
    { store, toolSecret: '', mode: 'full' },
    { store, toolSecret: '   ', mode: 'full' },
    { store, toolSecret: TOOL_SECRET, mode: 'bogus' },
    { store, toolSecret: TOOL_SECRET, mode: 'on' },
  ]) {
    const handler = createCallerContextHandler(deps);
    const res = await handler(hookRequest({ body: {} }));
    const { body } = await readJson(res);
    assert.equal(res.status, 500);
    assert.deepEqual(body, { ok: false, error: 'server_misconfigured' });
  }
  assert.equal(calls.length, 0, 'misconfiguration never touches the store');

  const handler = makeHandler(store);
  const res = await handler(hookRequest({ method: 'GET' }));
  const { body } = await readJson(res);
  assert.equal(res.status, 405);
  assert.deepEqual(body, { ok: false, error: 'method_not_allowed' });
  assert.equal(calls.length, 0);
});

test('11. handler rejects missing/wrong x-tool-secret with 401 and zero store calls', async () => {
  const { store, calls } = makeStore();
  const handler = makeHandler(store);

  for (const secret of [null, '', OTHER_SECRET]) {
    const res = await handler(hookRequest({ body: { user_phone_number: TEST_PHONE }, secret }));
    const { body } = await readJson(res);
    assert.equal(res.status, 401);
    assert.deepEqual(body, { ok: false, error: 'unauthorized' });
  }
  assert.equal(calls.length, 0);
});

test('12. off and lite modes return EMPTY_CALLER_CONTEXT instantly with zero store calls and no body read', async () => {
  for (const mode of ['off', 'lite']) {
    const { store, calls } = makeStore();
    const handler = makeHandler(store, { mode });
    const req = hookRequest({ body: { user_phone_number: TEST_PHONE } });
    let bodyRead = false;
    Object.defineProperty(req, 'text', {
      value: () => {
        bodyRead = true;
        throw new Error('body_must_not_be_read');
      },
    });
    const res = await handler(req);
    const { text, body } = await readJson(res);
    assert.equal(res.status, 200);
    assert.deepEqual(body, EMPTY_CALLER_CONTEXT);
    assert.deepEqual(Object.keys(body), NINE_KEYS);
    assert.equal('error' in body, false);
    assert.equal(calls.length, 0, `${mode} mode must not touch the store`);
    assert.equal(bodyRead, false, `${mode} mode must not read the body`);
    assert.ok(!text.includes(TEST_PHONE_DIGITS));
    assert.ok(!text.includes(TOOL_SECRET));
  }
});

test('13. full mode extracts phone only from call-context fields and calls the store exactly once', async () => {
  const cases = [
    [{ user_phone_number: '+91 90000 00001' }, TEST_PHONE],
    [{ caller_number: '9000000001' }, TEST_PHONE],
    [{ user_identifier: '+91 90000 00001' }, TEST_PHONE],
    [{ spoken_number: TEST_PHONE, phone: TEST_PHONE }, null],
    [{ user_phone_number: 'withheld' }, null],
    [{ user_phone_number: '   ' }, null],
    [{ user_phone_number: 'not-a-phone' }, null],
    [{}, null],
    [{ called_number: TEST_PHONE }, null],
  ];

  for (const [body, expectedPhone] of cases) {
    const { store, calls } = makeStore();
    const handler = makeHandler(store);
    const res = await handler(hookRequest({ body }));
    await readJson(res);
    assert.equal(res.status, 200);
    assert.equal(calls.length, 1, `one store call for ${JSON.stringify(body)}`);
    assert.equal(calls[0].method, 'getCallerContextBundle');
    assert.equal(calls[0].phone, expectedPhone);
  }

  // invalid JSON and non-object JSON make zero store calls and return defaults
  for (const badBody of ['{not-json', '[]', '"text"', '42', 'null']) {
    const { store, calls } = makeStore();
    const handler = makeHandler(store);
    const res = await handler(hookRequest({ body: badBody }));
    const { body } = await readJson(res);
    assert.equal(res.status, 200);
    assert.deepEqual(body, EMPTY_CALLER_CONTEXT);
    assert.equal('error' in body, false);
    assert.equal(calls.length, 0, `invalid body ${badBody} must not call the store`);
  }
});

test('14. full mode success returns the nine variables with no is_vip or extra keys', async () => {
  const bundle = {
    contact: {
      name: TEST_NAME,
      language: 'Telugu',
      last_summary: 'Previous synthetic call',
      blocked: false,
      is_vip: true,
    },
    open_ticket: {
      number: 'T-0007',
      type: 'complaint',
      status: 'open',
      summary: TEST_SUMMARY,
    },
    business_hours: FRIDAY_HOURS,
    holidays: [],
    staff_directory: [
      {
        name: 'Front Desk',
        phone_e164: '9000000002',
        days: [5],
        from_time: '09:00:00',
        to_time: '18:00:00',
        rank: 1,
        active: true,
      },
    ],
    settings: FRIDAY_SETTINGS,
  };
  const { store } = makeStore({ getCallerContextBundle: async () => bundle });
  const handler = makeHandler(store, { now: () => FRI_0900_IST });
  const res = await handler(hookRequest({ body: { user_phone_number: TEST_PHONE } }));
  const { body } = await readJson(res);
  assert.equal(res.status, 200);
  assert.deepEqual(Object.keys(body), NINE_KEYS);
  assert.equal('error' in body, false);
  assert.equal('is_vip' in body, false);
  assert.equal(body.caller_name, TEST_NAME);
  assert.equal(body.caller_known, 'yes');
  assert.equal(body.language, 'Telugu');
  assert.equal(body.previous_summary, 'Previous synthetic call');
  assert.equal(body.open_ticket, `Open ticket T-0007 (complaint, open): ${TEST_SUMMARY}`);
  assert.equal(body.business_status, 'open');
  assert.equal(body.transfer_available, 'yes');
  assert.equal(body.transfer_number, TRANSFER_PHONE);
  assert.equal(body.is_blocked, 'no');
});

test('15. full mode store throw/reject/timeout/non-object result returns safe 200 defaults with no error key', async () => {
  const filler = { contact: { name: TEST_NAME } };

  // rejected promise
  {
    const { store } = makeStore({
      getCallerContextBundle: async () => {
        throw new Error('synthetic_store_failure');
      },
    });
    const res = await makeHandler(store)(hookRequest({ body: { user_phone_number: TEST_PHONE } }));
    const { body } = await readJson(res);
    assert.equal(res.status, 200);
    assert.deepEqual(body, EMPTY_CALLER_CONTEXT);
    assert.equal('error' in body, false);
  }

  // synchronous throw from the store method
  {
    let calls = 0;
    const store = {
      applyTicketTool: async () => ({ ok: false }),
      getCallerContextBundle: () => {
        calls += 1;
        throw new Error('sync_throw');
      },
    };
    const res = await makeHandler(store)(hookRequest({ body: { user_phone_number: TEST_PHONE } }));
    const { body } = await readJson(res);
    assert.equal(calls, 1);
    assert.equal(res.status, 200);
    assert.deepEqual(body, EMPTY_CALLER_CONTEXT);
    assert.equal('error' in body, false);
  }

  // delayed store exceeding injectable timeout (20 ms vs 80 ms delay)
  {
    const { store } = makeStore({
      getCallerContextBundle: async () => {
        await new Promise((resolve) => setTimeout(resolve, 80));
        return filler;
      },
    });
    const started = Date.now();
    const res = await makeHandler(store, { timeoutMs: 20 })(
      hookRequest({ body: { user_phone_number: TEST_PHONE } }),
    );
    const elapsed = Date.now() - started;
    const { body } = await readJson(res);
    assert.equal(res.status, 200);
    assert.deepEqual(body, EMPTY_CALLER_CONTEXT);
    assert.equal('error' in body, false);
    assert.ok(elapsed < 1000, 'timeout path returns promptly');
  }

  // delayed store within a larger injectable timeout succeeds
  {
    const { store } = makeStore({
      getCallerContextBundle: async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        return { contact: { name: TEST_NAME } };
      },
    });
    const res = await makeHandler(store, { timeoutMs: 250 })(
      hookRequest({ body: { user_phone_number: TEST_PHONE } }),
    );
    const { body } = await readJson(res);
    assert.equal(res.status, 200);
    assert.equal(body.caller_name, TEST_NAME);
    assert.equal(body.caller_known, 'yes');
  }

  // non-object bundle result
  for (const result of [null, undefined, 'text', 42, []]) {
    const { store } = makeStore({ getCallerContextBundle: async () => result });
    const res = await makeHandler(store)(hookRequest({ body: { user_phone_number: TEST_PHONE } }));
    const { body } = await readJson(res);
    assert.equal(res.status, 200);
    assert.deepEqual(body, EMPTY_CALLER_CONTEXT);
    assert.equal('error' in body, false);
  }
});

test('16. logs and responses never leak phone digits, secret or (on failure) caller PII', async () => {
  const bundle = {
    contact: {
      name: TEST_NAME,
      last_summary: 'Synthetic previous summary',
      blocked: false,
    },
    open_ticket: { number: 'T-0007', type: 'complaint', status: 'open', summary: TEST_SUMMARY },
    business_hours: FRIDAY_HOURS,
    holidays: [],
    staff_directory: [],
    settings: { transfer_enabled: false },
  };

  const successRun = await captureLogs(async () => {
    const { store } = makeStore({ getCallerContextBundle: async () => bundle });
    const res = await makeHandler(store, { now: () => FRI_0900_IST })(
      hookRequest({ body: { user_phone_number: TEST_PHONE } }),
    );
    return readJson(res);
  });
  const successLogs = successRun.lines.join('\n');
  assert.ok(successLogs.length > 0, 'handler logs one safe line');
  for (const forbidden of [TEST_PHONE_DIGITS, TEST_NAME, TEST_SUMMARY, 'Synthetic previous summary', TOOL_SECRET]) {
    assert.ok(!successLogs.includes(forbidden), `logs must not contain ${forbidden}`);
  }
  assert.ok(!successRun.value.text.includes(TEST_PHONE_DIGITS));
  assert.ok(!successRun.value.text.includes(TOOL_SECRET));

  const failureRun = await captureLogs(async () => {
    const { store } = makeStore({
      getCallerContextBundle: async () => {
        throw new Error('store_down');
      },
    });
    const res = await makeHandler(store)(hookRequest({ body: { user_phone_number: TEST_PHONE } }));
    return readJson(res);
  });
  const failureLogs = failureRun.lines.join('\n');
  for (const forbidden of [TEST_PHONE_DIGITS, TEST_NAME, TEST_SUMMARY, TOOL_SECRET]) {
    assert.ok(!failureLogs.includes(forbidden), `failure logs must not contain ${forbidden}`);
    assert.ok(!failureRun.value.text.includes(forbidden), `failure response must not contain ${forbidden}`);
  }
  assert.equal('error' in failureRun.value.body, false);
});

test('17. HOOK_TIMEOUT_MS default is 3000 ms (inside Sarvam max_wait_ms 3000)', () => {
  assert.equal(HOOK_TIMEOUT_MS, 3000);
});

// ---------------------------------------------------------------------------
// Static source assertions
// ---------------------------------------------------------------------------

test('18. caller-context.ts is pure erasable TS importing normalisePhoneE164 only', () => {
  const src = read('supabase/functions/_shared/caller-context.ts');
  assert.ok(src.includes("from './phone.ts'"));
  assert.ok(src.includes('normalisePhoneE164'));
  for (const forbidden of [
    'node:',
    'process.env',
    'Deno.env',
    'fetch(',
    'console.',
    'enum ',
    'namespace ',
  ]) {
    assert.ok(!src.includes(forbidden), `caller-context.ts must not contain ${forbidden}`);
  }
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(src));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(src));
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(src));
});

test('19. live-hook-handler.ts imports shared helpers and never re-declares defaults inline', () => {
  const src = read('supabase/functions/_shared/live-hook-handler.ts');
  assert.ok(src.includes('constantTimeEqualString'));
  assert.ok(src.includes("from './webhook-processor.ts'"));
  assert.ok(src.includes('normalisePhoneE164'));
  assert.ok(src.includes("from './phone.ts'"));
  assert.ok(src.includes('EMPTY_CALLER_CONTEXT'));
  assert.ok(src.includes('buildCallerContextVariables'));
  assert.ok(src.includes("from './caller-context.ts'"));
  assert.ok(src.includes('HOOK_TIMEOUT_MS'));
  for (const forbidden of [
    'node:',
    'process.env',
    'Deno.env',
    'fetch(',
    'console.',
    "'caller_name'",
    "'caller_known'",
    "'transfer_available'",
    'is_vip',
  ]) {
    assert.ok(!src.includes(forbidden), `live-hook-handler.ts must not contain ${forbidden}`);
  }
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(src));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(src));
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(src));
});

test('20. live-call/index.ts routes caller-context with exact five env names and thin wiring', () => {
  const src = read('supabase/functions/live-call/index.ts');
  assert.deepEqual(envReads(src), [
    'START_HOOK_MODE',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SUPABASE_URL',
    'TICKET_TOOL_MODE',
    'TOOL_SECRET',
  ]);
  assert.ok(src.includes('createTicketToolHandler'));
  assert.ok(src.includes('createCallerContextHandler'));
  assert.ok(src.includes("from '../_shared/live-hook-handler.ts'"));
  assert.ok(src.includes("'/tool-create-ticket'"));
  assert.ok(src.includes("'/caller-context'"));
  assert.ok(src.includes("'/warm'"));
  assert.ok(src.includes("npm:@supabase/supabase-js@2.120.1"));
  assert.ok(src.includes("jsonResponse(500, { ok: false, error: 'server_misconfigured' })"));
  assert.ok(src.includes('return hookHandler(req);'));
  assert.ok(src.includes('START_HOOK_MODE'));
  for (const forbidden of [
    'console.',
    'fetch(',
    '.from(',
    'verifyJwt',
    'getUser',
    '${',
    'SARVAM_WEBHOOK_SIGNING_SECRET',
    'CRON_SECRET',
    'api_key',
    'SUPABASE_ANON_KEY',
    '.env.local',
  ]) {
    assert.ok(!src.includes(forbidden), `live-call/index.ts must not contain ${forbidden}`);
  }
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(src));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(src));
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(src));
});
