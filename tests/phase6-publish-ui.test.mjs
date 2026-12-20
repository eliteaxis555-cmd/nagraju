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
  assert.equal(applyMethodLabel('paste'), 'Paste (manual)');
  assert.equal(applyMethodLabel('mcp'), 'MCP session');
  assert.equal(applyMethodLabel(null), 'Not recorded');
  assert.equal(isStagingTested({ staging_tested_at: '2026-12-20T10:00:00Z' }), true);
  assert.equal(isStagingTested({ staging_tested_at: null }), false);
  assert.equal(stagingReady({ applied_agent_version: 2 }), true);
  assert.equal(stagingReady({ applied_agent_version: null }), false);
  assert.equal(outOfDateState(3, 2).outOfDate, true);
  assert.equal(outOfDateState(3, 3).outOfDate, false);
  assert.equal(formatExcludedReason('needs_confirmation'), 'Needs confirmation');
  assert.equal(formatExcludedReason('wire_never_priced'), 'Wire price not quoted');
  assert.equal(
    formatIncludedEntry({ type: 'catalog', label: 'Switch', missing_fields: ['price'] }),
    'Catalog: Switch (missing: price)',
  );
  assert.equal(summarisePublishResult({ included: [], excluded: [], warnings: [] }).excludedCount, 0);
});

// ---------------------------------------------------------------------------
// Task 2 - manual-assisted apply, record applied, staging mark and history
// ---------------------------------------------------------------------------

test('manual-assisted apply explains no unattended Sarvam authoring API and copies the block via clipboard try/catch without logging', () => {
  const source = read('src/app/publish/page.jsx');
  const flat = flatText(source);
  assert.ok(source.includes('Manual-assisted apply'));
  assert.ok(flat.includes('No unattended Sarvam authoring API is called.'));
  assert.ok(flat.includes('manual paste or a Sarvam MCP session'));
  assert.ok(flat.includes('commits a new agent version, and tests it on staging'));
  assert.ok(source.includes('Copy block'));
  assert.ok(source.includes('onClick={handleCopyBlock}'));
  assert.ok(source.includes('disabled={!knowledgeText}'));
  assert.ok(source.includes('const handleCopyBlock = async () => {'));
  assert.ok(source.includes('navigator.clipboard.writeText(text)'));

  const copyStart = source.indexOf('const handleCopyBlock = async () => {');
  const copyEnd = source.indexOf('const handleRecordApplied = async (event) => {');
  assert.ok(copyStart > -1 && copyEnd > copyStart);
  const copyBody = source.slice(copyStart, copyEnd);
  assert.ok(copyBody.includes('try {'));
  assert.ok(copyBody.includes('navigator.clipboard.writeText('));
  assert.ok(copyBody.includes('} catch {'));
  assert.ok(copyBody.includes('setCopyNotice('));
  assert.ok(copyBody.includes('setCopyError('));
  assert.ok(copyBody.includes('Could not copy automatically.'));
  assert.ok(copyBody.includes('Load the preview first so there is a knowledge block to copy.'));
  assert.ok(!copyBody.includes('console.'));
  assert.ok(!copyBody.includes('localStorage'));
  assert.ok(!copyBody.includes('sessionStorage'));

  assert.ok(source.includes('{copyNotice ? ('));
  assert.ok(source.includes('{copyError ? ('));
  assert.ok(source.includes('role="status"'));
  assert.ok(source.includes('role="alert"'));
  assert.ok(source.includes('notice-ok'));
  assert.ok(source.includes('notice-error'));
});

