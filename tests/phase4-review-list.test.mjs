// Zero-dependency tests for the Phase 4 CALLER-04 review-list helper and its
// parity with the migration 012 v_review_block_suggestions view.
// Run with: node --test tests/phase4-review-list.test.mjs
//
// Mock data only; no network, database, credentials or env file reads.
// Fixture phone numbers are synthetic test literals only (no real PII).

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  REVIEW_BLOCK_THRESHOLD,
  findFrequentCallers,
} from '../supabase/functions/_shared/review-list.ts';
import { istDateFromTimestamp } from '../supabase/functions/_shared/wallet.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const PHONE_A = '+919000000021';
const PHONE_B = '+919000000022';
const PHONE_C = '+919000000023';

function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}

function inboundCalls({
  phone = PHONE_A,
  count,
  startedAt = '2026-12-18T03:00:00Z',
  spreadMinutes = null,
}) {
  const base = Date.parse(startedAt);
  const rows = [];
  for (let i = 0; i < count; i += 1) {
    const when =
      spreadMinutes === null
        ? startedAt
        : new Date(base + i * spreadMinutes * 60 * 1000).toISOString();
    rows.push({ phone_e164: phone, direction: 'inbound', started_at: when });
  }
  return rows;
}

test('1. REVIEW_BLOCK_THRESHOLD is 10', () => {
  assert.equal(REVIEW_BLOCK_THRESHOLD, 10);
});

test('2. boundary: exactly 10 calls/day is not suggested, 11 is suggested', () => {
  assert.deepEqual(findFrequentCallers(inboundCalls({ count: 10 })), []);
  assert.deepEqual(findFrequentCallers(inboundCalls({ count: 11 })), [
    { phone_e164: PHONE_A, call_date: '2026-12-18', call_count: 11 },
  ]);
});

test('3. threshold option flags strictly greater counts and rejects invalid thresholds', () => {
  const four = inboundCalls({ count: 4 });
  assert.deepEqual(findFrequentCallers(four, { threshold: 3 }), [
    { phone_e164: PHONE_A, call_date: '2026-12-18', call_count: 4 },
  ]);
  const three = inboundCalls({ count: 3 });
  assert.deepEqual(findFrequentCallers(three, { threshold: 3 }), []);
  // threshold 0 flags any count > 0
  assert.deepEqual(findFrequentCallers(inboundCalls({ count: 1 }), { threshold: 0 }), [
    { phone_e164: PHONE_A, call_date: '2026-12-18', call_count: 1 },
  ]);
  // invalid thresholds fall back to the default 10
  assert.deepEqual(findFrequentCallers(inboundCalls({ count: 10 }), { threshold: -1 }), []);
  assert.deepEqual(findFrequentCallers(inboundCalls({ count: 11 }), { threshold: NaN }), [
    { phone_e164: PHONE_A, call_date: '2026-12-18', call_count: 11 },
  ]);
});

test('4. multi-day separation: counts split across IST dates are not combined', () => {
  const six = inboundCalls({ count: 6, startedAt: '2026-12-18T03:00:00Z' });
  const five = inboundCalls({ count: 5, startedAt: '2026-12-19T03:00:00Z' });
  assert.deepEqual(findFrequentCallers([...six, ...five]), []);

  const eleven = inboundCalls({ count: 11, startedAt: '2026-12-18T03:00:00Z' });
  const one = inboundCalls({ count: 1, startedAt: '2026-12-19T03:00:00Z' });
  assert.deepEqual(findFrequentCallers([...eleven, ...one]), [
    { phone_e164: PHONE_A, call_date: '2026-12-18', call_count: 11 },
  ]);
});

test('5. IST midnight boundary: 23:59:59 IST and 00:00 IST buckets separate correctly', () => {
  const beforeMidnight = '2026-12-18T18:29:59Z'; // 2026-12-18 23:59:59 IST
  const atMidnight = '2026-12-18T18:30:00Z'; // 2026-12-19 00:00:00 IST
  assert.equal(istDateFromTimestamp(beforeMidnight), '2026-12-18');
  assert.equal(istDateFromTimestamp(atMidnight), '2026-12-19');
  assert.equal(istDateFromTimestamp('2026-12-18T18:29:59Z'), '2026-12-18');
  assert.equal(istDateFromTimestamp('2026-12-18T18:30:00Z'), '2026-12-19');

  // 10 on the 18th + 1 on the 19th -> not suggested
  const split = [
    ...inboundCalls({ count: 10, startedAt: beforeMidnight }),
    ...inboundCalls({ count: 1, startedAt: atMidnight }),
  ];
  assert.deepEqual(findFrequentCallers(split), []);

  // 10 earlier on the 18th + 1 at 23:59:59 IST -> 11 on the 18th
  const sameDay = [
    ...inboundCalls({ count: 10, startedAt: '2026-12-18T03:00:00Z' }),
    ...inboundCalls({ count: 1, startedAt: beforeMidnight }),
  ];
  assert.deepEqual(findFrequentCallers(sameDay), [
    { phone_e164: PHONE_A, call_date: '2026-12-18', call_count: 11 },
  ]);
});

