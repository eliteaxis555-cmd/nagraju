// Zero-dependency tests for the Phase 7 callback-scheduler module
// (FOLLOW-04, FOLLOW-06, FOLLOW-07, FOLLOW-08, T-7-07).
// Run with: node --test tests/phase7-callback-scheduler.test.mjs
//
// Synthetic values only; no network, database, credentials or env-file reads.
// All instants are fixed epoch milliseconds passed explicitly to the pure
// planners, so no test depends on the wall clock.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CALLBACK_DUE_GRACE_SECONDS,
  CALLBACK_MIN_LEAD_MINUTES,
  CALLBACK_TIME_ZONE,
  IST_OFFSET_MS,
  callbackAutoGateOpen,
  callbackWindowFromSettings,
  formatCallbackWindowSummary,
  isWithinCallbackWindow,
  istPartsFromEpochMs,
  nextOpenSlotMs,
  parseCallbackTimeText,
  planAutoCallback,
  planAutoRetry,
} from '../supabase/functions/_shared/callback-scheduler.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const IST = 330 * 60 * 1000;

/** Epoch ms for an Asia/Kolkata (IST, fixed +05:30) wall-clock instant. */
const at = (year, month, day, hour, minute, second = 0, ms = 0) =>
  Date.UTC(year, month - 1, day, hour, minute, second, ms) - IST;

const minuteOfDay = (minutes) => minutes;
const H = (hours, minutes = 0) => minuteOfDay(hours * 60 + minutes);

// 2026-12-19 10:00 IST, a Saturday.
const CALL_AT = at(2026, 12, 19, 10, 0, 0);
// 2026-12-21 10:00 IST, a Monday.
const MONDAY_10 = at(2026, 12, 21, 10, 0, 0);

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return value;
}

function baseWindow(overrides = {}) {
  return {
    startMinutes: H(9),
    endMinutes: H(18),
    days: [1, 2, 3, 4, 5],
    maxAttempts: 3,
    gapMinutes: 30,
    maxDaysAhead: 7,
    ...overrides,
  };
}

function completeSettings(overrides = {}) {
  return {
    callback_auto_enabled: true,
    callback_start: '09:00',
    callback_end: '18:00',
    callback_days: [1, 2, 3, 4, 5],
    callback_max_attempts: 3,
    callback_gap_minutes: 30,
    callback_max_days_ahead: 7,
    ...overrides,
  };
}

test('1. exports Phase 7 constants and pure functions', () => {
  assert.equal(CALLBACK_MIN_LEAD_MINUTES, 5);
  assert.equal(CALLBACK_DUE_GRACE_SECONDS, 60);
  assert.equal(CALLBACK_TIME_ZONE, 'Asia/Kolkata');
  assert.equal(IST_OFFSET_MS, 330 * 60 * 1000);
  for (const fn of [
    callbackWindowFromSettings,
    callbackAutoGateOpen,
    istPartsFromEpochMs,
    isWithinCallbackWindow,
    nextOpenSlotMs,
    parseCallbackTimeText,
    planAutoCallback,
    planAutoRetry,
    formatCallbackWindowSummary,
  ]) {
    assert.equal(typeof fn, 'function');
  }
});

test('2. callbackAutoGateOpen mirrors SQL callback_auto_gate_open completeness (every field required, defaults absent off)', () => {
  // Parity fixture table over the same cases asserted by migration 016
  // verification expectations: only a complete enabled policy opens the gate.
  const cases = [
    [completeSettings(), true],
    [completeSettings({ callback_auto_enabled: false }), false],
    [{ ...completeSettings(), callback_start: '00:00' }, true],
    [{ ...completeSettings(), callback_start: '09:30:45' }, true],
    [{ ...completeSettings(), callback_end: '23:59:59' }, true],
    [{ ...completeSettings(), callback_days: [0] }, true],
  ];

  // Every field missing or null keeps the gate closed.
  const fields = [
    'callback_auto_enabled',
    'callback_start',
    'callback_end',
    'callback_days',
    'callback_max_attempts',
    'callback_gap_minutes',
    'callback_max_days_ahead',
  ];
  for (const field of fields) {
    const missing = completeSettings();
    delete missing[field];
    cases.push([missing, false]);
    cases.push([completeSettings({ [field]: null }), false]);
    cases.push([completeSettings({ [field]: undefined }), false]);
  }
  cases.push([completeSettings({ callback_auto_enabled: 'true' }), false]);
  cases.push([completeSettings({ callback_auto_enabled: 1 }), false]);
  cases.push([completeSettings({ callback_start: '9:00' }), false]);
  cases.push([completeSettings({ callback_start: '24:00' }), false]);
  cases.push([completeSettings({ callback_end: '18:60' }), false]);
  cases.push([completeSettings({ callback_end: '18:00:60' }), false]);
  cases.push([completeSettings({ callback_days: [] }), false]);
  cases.push([completeSettings({ callback_days: [7] }), false]);
  cases.push([completeSettings({ callback_days: [-1] }), false]);
  cases.push([completeSettings({ callback_days: ['1'] }), false]);
  cases.push([completeSettings({ callback_days: [1, 1.5] }), false]);
  cases.push([completeSettings({ callback_days: '1,2' }), false]);
  cases.push([completeSettings({ callback_max_attempts: 0 }), false]);
  cases.push([completeSettings({ callback_max_attempts: 11 }), false]);
  cases.push([completeSettings({ callback_max_attempts: 1.5 }), false]);
  cases.push([completeSettings({ callback_gap_minutes: 0 }), false]);
  cases.push([completeSettings({ callback_gap_minutes: 1441 }), false]);
  cases.push([completeSettings({ callback_max_days_ahead: 0 }), false]);
  cases.push([completeSettings({ callback_max_days_ahead: 61 }), false]);

  for (const [settings, expected] of cases) {
    assert.equal(
      callbackAutoGateOpen(settings),
      expected,
      JSON.stringify(settings),
    );
  }

  // Absent settings never invent defaults; malformed values never throw.
  for (const bad of [null, undefined, {}, [], 'settings', 42, true]) {
    assert.equal(callbackAutoGateOpen(bad), false, String(bad));
  }
});

