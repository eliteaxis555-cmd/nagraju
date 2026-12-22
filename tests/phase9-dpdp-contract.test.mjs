// Zero-dependency tests for the Phase 9 SEC-05 DPDP contract.
// Covers the local DPDP checker CLI, prompt/config disclosure, flagged Phase 2
// baseline honesty, pure privacy masking (native TS stripping), pipeline
// masking wiring, and rollback-only SQL verification hygiene.
// Run with: node --test tests/phase9-dpdp-contract.test.mjs
//
// Synthetic values only; no network, database, credentials or env-file reads.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  maskCardLikeDigits,
  maskOtpLikeNumbers,
  maskTranscript,
  maskTranscriptText,
} from '../supabase/functions/_shared/privacy.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const DISCLOSURE = 'This is an AI assistant, and this call may be recorded.';
const PROMPT_FILE = 'supabase/agent/staging/generated/agent-instructions-v1-hook-off.md';
const TEMPLATE_FILE = 'supabase/agent/staging/agent-instructions.template.md';
const STAGING_CONFIG_FILE = 'supabase/agent/staging/staging-config.json';
const VERSIONS_FILE = 'supabase/agent/staging/versions.json';
const PRIVACY_FILE = 'supabase/functions/_shared/privacy.ts';
const MIGRATION_011 = 'supabase/migrations/011_apply_inbound_result.sql';
const MIGRATION_013 = 'supabase/migrations/013_dashboard_operations.sql';
const MIGRATION_016 = 'supabase/migrations/016_followups_callbacks_transfers.sql';
const RUNBOOK_PHASE2 = 'docs/runbook-phase2.md';
const VERIFICATION_SQL = 'supabase/tests/phase9_dpdp_verification.sql';

const CHECKED_FILES = [
  PROMPT_FILE,
  TEMPLATE_FILE,
  STAGING_CONFIG_FILE,
  VERSIONS_FILE,
  PRIVACY_FILE,
  MIGRATION_011,
  MIGRATION_013,
  MIGRATION_016,
  RUNBOOK_PHASE2,
];

const EXPECTED_LOCAL_CHECKS = [
  'hook_off_prompt_disclosure',
  'template_disclosure',
  'staging_config_default_disclosure',
  'launch_version_is_hook_off',
  'never_request_card_otp_password',
  'privacy_masking_exports',
  'sql_do_not_call_guards',
  'sql_callback_hours_guard',
  'sql_erase_contract',
  'flagged_baseline_documented',
];

const stripSqlComments = (sql) => sql.replace(/--.*$/gm, '');

function runCli(args = []) {
  return spawnSync(process.execPath, ['scripts/phase9-dpdp-check.mjs', ...args], {
    cwd: root,
    encoding: 'utf8',
  });
}

