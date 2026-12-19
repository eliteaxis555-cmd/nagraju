// Zero-dependency tests for the signed fixture CLI helpers and static source
// safety (Phase 3, Plan 03-04, T-3-19/T-3-23). No network calls, database,
// credentials or env-file reads are used.
// Run with: node --test tests/phase3-fixture-cli.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  EXPIRED_TIMESTAMP_MARGIN_SEC,
  buildSignedFixtureRequest,
  parseFixtureCliArgs,
  selectWebhookFixture,
  summariseDryRun,
} from '../scripts/webhook-fixture.ts';
import { verifySarvamSignature } from '../supabase/functions/_shared/webhook-signature.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const FIXTURE_PATH = 'supabase/staging/fixtures/webhook-fixtures/inbound-webhook-fixtures.json';
const fixtures = JSON.parse(read(FIXTURE_PATH));

const TEST_SECRET = 'synthetic_cli_test_secret_only';
const NOW_SEC = 1766100000;
const BASIC_FIXTURE = {
  id: 'basic_branch_info',
  raw: fixtures.find((fx) => fx.id === 'basic_branch_info').raw,
};

// ---------------------------------------------------------------------------
// Argument parsing and fixture selection
// ---------------------------------------------------------------------------

test('1. parseFixtureCliArgs parses required value flags, optional timestamp and boolean flags', () => {
  const minimal = parseFixtureCliArgs([
    '--fixture=basic_branch_info',
    '--url=https://project.test/functions/v1/webhook-sarvam',
  ]);
  assert.deepEqual(minimal, {
    fixture: 'basic_branch_info',
    url: 'https://project.test/functions/v1/webhook-sarvam',
    tamper: false,
    expired: false,
    noSignature: false,
    dryRun: false,
  });
  assert.equal(Object.prototype.hasOwnProperty.call(minimal, 'timestamp'), false);

  const full = parseFixtureCliArgs([
    '--fixture=normal_price_enquiry_legrand_allzy',
    '--url=https://project.test/functions/v1/webhook-sarvam',
    '--timestamp=1766100123',
    '--tamper',
    '--expired',
    '--no-signature',
    '--dry-run',
  ]);
  assert.deepEqual(full, {
    fixture: 'normal_price_enquiry_legrand_allzy',
    url: 'https://project.test/functions/v1/webhook-sarvam',
    timestamp: '1766100123',
    tamper: true,
    expired: true,
    noSignature: true,
    dryRun: true,
  });
});

test('2. parseFixtureCliArgs rejects missing required flags, bad values and unknown flags naming only the flag', () => {
  assert.throws(
    () => parseFixtureCliArgs(['--url=https://project.test/hook']),
    (error) => /--fixture/.test(error.message),
  );
  assert.throws(
    () => parseFixtureCliArgs(['--fixture=basic_branch_info']),
    (error) => /--url/.test(error.message),
  );
  assert.throws(
    () => parseFixtureCliArgs(['--fixture=', '--url=https://project.test/hook']),
    (error) => /--fixture/.test(error.message),
  );
  assert.throws(
    () => parseFixtureCliArgs(['--fixture=basic_branch_info', '--url=http://project.test/hook']),
    (error) => /--url/.test(error.message) && !/http:\/\//.test(error.message),
  );
  for (const badTimestamp of ['12.5', 'abc', '-1', '1e5']) {
    assert.throws(
      () =>
        parseFixtureCliArgs([
          '--fixture=basic_branch_info',
          '--url=https://project.test/hook',
          `--timestamp=${badTimestamp}`,
        ]),
      (error) => /--timestamp/.test(error.message) && !error.message.includes(badTimestamp),
      `timestamp ${badTimestamp}`,
    );
  }
  assert.throws(
    () =>
      parseFixtureCliArgs([
        '--fixture=basic_branch_info',
        '--url=https://project.test/hook',
        '--bogus-flag',
      ]),
    /Unknown flag: --bogus-flag/,
  );
  assert.throws(
    () =>
      parseFixtureCliArgs([
        '--fixture=basic_branch_info',
        '--url=https://project.test/hook',
        '--tamper=true',
      ]),
    /--tamper/,
  );
  assert.throws(
    () => parseFixtureCliArgs(['positional']),
    /Unknown flag/,
  );
});

