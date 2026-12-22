/**
 * Phase 9 API surface hardening tests (API-01, SEC-03, SEC-04).
 *
 * Zero-dependency node:test coverage: manifest/group/auth counts, repository
 * CLI JSON output, pinned supabase-js imports, docs parity and hygiene,
 * browser bundle secret sweep (src always, out when present) and fail-closed
 * synthetic fixture trees. Negative fixtures use synthetic strings only and
 * assert matched values are never echoed.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  existsSync,
  readFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  API_SURFACE_MANIFEST,
  API_GROUPS,
  AUTH_MODELS,
  EXPECTED_GROUP_COUNTS,
  EXPECTED_AUTH_COUNTS,
  FORBIDDEN_BUNDLE_LITERALS,
  validateManifest,
  classifyViolations,
  validatePackagePins,
  scanBundleText,
  checkSourceEnvReaders,
  collectFunctionEntries,
  readImportedSources,
  auditScope,
} from '../scripts/phase9-api-surface-audit.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CLI_PATH = join(REPO_ROOT, 'scripts', 'phase9-api-surface-audit.mjs');
const DOC_PATH = join(REPO_ROOT, 'docs', 'phase9-api-surface.md');
const SCRIPT_PATH = join(REPO_ROOT, 'scripts', 'phase9-api-surface-audit.mjs');

function runCli(args = ['--json']) {
  const result = spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  return {
    status: result.status,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
  };
}

function makeTempDir(prefix = 'phase9-test-') {
  return mkdtempSync(join(tmpdir(), prefix));
}

const MIN_PACKAGE_JSON = {
  name: 'phase9-fixture',
  private: true,
  version: '0.0.0',
  scripts: {},
  dependencies: {
    next: '16.5.3',
    react: '19.3.1',
    'react-dom': '19.3.1',
    '@supabase/supabase-js': '2.120.1',
  },
};

const MIN_BROWSER_CONFIG_TEXT = [
  '// NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY only',
  'export function readFixtureConfig() {',
  '  const env = typeof process !== \'undefined\' ? process.env : {};',
  '  return { url: env.NEXT_PUBLIC_SUPABASE_URL, key: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY };',
  '}',
].join('\n');

const MIN_ENTRY_TEXT = [
  '// createSupabaseDashboardAuth authenticateDashboardRequest preflightResponse roles',
  "import { createClient } from 'npm:@supabase/supabase-js@2.120.1';",
  "export const marker = 'dashboard_idempotency_marker';",
].join('\n');

const MIN_MANIFEST_ENTRY = {
  name: 'alpha',
  group: 'Admin',
  auth: 'dashboard',
  roles: 'admin',
  idempotency: 'Synthetic state-guarded idempotency contract.',
  evidence: [
    { file: 'supabase/functions/alpha/index.ts', marker: 'dashboard_idempotency_marker' },
  ],
};

function createMinimalFixture() {
  const root = makeTempDir('phase9-min-');
  mkdirSync(join(root, 'supabase', 'functions', '_shared'), { recursive: true });
  mkdirSync(join(root, 'supabase', 'functions', 'alpha'), { recursive: true });
  writeFileSync(join(root, 'supabase', 'functions', 'alpha', 'index.ts'), MIN_ENTRY_TEXT, 'utf8');
  mkdirSync(join(root, 'src', 'lib'), { recursive: true });
  writeFileSync(join(root, 'src', 'lib', 'browser-config.mjs'), MIN_BROWSER_CONFIG_TEXT, 'utf8');
  writeFileSync(join(root, 'package.json'), JSON.stringify(MIN_PACKAGE_JSON), 'utf8');
  return root;
}

function createTempSrc(extraName, extraText) {
  const root = makeTempDir('phase9-src-');
  mkdirSync(join(root, 'lib'), { recursive: true });
  writeFileSync(join(root, 'lib', 'browser-config.mjs'), MIN_BROWSER_CONFIG_TEXT, 'utf8');
  if (extraName) {
    writeFileSync(join(root, extraName), extraText, 'utf8');
  }
  return root;
}

test('manifest defines exactly 52 unique functions across 11 groups with expected auth counts', () => {
  assert.equal(API_GROUPS.length, 11);
  assert.equal(API_SURFACE_MANIFEST.length, 52);
  const names = API_SURFACE_MANIFEST.map((entry) => entry.name);
  assert.equal(new Set(names).size, 52);
  for (const group of API_GROUPS) {
    const count = API_SURFACE_MANIFEST.filter((entry) => entry.group === group).length;
    assert.equal(count, EXPECTED_GROUP_COUNTS[group], `group count mismatch for ${group}`);
    assert.ok(count > 0, `group ${group} must be non-empty`);
  }
  for (const auth of AUTH_MODELS) {
    const count = API_SURFACE_MANIFEST.filter((entry) => entry.auth === auth).length;
    assert.equal(count, EXPECTED_AUTH_COUNTS[auth], `auth count mismatch for ${auth}`);
  }
  assert.equal(EXPECTED_AUTH_COUNTS.dashboard, 36);
  assert.equal(EXPECTED_AUTH_COUNTS.cron, 13);
  assert.equal(EXPECTED_AUTH_COUNTS.tool, 1);
  assert.equal(EXPECTED_AUTH_COUNTS.webhook, 1);
  assert.equal(EXPECTED_AUTH_COUNTS.public, 1);
  for (const entry of API_SURFACE_MANIFEST) {
    assert.ok(API_GROUPS.includes(entry.group), `invalid group for ${entry.name}`);
    assert.ok(AUTH_MODELS.includes(entry.auth), `invalid auth for ${entry.name}`);
    assert.equal(typeof entry.idempotency, 'string');
    assert.ok(entry.idempotency.trim().length > 0, `empty idempotency for ${entry.name}`);
    assert.ok(Array.isArray(entry.evidence) && entry.evidence.length > 0, `missing evidence for ${entry.name}`);
    for (const item of entry.evidence) {
      assert.ok(typeof item.file === 'string' && item.file.length > 0);
      assert.ok(typeof item.marker === 'string' && item.marker.length > 0);
    }
  }
  const validated = validateManifest();
  assert.equal(validated.ok, true);
  assert.deepEqual(validated.violations, []);
});

test('classifyViolations summarizes codes and unknown-safe entries', () => {
  const empty = classifyViolations([]);
  assert.equal(empty.ok, true);
  assert.equal(empty.count, 0);
  assert.deepEqual(empty.codes, []);
  const classified = classifyViolations([
    { code: 'b_code', function: 'alpha', message: 'm' },
    { code: 'a_code', message: 'm' },
    'c_code',
  ]);
  assert.equal(classified.ok, false);
  assert.equal(classified.count, 3);
  assert.deepEqual(classified.codes, ['a_code', 'b_code', 'c_code']);
  assert.deepEqual(classified.byFunction.alpha, ['b_code']);
});

test('repository audit CLI exits 0 with machine-readable JSON and exact counts', () => {
  const run = runCli(['--json']);
  assert.equal(run.status, 0, 'audit CLI must exit 0 against the repository');
  assert.equal(run.stderr.trim(), '');
  let json;
  try {
    json = JSON.parse(run.stdout);
  } catch {
    assert.fail('audit CLI output must be valid JSON');
  }
  assert.equal(json.ok, true);
  assert.equal(json.counts.total, 52);
  assert.deepEqual(json.counts.by_group, EXPECTED_GROUP_COUNTS);
  assert.deepEqual(json.counts.by_auth, EXPECTED_AUTH_COUNTS);
  assert.equal(json.functions.length, 52);
  assert.equal(json.violations.length, 0);
  assert.equal(json.package_pins_ok, true);
  assert.ok(json.src_files_scanned > 0);
  assert.ok(Array.isArray(json.bundle_violations));
  assert.deepEqual(json.bundle_violations, []);
  assert.equal(typeof json.out_checked, 'boolean');
  assert.equal(typeof json.out_status, 'string');
  assert.equal(typeof json.out_files_scanned, 'number');
  if (existsSync(join(REPO_ROOT, 'out'))) {
    assert.equal(json.out_checked, true);
    assert.equal(json.out_status, 'checked');
    assert.ok(json.out_files_scanned > 0);
  } else {
    assert.equal(json.out_checked, false);
    assert.equal(json.out_status, 'skipped_unverified');
    assert.equal(json.out_files_scanned, 0);
  }

  const manifestByName = new Map(API_SURFACE_MANIFEST.map((e) => [e.name, e]));
  for (const fn of json.functions) {
    const entry = manifestByName.get(fn.name);
    assert.ok(entry, `unexpected function ${fn.name}`);
    assert.equal(fn.group, entry.group);
    assert.equal(fn.auth, entry.auth);
    assert.equal(fn.idempotency, entry.idempotency);
  }

  assert.ok(!run.stdout.includes('+91'));
  assert.ok(!run.stdout.includes('sk_'));
  assert.ok(!run.stdout.includes('whsec_'));
  assert.ok(!/\bBearer\s+[A-Za-z0-9._-]{10,}/.test(run.stdout));
  assert.ok(!run.stdout.includes('.env.local'));
  assert.ok(!run.stdout.includes('normaliseBrowserConfig'));
});

test('every client-using entry imports the exact pinned supabase-js version and keep-warm is the only allowlist entry', () => {
  const noImport = [];
  for (const entry of API_SURFACE_MANIFEST) {
    const treeEntry = collectFunctionEntries(REPO_ROOT).entries.find((e) => e.name === entry.name);
    assert.ok(treeEntry, `missing function directory ${entry.name}`);
    const closure = readImportedSources(REPO_ROOT, treeEntry.entryPath, entry.name);
    assert.equal(closure.violations.length, 0, `closure violations for ${entry.name}`);
    const entryText = closure.files.get(resolve(treeEntry.entryPath)) || '';
    if (entry.name === 'keep-warm') {
      assert.ok(!entryText.includes('@supabase/supabase-js'));
      noImport.push(entry.name);
    } else {
      assert.ok(
        entryText.includes("npm:@supabase/supabase-js@2.120.1"),
        `missing pinned supabase-js import in ${entry.name}`,
      );
    }
    for (const item of entry.evidence) {
      const evidenceText = closure.files.get(resolve(REPO_ROOT, item.file));
      assert.ok(typeof evidenceText === 'string', `evidence file not in closure for ${entry.name}`);
      assert.ok(evidenceText.includes(item.marker), `evidence marker missing for ${entry.name}`);
    }
    const re = /@supabase\/supabase-js(?:@[A-Za-z0-9._-]+)?/g;
    for (const text of closure.files.values()) {
      let m;
      while ((m = re.exec(text)) !== null) {
        assert.equal(m[0], '@supabase/supabase-js@2.120.1');
        assert.equal(text.slice(m.index - 4, m.index), 'npm:');
      }
    }
  }
  assert.deepEqual(noImport, ['keep-warm']);
});

test('repository audit scope passes auth, evidence, package and env-reader checks', () => {
  const result = auditScope({ root: REPO_ROOT });
  assert.equal(result.ok, true, `unexpected repository audit violations: ${classifyViolations(result.violations).codes.join(',')}`);
  assert.equal(result.package_pins_ok, true);
  assert.deepEqual(result.violations, []);
  assert.deepEqual(result.bundle_violations, []);
  const env = checkSourceEnvReaders(join(REPO_ROOT, 'src'));
  assert.equal(env.ok, true);
});

test('audit script is zero-dependency, uses Node built-ins only and contains no network/env-file/console patterns', () => {
  const source = readFileSync(SCRIPT_PATH, 'utf8');
  const specifiers = [];
  const importRe = /from\s+['"]([^'"]+)['"]/g;
  let m;
  while ((m = importRe.exec(source)) !== null) specifiers.push(m[1]);
  assert.ok(specifiers.length > 0);
  for (const spec of specifiers) {
    assert.ok(spec.startsWith('node:'), `non-built-in import in audit script: ${spec}`);
  }
  assert.ok(!/\brequire\s*\(/.test(source));
  assert.ok(!/\bchild_process\b/.test(source));
  assert.ok(!/\bnode:(?:http|https|net)\b/.test(source));
  assert.ok(!/\bfetch\b/.test(source));
  assert.ok(!/\bXMLHttpRequest\b/.test(source));
  assert.ok(!/\bWebSocket\b/.test(source));
  assert.ok(!/\bprocess\.env\b/.test(source));
  assert.ok(!/\bDeno\.env\b/.test(source));
  assert.ok(!/\bimport\.meta\.env\b/.test(source));
  assert.ok(!/\.env\.local/.test(source));
  assert.ok(!/\bconsole\./.test(source));
  assert.ok(!/\beval\s*\(/.test(source));
  assert.ok(!/\bnew\s+Function\b/.test(source));
  assert.ok(Array.isArray(FORBIDDEN_BUNDLE_LITERALS));
  assert.equal(FORBIDDEN_BUNDLE_LITERALS.length, 14);
});

test('documentation covers all groups, all 52 functions and matches manifest row-for-row', () => {
  const doc = readFileSync(DOC_PATH, 'utf8');
  assert.ok(doc.includes('# Phase 9 API Surface & Hardening Contract'));
  assert.ok(doc.includes('API-01'));

  const lines = doc.split(/\r?\n/);
  const groupSummary = new Map();
  const functionRows = new Map();
  for (const line of lines) {
    if (!line.startsWith('|')) continue;
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    if (cells.length < 3) continue;
    if (API_GROUPS.includes(cells[0]) && /^\d+$/.test(cells[cells.length - 1])) {
      groupSummary.set(cells[0], Number(cells[cells.length - 1]));
    }
    if (/^`[a-z0-9-]+`$/.test(cells[0]) && cells.length === 5 && API_GROUPS.includes(cells[1])) {
      const name = cells[0].slice(1, -1);
      assert.ok(!functionRows.has(name), `duplicate doc row for ${name}`);
      functionRows.set(name, {
        name,
        group: cells[1],
        authCell: cells[2],
        idempotency: cells[3],
        source: cells[4],
      });
    }
  }

  for (const group of API_GROUPS) {
    assert.equal(groupSummary.get(group), EXPECTED_GROUP_COUNTS[group], `group summary mismatch for ${group}`);
  }
  assert.equal(functionRows.size, 52);
  for (const entry of API_SURFACE_MANIFEST) {
    const row = functionRows.get(entry.name);
    assert.ok(row, `missing doc row for ${entry.name}`);
    assert.equal(row.group, entry.group, `doc group mismatch for ${entry.name}`);
    const auth = row.authCell.split(' ')[0];
    assert.equal(auth, entry.auth, `doc auth mismatch for ${entry.name}`);
    assert.ok(row.authCell.includes(entry.roles), `doc roles missing for ${entry.name}`);
    assert.equal(row.idempotency, entry.idempotency, `doc idempotency mismatch for ${entry.name}`);
    assert.equal(row.source, '`supabase/functions/' + entry.name + '/index.ts`');
  }
});

test('documentation records section-14 adaptations, constraints, models and hybrid hygiene', () => {
  const doc = readFileSync(DOC_PATH, 'utf8');
  for (const required of [
    'contacts-merge',
    'tickets-create',
    'ticket-events',
    'export-calls',
    'tool-create-ticket',
    'caller-context',
    'report-sla',
  ]) {
    assert.ok(doc.includes(required), `missing section-14 mapping name ${required}`);
  }
  const lines = doc.split(/\r?\n/);
  const lineWith = (text) => lines.find((line) => line.includes(text)) || '';
  assert.ok(lineWith('contacts-merge').includes('not a separate endpoint'));
  assert.ok(lineWith('tickets-create').includes('tickets-update'));
  assert.ok(lineWith('export-calls').includes('no server CSV endpoint'));
  const liveMappingLine =
    lines.find((line) => line.includes('`tool-create-ticket` and `caller-context`')) || '';
  assert.ok(liveMappingLine.includes('routes on the single `live-call` entry'));
  assert.ok(liveMappingLine.includes('caller-context'));
  assert.ok(lineWith('report-sla').includes('ticket-sla'));

  for (const term of [
    '--no-verify-jwt',
    'Bearer',
    'createSupabaseDashboardAuth',
    'authenticateDashboardRequest',
    'cron',
    'tool',
    'webhook',
    'public',
    '2.120.1',
    'zero new packages',
    'zero devDependencies',
    '001',
    '023',
    'Phase 8 owns',
    'NEXT_PUBLIC_SUPABASE_URL',
    'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
    'src/lib/browser-config.mjs',
    'skipped_unverified',
  ]) {
    assert.ok(doc.includes(term), `documentation missing required term ${term}`);
  }

  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(doc));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(doc));
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(doc));
  assert.ok(!/\b(TBD|TODO)\b/i.test(doc));
  for (const phone of doc.match(/\+91\d{8,}/g) || []) {
    assert.ok(/^\+9190000000(\d{2}|xx)$/.test(phone), 'documentation contains a non-synthetic phone-like value');
  }
  for (const line of lines) {
    if (line.includes('.env.local')) {
      assert.ok(!/\b(read|cat|Get-Content|open)\b/i.test(line), 'documentation contains an .env.local access instruction');
    }
  }
  assert.ok(!/(provider|phone)[^.\n]{0,80}\b(passed|verified|green)\b/i.test(doc));
});

test('package pin validation passes exact pins and fails closed on drift', () => {
  const valid = JSON.stringify(MIN_PACKAGE_JSON);
  assert.equal(validatePackagePins(valid).ok, true);
  assert.equal(validatePackagePins('{').ok, false);

  const wrongVersion = JSON.parse(valid);
  wrongVersion.dependencies['@supabase/supabase-js'] = '2.121.0';
  const wrongVersionResult = validatePackagePins(JSON.stringify(wrongVersion));
  assert.equal(wrongVersionResult.ok, false);
  assert.ok(wrongVersionResult.violations.some((v) => v.code === 'package_wrong_version'));

  const extraDep = JSON.parse(valid);
  extraDep.dependencies.lodash = '4.17.21';
  const extraDepResult = validatePackagePins(JSON.stringify(extraDep));
  assert.equal(extraDepResult.ok, false);
  assert.ok(extraDepResult.violations.some((v) => v.code === 'package_extra_dependency'));

  const devDependencies = JSON.parse(valid);
  devDependencies.devDependencies = { vitest: '1.0.0' };
  const devResult = validatePackagePins(JSON.stringify(devDependencies));
  assert.equal(devResult.ok, false);
  assert.ok(devResult.violations.some((v) => v.code === 'package_dev_dependencies_forbidden'));

  const extraKey = JSON.parse(valid);
  extraKey.engines = { node: '>=22' };
  const extraKeyResult = validatePackagePins(JSON.stringify(extraKey));
  assert.equal(extraKeyResult.ok, false);
  assert.ok(extraKeyResult.violations.some((v) => v.code === 'package_extra_key'));
});

test('bundle text scanner detects every forbidden literal class and never echoes matched text', () => {
  for (const literal of FORBIDDEN_BUNDLE_LITERALS) {
    const codes = scanBundleText(`const value = "${literal}";`);
    assert.ok(codes.length > 0, `forbidden literal class was not detected`);
    const joined = codes.join(' ');
    assert.ok(!joined.includes(literal), 'violation code must not echo matched text');
  }
  const skFixture = ['sk_', 'ABCDEFGHIJ1234'].join('');
  const skCodes = scanBundleText(`const k = "${skFixture}";`);
  assert.ok(skCodes.includes('bundle_secret_pattern_sk'));
  assert.ok(!skCodes.join(' ').includes(skFixture));

  const whsecFixture = ['whsec_', 'ABCDEFGHIJ1234'].join('');
  const whsecCodes = scanBundleText(`const k = "${whsecFixture}";`);
  assert.ok(whsecCodes.includes('bundle_secret_pattern_whsec'));
  assert.ok(!whsecCodes.join(' ').includes(whsecFixture));

  const extraEnvCodes = scanBundleText('const e = NEXT_PUBLIC_FOO_BAR;');
  assert.ok(extraEnvCodes.includes('bundle_forbidden_public_env'));
  assert.ok(!extraEnvCodes.join(' ').includes('NEXT_PUBLIC_FOO_BAR'));

  const allowedCodes = scanBundleText(
    'NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  );
  assert.deepEqual(allowedCodes, []);
});

test('bundle sweep fails closed on a synthetic src tree without echoing forbidden values', () => {
  const srcRoot = createTempSrc();
  const absentOut = join(makeTempDir('phase9-out-'), 'missing');
  const skFixture = ['sk_', 'QWERTYUIOP12345'].join('');
  const whsecFixture = ['whsec_', 'QWERTYUIOP12345'].join('');
  const fixtureText = [
    ...FORBIDDEN_BUNDLE_LITERALS,
    skFixture,
    whsecFixture,
  ].join('\n');
  writeFileSync(join(srcRoot, 'leak.txt'), fixtureText, 'utf8');
  try {
    const run = runCli(['--json', '--src-root', srcRoot, '--out-dir', absentOut]);
    assert.notEqual(run.status, 0);
    const json = JSON.parse(run.stdout);
    assert.equal(json.ok, false);
    assert.equal(json.out_checked, false);
    assert.equal(json.out_status, 'skipped_unverified');
    const expectedCodes = scanBundleText(fixtureText);
    for (const code of expectedCodes) {
      assert.ok(json.bundle_violations.includes(code), `missing bundle violation code ${code}`);
    }
    for (const literal of FORBIDDEN_BUNDLE_LITERALS) {
      assert.ok(!run.stdout.includes(literal));
      assert.ok(!run.stderr.includes(literal));
    }
    for (const synthetic of [skFixture, whsecFixture]) {
      assert.ok(!run.stdout.includes(synthetic));
      assert.ok(!run.stderr.includes(synthetic));
    }
    assert.ok(!run.stdout.includes('leak.txt content echo marker'));
  } finally {
    rmSync(srcRoot, { recursive: true, force: true });
  }
});

test('bundle sweep fails closed on extra NEXT_PUBLIC name and outside env reader', () => {
  const srcExtra = createTempSrc('env.txt', 'NEXT_PUBLIC_FOO_BAR');
  const absentOut = join(makeTempDir('phase9-out-'), 'missing');
  try {
    const run = runCli(['--json', '--src-root', srcExtra, '--out-dir', absentOut]);
    assert.notEqual(run.status, 0);
    const json = JSON.parse(run.stdout);
    assert.equal(json.ok, false);
    assert.ok(json.bundle_violations.includes('bundle_forbidden_public_env'));
    assert.ok(!run.stdout.includes('NEXT_PUBLIC_FOO_BAR'));
    assert.ok(!run.stderr.includes('NEXT_PUBLIC_FOO_BAR'));
  } finally {
    rmSync(srcExtra, { recursive: true, force: true });
  }

  const srcReader = createTempSrc(
    'reader.mjs',
    '// SYNTHETIC_READER_MARKER\nexport const value = process.env.SUPABASE_URL;\n',
  );
  try {
    const run = runCli(['--json', '--src-root', srcReader, '--out-dir', absentOut]);
    assert.notEqual(run.status, 0);
    const json = JSON.parse(run.stdout);
    assert.equal(json.ok, false);
    assert.ok(json.bundle_violations.includes('env_reader_outside_browser_config'));
    assert.ok(json.violations.some((v) => v.code === 'env_reader_outside_browser_config'));
    assert.ok(!run.stdout.includes('SYNTHETIC_READER_MARKER'));
    assert.ok(!run.stderr.includes('SYNTHETIC_READER_MARKER'));
    const direct = checkSourceEnvReaders(srcReader);
    assert.equal(direct.ok, false);
    assert.ok(direct.violations.some((v) => v.code === 'env_reader_outside_browser_config'));
  } finally {
    rmSync(srcReader, { recursive: true, force: true });
  }
});

test('bundle sweep scans a synthetic out tree when present and fails closed on secrets there', () => {
  const srcRoot = createTempSrc();
  const outRoot = makeTempDir('phase9-out-');
  const fixture = ['sk_', 'SYNTHETICOUT12345'].join('');
  writeFileSync(join(outRoot, 'app.js'), `const key = "${fixture}";`, 'utf8');
  try {
    const run = runCli(['--json', '--src-root', srcRoot, '--out-dir', outRoot]);
    assert.notEqual(run.status, 0);
    const json = JSON.parse(run.stdout);
    assert.equal(json.ok, false);
    assert.equal(json.out_checked, true);
    assert.equal(json.out_status, 'checked');
    assert.ok(json.out_files_scanned >= 1);
    assert.ok(json.bundle_violations.includes('bundle_secret_pattern_sk'));
    assert.ok(!run.stdout.includes(fixture));
    assert.ok(!run.stderr.includes(fixture));
  } finally {
    rmSync(srcRoot, { recursive: true, force: true });
    rmSync(outRoot, { recursive: true, force: true });
  }
});

test('absent out directory is reported skipped_unverified and never as clean', () => {
  const absentOut = join(makeTempDir('phase9-out-'), 'missing');
  try {
    const run = runCli(['--json', '--out-dir', absentOut]);
    assert.equal(run.status, 0);
    const json = JSON.parse(run.stdout);
    assert.equal(json.ok, true);
    assert.equal(json.out_checked, false);
    assert.equal(json.out_status, 'skipped_unverified');
    assert.equal(json.out_files_scanned, 0);
  } finally {
    rmSync(dirname(absentOut), { recursive: true, force: true });
  }
});

test('package drift fails the CLI closed through --package-json', () => {
  const tempDir = makeTempDir('phase9-pkg-');
  const pkgPath = join(tempDir, 'package.json');
  const drifted = JSON.parse(JSON.stringify(MIN_PACKAGE_JSON));
  drifted.devDependencies = { vitest: '1.0.0' };
  writeFileSync(pkgPath, JSON.stringify(drifted), 'utf8');
  const absentOut = join(tempDir, 'missing');
  try {
    const run = runCli(['--json', '--package-json', pkgPath, '--out-dir', absentOut]);
    assert.notEqual(run.status, 0);
    const json = JSON.parse(run.stdout);
    assert.equal(json.ok, false);
    assert.equal(json.package_pins_ok, false);
    assert.ok(json.violations.some((v) => v.code === 'package_dev_dependencies_forbidden'));
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test('synthetic manifest fixture tree passes baseline then fails closed on missing and extra functions', () => {
  const root = createMinimalFixture();
  const manifest = [structuredClone(MIN_MANIFEST_ENTRY)];
  try {
    const baseline = auditScope({ root, manifest, enforceSurface: false });
    assert.equal(baseline.ok, true, `baseline fixture failed: ${classifyViolations(baseline.violations).codes.join(',')}`);

    rmSync(join(root, 'supabase', 'functions', 'alpha'), { recursive: true, force: true });
    const missing = auditScope({ root, manifest, enforceSurface: false });
    assert.equal(missing.ok, false);
    assert.ok(missing.violations.some((v) => v.code === 'missing_function' && v.function === 'alpha'));

    mkdirSync(join(root, 'supabase', 'functions', 'alpha'), { recursive: true });
    writeFileSync(join(root, 'supabase', 'functions', 'alpha', 'index.ts'), MIN_ENTRY_TEXT, 'utf8');
    mkdirSync(join(root, 'supabase', 'functions', 'beta'), { recursive: true });
    writeFileSync(join(root, 'supabase', 'functions', 'beta', 'index.ts'), MIN_ENTRY_TEXT, 'utf8');
    const extra = auditScope({ root, manifest, enforceSurface: false });
    assert.equal(extra.ok, false);
    assert.ok(extra.violations.some((v) => v.code === 'unknown_function' && v.function === 'beta'));

    rmSync(join(root, 'supabase', 'functions', 'beta', 'index.ts'));
    const dirNoIndex = auditScope({ root, manifest, enforceSurface: false });
    assert.equal(dirNoIndex.ok, false);
    assert.ok(dirNoIndex.violations.some((v) => v.code === 'function_dir_missing_index' && v.function === 'beta'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('synthetic manifest failure modes: wrong group/auth/idempotency, duplicate, missing auth and evidence', () => {
  const base = [structuredClone(MIN_MANIFEST_ENTRY)];

  const wrongGroup = structuredClone(base);
  wrongGroup[0].group = 'UnknownGroup';
  const wrongGroupValidation = validateManifest(wrongGroup, { enforceSurface: false });
  assert.equal(wrongGroupValidation.ok, false);
  assert.ok(wrongGroupValidation.violations.some((v) => v.code === 'unknown_group'));

  const wrongAuth = structuredClone(base);
  wrongAuth[0].auth = 'magic';
  const wrongAuthValidation = validateManifest(wrongAuth, { enforceSurface: false });
  assert.equal(wrongAuthValidation.ok, false);
  assert.ok(wrongAuthValidation.violations.some((v) => v.code === 'unknown_auth_model'));

  const missingIdempotency = structuredClone(base);
  missingIdempotency[0].idempotency = '';
  const missingIdempotencyValidation = validateManifest(missingIdempotency, { enforceSurface: false });
  assert.equal(missingIdempotencyValidation.ok, false);
  assert.ok(missingIdempotencyValidation.violations.some((v) => v.code === 'missing_idempotency_contract'));

  const duplicate = [structuredClone(MIN_MANIFEST_ENTRY), structuredClone(MIN_MANIFEST_ENTRY)];
  const duplicateValidation = validateManifest(duplicate, { enforceSurface: false });
  assert.equal(duplicateValidation.ok, false);
  assert.ok(duplicateValidation.violations.some((v) => v.code === 'duplicate_function_name'));

  const root = createMinimalFixture();
  try {
    const manifest = [structuredClone(MIN_MANIFEST_ENTRY)];
    writeFileSync(
      join(root, 'supabase', 'functions', 'alpha', 'index.ts'),
      [
        '// createSupabaseDashboardAuth preflightResponse roles',
        "import { createClient } from 'npm:@supabase/supabase-js@2.120.1';",
        "export const marker = 'dashboard_idempotency_marker';",
      ].join('\n'),
      'utf8',
    );
    const missingAuth = auditScope({ root, manifest, enforceSurface: false });
    assert.equal(missingAuth.ok, false);
    assert.ok(missingAuth.violations.some((v) => v.code === 'missing_dashboard_auth_marker'));

    writeFileSync(
      join(root, 'supabase', 'functions', 'alpha', 'index.ts'),
      [
        '// createSupabaseDashboardAuth authenticateDashboardRequest preflightResponse roles',
        "import { createClient } from 'npm:@supabase/supabase-js@2.120.1';",
        "export const other = 'no_match_here';",
      ].join('\n'),
      'utf8',
    );
    const missingEvidence = auditScope({ root, manifest, enforceSurface: false });
    assert.equal(missingEvidence.ok, false);
    assert.ok(missingEvidence.violations.some((v) => v.code === 'missing_idempotency_evidence'));

    writeFileSync(
      join(root, 'supabase', 'functions', 'alpha', 'index.ts'),
      [
        '// createSupabaseDashboardAuth authenticateDashboardRequest preflightResponse roles',
        "import { createClient } from 'npm:@supabase/supabase-js@2.120.0';",
        "export const marker = 'dashboard_idempotency_marker';",
      ].join('\n'),
      'utf8',
    );
    const unpinned = auditScope({ root, manifest, enforceSurface: false });
    assert.equal(unpinned.ok, false);
    assert.ok(unpinned.violations.some((v) => v.code === 'missing_pinned_supabase_import'));
    assert.ok(unpinned.violations.some((v) => v.code === 'unpinned_supabase_import'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('synthetic manifest evidence must exist in the entry source closure', () => {
  const root = createMinimalFixture();
  const manifest = [structuredClone(MIN_MANIFEST_ENTRY)];
  manifest[0].evidence = [
    { file: 'supabase/functions/_shared/not-imported.ts', marker: 'anything' },
  ];
  writeFileSync(
    join(root, 'supabase', 'functions', '_shared', 'not-imported.ts'),
    "export const marker = 'anything';",
    'utf8',
  );
  try {
    const result = auditScope({ root, manifest, enforceSurface: false });
    assert.equal(result.ok, false);
    assert.ok(result.violations.some((v) => v.code === 'evidence_file_not_in_closure'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