test('3. callbackWindowFromSettings parses times, dedupes days, range-checks ints and never mutates', () => {
  assert.deepEqual(callbackWindowFromSettings(completeSettings()), {
    startMinutes: 540,
    endMinutes: 1080,
    days: [1, 2, 3, 4, 5],
    maxAttempts: 3,
    gapMinutes: 30,
    maxDaysAhead: 7,
  });

  const seconds = callbackWindowFromSettings(
    completeSettings({ callback_start: '09:30:45', callback_end: '18:00:59' }),
  );
  assert.equal(seconds.startMinutes, 570);
  assert.equal(seconds.endMinutes, 1080);
  assert.equal(callbackWindowFromSettings({ callback_start: '00:00', callback_end: '23:59' }).startMinutes, 0);
  assert.equal(callbackWindowFromSettings({ callback_start: '00:00', callback_end: '23:59' }).endMinutes, 1439);
  assert.equal(callbackWindowFromSettings({ callback_start: ' 09:00 ', callback_end: ' 18:00 ' }).startMinutes, 540);

  assert.deepEqual(
    callbackWindowFromSettings({ callback_days: [5, 1, 5, 3, 0, 6, 3] }).days,
    [5, 1, 3, 0, 6],
  );
  assert.equal(callbackWindowFromSettings({ callback_days: [1, 7] }).days, null);
  assert.equal(callbackWindowFromSettings({ callback_days: [1, '2'] }).days, null);
  assert.equal(callbackWindowFromSettings({ callback_days: '1,2' }).days, null);
  assert.equal(callbackWindowFromSettings({ callback_start: '9:00' }).startMinutes, null);
  assert.equal(callbackWindowFromSettings({ callback_start: '24:00' }).startMinutes, null);
  assert.equal(callbackWindowFromSettings({ callback_start: '23:60' }).startMinutes, null);
  assert.equal(callbackWindowFromSettings({ callback_start: '09:00:60' }).startMinutes, null);
  assert.equal(callbackWindowFromSettings({ callback_start: 900 }).startMinutes, null);
  // Window parsing keeps any positive integer; ranges 1..10/1..1440/1..60 are
  // enforced by callbackAutoGateOpen (test 2).
  assert.equal(callbackWindowFromSettings({ callback_max_attempts: 11 }).maxAttempts, 11);
  assert.equal(callbackWindowFromSettings({ callback_max_attempts: 0 }).maxAttempts, null);
  assert.equal(callbackWindowFromSettings({ callback_max_attempts: 1.5 }).maxAttempts, null);
  assert.equal(callbackWindowFromSettings({ callback_max_attempts: '3' }).maxAttempts, null);
  assert.equal(callbackWindowFromSettings({ callback_gap_minutes: 1441 }).gapMinutes, 1441);
  assert.equal(callbackWindowFromSettings({ callback_max_days_ahead: 61 }).maxDaysAhead, 61);
  assert.equal(callbackWindowFromSettings({ callback_max_days_ahead: 1 }).maxDaysAhead, 1);

  const frozen = deepFreeze(completeSettings({ callback_days: [5, 1, 5] }));
  const before = JSON.stringify(frozen);
  const fromFrozen = callbackWindowFromSettings(frozen);
  assert.deepEqual(fromFrozen.days, [5, 1]);
  assert.equal(JSON.stringify(frozen), before);
  assert.notEqual(fromFrozen.days, frozen.callback_days);

  const allNull = {
    startMinutes: null,
    endMinutes: null,
    days: null,
    maxAttempts: null,
    gapMinutes: null,
    maxDaysAhead: null,
  };
  for (const bad of [null, undefined, [], 'settings', 42, true, {}]) {
    assert.deepEqual(callbackWindowFromSettings(bad), allNull, String(bad));
  }
});

test('4. istPartsFromEpochMs yields Asia/Kolkata fixed +05:30 date, day-of-week and minutes', () => {
  assert.deepEqual(istPartsFromEpochMs(at(2026, 12, 19, 10, 0, 0)), {
    date: '2026-12-19',
    dayOfWeek: 6,
    minutes: 600,
  });
  // 2026-12-19T18:30:00Z is exactly midnight IST on Sunday 20 December.
  assert.deepEqual(istPartsFromEpochMs(Date.UTC(2026, 11, 19, 18, 30, 0)), {
    date: '2026-12-20',
    dayOfWeek: 0,
    minutes: 0,
  });
  // One millisecond before IST midnight is still Saturday 23:59.
  assert.deepEqual(istPartsFromEpochMs(Date.UTC(2026, 11, 19, 18, 29, 59, 999)), {
    date: '2026-12-19',
    dayOfWeek: 6,
    minutes: 1439,
  });
  assert.deepEqual(istPartsFromEpochMs(at(2026, 12, 21, 0, 0, 0)), {
    date: '2026-12-21',
    dayOfWeek: 1,
    minutes: 0,
  });
  for (const bad of [NaN, Infinity, -Infinity, null, undefined, 'x']) {
    const parts = istPartsFromEpochMs(bad);
    assert.equal(typeof parts.date, 'string');
    assert.equal(typeof parts.dayOfWeek, 'number');
    assert.equal(typeof parts.minutes, 'number');
  }
});

