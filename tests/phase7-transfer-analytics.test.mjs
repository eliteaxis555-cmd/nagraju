// Zero-dependency tests for the Phase 7 transfer analytics enrichment module
// (FOLLOW-02, PIPE-03, T-7-10, T-7-12).
// Run with: node --test tests/phase7-transfer-analytics.test.mjs
//
// Fake fetch/sleep only; no network, database, credentials or env reads.
// Synthetic phones (`+9190000000xx`), keys and ids only.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildInteractionsPath as probeBuildInteractionsPath } from '../scripts/staging-probe.ts';
import {
  INTERACTIONS_LIMIT_MAX,
  INTERACTIONS_LIMIT_DEFAULT,
  interactionsPath,
  parseInteractionList,
  parseTransferEnrichment,
  createSarvamAnalyticsPort,
} from '../supabase/functions/_shared/transfer-analytics.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const TEST_KEY = 'synthetic-sarvam-analytics-key-0001';
const CALLER_PHONE = '+919000000011';
const DEST_PHONE = '+919000000012';
const FROM = '2026-12-18T00:00:00Z';
const TO = '2026-12-19T00:00:00Z';

function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}

function makeFakeFetch(responses) {
  const calls = [];
  let index = 0;
  const fetchImpl = async (url, init) => {
    calls.push({
      url,
      method: init ? init.method : null,
      headers: init && init.headers ? { ...init.headers } : {},
      body: init ? init.body : undefined,
      hasBody: init ? 'body' in init : false,
    });
    const entry =
      typeof responses === 'function'
        ? responses(index, url, init)
        : responses[Math.min(index, responses.length - 1)];
    index += 1;
    if (typeof entry === 'function') return entry(url, init);
    if (entry instanceof Error) throw entry;
    const status = entry && typeof entry.status === 'number' ? entry.status : 200;
    const body = entry ? entry.body : null;
    return {
      status,
      ok: status >= 200 && status < 300,
      headers: entry && entry.headers ? entry.headers : {},
      text: async () =>
        typeof body === 'string' ? body : JSON.stringify(body === undefined ? {} : body),
    };
  };
  return { fetchImpl, calls };
}

function makeSleepRecorder() {
  const delays = [];
  return {
    delays,
    sleep: async (ms) => {
      delays.push(ms);
    },
  };
}

async function withCapturedLogs(fn) {
  const lines = [];
  const originals = {
    log: console.log,
    warn: console.warn,
    error: console.error,
    info: console.info,
    debug: console.debug,
  };
  const capture = (...args) => {
    lines.push(args.map((arg) => (typeof arg === 'string' ? arg : String(arg))).join(' '));
  };
  console.log = capture;
  console.warn = capture;
  console.error = capture;
  console.info = capture;
  console.debug = capture;
  try {
    const value = await fn(lines);
    return { value, lines };
  } finally {
    console.log = originals.log;
    console.warn = originals.warn;
    console.error = originals.error;
    console.info = originals.info;
    console.debug = originals.debug;
  }
}

const VALID_INPUT = {
  orgId: 'org one',
  workspaceId: 'ws/two',
  appId: 'app/id',
  from: FROM,
  to: TO,
  limit: 250,
};

const SENSITIVE_INTERACTION = {
  interaction_id: '  synthetic-int-1  ',
  id: 'synthetic-id-1',
  user_contact: CALLER_PHONE,
  transcript: [{ role: 'user', en_text: 'synthetic transcript secret', indic_text: 'secret' }],
  audio_url: 'https://synthetic.example/secret-audio.wav',
  agent_variables: { callback_number: CALLER_PHONE, caller_name: 'Synthetic Name' },
  phone: CALLER_PHONE,
  extra_field: 'synthetic extra secret',
  forwarded_calls: [
    {
      status: '  Connected ',
      destination: DEST_PHONE,
      recording_url: 'https://synthetic.example/forwarded-recording.wav',
      timing: { started_at: '2026-12-18T00:01:00Z' },
    },
    { status: 'NO_ANSWER', extra: 'drop me' },
  ],
};

