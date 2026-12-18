// Zero-dependency tests for the confirmed-only staging knowledge block
// generator (Phase 2, Plan 02-01: AGENT-03, AGENT-06, AGENT-07, AGENT-08, AGENT-12).
// Run with: node --test tests/phase2-knowledge-block.test.mjs
//
// Uses only node:test, node:assert/strict and Node built-ins, imports the
// erasable TypeScript modules directly, and needs no network or database.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  buildKnowledgeBlock,
  formatPhoneSpoken,
} from '../supabase/functions/_shared/knowledge-block.ts';
import { composeKnowledgeOutputs } from '../scripts/build-staging-agent.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');
const readJson = (rel) => JSON.parse(read(rel));
const clone = (value) => JSON.parse(JSON.stringify(value));
const resolveFromRoot = (relOrAbs) =>
  path.isAbsolute(relOrAbs) ? relOrAbs : path.join(root, relOrAbs);

const EXAMPLE_SNAPSHOT = 'supabase/staging/staging-data.example.json';
const GENERATED_DIR = 'supabase/agent/staging/generated';
const GENERATED_FILES = {
  block: `${GENERATED_DIR}/knowledge-block-v1.md`,
  preview: `${GENERATED_DIR}/knowledge-preview.md`,
  manifest: `${GENERATED_DIR}/knowledge-manifest.json`,
};
const EXAMPLE_ROWS = readJson(EXAMPLE_SNAPSHOT);
const PENDING_WARNINGS = [
  'NO_CONFIRMED_BRANCHES',
  'NO_CONFIRMED_PRICES',
  'NO_WIRE_NOTES_CONFIRMED',
  'HOURS_NOT_ENTERED',
  'TRANSFER_OFF',
];