test('5. isWithinCallbackWindow mirrors SQL callback_open_at: same-day [start,end), overnight and start=end false', () => {
  const window = baseWindow();

  // Same-day boundaries (Mon-Fri 09:00-18:00): start inclusive, end exclusive.
  assert.equal(isWithinCallbackWindow(at(2026, 12, 21, 9, 0, 0), window), true);
  assert.equal(isWithinCallbackWindow(at(2026, 12, 21, 9, 0, 59), window), true);
  assert.equal(isWithinCallbackWindow(at(2026, 12, 21, 12, 0, 0), window), true);
  assert.equal(isWithinCallbackWindow(at(2026, 12, 21, 17, 59, 59), window), true);
  assert.equal(isWithinCallbackWindow(at(2026, 12, 21, 18, 0, 0), window), false);
  assert.equal(isWithinCallbackWindow(at(2026, 12, 21, 18, 0, 1), window), false);
  assert.equal(isWithinCallbackWindow(at(2026, 12, 21, 8, 59, 59), window), false);
  assert.equal(isWithinCallbackWindow(at(2026, 12, 25, 17, 59, 0), window), true); // Friday
  assert.equal(isWithinCallbackWindow(at(2026, 12, 19, 10, 0, 0), window), false); // Saturday
  assert.equal(isWithinCallbackWindow(at(2026, 12, 20, 10, 0, 0), window), false); // Sunday

  // Overnight Sat 22:00 -> Sun 02:00 (days list the start day, 6 = Saturday).
  const overnight = baseWindow({ startMinutes: H(22), endMinutes: H(2), days: [6] });
  assert.equal(isWithinCallbackWindow(at(2026, 12, 19, 22, 0, 0), overnight), true);
  assert.equal(isWithinCallbackWindow(at(2026, 12, 19, 23, 59, 0), overnight), true);
  assert.equal(isWithinCallbackWindow(at(2026, 12, 20, 0, 0, 0), overnight), true);
  assert.equal(isWithinCallbackWindow(at(2026, 12, 20, 1, 59, 59), overnight), true);
  assert.equal(isWithinCallbackWindow(at(2026, 12, 20, 2, 0, 0), overnight), false);
  assert.equal(isWithinCallbackWindow(at(2026, 12, 19, 2, 0, 0), overnight), false);
  assert.equal(isWithinCallbackWindow(at(2026, 12, 20, 23, 0, 0), overnight), false);
  assert.equal(isWithinCallbackWindow(at(2026, 12, 21, 0, 30, 0), overnight), false);

  // Overnight ending at midnight is still [start, 24:00) on the start day.
  const toMidnight = baseWindow({ startMinutes: H(22), endMinutes: 0, days: [1] });
  assert.equal(isWithinCallbackWindow(at(2026, 12, 21, 23, 59, 0), toMidnight), true);
  assert.equal(isWithinCallbackWindow(at(2026, 12, 22, 0, 0, 0), toMidnight), false);

  // start === end is always false.
  const equal = baseWindow({ startMinutes: 600, endMinutes: 600, days: [0, 1, 2, 3, 4, 5, 6] });
  for (let hour = 0; hour < 24; hour += 6) {
    assert.equal(isWithinCallbackWindow(at(2026, 12, 21, hour, 0, 0), equal), false);
  }

  // Invalid windows and instants fail closed.
  for (const bad of [
    null,
    undefined,
    {},
    baseWindow({ startMinutes: null }),
    baseWindow({ endMinutes: null }),
    baseWindow({ days: null }),
    baseWindow({ days: [] }),
    baseWindow({ days: [7] }),
    baseWindow({ startMinutes: 1440 }),
    baseWindow({ startMinutes: 540.5 }),
  ]) {
    assert.equal(isWithinCallbackWindow(MONDAY_10, bad), false, JSON.stringify(bad));
  }
  for (const badNow of [NaN, Infinity, -Infinity, null, undefined, 'x']) {
    assert.equal(isWithinCallbackWindow(badNow, window), false, String(badNow));
  }
});