// ---------------------------------------------------------------------------
// Pure path builder
// ---------------------------------------------------------------------------

test('1. interactionsPath mirrors staging-probe exactly for encoding, defaults, bounds and query order', () => {
  assert.equal(INTERACTIONS_LIMIT_MAX, 1000);
  assert.equal(INTERACTIONS_LIMIT_DEFAULT, 100);

  const combos = [
    ['org', 'ws', 'app', { from: FROM, to: TO }],
    ['org one', 'ws/two', 'app/id', { from: FROM, to: TO, limit: 1 }],
    ['Org+One', 'Work Space', 'app 9?x', { from: '2026-12-01', to: '2026-12-31', limit: 1000 }],
    ['org', 'ws', 'app', { from: FROM, to: TO, limit: 250 }],
    ['  org  ', '  ws  ', '  app  ', { from: ' 2026-12-18 ', to: ' 2026-12-19 ' }],
  ];
  for (const [org, workspace, appId, params] of combos) {
    assert.equal(
      interactionsPath(org, workspace, appId, params),
      probeBuildInteractionsPath(org, workspace, appId, params),
      JSON.stringify([org, workspace, appId, params]),
    );
  }

  const expected =
    '/api/analytics/v1/org/ws/app/interactions?' +
    'from=2026-12-18T00%3A00%3A00Z&to=2026-12-19T00%3A00%3A00Z&limit=100' +
    '&include_transcript=false&include_forwarded_calls=true';
  assert.equal(interactionsPath('org', 'ws', 'app', { from: FROM, to: TO }), expected);

  const query = expected.slice(expected.indexOf('?') + 1);
  assert.deepEqual(
    query.split('&').map((pair) => pair.split('=')[0]),
    ['from', 'to', 'limit', 'include_transcript', 'include_forwarded_calls'],
  );

  // Encoding of ids and timestamps with offsets; extra params cannot override forced flags.
  const encoded = interactionsPath('org one', 'ws/two', 'app/id', {
    from: FROM,
    to: TO,
    limit: 5,
    include_transcript: true,
    include_forwarded_calls: false,
  });
  assert.equal(
    encoded,
    '/api/analytics/v1/org%20one/ws%2Ftwo/app%2Fid/interactions?' +
      'from=2026-12-18T00%3A00%3A00Z&to=2026-12-19T00%3A00%3A00Z&limit=5' +
      '&include_transcript=false&include_forwarded_calls=true',
  );

  // Invalid values throw (mirrors staging-probe).
  const invalidCalls = [
    ['', 'ws', 'app', { from: FROM, to: TO }],
    ['   ', 'ws', 'app', { from: FROM, to: TO }],
    [5, 'ws', 'app', { from: FROM, to: TO }],
    ['org', '', 'app', { from: FROM, to: TO }],
    ['org', 'ws', '', { from: FROM, to: TO }],
    ['org', 'ws', 'app', null],
    ['org', 'ws', 'app', 'text'],
    ['org', 'ws', 'app', { from: '', to: TO }],
    ['org', 'ws', 'app', { from: 'not-a-date', to: TO }],
    ['org', 'ws', 'app', { from: 20261218, to: TO }],
    ['org', 'ws', 'app', { from: FROM, to: '' }],
    ['org', 'ws', 'app', { from: FROM, to: '12/19/2026' }],
    ['org', 'ws', 'app', { from: FROM, to: TO, limit: 0 }],
    ['org', 'ws', 'app', { from: FROM, to: TO, limit: -1 }],
    ['org', 'ws', 'app', { from: FROM, to: TO, limit: 1.5 }],
    ['org', 'ws', 'app', { from: FROM, to: TO, limit: 1001 }],
    ['org', 'ws', 'app', { from: FROM, to: TO, limit: '100' }],
    ['org', 'ws', 'app', { from: FROM, to: TO, limit: Number.NaN }],
    ['org', 'ws', 'app', { from: FROM, to: TO, limit: Number.POSITIVE_INFINITY }],
    ['org', 'ws', 'app', { from: FROM, to: TO, limit: null }],
  ];
  for (const args of invalidCalls) {
    assert.throws(() => interactionsPath(...args), `expected throw for ${JSON.stringify(args)}`);
    assert.throws(
      () => probeBuildInteractionsPath(...args),
      `probe should also throw for ${JSON.stringify(args)}`,
    );
  }
});

