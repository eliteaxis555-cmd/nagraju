// Zero-dependency tests for the Phase 6 Publish screen (KNOW-02, KNOW-03,
// UI-07). Run with: node --test tests/phase6-publish-ui.test.mjs
//
// Task 1 covers the role gate, RLS reads, out-of-date banner, confirmed-only
// preview display and confirmation-gated publish. Task 2 extends the same
// file with the manual-assisted apply, record applied version, mark staging
// tested and publication history assertions. No network, database, env-file
// reads or installed packages are used.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  outOfDateState,
  formatIncludedEntry,
  formatExcludedReason,
  summarisePublishResult,
  buildPublishBody,
  buildRecordAppliedBody,
  buildStagingTestedBody,
  isStagingTested,
  stagingReady,
  applyMethodLabel,
} from '../src/lib/knowledge.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');
const flatText = (source) => source.replace(/\s+/g, ' ');

// ---------------------------------------------------------------------------
// Task 1 - role gate, RLS reads, banner, preview and publish core
// ---------------------------------------------------------------------------

test('publish page is a static client page restricted to admin and manager with zero data calls for other roles', () => {
  const source = read('src/app/publish/page.jsx');
  assert.ok(source.startsWith("'use client';"));
  assert.ok(source.includes('useDashboardSession'));
  assert.ok(source.includes("from '../../lib/admin-capabilities.mjs'"));
  assert.ok(source.includes("canManage(profile?.role, 'publishKnowledge')"));
  assert.ok(source.includes('const canView = canManage(profile?.role, \'publishKnowledge\');'));
  assert.ok(source.includes('if (!canView) {'));
  assert.ok(source.includes('Not authorised: only administrators and managers can view the Publish to agent screen.'));
  assert.ok(source.includes('role="alert"'));

  // The loader must re-check the role before any Supabase read, and the
  // effect only runs for admin/manager.
  assert.ok(
    source.includes(
      "if (!client || status !== 'active' || !canManage(profile?.role, 'publishKnowledge')) return;",
    ),
  );
  assert.ok(
    source.includes(
      "if (status === 'active' && client && canManage(profile?.role, 'publishKnowledge')) {",
    ),
  );
  const guardIndex = source.indexOf(
    "if (!client || status !== 'active' || !canManage(profile?.role, 'publishKnowledge')) return;",
  );
  const firstReadIndex = source.indexOf(".from('settings')");
  assert.ok(guardIndex > -1 && firstReadIndex > guardIndex);
  assert.ok(!source.includes('@supabase/supabase-js'));
  assert.ok(!source.includes('createClient'));
  assert.ok(!source.includes('useSearchParams'));
});

test('publish page loads settings, agents and manager-only publication history under RLS with allowlisted columns', () => {
  const source = read('src/app/publish/page.jsx');
  assert.ok(source.includes("from('settings')"));
  assert.ok(source.includes(".select('catalog_version, published_catalog_version')"));
  assert.ok(source.includes(".eq('id', 1)"));
  assert.ok(source.includes('.maybeSingle()'));

  assert.ok(source.includes("from('agents')"));
  assert.ok(source.includes(".select('sarvam_app_id, app_version')"));
  assert.ok(
    source.includes(".order('app_version', { ascending: false, nullsFirst: false })"),
  );
  assert.ok(source.includes('.limit(1)'));

  assert.ok(source.includes("from('knowledge_publications')"));
  assert.ok(
    source.includes(
      "'id, catalog_version, created_at, apply_method, applied_app_id, applied_agent_version, applied_at, staging_tested_at, staging_tested_note, note'",
    ),
  );
  assert.ok(source.includes(".order('created_at', { ascending: false })"));
  assert.ok(source.includes(".order('id', { ascending: false })"));
  assert.ok(source.includes('.limit(20)'));

  assert.ok(source.includes('const seq = requestSeqRef.current + 1;'));
  assert.ok(source.includes('if (seq !== requestSeqRef.current) return;'));
  assert.ok(source.includes('requestSeqRef.current += 1;'));
  assert.ok(source.includes('const loadedRef = useRef(false);'));
  assert.ok(source.includes('Loading publish data…'));
  assert.ok(source.includes('Could not load publish data. Try again.'));
  assert.ok(source.includes('role="status"'));
  assert.ok(source.includes('aria-live="polite"'));
  assert.ok(source.includes('onClick={() => load()}'));
  assert.ok(source.includes('Retry'));
});