test('3. selectWebhookFixture selects every real fixture id and lists available ids when unknown or not an array', () => {
  for (const fx of fixtures) {
    const selected = selectWebhookFixture(fixtures, fx.id);
    assert.equal(selected.id, fx.id);
    assert.deepEqual(selected.raw, fx.raw);
  }
  assert.throws(
    () => selectWebhookFixture(fixtures, 'no_such_fixture'),
    (error) => {
      for (const fx of fixtures) {
        assert.ok(error.message.includes(fx.id), `error should list ${fx.id}`);
      }
      return /Unknown fixture id/.test(error.message);
    },
  );
  assert.throws(() => selectWebhookFixture('not-an-array', 'x'), /must be an array/i);
  assert.throws(() => selectWebhookFixture([], 'x'), /Available ids: \(none\)/);
});

// ---------------------------------------------------------------------------
// Signed request construction
// ---------------------------------------------------------------------------

test('4. buildSignedFixtureRequest signs the raw JSON body with the shared HMAC module and exact headers', async () => {
  const request = await buildSignedFixtureRequest({
    fixture: BASIC_FIXTURE,
    secret: TEST_SECRET,
    nowSec: NOW_SEC,
    tamper: false,
    expired: false,
    noSignature: false,
  });
  assert.equal(request.fixture_id, 'basic_branch_info');
  assert.equal(request.timestamp, String(NOW_SEC));
  assert.equal(request.body, JSON.stringify(BASIC_FIXTURE.raw));
  assert.deepEqual(Object.keys(request.headers).sort(), [
    'content-type',
    'sarvam-signature',
    'sarvam-timestamp',
  ]);
  assert.equal(request.headers['content-type'], 'application/json');
  assert.equal(request.headers['sarvam-timestamp'], String(NOW_SEC));
  assert.match(request.headers['sarvam-signature'], /^sha256=[0-9a-f]{64}$/);

  const verified = await verifySarvamSignature({
    rawBody: request.body,
    signature: request.headers['sarvam-signature'],
    timestamp: request.headers['sarvam-timestamp'],
    secret: TEST_SECRET,
    nowSec: NOW_SEC,
  });
  assert.deepEqual(verified, { ok: true, reason: 'ok' });
});

test('5. explicit timestamp wins and --expired signs a safe-margin old timestamp beyond the 300 s window', async () => {
  const explicit = await buildSignedFixtureRequest({
    fixture: BASIC_FIXTURE,
    secret: TEST_SECRET,
    nowSec: NOW_SEC,
    timestamp: '1766100123',
    tamper: false,
    expired: true,
    noSignature: false,
  });
  assert.equal(explicit.timestamp, '1766100123');
  assert.equal(explicit.headers['sarvam-timestamp'], '1766100123');
  const explicitVerified = await verifySarvamSignature({
    rawBody: explicit.body,
    signature: explicit.headers['sarvam-signature'],
    timestamp: explicit.headers['sarvam-timestamp'],
    secret: TEST_SECRET,
    nowSec: 1766100123,
  });
  assert.deepEqual(explicitVerified, { ok: true, reason: 'ok' });

  const expired = await buildSignedFixtureRequest({
    fixture: BASIC_FIXTURE,
    secret: TEST_SECRET,
    nowSec: NOW_SEC,
    tamper: false,
    expired: true,
    noSignature: false,
  });
  assert.ok(EXPIRED_TIMESTAMP_MARGIN_SEC > 300, 'expired margin must exceed the inclusive 300 s window');
  assert.equal(expired.timestamp, String(NOW_SEC - EXPIRED_TIMESTAMP_MARGIN_SEC));
  assert.equal(
    expired.headers['sarvam-timestamp'],
    String(NOW_SEC - EXPIRED_TIMESTAMP_MARGIN_SEC),
  );
  const expiredVerified = await verifySarvamSignature({
    rawBody: expired.body,
    signature: expired.headers['sarvam-signature'],
    timestamp: expired.headers['sarvam-timestamp'],
    secret: TEST_SECRET,
    nowSec: NOW_SEC,
  });
  assert.deepEqual(expiredVerified, { ok: false, reason: 'expired' });
  // Even with the server clock 1 s behind the client, the margin stays expired.
  const expiredWithSkew = await verifySarvamSignature({
    rawBody: expired.body,
    signature: expired.headers['sarvam-signature'],
    timestamp: expired.headers['sarvam-timestamp'],
    secret: TEST_SECRET,
    nowSec: NOW_SEC - 1,
  });
  assert.deepEqual(expiredWithSkew, { ok: false, reason: 'expired' });
});