// ---------------------------------------------------------------------------
// Allowlisted list + enrichment parsers
// ---------------------------------------------------------------------------

test('2. parseInteractionList extracts array/items/data/interactions variants with priority and drops non-lists', () => {
  const itemA = { interaction_id: 'synthetic-item-a' };
  const itemB = { interaction_id: 'synthetic-item-b' };
  const itemC = { interaction_id: 'synthetic-item-c' };

  assert.deepEqual(parseInteractionList([itemA]), [
    { interaction_id: 'synthetic-item-a', forwarded_calls: [] },
  ]);
  assert.deepEqual(parseInteractionList({ items: [itemA] }), [
    { interaction_id: 'synthetic-item-a', forwarded_calls: [] },
  ]);
  assert.deepEqual(parseInteractionList({ data: [itemB] }), [
    { interaction_id: 'synthetic-item-b', forwarded_calls: [] },
  ]);
  assert.deepEqual(parseInteractionList({ interactions: [itemC] }), [
    { interaction_id: 'synthetic-item-c', forwarded_calls: [] },
  ]);
  // Priority: items > data > interactions.
  assert.deepEqual(parseInteractionList({ items: [itemA], data: [itemB], interactions: [itemC] }), [
    { interaction_id: 'synthetic-item-a', forwarded_calls: [] },
  ]);
  assert.deepEqual(parseInteractionList({ data: [itemB], interactions: [itemC] }), [
    { interaction_id: 'synthetic-item-b', forwarded_calls: [] },
  ]);
  // An empty items array wins over other arrays.
  assert.deepEqual(parseInteractionList({ items: [], data: [itemB] }), []);

  for (const raw of [
    null,
    undefined,
    'text',
    42,
    {},
    { items: 'not-array' },
    { data: null },
    { interactions: {} },
  ]) {
    assert.deepEqual(parseInteractionList(raw), [], JSON.stringify(raw));
  }
});

test('3. parseInteractionList allowlists interaction_id + forwarded_calls status and drops sensitive fields', () => {
  const frozen = deepFreeze(JSON.parse(JSON.stringify(SENSITIVE_INTERACTION)));
  const parsed = parseInteractionList({ interactions: [frozen] });
  assert.deepEqual(parsed, [
    {
      interaction_id: 'synthetic-int-1',
      forwarded_calls: [{ status: 'connected' }, { status: 'no_answer' }],
    },
  ]);
  assert.deepEqual(Object.keys(parsed[0]), ['interaction_id', 'forwarded_calls']);
  assert.deepEqual(Object.keys(parsed[0].forwarded_calls[0]), ['status']);
  assert.deepEqual(frozen, SENSITIVE_INTERACTION);

  const serialized = JSON.stringify(parsed);
  for (const forbidden of [
    CALLER_PHONE,
    '9000000011',
    DEST_PHONE,
    '9000000012',
    'Synthetic Name',
    'synthetic transcript secret',
    'secret-audio.wav',
    'forwarded-recording.wav',
    'synthetic extra secret',
    'user_contact',
    'transcript',
    'audio_url',
    'agent_variables',
    'destination',
    'recording_url',
    'timing',
    'extra_field',
  ]) {
    assert.ok(!serialized.includes(forbidden), `parsed summary leaked ${forbidden}`);
  }
});