const clean = (value) =>
  String(value ?? '')
    .replace(
      /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();

const catalogLabel = (row) =>
  [clean(row.brand), clean(row.series)].filter(Boolean).join(' ') || 'Unnamed catalog row';
const branchLabel = (row) => clean(row.name) || clean(row.code) || 'Unnamed branch';

function expectedExcluded(rows) {
  const expected = [];
  const branches = Array.isArray(rows.branches) ? rows.branches : [];
  const catalog = Array.isArray(rows.catalog_items) ? rows.catalog_items : [];
  for (const branch of branches) {
    if (branch.needs_confirmation !== false) {
      expected.push(`branch|${branchLabel(branch)}|needs_confirmation`);
    } else if (branch.active === false) {
      expected.push(`branch|${branchLabel(branch)}|inactive`);
    }
  }
  for (const row of catalog) {
    const label = catalogLabel(row);
    if (row.needs_confirmation !== false) {
      expected.push(`catalog|${label}|needs_confirmation`);
      continue;
    }
    if (row.active === false) {
      expected.push(`catalog|${label}|inactive`);
      continue;
    }
    if (clean(row.category) === 'wires') {
      const hasPrice = row.price !== null && row.price !== undefined && row.price !== '';
      if (hasPrice || clean(row.price_unit) !== '') {
        expected.push(`catalog|${label}|wire_never_priced`);
      }
      continue;
    }
    const priceMissing =
      row.price === null ||
      row.price === undefined ||
      row.price === '' ||
      !Number.isFinite(Number(row.price));
    if (priceMissing) {
      expected.push(`catalog|${label}|price_missing`);
    } else if (clean(row.price_unit) === '') {
      expected.push(`catalog|${label}|price_unit_missing`);
    }
  }
  return expected.sort();
}

const actualExcluded = (result) =>
  result.excluded.map((entry) => `${entry.type}|${entry.label}|${entry.reason}`).sort();

function recordedManifest() {
  return readJson(GENERATED_FILES.manifest);
}

function recordedSnapshot() {
  const manifest = recordedManifest();
  return {
    manifest,
    snapshotPath: manifest.knowledge_source,
    snapshot: JSON.parse(readFileSync(resolveFromRoot(manifest.knowledge_source), 'utf8')),
  };
}

// ---------------------------------------------------------------------------
// Task 1: tracer slice - example snapshot -> generator -> block, preview, manifest
// ---------------------------------------------------------------------------

test('formatPhoneSpoken returns the digits separated by single spaces without inventing a digit', () => {
  assert.equal(formatPhoneSpoken('+919032510011'), '9 1 9 0 3 2 5 1 0 0 1 1');
  assert.equal(formatPhoneSpoken('+911234567890'), '9 1 1 2 3 4 5 6 7 8 9 0');
  assert.equal(formatPhoneSpoken(''), '');
});

test('knowledge-block.ts exports the builder, uses erasable TypeScript only and has no env reads, Node imports or network', () => {
  const source = read('supabase/functions/_shared/knowledge-block.ts');
  assert.match(source, /export function buildKnowledgeBlock\(/);
  assert.match(source, /export function formatPhoneSpoken\(/);
  assert.ok(!/process\.env|Deno\.env/.test(source), 'must not read env vars');
  assert.ok(!/\benum\s+[A-Za-z_]|\bnamespace\s+[A-Za-z_]/.test(source), 'must stay erasable TypeScript');
  assert.ok(!/from\s+['"]node:/.test(source), 'must not import Node built-ins');
  assert.ok(!/\bfetch\s*\(/.test(source), 'must not call the network');
  assert.ok(!/\brequire\s*\(/.test(source), 'must not use require');
});

test('example snapshot produces the honest pending-client knowledge block with all five warnings and no seeded details', () => {
  const result = buildKnowledgeBlock(EXAMPLE_ROWS);
  assert.equal(result.confirmed_only, true);
  assert.equal(result.catalog_version, 1);
  for (const warning of PENDING_WARNINGS) {
    assert.ok(result.warnings.includes(warning), `missing warning ${warning}`);
  }

  // Fixed section order.
  const headings = result.text
    .split('\n')
    .filter((line) => line.startsWith('## '))
    .map((line) => line.slice(3));
  assert.deepEqual(headings, [
    'BRANCHES',
    'SWITCHES AND PRICES',
    'WIRES',
    'OPENING HOURS',
    'TRANSFER',
    'NOT IN THIS BLOCK',
  ]);

  // Explicit honest sentences in every pending section.
  assert.match(result.text, /No confirmed branch details are in this block/i);
  assert.match(result.text, /No confirmed prices with a confirmed unit are in this block/i);
  assert.match(result.text, /No confirmed wire details are in this block/i);
  assert.match(result.text, /Opening hours have not been entered/i);
  assert.match(result.text, /Transfers are OFF/i);
  assert.match(result.text, /never guess/i);
  assert.match(result.text, /team will confirm/i);
  assert.match(result.text, /product_followup/i);

  // Nothing unconfirmed leaks into the spoken block.
  for (const forbidden of [
    '9032510011',
    '9030510011',
    '9949281001',
    'Opposite the head office',
    'Beside HDFC Bank',
    'HDFC',
    'Electrical goods',
    '₹',
    'Finolex',
    'Polycab',
    'Vijaya',
    'Etira',
    'Silver is not recommended',
    'Legrand',
    'Schneider',
    'Anchor',
    'Zencelo',
    '220',
  ]) {
    assert.ok(!result.text.includes(forbidden), `example block must not contain ${forbidden}`);
  }
});

test('example snapshot preview and manifest list 4 excluded branches and 18 excluded catalog rows as needs_confirmation with the five pending warning codes', () => {
  const result = buildKnowledgeBlock(EXAMPLE_ROWS);
  const manifest = recordedManifest();

  const branchExcluded = result.excluded.filter((entry) => entry.type === 'branch');
  const catalogExcluded = result.excluded.filter((entry) => entry.type === 'catalog');
  assert.equal(branchExcluded.length, 4);
  assert.equal(catalogExcluded.length, 18);
  assert.ok(branchExcluded.every((entry) => entry.reason === 'needs_confirmation'));
  assert.ok(catalogExcluded.every((entry) => entry.reason === 'needs_confirmation'));

  assert.match(result.preview, /^## Included$/m);
  assert.match(result.preview, /^## Excluded$/m);
  for (const entry of result.excluded) {
    assert.ok(result.preview.includes(entry.ref), `preview must list excluded ref ${entry.ref}`);
    assert.ok(result.preview.includes(entry.reason), `preview must show reason ${entry.reason}`);
  }
  for (const warning of PENDING_WARNINGS) {
    assert.ok(result.preview.includes(warning), `preview must list warning ${warning}`);
    assert.ok(manifest.warnings.includes(warning), `manifest must list warning ${warning}`);
  }

  // Manifest lists every excluded row from the example snapshot.
  assert.equal(manifest.excluded.length, 22);
  assert.equal(manifest.excluded.filter((entry) => entry.type === 'branch').length, 4);
  assert.equal(manifest.excluded.filter((entry) => entry.type === 'catalog').length, 18);
  assert.ok(manifest.excluded.every((entry) => entry.reason === 'needs_confirmation'));
});

test('recorded snapshot preview excluded entries equal the rows excluded by its recorded gates', () => {
  const { snapshot, snapshotPath, manifest } = recordedSnapshot();
  let result;
  try {
    result = buildKnowledgeBlock(snapshot);
  } catch (error) {
    assert.fail(`recorded snapshot ${snapshotPath} is not present on disk: ${error}`);
  }
  assert.deepEqual(actualExcluded(result), expectedExcluded(snapshot));
  for (const entry of result.excluded) {
    assert.ok(result.preview.includes(entry.ref), `preview must list ${entry.ref}`);
  }
  assert.deepEqual(manifest.excluded, result.excluded);
  assert.equal(manifest.confirmed_only, true);
  assert.equal(manifest.catalog_version, result.catalog_version);

  if (snapshotPath === EXAMPLE_SNAPSHOT) {
    const branchExcluded = result.excluded.filter((entry) => entry.type === 'branch');
    const catalogExcluded = result.excluded.filter((entry) => entry.type === 'catalog');
    assert.equal(branchExcluded.length, 4);
    assert.equal(catalogExcluded.length, 18);
    assert.ok([...branchExcluded, ...catalogExcluded].every((entry) => entry.reason === 'needs_confirmation'));
  }
});

test('committed generated files equal composeKnowledgeOutputs on the snapshot recorded in knowledge-manifest.json', () => {
  const { snapshot, snapshotPath } = recordedSnapshot();
  const outputs = composeKnowledgeOutputs(snapshot, snapshotPath);
  assert.equal(read(GENERATED_FILES.block), outputs.block);
  assert.equal(read(GENERATED_FILES.preview), outputs.preview);
  assert.equal(read(GENERATED_FILES.manifest), outputs.manifest);

  if (snapshotPath === EXAMPLE_SNAPSHOT) {
    const committedBlock = read(GENERATED_FILES.block);
    for (const forbidden of ['Finolex', 'Polycab', 'Vijaya', 'Etira', 'Silver is not recommended']) {
      assert.ok(
        !committedBlock.includes(forbidden),
        `committed example block must not contain ${forbidden}`,
      );
    }
  }
});

test('CLI exits non-zero with a clear error for a missing data path', () => {
  const missing = 'supabase/staging/no-such-snapshot-file-xyz.json';
  const run = spawnSync(
    process.execPath,
    [path.join(root, 'scripts/build-staging-agent.ts'), '--data', missing],
    { cwd: root, encoding: 'utf8' },
  );
  assert.notEqual(run.status, 0, 'CLI must exit non-zero for a missing data path');
  assert.match(run.stderr, /not found|unreadable|Error:/i);
});

test('generated outputs are deterministic with no timestamps, secret-shaped literals or caller PII', () => {
  for (const file of [GENERATED_FILES.block, GENERATED_FILES.preview, GENERATED_FILES.manifest]) {
    const content = read(file);
    assert.ok(
      !/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(content),
      `${file} must not contain a timestamp`,
    );
    assert.ok(
      !/sk_[A-Za-z0-9]{10,}|whsec_[A-Za-z0-9]{10,}|eyJ[A-Za-z0-9_-]{10,}|service_role/.test(content),
      `${file} must not contain secret-shaped literals`,
    );
    assert.ok(!/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(content), `${file} must not contain an email`);
  }
});