test('6. nextOpenSlotMs finds the earliest open minute boundary across gaps/weeks and handles overnight wrap', () => {
  const window = baseWindow();

  assert.equal(nextOpenSlotMs(at(2026, 12, 21, 8, 30, 0), window), at(2026, 12, 21, 9, 0));
  assert.equal(nextOpenSlotMs(at(2026, 12, 21, 9, 0, 26), window), at(2026, 12, 21, 9, 1));
  assert.equal(nextOpenSlotMs(at(2026, 12, 21, 12, 0, 30), window), at(2026, 12, 21, 12, 1));
  assert.equal(nextOpenSlotMs(at(2026, 12, 21, 12, 0, 0, 1), window), at(2026, 12, 21, 12, 1));
  assert.equal(nextOpenSlotMs(at(2026, 12, 21, 17, 59, 59), window), at(2026, 12, 22, 9, 0));
  assert.equal(nextOpenSlotMs(at(2026, 12, 21, 18, 0, 0), window), at(2026, 12, 22, 9, 0));
  assert.equal(nextOpenSlotMs(at(2026, 12, 21, 23, 0, 0), window), at(2026, 12, 22, 9, 0));
  // Friday evening -> Monday morning across the weekend.
  assert.equal(nextOpenSlotMs(at(2026, 12, 25, 18, 0, 0), window), at(2026, 12, 28, 9, 0));
  // Saturday daytime -> Monday morning.
  assert.equal(nextOpenSlotMs(at(2026, 12, 19, 10, 0, 0), window), at(2026, 12, 21, 9, 0));

  // Day gap: Wednesday-only window from Monday.
  const wedOnly = baseWindow({ days: [3] });
  assert.equal(nextOpenSlotMs(at(2026, 12, 21, 10, 0, 0), wedOnly), at(2026, 12, 23, 9, 0));

  // Overnight Sat 22:00 -> Sun 02:00.
  const overnight = baseWindow({ startMinutes: H(22), endMinutes: H(2), days: [6] });
  assert.equal(nextOpenSlotMs(at(2026, 12, 19, 21, 30, 0), overnight), at(2026, 12, 19, 22, 0));
  assert.equal(nextOpenSlotMs(at(2026, 12, 19, 22, 30, 15), overnight), at(2026, 12, 19, 22, 31));
  assert.equal(nextOpenSlotMs(at(2026, 12, 20, 1, 30, 0), overnight), at(2026, 12, 20, 1, 30));
  assert.equal(nextOpenSlotMs(at(2026, 12, 20, 2, 0, 0), overnight), at(2026, 12, 26, 22, 0));
  assert.equal(nextOpenSlotMs(at(2026, 12, 20, 3, 0, 0), overnight), at(2026, 12, 26, 22, 0));
  // 23:59:30 rolls across midnight into the overnight continuation.
  assert.equal(nextOpenSlotMs(at(2026, 12, 19, 23, 59, 30), overnight), at(2026, 12, 20, 0, 0));

  // Every returned slot is on an exact minute boundary.
  for (const start of [
    at(2026, 12, 19, 23, 59, 30),
    at(2026, 12, 21, 8, 30, 45, 123),
    at(2026, 12, 20, 1, 30, 7),
  ]) {
    const slot = nextOpenSlotMs(start, start === at(2026, 12, 21, 8, 30, 45, 123) ? window : overnight);
    assert.ok(slot !== null);
    assert.equal(slot % 60000, 0);
  }

  // Invalid window or instant returns null.
  for (const bad of [
    null,
    undefined,
    {},
    baseWindow({ startMinutes: null }),
    baseWindow({ endMinutes: null }),
    baseWindow({ days: null }),
    baseWindow({ days: [] }),
    baseWindow({ startMinutes: 600, endMinutes: 600 }),
    baseWindow({ startMinutes: 1440 }),
    baseWindow({ days: [1, 8] }),
  ]) {
    assert.equal(nextOpenSlotMs(MONDAY_10, bad), null, JSON.stringify(bad));
  }
  for (const badStart of [NaN, Infinity, -Infinity, null, undefined, 'x']) {
    assert.equal(nextOpenSlotMs(badStart, window), null, String(badStart));
  }
});