test('6. outbound calls and withheld/null/blank phones are excluded', () => {
  const outbound = Array.from({ length: 11 }, () => ({
    phone_e164: PHONE_A,
    direction: 'outbound',
    started_at: '2026-12-18T03:00:00Z',
  }));
  assert.deepEqual(findFrequentCallers(outbound), []);

  // mixed inbound/outbound: only the 11 inbound count
  const mixed = [
    ...inboundCalls({ count: 11 }),
    ...outbound,
  ];
  assert.deepEqual(findFrequentCallers(mixed), [
    { phone_e164: PHONE_A, call_date: '2026-12-18', call_count: 11 },
  ]);

  // direction is trimmed and lower-cased
  const upper = Array.from({ length: 11 }, () => ({
    phone_e164: PHONE_A,
    direction: ' Inbound ',
    started_at: '2026-12-18T03:00:00Z',
  }));
  assert.equal(findFrequentCallers(upper).length, 1);

  const withheld = Array.from({ length: 11 }, () => ({
    phone_e164: null,
    direction: 'inbound',
    started_at: '2026-12-18T03:00:00Z',
  }));
  const blank = Array.from({ length: 11 }, () => ({
    phone_e164: '   ',
    direction: 'inbound',
    started_at: '2026-12-18T03:00:00Z',
  }));
  const missing = Array.from({ length: 11 }, () => ({
    direction: 'inbound',
    started_at: '2026-12-18T03:00:00Z',
  }));
  assert.deepEqual(findFrequentCallers([...withheld, ...blank, ...missing]), []);
});

test('7. invalid timestamps, missing started_at and malformed rows are ignored', () => {
  const badRows = [
    ...Array.from({ length: 11 }, () => ({
      phone_e164: PHONE_A,
      direction: 'inbound',
      started_at: 'not-a-timestamp',
    })),
    ...Array.from({ length: 11 }, () => ({
      phone_e164: PHONE_A,
      direction: 'inbound',
      started_at: '',
    })),
    ...Array.from({ length: 11 }, () => ({
      phone_e164: PHONE_A,
      direction: 'inbound',
      started_at: null,
    })),
    ...Array.from({ length: 11 }, () => ({
      phone_e164: PHONE_A,
      direction: 'inbound',
    })),
    null,
    undefined,
    'text',
    42,
    [],
  ];
  assert.deepEqual(findFrequentCallers(badRows), []);
});

test('8. non-array input returns [] and the input array/objects are not mutated', () => {
  for (const input of [null, undefined, 'text', 42, {}, true]) {
    assert.deepEqual(findFrequentCallers(input), []);
  }

  const input = inboundCalls({ count: 11 });
  const snapshot = JSON.parse(JSON.stringify(input));
  const frozen = deepFreeze(input);
  const result = findFrequentCallers(frozen);
  assert.deepEqual(result, [
    { phone_e164: PHONE_A, call_date: '2026-12-18', call_count: 11 },
  ]);
  assert.deepEqual(input, snapshot);
  assert.equal(input.length, 11);
  assert.ok(result[0] !== input[0], 'returned rows are fresh objects');
});

test('9. output is deterministically sorted by call_date then phone ascending', () => {
  const rows = [
    ...inboundCalls({ phone: PHONE_C, count: 11, startedAt: '2026-12-19T03:00:00Z' }),
    ...inboundCalls({ phone: PHONE_B, count: 12, startedAt: '2026-12-18T03:00:00Z' }),
    ...inboundCalls({ phone: PHONE_A, count: 13, startedAt: '2026-12-19T03:00:00Z' }),
  ];
  assert.deepEqual(findFrequentCallers(rows), [
    { phone_e164: PHONE_B, call_date: '2026-12-18', call_count: 12 },
    { phone_e164: PHONE_A, call_date: '2026-12-19', call_count: 13 },
    { phone_e164: PHONE_C, call_date: '2026-12-19', call_count: 11 },
  ]);

  // Reversed insertion order yields the same sorted output.
  const reversed = [...rows].reverse();
  assert.deepEqual(findFrequentCallers(reversed), findFrequentCallers(rows));
});