test('4. parseInteractionList id fallback, malformed item dropping and forwarded_calls compaction', () => {
  const items = [
    { interaction_id: '   ', id: '  synthetic-id-2  ' },
    { id: 'synthetic-id-3' },
    { interaction_id: 5, id: 'synthetic-id-4' },
    { interaction_id: '', id: '' },
    { id: '   ' },
    { id: 42 },
    { other: 'no id' },
    null,
    'text',
    42,
    [],
    {
      interaction_id: 'synthetic-malformed-forwarded',
      forwarded_calls: [
        null,
        'junk',
        [],
        {},
        { status: '' },
        { status: '   ' },
        { status: 42 },
        { status: { nested: true } },
        { status: '  Busy  ' },
        { status: 'UNKNOWN' },
        { status: 'FAILED', destination: DEST_PHONE },
      ],
    },
    { interaction_id: 'synthetic-nonarray-forwarded', forwarded_calls: 'not-array' },
    { interaction_id: 'synthetic-missing-forwarded' },
  ];
  const parsed = parseInteractionList(items);
  assert.deepEqual(parsed, [
    { interaction_id: 'synthetic-id-2', forwarded_calls: [] },
    { interaction_id: 'synthetic-id-3', forwarded_calls: [] },
    { interaction_id: 'synthetic-id-4', forwarded_calls: [] },
    {
      interaction_id: 'synthetic-malformed-forwarded',
      forwarded_calls: [{ status: 'busy' }, { status: 'unknown' }, { status: 'failed' }],
    },
    { interaction_id: 'synthetic-nonarray-forwarded', forwarded_calls: [] },
    { interaction_id: 'synthetic-missing-forwarded', forwarded_calls: [] },
  ]);
});

test('5. parseTransferEnrichment connected wins, failing priority is deterministic and unknown/missing returns null', () => {
  // Connected wins over failing/unknown statuses, case-insensitive and trimmed.
  assert.deepEqual(
    parseTransferEnrichment({
      forwarded_calls: [
        { status: 'FAILED' },
        { status: '  Connected  ' },
        { status: 'voicemail' },
      ],
    }),
    { transfer_answered: true, transfer_status: 'connected' },
  );
  assert.deepEqual(
    parseTransferEnrichment({ forwarded_calls: [{ status: 'connected' }] }),
    { transfer_answered: true, transfer_status: 'connected' },
  );

  // Single failing statuses all map to transfer_answered false.
  for (const status of ['failed', 'voicemail', 'no_answer', 'busy']) {
    assert.deepEqual(
      parseTransferEnrichment({ forwarded_calls: [{ status: '  ' + status.toUpperCase() + ' ' }] }),
      { transfer_answered: false, transfer_status: status },
      status,
    );
  }

  // Deterministic failing priority: failed > voicemail > no_answer > busy.
  assert.deepEqual(
    parseTransferEnrichment({
      forwarded_calls: [
        { status: 'busy' },
        { status: 'no_answer' },
        { status: 'voicemail' },
        { status: 'FAILED' },
      ],
    }),
    { transfer_answered: false, transfer_status: 'failed' },
  );
  assert.deepEqual(
    parseTransferEnrichment({
      forwarded_calls: [{ status: 'busy' }, { status: 'no_answer' }, { status: 'voicemail' }],
    }),
    { transfer_answered: false, transfer_status: 'voicemail' },
  );
  assert.deepEqual(
    parseTransferEnrichment({
      forwarded_calls: [{ status: 'busy' }, { status: 'no_answer' }],
    }),
    { transfer_answered: false, transfer_status: 'no_answer' },
  );
  assert.deepEqual(
    parseTransferEnrichment({ forwarded_calls: [{ status: 'busy' }] }),
    { transfer_answered: false, transfer_status: 'busy' },
  );

  // Compact parsed items feed the enrichment unchanged.
  const parsedList = parseInteractionList({
    interactions: [
      {
        interaction_id: 'synthetic-enrich',
        forwarded_calls: [{ status: 'no_answer' }, { status: 'connected' }],
      },
    ],
  });
  assert.deepEqual(parseTransferEnrichment(parsedList[0]), {
    transfer_answered: true,
    transfer_status: 'connected',
  });

  const result = parseTransferEnrichment({
    forwarded_calls: [{ status: 'connected' }],
  });
  assert.deepEqual(Object.keys(result), ['transfer_answered', 'transfer_status']);

  // Missing, empty, non-array, non-object, unknown-only and malformed rows -> null.
  for (const interaction of [
    null,
    undefined,
    'text',
    42,
    [],
    {},
    { forwarded_calls: null },
    { forwarded_calls: [] },
    { forwarded_calls: 'connected' },
    { forwarded_calls: [{ status: 'transferred' }] },
    { forwarded_calls: [{ status: 'unknown' }, { status: '' }, { status: 5 }] },
    { forwarded_calls: [null, 'junk', [], {}, { nope: true }] },
  ]) {
    assert.equal(parseTransferEnrichment(interaction), null, JSON.stringify(interaction));
  }

  // No mutation of frozen input.
  const frozen = deepFreeze({
    forwarded_calls: [{ status: 'connected' }, { status: 'failed' }],
  });
  parseTransferEnrichment(frozen);
  assert.deepEqual(frozen, {
    forwarded_calls: [{ status: 'connected' }, { status: 'failed' }],
  });
});