test('7. parseCallbackTimeText parses deterministic English times relative to call start IST and never invents a time', () => {
  const parsed = (text, callStart = CALL_AT) => {
    const result = parseCallbackTimeText(text, callStart);
    assert.equal(result.ok, true, `${text}: ${JSON.stringify(result)}`);
    assert.equal(result.reason, 'parsed');
    assert.equal(typeof result.dueAtMs, 'number');
    assert.ok(Number.isFinite(result.dueAtMs));
    return result.dueAtMs;
  };
  const unclear = (text, callStart = CALL_AT) => {
    const result = parseCallbackTimeText(text, callStart);
    assert.equal(result.ok, false, `${text}: ${JSON.stringify(result)}`);
    assert.equal(result.dueAtMs, null);
    assert.equal(result.reason, 'unclear', String(text));
  };

  // today / tomorrow with explicit clock (12-hour and 24-hour).
  assert.equal(parsed('today at 5:30 pm'), at(2026, 12, 19, 17, 30));
  assert.equal(parsed('tomorrow at 5:30 pm'), at(2026, 12, 20, 17, 30));
  assert.equal(parsed('tomorrow 17:30'), at(2026, 12, 20, 17, 30));
  assert.equal(parsed('TOMORROW AT 5:30 PM'), at(2026, 12, 20, 17, 30));
  assert.equal(parsed('tomorrow at 12 am'), at(2026, 12, 20, 0, 0));
  assert.equal(parsed('tomorrow at 12 pm'), at(2026, 12, 20, 12, 0));
  assert.equal(parsed('today at 11:00'), at(2026, 12, 19, 11, 0));

  // Day names: next occurrence on or after the call IST date.
  assert.equal(parsed('monday at 9 am'), at(2026, 12, 21, 9, 0));
  assert.equal(parsed('saturday at 11:00'), at(2026, 12, 19, 11, 0)); // same day
  assert.equal(parsed('Sunday 8:15 pm'), at(2026, 12, 20, 20, 15));
  assert.equal(parsed('wednesday at 16:45'), at(2026, 12, 23, 16, 45));

  // Bare clock: same date only when strictly after call start IST minutes,
  // otherwise the next IST day.
  assert.equal(parsed('17:30'), at(2026, 12, 19, 17, 30));
  assert.equal(parsed('10:01'), at(2026, 12, 19, 10, 1));
  assert.equal(parsed('10:00'), at(2026, 12, 20, 10, 0));
  assert.equal(parsed('09:00'), at(2026, 12, 20, 9, 0));
  assert.equal(parsed('5 pm'), at(2026, 12, 19, 17, 0));
  assert.equal(parsed('5:30pm'), at(2026, 12, 19, 17, 30));
  assert.equal(parsed('at 5 pm'), at(2026, 12, 19, 17, 0));

  // Optional leading words please call / call are ignored.
  assert.equal(parsed('please call tomorrow at 5 pm'), at(2026, 12, 20, 17, 0));
  assert.equal(parsed('call tomorrow at 5 pm'), at(2026, 12, 20, 17, 0));
  assert.equal(parsed('please call monday at 10:30'), at(2026, 12, 21, 10, 30));

  // Relative in N minutes / in N hours adds to call start.
  assert.equal(parsed('in 30 minutes'), CALL_AT + 30 * 60000);
  assert.equal(parsed('in 2 hours'), CALL_AT + 2 * 3600000);
  assert.equal(parsed('please call in 15 minutes'), CALL_AT + 15 * 60000);
  assert.equal(parsed('in 1440 minutes'), CALL_AT + 1440 * 60000);

  // Vague or unparsable text never invents a time.
  for (const text of [
    'tomorrow morning',
    'morning',
    'afternoon',
    'evening',
    'tonight',
    'tomorrow evening',
    'today',
    'tomorrow',
    'monday',
    'garbage text',
    'next week',
    'at 5',
    '5:30',
    'tomorrow at 25:00',
    'tomorrow at 13 pm',
    'tomorrow at 0 pm',
    'tomorrow at 5:60',
    'tomorrow at 5:30:00 pm',
    'in 0 minutes',
    'in 1441 minutes',
    'in 1441 hours',
    'in 5 days',
    'in 30 mins',
    'today evening at 5 pm',
    'please call',
    'please call   ',
  ]) {
    unclear(text);
  }

  // Empty text is reported as empty, not unclear.
  for (const empty of ['', '   ', '\t\n', '  \u00a0  ']) {
    const result = parseCallbackTimeText(empty, CALL_AT);
    assert.deepEqual(result, { ok: false, dueAtMs: null, reason: 'empty' });
  }
  for (const nonString of [null, undefined, 42, {}, []]) {
    const result = parseCallbackTimeText(nonString, CALL_AT);
    assert.equal(result.ok, false);
    assert.equal(result.dueAtMs, null);
    assert.equal(result.reason, 'empty');
  }

  // Invalid call start cannot resolve a time; empty stays empty.
  for (const badStart of [NaN, Infinity, -Infinity, null, undefined, 'x']) {
    const badStartResult = parseCallbackTimeText('tomorrow at 5 pm', badStart);
    assert.deepEqual(badStartResult, { ok: false, dueAtMs: null, reason: 'unclear' }, String(badStart));
    assert.equal(parseCallbackTimeText('', badStart).reason, 'empty');
  }

  // Crossing midnight call start: bare clock compares IST minutes correctly.
  const lateCall = at(2026, 12, 21, 23, 50);
  assert.equal(parsed('23:59', lateCall), at(2026, 12, 21, 23, 59));
  assert.equal(parsed('00:10', lateCall), at(2026, 12, 22, 0, 10));
});