function withTempRoot(mutator) {
  const tempRoot = mkdtempSync(path.join(os.tmpdir(), 'phase9-dpdp-'));
  try {
    for (const rel of CHECKED_FILES) {
      const dest = path.join(tempRoot, rel);
      mkdirSync(path.dirname(dest), { recursive: true });
      writeFileSync(dest, read(rel), 'utf8');
    }
    if (mutator) mutator(tempRoot);
    const result = spawnSync(
      process.execPath,
      ['scripts/phase9-dpdp-check.mjs', '--json', '--root', tempRoot],
      { cwd: root, encoding: 'utf8' },
    );
    return result;
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
}

test('1. CLI --json reports every local DPDP check true while keeping the hosted gate blocked', () => {
  const result = runCli(['--json']);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const parsed = JSON.parse(result.stdout);

  assert.deepEqual(Object.keys(parsed), [
    'ok',
    'local_contract_checks',
    'hosted_walkthrough',
    'launch_disclosure_gate',
    'forbidden_literals_found',
  ]);
  assert.equal(parsed.ok, true);
  assert.deepEqual(Object.keys(parsed.local_contract_checks), EXPECTED_LOCAL_CHECKS);
  for (const name of EXPECTED_LOCAL_CHECKS) {
    assert.equal(parsed.local_contract_checks[name], true, `${name} must be true`);
  }
  assert.equal(parsed.hosted_walkthrough, 'pending_checkpoint');
  assert.equal(
    parsed.launch_disclosure_gate,
    'BLOCKED_PENDING_HOSTED_BASELINE_VERIFICATION',
  );
  assert.equal(parsed.forbidden_literals_found, 0);

  // Never claim hosted/provider compliance or emit secret/PII values.
  assert.ok(!/hosted_pass/i.test(result.stdout));
  assert.ok(!/compliant/i.test(result.stdout));
  assert.ok(!/\+9190000000/.test(result.stdout));
  assert.ok(!/@example\.invalid/.test(result.stdout));
  assert.ok(!/\bsk_[A-Za-z0-9_-]{10,}/.test(result.stdout));
  assert.ok(!/\bwhsec_[A-Za-z0-9]{10,}/.test(result.stdout));
  assert.ok(!/\bBearer\s+[A-Za-z0-9._-]{10,}/.test(result.stdout));
});

test('2. CLI human output reports the same honest gate and contains no file content', () => {
  const result = runCli();
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /launch_disclosure_gate: BLOCKED_PENDING_HOSTED_BASELINE_VERIFICATION/);
  assert.match(result.stdout, /hosted_walkthrough: pending_checkpoint/);
  assert.match(result.stdout, /forbidden_literals_found: 0/);
  assert.ok(!result.stdout.includes('Never ask for card numbers'), 'must not print prompt content');
  assert.ok(!result.stdout.includes(DISCLOSURE), 'must not print prompt content');
  assert.ok(!/hosted_pass/i.test(result.stdout));
  assert.ok(!/compliant/i.test(result.stdout));
});

test('3. CLI fails closed when local contract files are missing or weakened', () => {
  const empty = mkdtempSync(path.join(os.tmpdir(), 'phase9-dpdp-empty-'));
  try {
    const result = spawnSync(
      process.execPath,
      ['scripts/phase9-dpdp-check.mjs', '--json', '--root', empty],
      { cwd: root, encoding: 'utf8' },
    );
    assert.equal(result.status, 1);
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.ok, false);
    for (const name of EXPECTED_LOCAL_CHECKS) {
      assert.equal(parsed.local_contract_checks[name], false, `${name} must fail closed`);
    }
    assert.equal(parsed.hosted_walkthrough, 'pending_checkpoint');
    assert.equal(
      parsed.launch_disclosure_gate,
      'BLOCKED_PENDING_HOSTED_BASELINE_VERIFICATION',
    );
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }

  const cases = [
    {
      key: 'hook_off_prompt_disclosure',
      file: PROMPT_FILE,
      mutate: (text) => text.replaceAll(DISCLOSURE, ''),
    },
    {
      key: 'never_request_card_otp_password',
      file: PROMPT_FILE,
      mutate: (text) =>
        text.replace(
          /Never ask for card numbers, OTPs or passwords\.[^\n]*/,
          'Be helpful with callers.',
        ),
    },
    {
      key: 'privacy_masking_exports',
      file: PRIVACY_FILE,
      mutate: (text) => text.replace('export function maskTranscript(', 'function maskTranscript('),
    },
    {
      key: 'sql_do_not_call_guards',
      file: MIGRATION_011,
      mutate: (text) =>
        text.replace(
          'do_not_call = coalesce(c.do_not_call, false) or v_do_not_call',
          'do_not_call = coalesce(c.do_not_call, false)',
        ),
    },
    {
      key: 'sql_callback_hours_guard',
      file: MIGRATION_016,
      mutate: (text) => text.replaceAll('callback_open_at', 'callback_open_at_renamed'),
    },
    {
      key: 'sql_erase_contract',
      file: MIGRATION_013,
      mutate: (text) => text.replaceAll('erase_contact', 'erase_contact_renamed'),
    },
  ];

  for (const testCase of cases) {
    const result = withTempRoot((tempRoot) => {
      const dest = path.join(tempRoot, testCase.file);
      writeFileSync(dest, testCase.mutate(read(testCase.file)), 'utf8');
    });
    assert.equal(result.status, 1, `${testCase.key} mutation must exit 1`);
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.ok, false, `${testCase.key} mutation must set ok false`);
    assert.equal(
      parsed.local_contract_checks[testCase.key],
      false,
      `${testCase.key} mutation must fail its check`,
    );
    assert.ok(!/hosted_pass/i.test(result.stdout));
    assert.ok(!/compliant/i.test(result.stdout));
  }
});