test('5b. explicit --timestamp is canonicalised before signing so leading zeros verify under server rules', async () => {
  const parsed = parseFixtureCliArgs([
    '--fixture=basic_branch_info',
    '--url=https://project.test/functions/v1/webhook-sarvam',
    '--timestamp=01766100000',
  ]);
  assert.equal(parsed.timestamp, '1766100000');

  const request = await buildSignedFixtureRequest({
    fixture: BASIC_FIXTURE,
    secret: TEST_SECRET,
    nowSec: NOW_SEC,
    timestamp: '01766100000',
    tamper: false,
    expired: false,
    noSignature: false,
  });
  assert.equal(request.timestamp, '1766100000');
  assert.equal(request.headers['sarvam-timestamp'], '1766100000');
  const verified = await verifySarvamSignature({
    rawBody: request.body,
    signature: request.headers['sarvam-signature'],
    timestamp: request.headers['sarvam-timestamp'],
    secret: TEST_SECRET,
    nowSec: 1766100000,
  });
  assert.deepEqual(verified, { ok: true, reason: 'ok' });
});

test('6. --tamper signs the original body, sends one trailing space and fails verification as bad_signature', async () => {
  const originalBody = JSON.stringify(BASIC_FIXTURE.raw);
  const tampered = await buildSignedFixtureRequest({
    fixture: BASIC_FIXTURE,
    secret: TEST_SECRET,
    nowSec: NOW_SEC,
    tamper: true,
    expired: false,
    noSignature: false,
  });
  assert.ok(tampered.body.endsWith(' '), 'tampered body ends with one trailing space');
  assert.equal(tampered.body.length, originalBody.length + 1);
  assert.deepEqual(JSON.parse(tampered.body), BASIC_FIXTURE.raw);
  assert.equal(tampered.headers['sarvam-timestamp'], String(NOW_SEC));

  const verifyTampered = await verifySarvamSignature({
    rawBody: tampered.body,
    signature: tampered.headers['sarvam-signature'],
    timestamp: tampered.headers['sarvam-timestamp'],
    secret: TEST_SECRET,
    nowSec: NOW_SEC,
  });
  assert.deepEqual(verifyTampered, { ok: false, reason: 'bad_signature' });

  const verifyOriginal = await verifySarvamSignature({
    rawBody: originalBody,
    signature: tampered.headers['sarvam-signature'],
    timestamp: tampered.headers['sarvam-timestamp'],
    secret: TEST_SECRET,
    nowSec: NOW_SEC,
  });
  assert.deepEqual(verifyOriginal, { ok: true, reason: 'ok' });
});

test('7. --no-signature omits the signature without requiring a secret; missing signing secret throws without echoing values', async () => {
  const unsigned = await buildSignedFixtureRequest({
    fixture: BASIC_FIXTURE,
    secret: '',
    nowSec: NOW_SEC,
    tamper: false,
    expired: false,
    noSignature: true,
  });
  assert.deepEqual(Object.keys(unsigned.headers).sort(), [
    'content-type',
    'sarvam-timestamp',
  ]);
  assert.equal(Object.prototype.hasOwnProperty.call(unsigned.headers, 'sarvam-signature'), false);
  assert.equal(unsigned.headers['sarvam-timestamp'], String(NOW_SEC));
  assert.equal(unsigned.body, JSON.stringify(BASIC_FIXTURE.raw));

  for (const badSecret of ['', '   ', undefined]) {
    await assert.rejects(
      () =>
        buildSignedFixtureRequest({
          fixture: BASIC_FIXTURE,
          secret: badSecret,
          nowSec: NOW_SEC,
          tamper: false,
          expired: false,
          noSignature: false,
        }),
      (error) => {
        assert.equal(error.message, 'SARVAM_WEBHOOK_SIGNING_SECRET is required');
        assert.ok(!error.message.includes('basic_branch_info'));
        assert.ok(!error.message.includes('9000000001'));
        return true;
      },
    );
  }
});

// ---------------------------------------------------------------------------
// Dry-run summary privacy
// ---------------------------------------------------------------------------