test('8. planAutoCallback resolves datetime/text/needs-time, enforces lead & horizon, moves outside hours and preserves requested time', () => {
  const window = baseWindow();

  // Valid requested datetime in window: unchanged, not adjusted.
  const inWindowReq = at(2026, 12, 21, 11, 0);
  const validDatetime = planAutoCallback(
    deepFreeze({
      nowMs: MONDAY_10,
      requestedAtMs: inWindowReq,
      requestedText: 'this text is ignored when a datetime exists',
      callStartedAtMs: CALL_AT,
      window,
    }),
  );
  assert.deepEqual(validDatetime, {
    needsTime: false,
    dueAtMs: inWindowReq,
    requestedAtMs: inWindowReq,
    adjusted: false,
  });

  // Text parsed relative to call start when requestedAtMs is absent/invalid.
  const textReq = at(2026, 12, 22, 11, 0);
  const parsedText = planAutoCallback(
    deepFreeze({
      nowMs: MONDAY_10,
      requestedAtMs: NaN,
      requestedText: 'tomorrow at 11 am',
      callStartedAtMs: MONDAY_10,
      window,
    }),
  );
  assert.deepEqual(parsedText, {
    needsTime: false,
    dueAtMs: textReq,
    requestedAtMs: textReq,
    adjusted: false,
  });

  // Unclear text or no requested time -> manual needs-a-time.
  assert.deepEqual(
    planAutoCallback({
      nowMs: MONDAY_10,
      requestedAtMs: null,
      requestedText: 'tomorrow morning',
      callStartedAtMs: MONDAY_10,
      window,
    }),
    { needsTime: true, dueAtMs: null, requestedAtMs: null, adjusted: false },
  );
  assert.deepEqual(
    planAutoCallback({ nowMs: MONDAY_10, window }),
    { needsTime: true, dueAtMs: null, requestedAtMs: null, adjusted: false },
  );
  assert.deepEqual(
    planAutoCallback({
      nowMs: MONDAY_10,
      requestedText: '   ',
      callStartedAtMs: MONDAY_10,
      window,
    }),
    { needsTime: true, dueAtMs: null, requestedAtMs: null, adjusted: false },
  );

  // Below the 5-minute lead: rebased to the lead slot and marked adjusted
  // while requestedAtMs keeps the original request.
  const belowLeadReq = at(2026, 12, 21, 10, 3);
  const belowLead = planAutoCallback({
    nowMs: MONDAY_10,
    requestedAtMs: belowLeadReq,
    window,
  });
  assert.deepEqual(belowLead, {
    needsTime: false,
    dueAtMs: at(2026, 12, 21, 10, 5),
    requestedAtMs: belowLeadReq,
    adjusted: true,
  });
  assert.equal(CALLBACK_MIN_LEAD_MINUTES, 5);

  // Exactly at the lead boundary stays unadjusted.
  const atLeadReq = at(2026, 12, 21, 10, 5);
  assert.deepEqual(
    planAutoCallback({ nowMs: MONDAY_10, requestedAtMs: atLeadReq, window }),
    { needsTime: false, dueAtMs: atLeadReq, requestedAtMs: atLeadReq, adjusted: false },
  );

  // Beyond the horizon (7 days ahead) is rebased to the lead slot when that
  // slot is inside the horizon, marked adjusted, keeping the original request.
  const farReq = at(2026, 12, 29, 11, 0);
  assert.deepEqual(
    planAutoCallback({ nowMs: MONDAY_10, requestedAtMs: farReq, window }),
    {
      needsTime: false,
      dueAtMs: at(2026, 12, 21, 10, 5),
      requestedAtMs: farReq,
      adjusted: true,
    },
  );

  // Beyond the horizon and no open slot inside the horizon -> manual needs-time.
  const wedOnlyShortHorizon = baseWindow({ days: [3], maxDaysAhead: 1 });
  const farNoSlot = planAutoCallback({
    nowMs: MONDAY_10,
    requestedAtMs: at(2026, 12, 25, 11, 0),
    window: wedOnlyShortHorizon,
  });
  assert.deepEqual(farNoSlot, {
    needsTime: true,
    dueAtMs: null,
    requestedAtMs: at(2026, 12, 25, 11, 0),
    adjusted: false,
  });

  // Outside hours inside the horizon moves to the next open slot, marked
  // adjusted, preserving the requested time.
  const eveningReq = at(2026, 12, 21, 19, 0);
  assert.deepEqual(
    planAutoCallback({ nowMs: MONDAY_10, requestedAtMs: eveningReq, window }),
    {
      needsTime: false,
      dueAtMs: at(2026, 12, 22, 9, 0),
      requestedAtMs: eveningReq,
      adjusted: true,
    },
  );
  const earlyReq = at(2026, 12, 21, 8, 0);
  assert.deepEqual(
    planAutoCallback({ nowMs: at(2026, 12, 21, 7, 0), requestedAtMs: earlyReq, window }),
    {
      needsTime: false,
      dueAtMs: at(2026, 12, 21, 9, 0),
      requestedAtMs: earlyReq,
      adjusted: true,
    },
  );

  // Lead slot crossing outside the window moves to the next open slot.
  const nearClose = at(2026, 12, 21, 17, 57);
  const leadCross = planAutoCallback({
    nowMs: nearClose,
    requestedAtMs: at(2026, 12, 21, 17, 58),
    window,
  });
  assert.deepEqual(leadCross, {
    needsTime: false,
    dueAtMs: at(2026, 12, 22, 9, 0),
    requestedAtMs: at(2026, 12, 21, 17, 58),
    adjusted: true,
  });

  // In-window second precision rounds down to the minute and marks adjusted
  // only when the rounded value differs.
  const fractionalReq = at(2026, 12, 21, 11, 0, 30, 250);
  assert.deepEqual(
    planAutoCallback({ nowMs: MONDAY_10, requestedAtMs: fractionalReq, window }),
    {
      needsTime: false,
      dueAtMs: at(2026, 12, 21, 11, 0),
      requestedAtMs: fractionalReq,
      adjusted: true,
    },
  );
  const exactMinuteReq = at(2026, 12, 21, 11, 0, 0, 0);
  assert.deepEqual(
    planAutoCallback({ nowMs: MONDAY_10, requestedAtMs: exactMinuteReq, window }),
    {
      needsTime: false,
      dueAtMs: exactMinuteReq,
      requestedAtMs: exactMinuteReq,
      adjusted: false,
    },
  );

  // Overnight window: continuation after midnight is inside the window; an
  // outside request moves to the next overnight start slot.
  const overnight = baseWindow({ startMinutes: H(22), endMinutes: H(2), days: [1] });
  const nightNow = at(2026, 12, 21, 23, 50);
  const nightReq = at(2026, 12, 22, 1, 0);
  assert.deepEqual(
    planAutoCallback({ nowMs: nightNow, requestedAtMs: nightReq, window: overnight }),
    { needsTime: false, dueAtMs: nightReq, requestedAtMs: nightReq, adjusted: false },
  );
  const sundayReq = at(2026, 12, 20, 12, 0);
  assert.deepEqual(
    planAutoCallback({
      nowMs: at(2026, 12, 20, 10, 0),
      requestedAtMs: sundayReq,
      window: overnight,
    }),
    {
      needsTime: false,
      dueAtMs: at(2026, 12, 21, 22, 0),
      requestedAtMs: sundayReq,
      adjusted: true,
    },
  );

  // Malformed inputs fail safe without throwing.
  for (const bad of [
    null,
    undefined,
    {},
    [],
    'x',
    { nowMs: NaN, requestedAtMs: 123, window },
    { nowMs: Infinity, requestedAtMs: 123, window },
    { nowMs: MONDAY_10, requestedAtMs: Infinity, window },
    { nowMs: MONDAY_10, requestedAtMs: inWindowReq, window: null },
    { nowMs: MONDAY_10, requestedAtMs: inWindowReq, window: { ...window, maxDaysAhead: null } },
    { nowMs: MONDAY_10, requestedAtMs: inWindowReq, window: { ...window, days: [] } },
  ]) {
    const result = planAutoCallback(bad);
    assert.equal(result.needsTime, true, JSON.stringify(bad));
    assert.equal(result.dueAtMs, null, JSON.stringify(bad));
    assert.equal(result.adjusted, false, JSON.stringify(bad));
  }
  // Now invalid but requested time valid: original request still reported.
  assert.deepEqual(
    planAutoCallback({ nowMs: NaN, requestedAtMs: 123, window }),
    { needsTime: true, dueAtMs: null, requestedAtMs: 123, adjusted: false },
  );
  // Invalid requestedAt with valid text still resolves from text.
  assert.equal(
    planAutoCallback({
      nowMs: MONDAY_10,
      requestedAtMs: 'not-a-number',
      requestedText: 'tomorrow at 11 am',
      callStartedAtMs: MONDAY_10,
      window,
    }).dueAtMs,
    textReq,
  );

  // Deep-frozen input and window are never mutated.
  const frozenInput = deepFreeze({
    nowMs: MONDAY_10,
    requestedAtMs: fractionalReq,
    requestedText: 'tomorrow at 11 am',
    callStartedAtMs: MONDAY_10,
    window: baseWindow(),
  });
  const snapshot = JSON.stringify(frozenInput);
  const frozenPlan = planAutoCallback(frozenInput);
  assert.equal(frozenPlan.dueAtMs, at(2026, 12, 21, 11, 0));
  assert.equal(JSON.stringify(frozenInput), snapshot);
});