test('publish page shows catalog versions, out-of-date banner via outOfDateState and formats every timestamp in IST', () => {
  const source = read('src/app/publish/page.jsx');
  assert.ok(source.includes("from '../../lib/ist.mjs'"));
  assert.ok(source.includes('formatIst('));
  assert.ok(
    source.includes(
      'outOfDateState(settings?.catalog_version, settings?.published_catalog_version)',
    ),
  );
  assert.ok(source.includes('outOfDate.outOfDate ?'));
  assert.ok(source.includes('{outOfDate.message}'));
  assert.ok(source.includes('notice-warn'));
  assert.ok(source.includes('Catalog version:'));
  assert.ok(source.includes('Published version:'));
  assert.ok(source.includes('Times shown in IST.'));
  assert.ok(source.includes('formatIst(lastPublish.created_at)'));

  assert.ok(!source.includes('new Date'));
  assert.ok(!source.includes('toLocale'));
  assert.ok(!source.includes('Intl.DateTimeFormat'));
  assert.ok(!source.includes('timeZone'));
});

test('publish page invokes the preview action and renders server-generated included, excluded, warnings, counts and knowledge text', () => {
  const source = read('src/app/publish/page.jsx');
  assert.match(
    source,
    /invokeDashboardFunction\(client, 'knowledge-publish', \{\s*action: 'preview',?\s*\}\)/,
  );
  assert.ok(source.includes('Load preview'));
  assert.ok(source.includes('Loading preview…'));
  assert.ok(source.includes('previewError'));
  assert.ok(source.includes('setPreviewResult(data)'));
  assert.ok(source.includes('setPreviewNotice'));

  assert.ok(source.includes('formatIncludedEntry(entry)'));
  assert.ok(source.includes('formatExcludedReason(entry.reason)'));
  assert.ok(source.includes('summarisePublishResult(previewResult)'));
  assert.ok(source.includes('previewSummary.includedTotal'));
  assert.ok(source.includes('previewSummary.includedBranches'));
  assert.ok(source.includes('previewSummary.includedCatalog'));
  assert.ok(source.includes('previewSummary.excludedCount'));
  assert.ok(source.includes('previewSummary.warnings.length'));
  assert.ok(source.includes('previewResult.included'));
  assert.ok(source.includes('previewResult.excluded'));
  assert.ok(source.includes('previewResult.preview'));
  assert.ok(source.includes('previewResult.knowledge_text'));

  assert.ok(source.includes('Generated agent knowledge text'));
  assert.ok(source.includes('Server-generated preview summary'));
  assert.ok(source.includes('className="transcript-scroll"'));
  assert.ok(source.includes('<pre className="mono">{knowledgeText}</pre>'));
  assert.ok(source.includes('previewSummaryText'));

  // The block is never generated client-side; text comes from the server response only.
  assert.ok(!source.includes('buildKnowledgeBlock'));
  assert.ok(!source.includes('knowledgeBlock'));
  assert.ok(source.includes('knowledge_text:') && source.includes('previewResult.knowledge_text'));

  // Safe mapped preview errors including forbidden, stale and generic.
  assert.ok(source.includes("forbidden: 'You do not have permission to load the knowledge preview.'"));
  assert.ok(source.includes('stale_catalog_version: STALE_CATALOG_MESSAGE'));
  assert.ok(source.includes("'Could not load the knowledge preview. Try again.'"));
  assert.ok(source.includes('mappedErrorMessage('));
  assert.ok(source.includes('STALE_CATALOG_MESSAGE'));
  assert.ok(
    source.includes(
      "'The catalog changed after this preview was loaded. Load the preview again before publishing.'",
    ),
  );
});