// ---------------------------------------------------------------------------
// Analytics provider port
// ---------------------------------------------------------------------------

test('6. analytics port unavailable returns provider_not_configured with zero fetch calls', async () => {
  for (const apiKey of ['', '   ', undefined, null, 42]) {
    const { fetchImpl, calls } = makeFakeFetch([{ status: 200, body: { interactions: [] } }]);
    const { sleep, delays } = makeSleepRecorder();
    const port = createSarvamAnalyticsPort({ apiKey, fetchImpl, sleep });
    assert.equal(port.available, false, `apiKey=${JSON.stringify(apiKey)}`);
    assert.deepEqual(await port.listInteractions(VALID_INPUT), {
      ok: false,
      error: 'provider_not_configured',
    });
    assert.equal(calls.length, 0);
    assert.deepEqual(delays, []);
  }
  assert.equal(createSarvamAnalyticsPort({ apiKey: TEST_KEY }).available, true);
});

test('7. analytics port invalid arguments return invalid_request with zero fetch calls', async () => {
  const invalids = [
    null,
    undefined,
    [],
    'text',
    { ...VALID_INPUT, orgId: '' },
    { ...VALID_INPUT, orgId: '   ' },
    { ...VALID_INPUT, workspaceId: 5 },
    { ...VALID_INPUT, appId: '' },
    { ...VALID_INPUT, from: '' },
    { ...VALID_INPUT, from: 'bad' },
    { ...VALID_INPUT, to: '12/19/2026' },
    { ...VALID_INPUT, limit: 0 },
    { ...VALID_INPUT, limit: -5 },
    { ...VALID_INPUT, limit: 1.5 },
    { ...VALID_INPUT, limit: 1001 },
    { ...VALID_INPUT, limit: '100' },
    { ...VALID_INPUT, limit: Number.NaN },
  ];
  for (const input of invalids) {
    const { fetchImpl, calls } = makeFakeFetch([{ status: 200, body: { interactions: [] } }]);
    const { sleep, delays } = makeSleepRecorder();
    const port = createSarvamAnalyticsPort({ apiKey: TEST_KEY, fetchImpl, sleep });
    assert.deepEqual(
      await port.listInteractions(input),
      { ok: false, error: 'invalid_request' },
      `expected invalid_request for ${JSON.stringify(input)}`,
    );
    assert.equal(calls.length, 0);
    assert.deepEqual(delays, []);
  }
});

