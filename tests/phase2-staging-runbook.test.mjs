// Zero-dependency static coverage tests for the Phase 2 runbook, scripted
// test-call matrix, provider-findings ledger and results ledger (Plan 02-04:
// AGENT-01, AGENT-05, AGENT-11, AGENT-13, LIVE-07 plus PRIV-04/SEC-03 and
// T-2-10..T-2-13 mitigations).
// Run with: node --test tests/phase2-staging-runbook.test.mjs
//
// Reads the committed files from disk; needs no network, database or npm
// installs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const RUNBOOK_PATH = 'docs/runbook-phase2.md';
const MATRIX_PATH = 'docs/staging-agent/test-call-matrix.md';
const FINDINGS_PATH = 'docs/staging-agent/provider-findings.md';
const RESULTS_PATH = 'docs/staging-agent/test-call-results.md';

const runbook = read(RUNBOOK_PATH);
const matrix = read(MATRIX_PATH);
const findings = read(FINDINGS_PATH);
const results = read(RESULTS_PATH);

const pad2 = (n) => String(n).padStart(2, '0');
const AGENT_IDS = Array.from({ length: 15 }, (_, i) => `AGENT-${pad2(i + 1)}`);
const CS_IDS = Array.from({ length: 17 }, (_, i) => `CS-${pad2(i + 1)}`);
const PU_IDS = Array.from({ length: 12 }, (_, i) => `PU-${pad2(i + 1)}`);
const ALLOWED_STATUSES = ['OPEN', 'VERIFIED', 'FAILED', 'BLOCKED', 'DEFERRED'];

function tableRowsForId(content, idPrefix) {
  const rows = [];
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) continue;
    const cells = trimmed
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim());
    if (cells.length > 0 && cells[0].startsWith(idPrefix)) {
      rows.push({ id: cells[0], cells });
    }
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Runbook coverage
// ---------------------------------------------------------------------------

test('runbook contains the exact generator and probe CLI commands for every subcommand', () => {
  const required = [
    'node scripts/build-staging-agent.ts',
    'node scripts/staging-probe.ts create-deployment --shape=agent_phone_number',
    '--shape=phone_numbers',
    'node scripts/staging-probe.ts deployment-status',
    'node scripts/staging-probe.ts update-version',
    'node scripts/staging-probe.ts pause',
    'node scripts/staging-probe.ts resume',
    'node scripts/staging-probe.ts list-interactions',
    'node scripts/staging-probe.ts wav-rate',
  ];
  for (const phrase of required) {
    assert.ok(runbook.includes(phrase), `runbook must contain exact command fragment: ${phrase}`);
  }
  assert.match(runbook, /--webhook-id=/, 'runbook shows the optional --webhook-id flag');
  assert.match(runbook, /--allowed-days=/, 'runbook shows the --allowed-days override');
});