test('9. planAutoRetry moves now+gap to the next open slot or falls back to minute-rounded now+gap', () => {
  const window = baseWindow();

  assert.deepEqual(
    planAutoRetry({ nowMs: MONDAY_10, gapMinutes: 30, window }),
    { dueAtMs: at(2026, 12, 21, 10, 30) },
  );
  // Seconds on now are rounded up to the next open minute boundary.
  assert.deepEqual(
    planAutoRetry({
      nowMs: at(2026, 12, 21, 10, 0, 30),
      gapMinutes: 30,
      window,
    }),
    { dueAtMs: at(2026, 12, 21, 10, 31) },
  );
  // Outside hours moves to the next open slot.
  assert.deepEqual(
    planAutoRetry({
      nowMs: at(2026, 12, 21, 17, 45),
      gapMinutes: 30,
      window,
    }),
    { dueAtMs: at(2026, 12, 22, 9, 0) },
  );
  // Friday evening gap crosses the weekend to Monday opening.
  assert.deepEqual(
    planAutoRetry({
      nowMs: at(2026, 12, 25, 17, 45),
      gapMinutes: 30,
      window,
    }),
    { dueAtMs: at(2026, 12, 28, 9, 0) },
  );
  // Large gap landing inside the next day's window keeps the slot.
  assert.deepEqual(
    planAutoRetry({
      nowMs: at(2026, 12, 21, 17, 45),
      gapMinutes: 1440,
      window,
    }),
    { dueAtMs: at(2026, 12, 22, 17, 45) },
  );

  // Invalid window falls back to the minute-rounded now + gap.
  assert.deepEqual(
    planAutoRetry({
      nowMs: at(2026, 12, 21, 10, 0, 30),
      gapMinutes: 15,
      window: null,
    }),
    { dueAtMs: at(2026, 12, 21, 10, 15) },
  );
  assert.deepEqual(
    planAutoRetry({
      nowMs: MONDAY_10,
      gapMinutes: 10,
      window: baseWindow({ days: [] }),
    }),
    { dueAtMs: at(2026, 12, 21, 10, 10) },
  );

  // Malformed inputs never throw and never return null; bad gap defaults to 15.
  for (const bad of [null, undefined, 'x', [], { nowMs: NaN, gapMinutes: 30 }]) {
    const result = planAutoRetry(bad);
    assert.equal(typeof result.dueAtMs, 'number');
    assert.ok(Number.isFinite(result.dueAtMs));
  }
  assert.deepEqual(planAutoRetry(null), { dueAtMs: 0 });
  assert.deepEqual(
    planAutoRetry({ nowMs: MONDAY_10, gapMinutes: 0, window: null }),
    { dueAtMs: at(2026, 12, 21, 10, 15) },
  );
  assert.deepEqual(
    planAutoRetry({ nowMs: MONDAY_10, gapMinutes: '30', window: null }),
    { dueAtMs: at(2026, 12, 21, 10, 15) },
  );

  // Deep-frozen input is never mutated.
  const frozen = deepFreeze({ nowMs: MONDAY_10, gapMinutes: 30, window: baseWindow() });
  const snapshot = JSON.stringify(frozen);
  assert.deepEqual(planAutoRetry(frozen), { dueAtMs: at(2026, 12, 21, 10, 30) });
  assert.equal(JSON.stringify(frozen), snapshot);
});