test('8. analytics port success GETs the encoded path with X-API-Key and returns only allowlisted summaries', async () => {
  const { fetchImpl, calls } = makeFakeFetch([
    {
      status: 200,
      body: {
        interactions: [SENSITIVE_INTERACTION],
        user_contact: CALLER_PHONE,
        api_key_echo: TEST_KEY,
      },
    },
  ]);
  const { sleep, delays } = makeSleepRecorder();
  const port = createSarvamAnalyticsPort({ apiKey: TEST_KEY, fetchImpl, sleep });
  const run = await withCapturedLogs(async () => port.listInteractions(VALID_INPUT));

  assert.deepEqual(run.value, {
    ok: true,
    interactions: [
      {
        interaction_id: 'synthetic-int-1',
        forwarded_calls: [{ status: 'connected' }, { status: 'no_answer' }],
      },
    ],
  });
  assert.deepEqual(Object.keys(run.value), ['ok', 'interactions']);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'GET');
  assert.equal(
    calls[0].url,
    'https://apps.sarvam.ai' +
      interactionsPath(
        VALID_INPUT.orgId,
        VALID_INPUT.workspaceId,
        VALID_INPUT.appId,
        { from: VALID_INPUT.from, to: VALID_INPUT.to, limit: VALID_INPUT.limit },
      ),
  );
  assert.equal(calls[0].headers['X-API-Key'], TEST_KEY);
  assert.equal('Content-Type' in calls[0].headers, false);
  assert.equal(calls[0].hasBody, false);
  assert.equal(calls[0].body, undefined);
  assert.deepEqual(delays, []);

  const serialized = `${JSON.stringify(run.value)} ${run.lines.join('\n')}`;
  for (const forbidden of [
    TEST_KEY,
    CALLER_PHONE,
    '9000000011',
    DEST_PHONE,
    '9000000012',
    'synthetic transcript secret',
    'secret-audio.wav',
    'Synthetic Name',
    'user_contact',
    'transcript',
    'audio_url',
    'agent_variables',
  ]) {
    assert.ok(!serialized.includes(forbidden), `analytics port leaked ${forbidden}`);
  }
});

test('9. analytics port GET retries 5xx/429 via shared transport and maps exhausted/throw/timeout to provider_error', async () => {
  // Retry-safe GET: 500, 429, 200 -> 3 attempts, 2 sleeps, allowlisted result.
  {
    const { fetchImpl, calls } = makeFakeFetch([
      { status: 500 },
      { status: 429 },
      { status: 200, body: { data: [{ id: 'synthetic-retry-id', user_contact: CALLER_PHONE }] } },
    ]);
    const { sleep, delays } = makeSleepRecorder();
    const port = createSarvamAnalyticsPort({ apiKey: TEST_KEY, fetchImpl, sleep });
    const run = await withCapturedLogs(async () => port.listInteractions(VALID_INPUT));
    assert.deepEqual(run.value, {
      ok: true,
      interactions: [{ interaction_id: 'synthetic-retry-id', forwarded_calls: [] }],
    });
    assert.equal(calls.length, 3);
    assert.deepEqual(delays.length, 2);
    for (const line of run.lines) {
      assert.ok(!line.includes(TEST_KEY));
      assert.ok(!line.includes('9000000011'));
    }
  }

  // Exhausted GET: 500 x3 -> provider_error after 3 attempts/2 sleeps, no leak.
  {
    const { fetchImpl, calls } = makeFakeFetch([
      { status: 500, body: { error: 'raw body ' + TEST_KEY, user_contact: CALLER_PHONE } },
      { status: 500 },
      { status: 500 },
      { status: 200, body: { interactions: [] } },
    ]);
    const { sleep, delays } = makeSleepRecorder();
    const port = createSarvamAnalyticsPort({ apiKey: TEST_KEY, fetchImpl, sleep });
    const run = await withCapturedLogs(async () => port.listInteractions(VALID_INPUT));
    assert.deepEqual(run.value, { ok: false, error: 'provider_error' });
    assert.equal(calls.length, 3);
    assert.deepEqual(delays.length, 2);
    for (const line of run.lines) {
      for (const forbidden of [
        TEST_KEY,
        CALLER_PHONE,
        '9000000011',
        'raw body',
        DEST_PHONE,
      ]) {
        assert.ok(!line.includes(forbidden), `exhausted log leaked ${forbidden}`);
      }
    }
  }

  // Network throw -> provider_error single attempt, no raw error/key leak.
  {
    const { fetchImpl, calls } = makeFakeFetch([
      new Error('synthetic analytics socket failure ' + TEST_KEY),
    ]);
    const { sleep, delays } = makeSleepRecorder();
    const port = createSarvamAnalyticsPort({ apiKey: TEST_KEY, fetchImpl, sleep });
    const run = await withCapturedLogs(async () => port.listInteractions(VALID_INPUT));
    assert.deepEqual(run.value, { ok: false, error: 'provider_error' });
    assert.equal(calls.length, 1);
    assert.deepEqual(delays, []);
    for (const line of run.lines) {
      assert.ok(!line.includes(TEST_KEY));
      assert.ok(!line.includes('synthetic analytics socket failure'));
    }
  }

  // Timeout via abort -> provider_error single attempt.
  {
    const signals = [];
    const calls = [];
    const hangingFetch = (url, init) => {
      calls.push({ url, init });
      signals.push(init.signal);
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new Error('aborted')));
      });
    };
    const { sleep, delays } = makeSleepRecorder();
    const port = createSarvamAnalyticsPort({
      apiKey: TEST_KEY,
      fetchImpl: hangingFetch,
      sleep,
      timeoutMs: 10,
    });
    const run = await withCapturedLogs(async () => port.listInteractions(VALID_INPUT));
    assert.deepEqual(run.value, { ok: false, error: 'provider_error' });
    assert.equal(calls.length, 1);
    assert.equal(signals.length, 1);
    assert.equal(signals[0].aborted, true);
    assert.deepEqual(delays, []);
    for (const line of run.lines) {
      assert.ok(!line.includes(TEST_KEY));
    }
  }
});