test('8. summariseDryRun exposes only safe metadata: no secret, signature value, headers or body content', async () => {
  const url = 'https://project.test/functions/v1/webhook-sarvam?decorate=should_be_stripped';
  const request = await buildSignedFixtureRequest({
    fixture: BASIC_FIXTURE,
    secret: TEST_SECRET,
    nowSec: NOW_SEC,
    tamper: false,
    expired: false,
    noSignature: false,
  });
  const summary = summariseDryRun(
    {
      fixture_id: request.fixture_id,
      url,
      body: request.body,
      headers: request.headers,
      timestamp: request.timestamp,
    },
    { tamper: false, expired: false, noSignature: false, dryRun: true },
  );
  assert.deepEqual(Object.keys(summary).sort(), [
    'body_bytes',
    'dry_run',
    'expired',
    'fixture_id',
    'method',
    'signed',
    'tamper',
    'timestamp',
    'url',
  ]);
  assert.equal(summary.fixture_id, 'basic_branch_info');
  assert.equal(summary.method, 'POST');
  assert.equal(summary.url, 'https://project.test/functions/v1/webhook-sarvam');
  assert.ok(!summary.url.includes('?'));
  assert.equal(summary.body_bytes, Buffer.byteLength(request.body, 'utf8'));
  assert.equal(summary.signed, true);
  assert.equal(summary.timestamp, String(NOW_SEC));
  assert.equal(summary.tamper, false);
  assert.equal(summary.expired, false);
  assert.equal(summary.dry_run, true);

  const serialized = JSON.stringify(summary);
  const signatureHex = request.headers['sarvam-signature'].slice('sha256='.length);
  for (const forbidden of [
    TEST_SECRET,
    request.headers['sarvam-signature'],
    signatureHex,
    'sha256=',
    '9000000001',
    'Synthetic caller',
    'call_summary',
    '"raw"',
    'sarvam-timestamp',
    'should_be_stripped',
  ]) {
    assert.ok(!serialized.includes(forbidden), `dry-run summary leaked ${forbidden}`);
  }

  const unsigned = await buildSignedFixtureRequest({
    fixture: BASIC_FIXTURE,
    secret: '',
    nowSec: NOW_SEC,
    tamper: true,
    expired: true,
    noSignature: true,
  });
  const unsignedSummary = summariseDryRun(
    {
      fixture_id: unsigned.fixture_id,
      url: 'https://project.test/functions/v1/webhook-sarvam',
      body: unsigned.body,
      headers: unsigned.headers,
      timestamp: unsigned.timestamp,
    },
    { tamper: true, expired: true, noSignature: true, dryRun: true },
  );
  assert.equal(unsignedSummary.signed, false);
  assert.equal(unsignedSummary.tamper, true);
  assert.equal(unsignedSummary.expired, true);
  assert.equal(unsignedSummary.body_bytes, Buffer.byteLength(unsigned.body, 'utf8'));
});

// ---------------------------------------------------------------------------
// Static source assertions and local CLI smoke tests (no network)
// ---------------------------------------------------------------------------

test('9. webhook-fixture.ts reuses shared signing/log modules, reads only the signing secret env name, has a guarded main and a single fetch', () => {
  const source = read('scripts/webhook-fixture.ts');
  assert.match(
    source,
    /import\s*\{[^}]*\bcomputeSarvamSignature\b[^}]*\}\s*from\s*'\.\.\/supabase\/functions\/_shared\/webhook-signature\.ts'/,
  );
  assert.match(
    source,
    /import\s*\{[^}]*\bredactPii\b[^}]*\}\s*from\s*'\.\.\/supabase\/functions\/_shared\/log\.ts'/,
  );
  assert.ok(!source.includes('createHmac'), 'must not call createHmac');
  assert.ok(!source.includes('node:crypto'), 'must not import node:crypto');
  assert.ok(!source.includes('crypto.subtle'), 'must not duplicate the HMAC implementation');

  const envMatches = source.match(/process\.env\.[A-Za-z0-9_]+/g) ?? [];
  assert.ok(envMatches.length >= 1, 'must read the signing secret from env');
  for (const match of envMatches) {
    assert.equal(match, 'process.env.SARVAM_WEBHOOK_SIGNING_SECRET');
  }

  for (const pattern of [
    /sk_[A-Za-z0-9]{10,}/,
    /whsec_[A-Za-z0-9]{10,}/,
    /Bearer [A-Za-z0-9._-]{10,}/,
  ]) {
    assert.doesNotMatch(source, pattern);
  }

  const consoleLines = source.split(/\r?\n/).filter((line) => line.includes('console.log'));
  assert.ok(consoleLines.length === 1, 'expected one console.log output line');
  for (const line of consoleLines) {
    assert.ok(!/\b(body|headers|secret)\b/i.test(line), `console.log line must not print body/headers/secret: ${line}`);
  }

  assert.ok(source.includes('import.meta.url'), 'must guard the CLI entry with import.meta.url');
  assert.ok(source.includes('fileURLToPath'), 'must resolve the module path');
  assert.ok(source.includes('process.argv[1]'), 'must compare process.argv[1]');
  assert.ok(source.includes('inbound-webhook-fixtures.json'), 'must load the fixture JSON');

  const mainIndex = source.indexOf('async function main');
  assert.ok(mainIndex !== -1, 'must define main');
  const helpersSource = source.slice(0, mainIndex);
  assert.ok(!/\bfetch\s*\(/.test(helpersSource), 'no network call before main');
  assert.ok(!/process\.env\./.test(helpersSource), 'no env read before the guarded main');

  const fetchMatches = source.match(/\bfetch\s*\(/g) ?? [];
  assert.equal(fetchMatches.length, 1, 'fetch must appear exactly once');
  const dryRunIndex = source.indexOf('if (args.dryRun)');
  const fetchIndex = source.indexOf('fetch(');
  assert.ok(dryRunIndex !== -1 && fetchIndex > dryRunIndex, 'fetch must run after the dry-run early return');
  assert.ok(
    source.slice(fetchIndex).includes('console.log'),
    'live response summary is printed from main after fetch',
  );
});