test('publish flow requires the confirmation checkbox, uses buildPublishBody, handles stale versions and refreshes RLS data', () => {
  const source = read('src/app/publish/page.jsx');
  const flat = flatText(source);
  assert.ok(
    flat.includes(
      'I have reviewed the preview and understand unconfirmed and unit-less rows are excluded',
    ),
  );
  assert.ok(source.includes('id="publish-confirm"'));
  assert.ok(source.includes('type="checkbox"'));
  assert.ok(source.includes('checked={confirmChecked}'));
  assert.ok(source.includes('disabled={!previewResult || !confirmChecked || publishSaving}'));
  assert.ok(source.includes('{publishSaving ? \'Publishing…\' : \'Publish\'}'));

  assert.ok(source.includes('buildPublishBody(previewResult.catalog_version, publishNote)'));
  assert.ok(source.includes('const body = buildPublishBody('));
  assert.ok(source.includes("invokeDashboardFunction(client, 'knowledge-publish', body)"));
  assert.ok(source.includes('if (publishSaving || !previewResult || !confirmChecked) return;'));

  assert.ok(source.includes('setLastPublish(savedPublication)'));
  assert.ok(source.includes('Publication #{lastPublish.id}'));
  assert.ok(source.includes('formatIst(lastPublish.created_at)'));
  assert.ok(source.includes('setPublishNotice('));
  assert.ok(source.includes("'Knowledge published and recorded.'"));
  assert.ok(source.includes('no new record was created.'));
  assert.ok(source.includes('data.changed === true'));
  assert.ok(source.includes('await load()'));
  assert.ok(source.includes('setConfirmChecked(false)'));
  assert.ok(source.includes('setPreviewResult((current) => {'));
  assert.ok(source.includes('knowledge_text:'));
  assert.ok(source.includes('preview: typeof data.preview === \'string\' ? data.preview : base.preview'));

  assert.ok(source.includes("stale_catalog_version: STALE_CATALOG_MESSAGE"));
  assert.ok(
    flat.includes('Load the preview again before publishing.'),
  );
  assert.ok(source.includes("forbidden: 'You do not have permission to publish knowledge.'"));
  assert.ok(source.includes("'Could not publish knowledge. Try again.'"));
  assert.ok(source.includes('if (response && response.ok)'));
});

// ---------------------------------------------------------------------------
// Pure helper sanity (knowledge.mjs contract consumed by the page)
// ---------------------------------------------------------------------------

test('knowledge helpers imported by the publish page exist and keep confirmed-only action payloads', () => {
  const helpers = {
    outOfDateState,
    formatIncludedEntry,
    formatExcludedReason,
    summarisePublishResult,
    buildPublishBody,
    buildRecordAppliedBody,
    buildStagingTestedBody,
    isStagingTested,
    stagingReady,
    applyMethodLabel,
  };
  for (const name of Object.keys(helpers)) {
    assert.equal(typeof helpers[name], 'function', `${name} should be exported`);
  }

  assert.deepEqual(buildPublishBody(3, '  '), { action: 'publish', catalog_version: 3 });
  assert.deepEqual(buildPublishBody(3), { action: 'publish', catalog_version: 3 });
  assert.deepEqual(
    buildRecordAppliedBody({
      publicationId: 7,
      appId: 'app-id',
      applyMethod: 'paste',
      agentVersion: 2,
      note: 'ok',
    }),
    {
      action: 'record_applied',
      publication_id: 7,
      app_id: 'app-id',
      agent_version: 2,
      apply_method: 'paste',
      note: 'ok',
    },
  );
  assert.deepEqual(buildStagingTestedBody({ publicationId: 7, note: 'tested' }), {
    action: 'mark_staging_tested',
    publication_id: 7,
    note: 'tested',
  });
});