test('10. analytics port treats malformed top-level responses as provider_error and empty arrays as success', async () => {
  for (const body of [
    'not json',
    null,
    42,
    { success: true },
    { interactions: 'not-array' },
    { items: null },
  ]) {
    const { fetchImpl, calls } = makeFakeFetch([{ status: 200, body }]);
    const { sleep } = makeSleepRecorder();
    const port = createSarvamAnalyticsPort({ apiKey: TEST_KEY, fetchImpl, sleep });
    assert.deepEqual(
      await port.listInteractions(VALID_INPUT),
      { ok: false, error: 'provider_error' },
      `malformed body ${JSON.stringify(body)}`,
    );
    assert.equal(calls.length, 1);
  }

  for (const body of [[], { interactions: [] }, { items: [] }, { data: [] }]) {
    const { fetchImpl, calls } = makeFakeFetch([{ status: 200, body }]);
    const { sleep } = makeSleepRecorder();
    const port = createSarvamAnalyticsPort({ apiKey: TEST_KEY, fetchImpl, sleep });
    assert.deepEqual(await port.listInteractions(VALID_INPUT), {
      ok: true,
      interactions: [],
    });
    assert.equal(calls.length, 1);
  }
});

// ---------------------------------------------------------------------------
// Static purity scan
// ---------------------------------------------------------------------------

test('11. transfer-analytics.ts is pure erasable TS using shared sarvamRequest with no logging/env/direct fetch or sensitive field copy', () => {
  const src = read('supabase/functions/_shared/transfer-analytics.ts');
  for (const needle of [
    'sarvamRequest',
    "from './sarvam.ts'",
    'INTERACTIONS_LIMIT_MAX',
    'INTERACTIONS_LIMIT_DEFAULT',
    'interactionsPath',
    'parseInteractionList',
    'parseTransferEnrichment',
    'createSarvamAnalyticsPort',
  ]) {
    assert.ok(src.includes(needle), `missing ${needle}`);
  }
  for (const forbidden of [
    'node:',
    'process.env',
    'Deno.env',
    'fetch(',
    'console.',
    'enum ',
    'namespace ',
    'user_contact',
    'audio_url',
    'agent_variables',
  ]) {
    assert.ok(!src.includes(forbidden), `transfer-analytics.ts must not contain ${forbidden}`);
  }
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(src));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(src));
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(src));
});