test('10. helper matches istDateFromTimestamp across several timestamps', () => {
  const samples = [
    '2026-12-18T18:29:59Z',
    '2026-12-18T18:30:00Z',
    '2026-12-17T20:30:00Z',
    '2026-01-01T00:00:00Z',
    '2026-03-31T18:30:00Z',
  ];
  for (const ts of samples) {
    const date = istDateFromTimestamp(ts);
    const rows = inboundCalls({ count: 11, startedAt: ts });
    const result = findFrequentCallers(rows);
    assert.equal(result.length, 1);
    assert.equal(result[0].call_date, date);
    assert.equal(result[0].call_count, 11);
  }
});

test('11. review-list.ts reuses istDateFromTimestamp and contains no duplicate IST math or Node/env/IO', () => {
  const src = read('supabase/functions/_shared/review-list.ts');
  assert.ok(src.includes('istDateFromTimestamp'));
  assert.ok(src.includes("from './wallet.ts'"));
  assert.ok(src.includes('REVIEW_BLOCK_THRESHOLD'));
  for (const forbidden of [
    'node:',
    'process.env',
    'Deno.env',
    'fetch(',
    'console.',
    'enum ',
    'namespace ',
  ]) {
    assert.ok(!src.includes(forbidden), `review-list.ts must not contain ${forbidden}`);
  }
  assert.ok(!/330\s*\*\s*60/.test(src), 'no inline IST offset math duplicate');
  assert.ok(!/\+\s*330\b/.test(src), 'no inline 330-minute offset');
  assert.ok(!/IST_OFFSET/.test(src), 'no local IST offset constant');
});

test('12. migration 012 view and verification SQL encode the >10-per-IST-day contract', () => {
  const migration = read('supabase/migrations/012_live_call.sql');
  assert.ok(migration.includes('v_review_block_suggestions'));
  assert.ok(migration.includes('security_invoker = true'));
  assert.ok(migration.includes('having count(*) > 10'));
  assert.ok(migration.includes("c.direction = 'inbound'"));
  assert.ok(migration.includes('c.phone_e164 is not null'));
  assert.ok(migration.includes("at time zone 'Asia/Kolkata'"));

  const verification = read('supabase/tests/phase4_verification.sql');
  assert.ok(verification.includes('v_review_block_suggestions'));
  assert.ok(verification.includes('from public.v_review_block_suggestions'));
  assert.ok(verification.includes('10-call caller is not suggested'));
  assert.ok(verification.includes('split-day caller'));
});

test('13. Phase 4 plan files use only synthetic phone numbers and no secret-shaped literals', () => {
  const syntheticE164Prefix = '+91' + '90000000';
  const syntheticLocalPrefix = '90000000';
  const phase4Files = [
    'supabase/functions/_shared/caller-context.ts',
    'supabase/functions/_shared/live-hook-handler.ts',
    'supabase/functions/_shared/keep-warm.ts',
    'supabase/functions/_shared/review-list.ts',
    'supabase/functions/live-call/index.ts',
    'supabase/functions/keep-warm/index.ts',
    'tests/phase4-caller-context.test.mjs',
    'tests/phase4-keep-warm.test.mjs',
    'tests/phase4-review-list.test.mjs',
  ];
  for (const rel of phase4Files) {
    const src = read(rel);
    for (const match of src.matchAll(/\+91\d{10}/g)) {
      assert.ok(
        match[0].startsWith(syntheticE164Prefix),
        `${rel} contains non-synthetic E.164 number ${match[0]}`,
      );
    }
    for (const match of src.matchAll(/(?<!\d)[6-9]\d{9}(?!\d)/g)) {
      assert.ok(
        match[0].startsWith(syntheticLocalPrefix),
        `${rel} contains non-synthetic phone-like digits ${match[0]}`,
      );
    }
    assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(src), `${rel} contains a secret-shaped sk_ literal`);
    assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(src), `${rel} contains a secret-shaped whsec_ literal`);
    assert.ok(
      !/Bearer\s+[A-Za-z0-9._-]{10,}/.test(src),
      `${rel} contains a Bearer-shaped literal`,
    );
  }
});