test('record applied version form validates input, prefills app id from agents, invokes record_applied and maps safe errors', () => {
  const source = read('src/app/publish/page.jsx');
  assert.ok(source.includes('Record applied version'));
  assert.ok(source.includes('id="record-app-id"'));
  assert.ok(source.includes('id="record-apply-method"'));
  assert.ok(source.includes('id="record-agent-version"'));
  assert.ok(source.includes('id="record-note"'));
  for (const label of ['Sarvam app ID', 'Apply method', 'Agent version', 'Note (optional)']) {
    assert.ok(source.includes(label), `record form should label ${label}`);
  }
  assert.ok(source.includes('type="number"'));
  assert.ok(source.includes('min="1"'));
  assert.ok(source.includes('step="1"'));
  assert.ok(source.includes('inputMode="numeric"'));
  assert.ok(source.includes('maxLength={500}'));
  assert.ok(source.includes('autoComplete="off"'));
  assert.ok(source.includes('<option value="paste">Paste (manual)</option>'));
  assert.ok(source.includes('<option value="mcp">MCP session</option>'));
  assert.ok(source.includes('type="submit"'));
  assert.ok(source.includes('disabled={recordSaving || !selectedPublication}'));
  assert.ok(source.includes('{recordSaving ? \'Recording…\' : \'Record applied version\'}'));

  // Prefilled from the latest agents row when available, editable afterwards.
  assert.ok(source.includes('latestAgent && typeof latestAgent.sarvam_app_id === \'string\''));
  assert.ok(source.includes("setAppId((current) => (current === '' ? latestAppId : current))"));
  assert.ok(source.includes('onChange={(event) => setAppId(event.target.value)}'));

  assert.ok(source.includes('const handleRecordApplied = async (event) => {'));
  assert.ok(source.includes('const body = buildRecordAppliedBody({'));
  assert.ok(source.includes('publicationId: selectedPublication.id,'));
  assert.ok(source.includes('appId,'));
  assert.ok(source.includes('applyMethod,'));
  assert.ok(source.includes('agentVersion,'));
  assert.ok(source.includes('note: applyNote,'));
  assert.ok(source.includes("if (typeof body.app_id !== 'string' || body.app_id.trim() === '') {"));
  assert.ok(source.includes('Enter the Sarvam app ID for the agent version.'));
  assert.ok(source.includes('Enter the agent version as a positive whole number.'));
  assert.ok(source.includes('Choose paste or MCP as the apply method.'));
  assert.ok(source.includes('Publish a version first so there is a saved publication to record.'));
  assert.ok(source.includes('Number.isInteger(body.agent_version)'));
  assert.ok(source.includes('Number.isInteger(body.publication_id)'));

  // record_applied action is sent via the approved Edge action body only.
  assert.ok(source.includes('// knowledge-publish record_applied action'));
  assert.ok(source.includes("invokeDashboardFunction(client, 'knowledge-publish', body)"));
  assert.ok(source.includes('setRecordSaving(true)'));
  assert.ok(source.includes('await load()'));
  assert.ok(source.includes("setAgentVersion('')"));
  assert.ok(source.includes("setApplyNote('')"));
  assert.ok(source.includes('setRecordNotice('));
  assert.ok(source.includes('{recordNotice ? ('));
  assert.ok(source.includes('{recordError ? ('));
  assert.ok(source.includes('Applied version ${body.agent_version} recorded for publication #${body.publication_id}.'));

  // Mapped safe errors include publication_not_found, invalid_request, app_id_required and generic fallback.
  assert.ok(source.includes("publication_not_found: 'That publication no longer exists. Reload the publication history.'"));
  assert.ok(source.includes("invalid_request: 'Check the app ID, apply method, agent version and note, then try again.'"));
  assert.ok(source.includes("app_id_required: 'Enter the Sarvam app ID before recording the applied version.'"));
  assert.ok(source.includes("forbidden: 'You do not have permission to record an applied version.'"));
  assert.ok(source.includes("'Could not record the applied version. Try again.'"));
  assert.ok(source.includes('mappedErrorMessage('));
  assert.ok(source.includes('RECORD_ERRORS'));

  assert.ok(!source.includes('type="password"'));
  assert.ok(!source.includes('console.'));
});

test('mark staging tested form is gated by stagingReady, invokes mark_staging_tested and shows recorded IST state', () => {
  const source = read('src/app/publish/page.jsx');
  assert.ok(source.includes('Mark staging tested'));
  assert.ok(source.includes('id="staging-note"'));
  assert.ok(source.includes('Staging test note (optional)'));
  assert.ok(source.includes('const canMarkStaging = stagingReady(selectedPublication);'));
  assert.ok(source.includes('disabled={!canMarkStaging || stagingSaving}'));
  assert.ok(source.includes('{stagingSaving ? \'Saving…\' : \'Mark staging tested\'}'));
  assert.ok(source.includes('if (!stagingReady(selectedPublication)) {'));
  assert.ok(source.includes('Record the applied agent version before marking staging tested.'));

  assert.ok(source.includes('const handleMarkStaging = async (event) => {'));
  assert.ok(source.includes('const body = buildStagingTestedBody({'));
  assert.ok(source.includes('note: stagingNote,'));
  assert.ok(source.includes('Number.isInteger(body.publication_id)'));
  assert.ok(source.includes('// knowledge-publish mark_staging_tested action'));
  assert.ok(source.includes("invokeDashboardFunction(client, 'knowledge-publish', body)"));
  assert.ok(source.includes('setStagingSaving(true)'));
  assert.ok(source.includes('const testedAt ='));
  assert.ok(source.includes('formatIst(testedAt)'));
  assert.ok(source.includes('setStagingNotice('));
  assert.ok(source.includes('{stagingNotice ? ('));
  assert.ok(source.includes('{stagingError ? ('));
  assert.ok(source.includes('setStagingNote(\'\')'));
  assert.ok(source.includes('await load()'));

  assert.ok(source.includes("publication_not_found: 'That publication no longer exists. Reload the publication history.'"));
  assert.ok(source.includes("invalid_request: 'Record the applied agent version before marking staging tested.'"));
  assert.ok(source.includes("forbidden: 'You do not have permission to mark staging tested.'"));
  assert.ok(source.includes("'Could not mark staging tested. Try again.'"));
  assert.ok(source.includes('STAGING_ERRORS'));
});