test('runbook names the env var/key name only, schedule, versions, snapshot files and client questions', () => {
  for (const phrase of [
    'SARVAM_API_KEY',
    '00:00',
    '23:59',
    'Asia/Kolkata',
    'v1-hook-off',
    'v2-hook-on',
    'export-staging-data.sql',
    'staging-data.json',
    'Q6',
    'Q15',
    'webhook_id',
    'PAYG',
    '4 concurrent',
  ]) {
    assert.ok(runbook.includes(phrase), `runbook must contain: ${phrase}`);
  }
  assert.match(runbook, /create_ticket[^\n]*Phase 4/i, 'create_ticket arrives Phase 4 is stated');
  assert.match(runbook, /no on-end hook/i, 'on-end hook absence is stated');
  assert.match(runbook, /00:00`-`23:59` `Asia\/Kolkata` every day|`00:00`-`23:59` `Asia\/Kolkata`/);
});

test('runbook states the secret/PII rule and links matrix, findings and results ledgers', () => {
  assert.match(runbook, /secret values/i);
  assert.match(runbook, /caller phone numbers/i);
  assert.match(runbook, /transcripts/i);
  assert.match(runbook, /never paste/i);
  assert.ok(runbook.includes('test-call-matrix.md'));
  assert.ok(runbook.includes('provider-findings.md'));
  assert.ok(runbook.includes('test-call-results.md'));
  assert.match(runbook, /open-items/i);
});

test('runbook confirmation SQL template matches the real schema (price_approx, text[], jsonb, nullable series)', () => {
  assert.ok(!runbook.includes('price_approximate'));
  assert.ok(runbook.includes('price_approx'));
  assert.ok(runbook.includes("sells = array['"));
  assert.ok(runbook.includes("hours = jsonb_build_object('weekdays'"));
  assert.ok(runbook.includes('series is not distinct from'));
  assert.ok(runbook.includes('series is null'));
  assert.match(runbook, /UPDATE 1/);
});

test('runbook keeps pending-client and honest-reporting rules explicit', () => {
  assert.match(runbook, /never invent/i);
  assert.match(runbook, /BLOCKED/);
  assert.match(runbook, /stays? `?pending|stay `pending`/i);
  assert.match(runbook, /VERIFIED` only with a user-reported observation/i);
  assert.match(runbook, /no on-end hook/i);
  assert.match(runbook, /no tools/i);
  assert.match(runbook, /create_ticket arrives Phase 4/);
});

// ---------------------------------------------------------------------------
// Test-call matrix coverage
// ---------------------------------------------------------------------------

test('matrix contains every AGENT-01..AGENT-15 and LIVE-07 requirement id in the scenario table', () => {
  const scenarioStart = matrix.indexOf('## Scenario table');
  const probeStart = matrix.indexOf('## Provider-unknown probe table');
  assert.ok(scenarioStart !== -1, 'scenario table section must exist');
  assert.ok(probeStart !== -1, 'provider-unknown probe table section must exist');
  const scenarioSection = matrix.slice(scenarioStart, probeStart);
  for (const requirement of [...AGENT_IDS, 'LIVE-07']) {
    assert.ok(
      scenarioSection.includes(requirement),
      `scenario table must include requirement ${requirement}`,
    );
  }
  for (const csId of CS_IDS) {
    const rows = tableRowsForId(scenarioSection, csId);
    assert.ok(rows.length >= 1, `scenario table must have a row for ${csId}`);
  }
  assert.match(scenarioSection, /\| CS-04 \|[^\n]*per-language calls/i, 'CS-04 mentions per-language calls');
  assert.match(
    scenarioSection,
    /CS-07[\s\S]*Finolex[\s\S]*Silver[\s\S]*Polycab[\s\S]*Vijaya/,
    'CS-07 covers the fixed wire policy',
  );
  assert.match(
    scenarioSection,
    /CS-16[\s\S]*fixed wire policy from CS-07/,
    'CS-16 reuses the fixed wire policy from CS-07',
  );
});

test('matrix contains all PU-01..PU-12 probe ids and the deferred later-phase list naming S4/S6/S8/S11/S16/S19/S20', () => {
  const probeStart = matrix.indexOf('## Provider-unknown probe table');
  const probeSection = matrix.slice(probeStart);
  for (const puId of PU_IDS) {
    const rows = tableRowsForId(probeSection, puId);
    assert.ok(rows.length >= 1, `probe table must have a row for ${puId}`);
  }
  assert.ok(probeSection.includes('PU-06'), 'matrix mentions PU-06');
  assert.match(probeSection, /DEFERRED/, 'deferred table marks items DEFERRED');
  for (const ref of ['S4', 'S6', 'S8', 'S11', 'S16', 'S19', 'S20']) {
    assert.ok(probeSection.includes(ref), `deferred list must name ${ref}`);
  }
});

// ---------------------------------------------------------------------------
// Findings ledger coverage
// ---------------------------------------------------------------------------

test('provider-findings ledger has PU-01..PU-12 rows with allowed statuses and no VERIFIED row lacking an observation', () => {
  for (const puId of PU_IDS) {
    const rows = tableRowsForId(findings, puId);
    assert.ok(rows.length >= 1, `findings ledger must have a row for ${puId}`);
    for (const row of rows) {
      assert.ok(
        row.cells.length >= 5,
        `findings row ${puId} must have the ledgers columns (status/observed/evidence/decision)`,
      );
      const status = row.cells[2];
      assert.ok(
        ALLOWED_STATUSES.includes(status),
        `findings row ${puId} status "${status}" must be one of ${ALLOWED_STATUSES.join('/')}`,
      );
      const observed = row.cells[3];
      if (status === 'VERIFIED') {
        assert.ok(
          observed !== '' && observed !== '—' && observed !== '-' && observed !== 'pending',
          `findings row ${puId} marked VERIFIED must have a user-reported observation, not "${observed}"`,
        );
      }
    }
  }
  assert.ok(findings.includes('OPEN'), 'findings ledger explains the OPEN status');
  assert.ok(findings.includes('DEFERRED'), 'findings ledger explains the DEFERRED status');
  assert.match(findings, /only \*\*user-reported observations\*\*/i);
  assert.match(findings, /PAYG/);
  assert.match(findings, /4 concurrent/);
  assert.match(findings, /D-08/);
});

// ---------------------------------------------------------------------------
// Results ledger coverage
// ---------------------------------------------------------------------------

test('test-call-results ledger has a pre-seeded row for every CS-01..CS-17 scenario', () => {
  const resultRows = results
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('|'))
    .map((line) =>
      line
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim()),
    );
  for (const csId of CS_IDS) {
    const rows = resultRows.filter((cells) => cells.includes(csId));
    assert.ok(rows.length >= 1, `results ledger must have a row for ${csId}`);
    for (const cells of rows) {
      const verdict = cells[4];
      assert.ok(
        ['pending', 'pass', 'fail'].includes(verdict),
        `results row ${csId} verdict "${verdict}" must be pending/pass/fail`,
      );
    }
  }
  assert.ok(results.includes('never write caller phone numbers'));
  assert.match(results, /short observation/i);
});

// ---------------------------------------------------------------------------
// Secret-shaped literal and placeholder scan across docs/tests/script
// ---------------------------------------------------------------------------

const PLACEHOLDER_RE = new RegExp(`\\b${'TB'}D\\b`);

test('no Phase 2 doc/test/script file contains a secret-shaped literal or an unfinished placeholder', () => {
  const files = [
    RUNBOOK_PATH,
    MATRIX_PATH,
    FINDINGS_PATH,
    RESULTS_PATH,
    'tests/phase2-staging-probe.test.mjs',
    'tests/phase2-staging-runbook.test.mjs',
    'scripts/staging-probe.ts',
  ];
  const secretPatterns = [
    /sk_[A-Za-z0-9]{10,}/,
    /whsec_[A-Za-z0-9]{10,}/,
    /Bearer [A-Za-z0-9._-]{10,}/,
  ];
  for (const rel of files) {
    const content = read(rel);
    for (const pattern of secretPatterns) {
      assert.doesNotMatch(
        content,
        pattern,
        `${rel} must not contain a secret-shaped literal matching ${pattern}`,
      );
    }
    assert.doesNotMatch(content, PLACEHOLDER_RE, `${rel} must not contain an unfinished placeholder`);
  }
});