test('4. Checker script source is Node-built-ins-only, offline, env-free and secret-free', () => {
  const script = read('scripts/phase9-dpdp-check.mjs');

  const imports = [...script.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
  assert.ok(imports.length > 0, 'script must have imports');
  for (const mod of imports) {
    assert.ok(mod.startsWith('node:'), `only Node built-in imports allowed, got ${mod}`);
  }
  assert.ok(imports.length <= 3, 'script imports only node:fs, node:path and node:url');

  assert.ok(!/fetch\s*\(/.test(script), 'no fetch');
  assert.ok(!/process\.env/.test(script), 'no process.env');
  assert.ok(!/Deno\.env/.test(script), 'no Deno.env');
  assert.ok(!/child_process/.test(script), 'no child_process');
  assert.ok(!/node:http|node:https|node:net|node:tls|node:dgram|node:dns/.test(script));
  assert.ok(!/https?:\/\//.test(script), 'no network URLs');
  assert.ok(!script.includes('.env.local'), 'no env-file reference');
  assert.ok(!/console\.log/.test(script), 'no console.log of file contents');
  assert.ok(!/readFileSync[^\n]*\)\s*;?\s*process\.stdout\.write/.test(script));
  assert.ok(!/\bsk_[A-Za-z0-9_-]{10,}/.test(script));
  assert.ok(!/\bwhsec_[A-Za-z0-9]{10,}/.test(script));
  assert.ok(!/\bBearer\s+[A-Za-z0-9._-]{10,}/.test(script));
  assert.ok(!/SUPABASE_SERVICE_ROLE_KEY\s*=/.test(script));
  assert.ok(!/hosted_pass/i.test(script));
  assert.ok(!/compliant/i.test(script));
});

test('5. Generated package, template, config and versions carry the disclosure and launch mapping', () => {
  const prompt = read(PROMPT_FILE);
  assert.ok(prompt.includes(DISCLOSURE), 'hook-off prompt must include AI+recording disclosure');
  assert.match(prompt, /Never ask for card numbers, OTPs or passwords\./i);
  assert.match(prompt, /politely stop them and do not repeat it/i);

  const template = read(TEMPLATE_FILE);
  assert.ok(template.includes('{{GREETING}}'), 'template must include {{GREETING}}');
  assert.ok(template.includes('{{GREETING_RULE}}'), 'template must include {{GREETING_RULE}}');
  assert.match(template, /Never ask for card numbers, OTPs or passwords\./i);

  const config = JSON.parse(read(STAGING_CONFIG_FILE));
  assert.equal(typeof config.greeting_default, 'string');
  assert.ok(
    config.greeting_default.includes(DISCLOSURE),
    'staging-config default greeting must include AI+recording disclosure',
  );

  const versions = JSON.parse(read(VERSIONS_FILE));
  assert.equal(versions.launch_version, 'v1-hook-off');
  const launch = versions.versions.find((entry) => entry.id === 'v1-hook-off');
  assert.ok(launch, 'v1-hook-off entry must exist');
  assert.equal(launch.is_launch, true);
  assert.ok(
    launch.instructions_file.endsWith('generated/agent-instructions-v1-hook-off.md'),
    'launch version must point at the generated hook-off prompt',
  );
  assert.ok(existsSync(path.join(root, launch.instructions_file)));
});

test('6. Flagged Phase 2 Nagaraj baseline remains documented and launch-blocking', () => {
  const runbook = read(RUNBOOK_PHASE2);
  assert.ok(runbook.includes('Nagaraj'));
  assert.ok(runbook.includes('No AI disclosure'));
  assert.ok(runbook.includes('No recording disclosure'));
  assert.ok(runbook.includes('app_version = 3'));
  assert.ok(runbook.includes('Deviations flagged'));
  assert.ok(runbook.includes('flagged for user/client sign-off before launch'));

  // Local checks must never treat the flagged hosted baseline as cleared.
  const result = runCli(['--json']);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.launch_disclosure_gate, 'BLOCKED_PENDING_HOSTED_BASELINE_VERIFICATION');
  assert.equal(parsed.hosted_walkthrough, 'pending_checkpoint');
});

test('7. maskCardLikeDigits masks 13-19 digit card runs preserving separators and leaves other runs unchanged', () => {
  assert.equal(maskCardLikeDigits('4111 1111 1111 1111'), '**** **** **** ****');
  assert.equal(maskCardLikeDigits('4111.1111.1111.1111'), '****.****.****.****');
  assert.equal(maskCardLikeDigits('4111-1111-1111-1111'), '****-****-****-****');
  assert.equal(maskCardLikeDigits('4111111111111'), '*************');
  assert.equal(maskCardLikeDigits('4111111111111111111'), '*******************');
  assert.equal(
    maskCardLikeDigits('Card 4111-1111-1111-1111 please'),
    'Card ****-****-****-**** please',
  );
  assert.equal(maskCardLikeDigits('spaces   4111 1111 1111 1111 end'), 'spaces   **** **** **** **** end');

  // 12-digit, 20-digit and short runs stay unchanged.
  assert.equal(maskCardLikeDigits('123456789012'), '123456789012');
  assert.equal(maskCardLikeDigits('12345678901234567890'), '12345678901234567890');
  assert.equal(maskCardLikeDigits('4111 1111'), '4111 1111');
  assert.equal(maskCardLikeDigits('12345'), '12345');
  assert.equal(maskCardLikeDigits(''), '');

  for (const value of [
    '4111 1111 1111 1111',
    '4111.1111.1111.1111',
    '4111-1111-1111-1111',
    '4111111111111',
    '4111111111111111111',
  ]) {
    const masked = maskCardLikeDigits(value);
    assert.ok(!/\d/.test(masked), `masked card output must contain no raw digits: ${masked}`);
  }
});

test('8. maskOtpLikeNumbers masks 4+ digits after OTP/pin/password-like words and preserves prefixes', () => {
  const maskedCases = [
    ['OTP is 482913', 'OTP is ******'],
    ['otp:1234', 'otp:****'],
    ['PIN 1234', 'PIN ****'],
    ['password = 1234', 'password = ****'],
    ['passcode-5678', 'passcode-****'],
    ['CVC 1234', 'CVC ****'],
    ['UPI PIN 4321', 'UPI PIN ****'],
    ['Otp Is 482913', 'Otp Is ******'],
    ['OTP NUMBER 987654', 'OTP NUMBER ******'],
    ['PassWord: 1234', 'PassWord: ****'],
    ['pin is 4321', 'pin is ****'],
    ['OTP=1234', 'OTP=****'],
    ['OTP/1234', 'OTP/****'],
  ];
  for (const [input, expected] of maskedCases) {
    assert.equal(maskOtpLikeNumbers(input), expected, input);
  }

  // Fewer than 4 digits after a keyword stays unchanged.
  assert.equal(maskOtpLikeNumbers('OTP 123'), 'OTP 123');
  assert.equal(maskOtpLikeNumbers('PIN 12'), 'PIN 12');
  assert.equal(maskOtpLikeNumbers('CVV 999'), 'CVV 999');

  // Digits not following an OTP/PIN-like keyword stay unchanged.
  assert.equal(maskOtpLikeNumbers('Call 987654 please'), 'Call 987654 please');
  assert.equal(maskOtpLikeNumbers('Ref 12345678'), 'Ref 12345678');

  const maskedOtp = maskOtpLikeNumbers('OTP is 482913');
  assert.ok(!maskedOtp.includes('482913'), 'masked OTP must not leak digits');
  const maskedPin = maskOtpLikeNumbers('UPI PIN 4321');
  assert.ok(!maskedPin.includes('4321'), 'masked PIN must not leak digits');
});

test('9. maskTranscriptText combines card and OTP masking with no raw synthetic digits left', () => {
  const input = 'OTP 482913 card 4111 1111 1111 1111 and PIN 7788 end';
  const masked = maskTranscriptText(input);
  assert.equal(masked, 'OTP ****** card **** **** **** **** and PIN **** end');
  for (const raw of ['482913', '4111 1111 1111 1111', '4111111111111111', '7788']) {
    assert.ok(!masked.includes(raw), `masked transcript must not contain ${raw}`);
  }
});

test('10. maskTranscript masks nested strings/arrays/objects when enabled, is pure and disabled passthrough', () => {
  const input = {
    turns: [
      {
        role: 'user',
        en: 'my card is 4111 1111 1111 1111',
        hi: 'OTP 482913',
        meta: { turns: 42, ok: true, missing: null },
      },
      ['PIN 7788', 'no sensitive digits here'],
    ],
    count: 3,
    flag: false,
    empty: null,
    nested: { deeper: { text: 'CVC 1234' } },
  };
  const snapshot = JSON.parse(JSON.stringify(input));

  const masked = maskTranscript(input, true);
  assert.notEqual(masked, input);
  assert.deepEqual(input, snapshot, 'maskTranscript must not mutate input');

  assert.deepEqual(Object.keys(masked), Object.keys(input));
  assert.equal(masked.turns[0].en, 'my card is **** **** **** ****');
  assert.equal(masked.turns[0].hi, 'OTP ******');
  assert.equal(masked.turns[0].meta.turns, 42);
  assert.equal(masked.turns[0].meta.ok, true);
  assert.equal(masked.turns[0].meta.missing, null);
  assert.equal(masked.turns[0].role, 'user');
  assert.equal(masked.turns[1][0], 'PIN ****');
  assert.equal(masked.turns[1][1], 'no sensitive digits here');
  assert.equal(masked.count, 3);
  assert.equal(masked.flag, false);
  assert.equal(masked.empty, null);
  assert.equal(masked.nested.deeper.text, 'CVC ****');

  const maskedJson = JSON.stringify(masked);
  for (const raw of [
    '4111 1111 1111 1111',
    '4111111111111111',
    '482913',
    '7788',
    '1234',
  ]) {
    assert.ok(!maskedJson.includes(raw), `masked output must not contain ${raw}`);
  }

  const disabled = maskTranscript(input, false);
  assert.strictEqual(disabled, input, 'disabled masking returns the same reference');
  assert.deepEqual(disabled, snapshot);

  // Non-container top-level values are preserved.
  const topString = 'card 4111 1111 1111 1111';
  assert.equal(maskTranscript(topString, true), topString);
  assert.equal(maskTranscript(42, true), 42);
  assert.equal(maskTranscript(null, true), null);
});

test('11. privacy.ts is erasable/pure and maskTranscript is wired into the inbound payload storage path', () => {
  const privacy = read(PRIVACY_FILE);
  assert.ok(!/from\s+['"]node:/.test(privacy));
  assert.ok(!/require\s*\(/.test(privacy));
  assert.ok(!/Deno\.env|process\.env/.test(privacy));
  assert.ok(!/fetch\s*\(/.test(privacy));
  assert.ok(!/https?:\/\//.test(privacy));

  for (const fn of ['maskCardLikeDigits', 'maskOtpLikeNumbers', 'maskTranscript', 'maskTranscriptText']) {
    assert.match(privacy, new RegExp(`export\\s+function\\s+${fn}\\s*\\(`));
  }

  const inbound = read('supabase/functions/_shared/inbound-payload.ts');
  assert.match(inbound, /import\s*\{[^}]*maskTranscript[^}]*\}\s*from\s*'\.\/privacy\.ts'/);
  assert.match(
    inbound,
    /const\s+transcript\s*=\s*maskTranscript\s*\(\s*payload\.interaction_transcript\s*\?\?\s*null\s*,\s*ctx\.maskPii\s*===\s*true\s*\)/,
  );
  assert.match(inbound, /\btranscript\s*,/, 'masked transcript must flow into the normalised envelope');
});

test('12. Phase 9 verification SQL is NOT A MIGRATION, rollback-only, DO-block wrapped and synthetic-only', () => {
  assert.ok(existsSync(path.join(root, VERIFICATION_SQL)), 'verification SQL must exist');
  assert.ok(!existsSync(path.join(root, 'supabase/migrations/phase9_dpdp_verification.sql')));
  assert.ok(VERIFICATION_SQL.startsWith('supabase/tests/'));

  const sql = read(VERIFICATION_SQL);
  assert.match(sql, /NOT A MIGRATION/i);
  assert.match(sql, /test-project-only/i);
  assert.match(sql, /synthetic-only/i);
  assert.match(sql, /migrations 001-024/i);
  assert.match(sql, /ROLLBACK/i);

  const cleaned = stripSqlComments(sql);
  const nonEmpty = cleaned
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  assert.equal(nonEmpty[0], 'begin;', 'first SQL statement must be begin;');
  assert.equal(nonEmpty[nonEmpty.length - 1], 'rollback;', 'last SQL statement must be rollback;');
  assert.equal((cleaned.match(/^\s*begin\s*;/gim) ?? []).length, 1, 'exactly one begin;');
  assert.equal((cleaned.match(/^\s*rollback\s*;/gim) ?? []).length, 1, 'exactly one rollback;');

  // Synthetic phones only (+9190000000xx).
  assert.ok(sql.includes('+9190000000'), 'must use synthetic +9190000000xx phones');
  const phones = sql.match(/\+[1-9][0-9]{7,14}/g) ?? [];
  assert.ok(phones.length > 0, 'expected synthetic phone literals');
  for (const phone of phones) {
    assert.ok(
      phone.startsWith('+9190000000'),
      `verification SQL phone literal must be synthetic +9190000000xx, got ${phone}`,
    );
  }

  // Fixed synthetic UUIDs only (00000000-0000-4000-8000-0000000009xx).
  const uuids =
    sql.match(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi) ?? [];
  assert.ok(uuids.length > 0, 'expected fixed synthetic UUIDs');
  for (const uuid of uuids) {
    assert.ok(
      uuid.toLowerCase().startsWith('00000000-0000-4000-8000-0000000009'),
      `verification SQL UUID literal must be a synthetic 9xx fixture, got ${uuid}`,
    );
  }

  // Synthetic emails only (@example.invalid).
  const emails = sql.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/g) ?? [];
  assert.ok(emails.length > 0, 'expected synthetic emails');
  for (const email of emails) {
    assert.ok(
      email.endsWith('@example.invalid'),
      `verification SQL email literal must be synthetic @example.invalid, got ${email}`,
    );
  }

  assert.ok(!/cron\.schedule/i.test(cleaned), 'verification SQL must not schedule cron jobs');
  assert.ok(!sql.includes('.env.local'), 'verification SQL must not reference env files');
  assert.ok(
    !sql.includes('SUPABASE_SERVICE_ROLE_KEY'),
    'verification SQL must not reference service-role env names',
  );
  assert.ok(!/\bsk_[A-Za-z0-9_-]{10,}/.test(sql), 'verification SQL must not contain sk_ literals');
  assert.ok(
    !/\bwhsec_[A-Za-z0-9]{10,}/.test(sql),
    'verification SQL must not contain whsec_ literals',
  );
  assert.ok(
    !/\bBearer\s+[A-Za-z0-9._-]{10,}/.test(sql),
    'verification SQL must not contain bearer token literals',
  );

  const passCount = (sql.match(/raise notice 'PASS:/g) || []).length;
  assert.ok(passCount >= 20, `expected many PASS notices, got ${passCount}`);
  assert.ok(
    (cleaned.match(/\bdo \$\$/gi) || []).length >= 6,
    'expected at least six DO blocks covering every verification section',
  );
});

test('13. Phase 9 verification SQL has zero bare DDL/DML lines outside DO blocks', () => {
  const noComments = stripSqlComments(read(VERIFICATION_SQL));
  const lines = noComments.split(/\r?\n/);
  const offenders = [];
  let inDo = false;
  const dmlRe = /^(insert|update|delete|create|alter|drop|grant|revoke|truncate|select)\b/i;
  const topRe = /^(begin|rollback)\s*;$/i;

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (trimmed === '') continue;

    if (!inDo) {
      if (/^do\s+\$\$/i.test(trimmed)) {
        inDo = true;
        continue;
      }
      if (topRe.test(trimmed)) continue;
      if (dmlRe.test(trimmed)) {
        offenders.push({ line: i + 1, text: trimmed });
      } else if (!/^do\s+\$/i.test(trimmed)) {
        offenders.push({ line: i + 1, text: trimmed });
      }
    } else if (/^\$\$\s*;$/i.test(trimmed) || /^end\s*\$\$\s*;$/i.test(trimmed)) {
      inDo = false;
    }
  }

  assert.equal(inDo, false, 'every DO block must be closed');
  assert.deepEqual(offenders, [], `unexpected top-level SQL lines: ${JSON.stringify(offenders)}`);
});

test('14. Phase 9 verification SQL proves callback hours, do-not-call, erasure, audit, no PII and rollback', () => {
  const sql = read(VERIFICATION_SQL);
  for (const marker of [
    'callback_auto_gate_open()',
    'callback_open_at',
    'callback hours',
    'callback_gate_incomplete',
    "contact_do_not_call",
    'do_not_call',
    'contact_not_callable',
    'claim_followup_call_now',
    'claim_due_callbacks',
    'last_error_code = \'do_not_call\'',
    'skipped_dnc',
    'erase_contact',
    'Contact erased',
    'contact_erase',
    'wallet_entries',
    'ledger sum',
    'PII',
    'leftover',
    'ROLLBACK',
  ]) {
    assert.ok(sql.includes(marker), `verification SQL must include ${marker}`);
  }

  // Every fixture write/assertion lives inside DO blocks; dynamic EXECUTE is
  // used for fixture inserts and updates.
  const executeCount = (sql.match(/\bexecute\s+\$q\$/gi) || []).length;
  assert.ok(executeCount >= 20, `expected dynamic EXECUTE fixture writes, got ${executeCount}`);
  assert.ok(
    sql.includes('Synthetic Phase 9 audit erase'),
    'verification SQL must use a synthetic audit reason',
  );
  assert.ok(
    sql.includes("a.after->'counts' = v_res->'counts'"),
    'verification SQL must assert audit counts match the returned counts',
  );
  assert.ok(
    sql.includes("v_res->>'audio' = 'remote_not_stored'"),
    'verification SQL must assert audio remote_not_stored',
  );
});

test('15. Phase 9 test adds no packages and package pins are unchanged', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.deepEqual(pkg.dependencies, {
    '@supabase/supabase-js': '2.120.1',
    next: '16.5.3',
    react: '19.3.1',
    'react-dom': '19.3.1',
  });
  assert.equal(pkg.devDependencies, undefined);

  // Test imports are Node built-ins plus the local erasable TS privacy module.
  const selfSource = read('tests/phase9-dpdp-contract.test.mjs');
  const imports = [...selfSource.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
  for (const mod of imports) {
    assert.ok(
      mod.startsWith('node:') || mod === '../supabase/functions/_shared/privacy.ts',
      `test must import only Node built-ins or local privacy.ts, got ${mod}`,
    );
  }
});