test('publication history table lists versions, apply method labels, applied info and truthful staging states with loading and empty states', () => {
  const source = read('src/app/publish/page.jsx');
  assert.ok(source.includes('Publication history'));
  assert.ok(source.includes('aria-label="Scrollable publication history table"'));
  assert.ok(source.includes('table-wrap'));
  assert.ok(source.includes('scope="col"'));
  for (const header of [
    'ID',
    'Catalog version',
    'Created (IST)',
    'Apply method',
    'Applied app / version',
    'Staging tested',
    'Note',
  ]) {
    assert.ok(source.includes(header), `history should include ${header} column`);
  }

  assert.ok(source.includes('formatIst(publication.created_at)'));
  assert.ok(source.includes('formatIst(publication.staging_tested_at)'));
  assert.ok(source.includes('applyMethodLabel(publication.apply_method)'));
  assert.ok(source.includes('isStagingTested(publication)'));
  assert.ok(source.includes('stagingReady(publication)'));
  assert.ok(source.includes('hasAppliedRecord(publication)'));
  assert.ok(source.includes('publication.applied_app_id'));
  assert.ok(source.includes('publication.applied_agent_version'));
  assert.ok(source.includes('publication.staging_tested_note'));
  assert.ok(source.includes('publication.note'));
  assert.ok(source.includes('Not recorded'));
  assert.ok(source.includes('Not staging tested'));
  assert.ok(source.includes('Not applied'));
  assert.ok(source.includes('No publications yet.'));
  assert.ok(source.includes('empty-state'));
  assert.ok(source.includes('Loading publish data…'));
  assert.ok(source.includes('Could not load publish data. Try again.'));
  assert.ok(source.includes('Retry'));

  // No fabricated versions, random values or client-generated applied records.
  assert.ok(!source.includes('Math.random'));
  assert.ok(!/agent_version\s*:\s*['"\d]/.test(source));
  assert.ok(!/applied_agent_version\s*:\s*['"\d]/.test(source));
  assert.ok(!/staging_tested_at\s*:\s*['"\d]/.test(source));
  assert.ok(!/apply_method\s*:\s*['"\d]/.test(source));
});

test('publish page uses every planned knowledge helper and keeps actions limited to four knowledge-publish invokes', () => {
  const source = read('src/app/publish/page.jsx');
  for (const call of [
    'outOfDateState(',
    'formatIncludedEntry(',
    'formatExcludedReason(',
    'summarisePublishResult(',
    'buildPublishBody(',
    'buildRecordAppliedBody(',
    'buildStagingTestedBody(',
    'stagingReady(',
    'isStagingTested(',
    'applyMethodLabel(',
  ]) {
    assert.ok(source.includes(call), `page should use ${call}`);
  }
  assert.equal((source.match(/invokeDashboardFunction\(/g) || []).length, 4);
  assert.equal((source.match(/'knowledge-publish'/g) || []).length, 4);
  assert.ok(source.includes('record_applied'));
  assert.ok(source.includes('mark_staging_tested'));
  // Only the two RLS tables plus settings/agents are read; no reads on behalf of other roles.
  assert.equal((source.match(/\.from\(/g) || []).length, 3);
});

test('publish page stays write-free, log-free, storage-free, secret-free and free of unsafe HTML or new dependencies', () => {
  const source = read('src/app/publish/page.jsx');
  for (const writeCall of ['.insert(', '.update(', '.delete(', '.upsert(', '.rpc(']) {
    assert.ok(!source.includes(writeCall), `page must not call ${writeCall}`);
  }
  assert.ok(!source.includes('console.'));
  assert.ok(!source.includes('localStorage'));
  assert.ok(!source.includes('sessionStorage'));
  assert.ok(!source.includes('dangerouslySetInnerHTML'));
  assert.ok(!source.includes('innerHTML'));
  assert.ok(!source.includes('process.env'));
  assert.ok(!source.includes('@supabase/supabase-js'));
  assert.ok(!source.includes('NEXT_PUBLIC_'));
  assert.ok(!source.includes('next/image'));
  assert.ok(!source.includes('useSearchParams'));
  assert.ok(!source.includes('use server'));
  assert.ok(!source.includes('fetch('));
  assert.ok(!source.includes('XMLHttpRequest'));
  assert.ok(!source.includes('eval('));
  assert.ok(!source.includes('new Function'));
  assert.ok(!source.includes('window.'));
  assert.ok(!source.includes('document.'));
  assert.ok(!source.includes('password'));
  assert.ok(!source.includes('service_role'));
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source));
  assert.ok(!/Bearer [A-Za-z0-9._~-]{10,}/.test(source));

  const specifiers = [...source.matchAll(/\bfrom ['"]([^'"]+)['"]/g)].map((match) => match[1]);
  assert.ok(specifiers.length >= 6);
  for (const specifier of specifiers) {
    assert.ok(
      specifier === 'react' || specifier.startsWith('../../lib/'),
      `unexpected dependency import ${specifier}`,
    );
  }
});