test('10. formatCallbackWindowSummary is deterministic with an IST label or not set', () => {
  const complete = baseWindow();
  const expected =
    '09:00-18:00 IST; days: Monday, Tuesday, Wednesday, Thursday, Friday; max attempts: 3; gap: 30 min; max ahead: 7 days';
  assert.equal(formatCallbackWindowSummary(complete), expected);
  assert.equal(formatCallbackWindowSummary(complete), expected);

  // Days are emitted in deterministic Sun..Sat order regardless of input order.
  assert.equal(
    formatCallbackWindowSummary(baseWindow({ days: [5, 1, 3] })),
    '09:00-18:00 IST; days: Monday, Wednesday, Friday; max attempts: 3; gap: 30 min; max ahead: 7 days',
  );

  assert.equal(
    formatCallbackWindowSummary({
      startMinutes: H(10),
      endMinutes: H(12),
      days: null,
      maxAttempts: null,
      gapMinutes: null,
      maxDaysAhead: null,
    }),
    '10:00-12:00 IST; days: not set; max attempts: not set; gap: not set min; max ahead: not set days',
  );
  assert.equal(
    formatCallbackWindowSummary(
      callbackWindowFromSettings(completeSettings({ callback_start: '00:00', callback_end: '23:59' })),
    ),
    '00:00-23:59 IST; days: Monday, Tuesday, Wednesday, Thursday, Friday; max attempts: 3; gap: 30 min; max ahead: 7 days',
  );

  for (const bad of [null, undefined, {}, [], 'x', baseWindow({ startMinutes: null })]) {
    assert.equal(formatCallbackWindowSummary(bad), 'not set', JSON.stringify(bad));
  }

  // Frozen input is not mutated.
  const frozen = deepFreeze(baseWindow({ days: [5, 1, 3] }));
  const snapshot = JSON.stringify(frozen);
  assert.equal(formatCallbackWindowSummary(frozen), formatCallbackWindowSummary(baseWindow({ days: [5, 1, 3] })));
  assert.equal(JSON.stringify(frozen), snapshot);
});

test('11. callback-scheduler.ts is pure erasable TypeScript with no imports, env/network/logging/clock reads or secret literals', () => {
  const source = read('supabase/functions/_shared/callback-scheduler.ts');

  assert.ok(!source.includes('node:'), 'must not import node builtins');
  assert.ok(!source.includes('Deno.'), 'must not use Deno');
  assert.ok(!source.includes('process.env'), 'must not read process.env');
  assert.ok(!source.includes('fetch('), 'must not fetch');
  assert.ok(!source.includes('console.'), 'must not log');
  assert.ok(!/\benum\s+/.test(source), 'must not use enum declarations');
  assert.ok(!/\bnamespace\s+/.test(source), 'must not use namespace declarations');
  assert.ok(!source.includes('Date.now('), 'planners must not read the wall clock');
  assert.ok(!/^\s*import\s/m.test(source), 'must not import anything');
  assert.ok(!source.includes('.from('), 'must not access tables');
  assert.ok(!source.includes('.rpc('), 'must not call RPCs');
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source), 'must not contain sk_ literals');
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source), 'must not contain whsec_ literals');
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source), 'must not contain bearer literals');
  assert.ok(!source.includes('.env.local'), 'must not reference env files');
  assert.ok(!source.includes('--no-verify-jwt'), 'must not contain deploy flags');
  assert.ok(!source.includes('SUPABASE_SERVICE_ROLE_KEY'), 'must not reference service-role env names');
  assert.ok(!source.includes('callback-time.ts'), 'must not re-export or import callback-time');

  for (const needle of [
    'export const CALLBACK_MIN_LEAD_MINUTES = 5',
    'export const CALLBACK_DUE_GRACE_SECONDS = 60',
    "export const CALLBACK_TIME_ZONE = 'Asia/Kolkata'",
    'export const IST_OFFSET_MS = 330 * 60 * 1000',
    'export function callbackWindowFromSettings',
    'export function callbackAutoGateOpen',
    'export function istPartsFromEpochMs',
    'export function isWithinCallbackWindow',
    'export function nextOpenSlotMs',
    'export function parseCallbackTimeText',
    'export function planAutoCallback',
    'export function planAutoRetry',
    'export function formatCallbackWindowSummary',
  ]) {
    assert.ok(source.includes(needle), `callback-scheduler.ts must contain: ${needle}`);
  }
  for (const code of ['parsed', 'empty', 'unclear']) {
    assert.ok(source.includes(`'${code}'`), `callback-scheduler.ts must support reason ${code}`);
  }
});
