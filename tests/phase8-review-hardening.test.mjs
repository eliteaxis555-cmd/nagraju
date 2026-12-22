// Zero-dependency regression tests for Phase 8 code-review hardening.
// Reads committed local files only; no network, database, credentials or
// env-file reads. Synthetic assertions only.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const PHASE8_MIGRATIONS = [
  '017_phase8_wallet_billing.sql',
  '018_phase8_jobs_alerts.sql',
  '019_phase8_reports.sql',
  '020_phase8_pipeline_jobs.sql',
  '021_phase8_guard_jobs.sql',
  '022_phase8_retention_archive.sql',
  '023_phase8_digest_backup.sql',
];

function stripSqlComments(sql) {
  return sql.replace(/--.*$/gm, '');
}

test('CR-01: no PL/pgSQL function declares the same local variable twice (017-023)', () => {
  const files = readdirSync(path.join(root, 'supabase/migrations')).filter((name) =>
    /^\d{3}_.*\.sql$/.test(name),
  );
  for (const name of PHASE8_MIGRATIONS) {
    assert.ok(files.includes(name), `migration ${name} must exist`);
  }
  for (const name of PHASE8_MIGRATIONS) {
    const sql = stripSqlComments(read(`supabase/migrations/${name}`));
    const fnRe = /create or replace function[\s\S]*?as \$\$([\s\S]*?)\$\$;/gi;
    let match;
    while ((match = fnRe.exec(sql)) !== null) {
      const body = match[1];
      const declMatch = /^\s*declare\b([\s\S]*?)\bbegin\b/im.exec(body);
      if (!declMatch) continue;
      const seen = new Set();
      const duplicates = new Set();
      for (const line of declMatch[1].split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed.length === 0) continue;
        const idMatch = /^([a-zA-Z_][a-zA-Z0-9_]*)\s+/.exec(trimmed);
        if (!idMatch) continue;
        const varName = idMatch[1];
        if (seen.has(varName)) duplicates.add(varName);
        seen.add(varName);
      }
      assert.deepEqual(
        [...duplicates],
        [],
        `${name} has duplicate PL/pgSQL local declaration(s): ${[...duplicates].join(', ')}`,
      );
    }
  }
  const m018 = read('supabase/migrations/018_phase8_jobs_alerts.sql');
  const syncBlock = m018.slice(
    m018.indexOf('create or replace function public.phase8_sync_job_dispatches()'),
    m018.indexOf('revoke all on function public.phase8_sync_job_dispatches()'),
  );
  assert.equal(
    (syncBlock.match(/^\s*v_content\s+text\s*;/gm) || []).length,
    1,
    'phase8_sync_job_dispatches declares v_content exactly once',
  );
});

test('CR-02: runbook base URL is origin-only and dispatch normalizes the /functions/v1 suffix', () => {
  const runbook = read('docs/runbook-phase8.md');
  const m018 = read('supabase/migrations/018_phase8_jobs_alerts.sql');

  assert.match(
    runbook,
    /app\.phase8_functions_base_url\s*=\s*'https:\/\/<test-project-ref>\.supabase\.co'/,
    'runbook sets app.phase8_functions_base_url to the project origin only',
  );
  assert.doesNotMatch(
    runbook,
    /app\.phase8_functions_base_url\s*=\s*'[^']*\/functions\/v1'/,
    'runbook must not set the base URL with /functions/v1',
  );
  assert.ok(
    runbook.includes('origin') &&
      runbook.includes('the dispatcher appends `/functions/v1/<job>`'),
    'runbook explains origin + appended path',
  );
  assert.ok(
    runbook.includes('https://<project-ref>.supabase.co/functions/v1/<function-name>'),
    'runbook keeps the full function URL example',
  );

  const dispatch = m018.slice(
    m018.indexOf('create or replace function public.phase8_dispatch_job('),
    m018.indexOf('revoke all on function public.phase8_dispatch_job('),
  );
  assert.ok(dispatch.includes("v_base like '%/functions/v1'"));
  assert.ok(dispatch.includes('pg_catalog.rtrim(v_base, \'/\')'));
  assert.ok(dispatch.includes('v_url := v_base || v_path;'));
  assert.ok(!dispatch.includes("rtrim(v_base, '/') || v_path"));
  assert.ok(
    dispatch.includes("v_base !~* '^https?://'"),
    'dispatch rejects a non-http base URL instead of posting a bad URL',
  );
});