test('10. CLI dry-run works locally with no secret, strips query strings and never prints body/signature/secret', () => {
  const env = { ...process.env };
  delete env.SARVAM_WEBHOOK_SIGNING_SECRET;
  const result = spawnSync(
    process.execPath,
    [
      'scripts/webhook-fixture.ts',
      '--fixture=basic_branch_info',
      '--url=https://project.test/functions/v1/webhook-sarvam?debug=1',
      '--no-signature',
      '--dry-run',
    ],
    { cwd: root, encoding: 'utf8', env },
  );
  assert.equal(result.status, 0, result.stderr);
  const line = result.stdout
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .pop();
  assert.ok(line, `expected a JSON summary line, got: ${result.stdout}`);
  const summary = JSON.parse(line);
  assert.equal(summary.fixture_id, 'basic_branch_info');
  assert.equal(summary.method, 'POST');
  assert.equal(summary.url, 'https://project.test/functions/v1/webhook-sarvam');
  assert.equal(summary.signed, false);
  assert.equal(summary.dry_run, true);
  assert.equal(summary.tamper, false);
  assert.equal(summary.expired, false);
  assert.ok(summary.body_bytes > 0);
  assert.match(summary.timestamp, /^\d+$/);
  for (const forbidden of [
    'debug=1',
    '9000000001',
    'Synthetic caller',
    'sarvam-signature',
    'sha256=',
    '"raw"',
    'call_summary',
  ]) {
    assert.ok(!result.stdout.includes(forbidden), `dry-run stdout leaked ${forbidden}`);
  }
});

test('11. CLI signed dry-run --expired uses a safe summary with no secret or signature value; missing secret exits 1 naming only the env var', () => {
  const env = { ...process.env };
  env.SARVAM_WEBHOOK_SIGNING_SECRET = 'synthetic_cli_secret_for_dry_run_test';
  const beforeSec = Math.floor(Date.now() / 1000);
  const result = spawnSync(
    process.execPath,
    [
      'scripts/webhook-fixture.ts',
      '--fixture=basic_branch_info',
      '--url=https://project.test/functions/v1/webhook-sarvam',
      '--dry-run',
      '--expired',
    ],
    { cwd: root, encoding: 'utf8', env },
  );
  const afterSec = Math.floor(Date.now() / 1000);
  assert.equal(result.status, 0, result.stderr);
  const line = result.stdout
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .pop();
  const summary = JSON.parse(line);
  assert.equal(summary.signed, true);
  assert.equal(summary.expired, true);
  assert.ok(
    Number(summary.timestamp) <= afterSec - EXPIRED_TIMESTAMP_MARGIN_SEC,
    'expired timestamp is at least the safe margin old',
  );
  assert.ok(
    Number(summary.timestamp) >= beforeSec - EXPIRED_TIMESTAMP_MARGIN_SEC,
    'expired timestamp uses the safe margin without drifting beyond it',
  );
  for (const forbidden of [
    env.SARVAM_WEBHOOK_SIGNING_SECRET,
    'sha256=',
    '9000000001',
    'Synthetic caller',
    'sarvam-signature',
  ]) {
    assert.ok(!result.stdout.includes(forbidden), `signed dry-run stdout leaked ${forbidden}`);
  }

  const noSecretEnv = { ...process.env };
  delete noSecretEnv.SARVAM_WEBHOOK_SIGNING_SECRET;
  const missing = spawnSync(
    process.execPath,
    [
      'scripts/webhook-fixture.ts',
      '--fixture=basic_branch_info',
      '--url=https://project.test/functions/v1/webhook-sarvam',
    ],
    { cwd: root, encoding: 'utf8', env: noSecretEnv },
  );
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /SARVAM_WEBHOOK_SIGNING_SECRET/);
  assert.ok(!missing.stderr.includes('9000000001'));
  assert.ok(!missing.stderr.includes('Synthetic caller'));
  assert.ok(!missing.stdout.includes('"state"'));
});
